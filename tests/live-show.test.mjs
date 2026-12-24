import test from 'node:test';
import assert from 'node:assert/strict';
import { createLiveShow, toOwn, toShared } from '../live-show.js';
import { applyOps, same } from '../show-merge.js';
import { codeShare, moveCaret, takeText } from '../code-share.js';

const cue = (scene, more = {}) => ({ scene, seconds: 10, ...more });
const start = () => ({ name: 'Night', scene: 'a', controls: { hue: 0 }, cues: [cue('a'), cue('b')], fade: 1 });
const fail = (status, message = 'no') => Object.assign(new Error(message), { status });
const later = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(ok, what = 'it') {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await later(5);
  }
  assert.fail('waited too long for ' + what);
}

// A room as shared_shows.py keeps it, in a few lines.
function fakeServer(show = start()) {
  const s = { id: 'r1', doc: { show, code: {} }, version: 0, log: [], people: 1, members: new Map(), locks: {}, says: [], down: false, wake: new Set() };
  const bump = () => [...s.wake].forEach((w) => w());
  s.restart = () => {
    s.id = 'r2';
    s.version = 0;
    s.log = [];
    s.doc = { show: s.doc.show, code: {} };
    s.members.clear();
    bump();
  };
  s.poke = bump;
  s.request = (name, edit = true) => async (path, body) => {
    await later(1);
    if (s.down) throw new Error('The server could not be reached.');
    const people = () => ({ people: s.people, edit, own: name === 'ana', members: [...s.members].map(([client, n]) => ({ client, name: n })), locks: { ...s.locks } });
    if (path === 'live/join') {
      s.members.set(body.client, name);
      s.people++;
      bump();
      return structuredClone({ room: s.id, version: s.version, doc: s.doc, said: s.says.length, name: 'Night', owner: 'ana', ...people() });
    }
    const q = body || Object.fromEntries(new URLSearchParams(path.split('?')[1]));
    if (!s.members.has(q.client) || (q.room && q.room !== s.id)) throw fail(410);
    if (path.startsWith('live/wait')) {
      if (s.version <= q.version && s.people <= q.people) await Promise.race([later(50), new Promise((r) => s.wake.add(r))]);
      if (s.down) throw new Error('gone');
      if (!s.members.has(q.client)) throw fail(410);
      return structuredClone({ version: s.version, said: s.says.length, ...people(), changes: s.log.filter((c) => c.version > q.version) });
    }
    if (path === 'live/change') {
      if (!edit) throw fail(403, 'Look only.');
      if (body.version !== s.version) throw fail(409);
      if (s.locks.cues && s.locks.cues !== body.client && body.ops.some((o) => o.p[1] === 'cues')) throw fail(423, 'Held.');
      s.doc = applyOps(s.doc, structuredClone(body.ops));
      s.log.push({ version: ++s.version, from: body.client, ops: structuredClone(body.ops) });
      bump();
      if (s.loseAnswer) {
        s.loseAnswer = false;
        throw new Error('The connection was lost.');
      }
      return { version: s.version };
    }
    if (path === 'live/leave') s.members.delete(body.client);
    return {};
  };
  return s;
}
function person(server, name, { edit = true, refuse = false } = {}) {
  const p = { show: { name: 'other show', scene: 'mine', controls: { hue: 1 }, cues: [] }, notices: [], ended: null, status: '', cueAt: 0 };
  p.live = createLiveShow({
    request: server.request(name, edit),
    studio: {
      show: () => p.show,
      open: async (show) => {
        await later(p.slow || 0);
        p.show = structuredClone(show);
        return true;
      },
      async take(show, cueNow) {
        await p.while?.();
        if (refuse) throw new Error('too new');
        p.cueAt = cueNow(p.cueAt);
        p.show = structuredClone(show);
      },
      busy: () => false,
    },
    on: { people: (v) => (p.people = v), status: (v) => (p.status = v), say() {}, ended: (v) => (p.ended = v), notice: (v) => p.notices.push(v), code: () => (p.coded = (p.coded || 0) + 1) },
    wait: (ms) => later(Math.min(ms, 10)),
  });
  p.edit = (run) => {
    p.show = structuredClone(p.show);
    run(p.show);
    p.live.changed();
  };
  return p;
}

