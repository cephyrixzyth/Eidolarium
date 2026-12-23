import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkSync, textDigest } from '../work-sync.js';

const fail = (status, message = 'no') => Object.assign(new Error(message), { status });
const settle = () => new Promise((r) => setTimeout(r, 5));

// The account's copy as accounts.py keeps it.
function fakeServer() {
  const s = { copy: { version: 0 }, posts: 0, down: false };
  s.request = (device) => async (path, body) => {
    if (s.down) throw new Error('The server could not be reached.');
    if (path === 'draft' && body) {
      s.posts++;
      if (body.base !== s.copy.version) throw fail(409);
      s.copy = { version: s.copy.version + 1, show: body.show, digest: body.digest, device, updated: 1, name: JSON.parse(body.show).name };
      return { version: s.copy.version, updated: 1 };
    }
    const { show, ...rest } = s.copy;
    return path.endsWith('text=1') ? { ...rest, show } : rest;
  };
  return s;
}
function browser(server, device, saved = null, storage = new Map()) {
  const b = { saved, asked: null, choose: null, opened: 0, refuse: false, busy: false, timers: [], notes: [], status: null, clock: 0 };
  b.storage = storage;
  b.sync = createWorkSync({
    request: server.request(device),
    key: 'show',
    savedText: () => b.saved,
    open: async (text) => (b.refuse ? false : (b.opened++, (b.saved = text), true)),
    ask: (theirs, choose) => ((b.asked = theirs), (b.choose = choose)),
    notify: (t) => b.notes.push(t),
    busy: () => b.busy,
    onStatus: (s) => (b.status = s),
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    now: () => b.clock,
    later: (fn, ms) => (b.timers.push({ fn, ms }), b.timers.length),
    cancel: (id) => id && (b.timers[id - 1] = null),
  });
  b.edit = (name) => ((b.saved = JSON.stringify({ name })), b.sync.changed());
  b.tick = async () => {
    const due = b.timers.filter(Boolean);
    b.timers.fill(null);
    due.forEach((t) => t.fn());
    await settle();
  };
  return b;
}
const show = (name) => JSON.stringify({ name });

test('a show follows from one browser to the next', async () => {
  const server = fakeServer();
  const desk = browser(server, 'Chrome on Windows', show('One'));
  await desk.sync.start();
  assert.equal(server.copy.name, 'One');
  desk.edit('Two');
  desk.edit('Three');
  await desk.tick();
  assert.equal(server.copy.name, 'Three');
  assert.equal(server.posts, 2, 'changes shortly after each other go out once');

  const laptop = browser(server, 'Safari on Mac');
  await laptop.sync.start();
  assert.equal(laptop.saved, show('Three'));
  assert.match(laptop.notes[0], /Three.*Chrome on Windows/);
  laptop.edit('Four');
  await laptop.tick();

  // Back at the desk: nothing was changed there, so it goes on with the newer one.
  const again = browser(server, 'Chrome on Windows', show('Three'), desk.storage);
  await again.sync.start();
  assert.equal(again.saved, show('Four'));
  assert.equal(again.asked, null);
});

test('when both changed, the person chooses, and nothing is sent before', async () => {
  for (const which of ['mine', 'theirs']) {
    const server = fakeServer();
    const a = browser(server, 'A', show('One'));
    await a.sync.start();
    const b = browser(server, 'B');
    await b.sync.start();
    b.edit('From B');
    await b.tick();
    a.edit('From A');
    await a.tick();
    assert.equal(a.asked.name, 'From B');
    assert.equal(server.copy.name, 'From B');
    a.edit('More from A');
    await a.tick();
    assert.equal(server.copy.name, 'From B');
    await a.choose(which);
    assert.equal(a.asked, null);
    assert.equal(server.copy.name, which === 'mine' ? 'More from A' : 'From B');
    assert.equal(a.saved, show(server.copy.name));
    a.edit('Later');
    await a.tick();
    assert.equal(server.copy.name, 'Later');
  }
});

test('a running show is not replaced without asking', async () => {
  const server = fakeServer();
  await browser(server, 'A', show('One')).sync.start();
  const b = browser(server, 'B');
  await b.sync.start({ mayOpen: false });
  assert.equal(b.opened, 0);
  assert.equal(b.asked.name, 'One');
  b.refuse = true;
  await b.choose('theirs');
  assert.ok(b.status.waiting, 'the question stays when the show did not open');
});

test('two tabs of one browser do not ask each other', async () => {
  const server = fakeServer();
  const storage = new Map();
  const a = browser(server, 'A', show('One'), storage);
  await a.sync.start();
  const b = browser(server, 'A', show('One'), storage);
  await b.sync.start();
  a.edit('Two');
  await a.tick();
  b.edit('Three');
  await b.tick();
  assert.equal(b.asked, null);
  assert.equal(server.copy.name, 'Three');
});

test('it waits out a lost server, a live session, and a copy sent while closing', async () => {
  const server = fakeServer();
  const a = browser(server, 'A', show('One'));
  await a.sync.start();
  server.down = true;
  a.edit('Two');
  await a.tick();
  assert.match(a.status.error, /could not be reached/);
  server.down = false;
  a.busy = true;
  await a.tick();
  assert.equal(server.copy.name, 'One');
  a.busy = false;
  await a.tick();
  assert.equal(server.copy.name, 'Two');
  assert.equal(a.status.error, '');
  // The answer to the last word never arrives, yet the next start knows the text.
  a.saved = show('Last');
  const kept = a.storage.get('show:synced');
  a.sync.goodbye();
  await settle();
  a.storage.set('show:synced', kept);
  const next = browser(server, 'A', show('Last'), a.storage);
  await next.sync.start();
  assert.equal(next.asked, null);
  assert.equal(next.opened, 0);
  next.edit('On');
  await next.tick();
  assert.equal(server.copy.name, 'On');
});

test('it can be turned off, and a server that was set up anew gets the show again', async () => {
  const server = fakeServer();
  const a = browser(server, 'A', show('One'));
  await a.sync.start();
  await a.sync.turn(false);
  a.edit('Private');
  await a.tick();
  assert.equal(server.copy.name, 'One');
  await a.sync.turn(true);
  assert.equal(server.copy.name, 'Private');
  server.copy = { version: 0 };
  a.edit('Again');
  await a.tick();
  assert.equal(server.copy.name, 'Again');
});

test('digests differ for texts that are nearly alike', () => {
  assert.notEqual(textDigest('ab'), textDigest('ba'));
  assert.equal(textDigest('ab'), textDigest('ab'));
});