test('what is on screen here is not shared', () => {
  const base = start();
  const shared = toShared({ ...base, scene: 'z', controls: { hue: 9 }, network: { a: 1 }, resolution: 'uhd', fade: 3, extra: undefined }, base);
  assert.deepEqual(shared, { ...base, fade: 3 });
  assert.equal(toOwn(shared, { scene: 'z', controls: { hue: 9 } }).scene, 'z');
});

test('two people work on one show', async () => {
  const server = fakeServer();
  const ana = person(server, 'ana'),
    ben = person(server, 'ben');
  await ana.live.start(1);
  await ben.live.start(1);
  assert.deepEqual(ben.show.cues, start().cues);
  ben.show = { ...ben.show, scene: 'bens-own' };
  ana.edit((s) => s.cues.unshift(cue('new')));
  ben.edit((s) => (s.cues[1].seconds = 33));
  await until(() => ben.show.cues.length === 3 && ana.show.cues[2]?.seconds === 33, 'both changes');
  assert.deepEqual(ana.show.cues, ben.show.cues);
  assert.equal(ben.show.scene, 'bens-own');
  assert.equal(ben.cueAt, 1); // the running cue moved down one place
  assert.equal(server.doc.show.scene, 'a');
  await ana.live.leave();
  await ben.live.leave();
  assert.equal(ana.live.active, false);
});

test('work goes on while the server is away, and after it started again', async () => {
  const server = fakeServer();
  const ana = person(server, 'ana'),
    ben = person(server, 'ben');
  await ana.live.start(1);
  await ben.live.start(1);
  server.down = true;
  server.poke();
  ana.edit((s) => (s.fade = 5));
  ben.edit((s) => s.cues.push(cue('late')));
  await until(() => ana.status.includes('No answer'), 'the warning');
  server.down = false;
  server.restart();
  await until(() => server.doc.show.fade === 5 && server.doc.show.cues.length === 3, 'both to arrive');
  await until(() => same(ana.show.cues, ben.show.cues) && ben.show.fade === 5, 'both to agree');
  assert.equal(ana.status, '');
  await ana.live.leave();
  await ben.live.leave();
});

test('watching and held parts: the change is undone and explained', async () => {
  const server = fakeServer();
  const ana = person(server, 'ana'),
    eve = person(server, 'eve', { edit: false });
  await ana.live.start(1);
  await eve.live.start(1);
  assert.equal(eve.notices.length, 0);
  eve.edit((s) => (s.fade = 9));
  await until(() => eve.notices.length, 'the notice');
  assert.equal(eve.show.fade, 1);
  server.locks = { cues: 'someone' };
  ana.edit((s) => (s.cues[0].seconds = 1));
  await until(() => ana.notices.length, 'the notice');
  assert.match(ana.notices[0], /Held.*undone/);
  assert.equal(ana.show.cues[0].seconds, 10);
  await ana.live.leave();
  await eve.live.leave();
});

test('a studio that cannot take a change in leaves instead of losing it', async () => {
  const server = fakeServer();
  const ana = person(server, 'ana'),
    old = person(server, 'old', { refuse: true });
  await ana.live.start(1);
  await old.live.start(1);
  ana.edit((s) => (s.fade = 2));
  await until(() => old.ended !== null, 'the end');
  assert.match(old.ended, /too new/);
  await ana.live.leave();
});

test('code written together', async () => {
  const server = fakeServer();
  const ana = person(server, 'ana'),
    ben = person(server, 'ben');
  await ana.live.start(1);
  await ben.live.start(1);
  ana.live.writeText('ana', 'one\ntwo\nthree\nfour\nfive');
  await until(() => ben.live.texts().ana, 'the text');
  ana.live.writeText('ana', 'ONE\ntwo\nthree\nfour\nfive');
  ben.live.writeText('ana', 'one\ntwo\nthree\nfour\nFIVE');
  await until(() => server.doc.code.ana === 'ONE\ntwo\nthree\nfour\nFIVE', 'both words');
  assert.equal(server.doc.show.code, undefined);
  await ana.live.leave();
  await ben.live.leave();
});

test('the caret stays with its word', () => {
  assert.equal(moveCaret('hello world', 'hello big world', 8), 12);
  assert.equal(moveCaret('hello world', 'hello big world', 2), 2);
  const area = { value: 'abc def', selectionStart: 7, selectionEnd: 7, scrollTop: 3, setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; } };
  assert.equal(takeText(area, 'abc', 'xabc'), 'xabc def');
  assert.equal(area.selectionStart, 8);
  codeShare.attach({ texts: () => ({ ana: '' }), edit: true });
  assert.equal(codeShare.freeName('ana'), 'ana 2');
  codeShare.attach(null);
  assert.equal(codeShare.active, false);
});

test('a change whose answer was lost is not taken in twice', async () => {
  const server = fakeServer(),
    ana = person(server, 'ana');
  await ana.live.start(1);
  ana.live.writeText('t', 'abc');
  await until(() => server.doc.code.t === 'abc');
  server.loseAnswer = true;
  ana.live.writeText('t', 'abXc');
  ana.edit((s) => s.cues.push(cue('new')));
  await until(() => server.doc.show.cues.length === 3, 'the change');
  await later(100);
  ana.edit((s) => (s.fade = 7));
  await until(() => server.doc.show.fade === 7, 'the next change');
  assert.equal(server.doc.show.cues.length, 3);
  assert.equal(server.doc.code.t, 'abXc');
  assert.equal(ana.ended, null);
  await ana.live.leave();
});

test('a look that was refused leaves the screen, not the session', () => {
  const shared = { ...start(), assets: [{ id: 'user-1' }] };
  assert.equal(toOwn(shared, { scene: 'user-1', controls: {} }).scene, 'user-1');
  assert.equal(toOwn(shared, { scene: 'user-2', controls: {} }).scene, 'a');
});

test('moving something while the show opens does not end the session', async () => {
  const server = fakeServer(),
    ana = person(server, 'ana');
  ana.slow = 400;
  const joined = ana.live.start(1);
  await later(30);
  assert.equal(ana.live.joining, true);
  ana.live.changed();
  assert.equal(await joined, true);
  assert.equal(ana.live.joining, false);
  ana.edit((s) => (s.fade = 5));
  await until(() => server.doc.show.fade === 5);
  assert.equal(ana.ended, null);
  await ana.live.leave();
});

test('typing while the changes of the others are read is kept, and texts survive a restart of the server', async () => {
  const server = fakeServer(),
    ana = person(server, 'ana'),
    ben = person(server, 'ben');
  await ana.live.start(1);
  ana.live.writeText('t', 'hello');
  await until(() => server.doc.code.t === 'hello');
  await ben.live.start(1);
  ana.while = async () => {
    ana.while = null;
    ana.live.writeText('t', 'hello world');
    await later(20);
  };
  ben.edit((s) => (s.fade = 8));
  await until(() => server.doc.code.t === 'hello world', 'the typed words');
  assert.equal(ana.live.texts().t, 'hello world');
  await until(() => ben.live.texts().t === 'hello world');
  server.restart();
  await until(() => server.doc.code.t === 'hello world', 'the text in the new room');
  await later(100);
  assert.equal(server.doc.code.t, 'hello world');
  assert.equal(ben.live.texts().t, 'hello world');
  await ana.live.leave();
  await ben.live.leave();
});
