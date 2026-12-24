import test from 'node:test';
import assert from 'node:assert/strict';
import { PART, copyFile, createFileSync } from '../machine-edit.js';
import { createLiveShow } from '../live-show.js';
import { applyOps } from '../show-merge.js';

const fail = (status, message = 'no') => Object.assign(new Error(message), { status });
const soon = () => new Promise((r) => setTimeout(r, 1));
const hash = (c) => c.repeat(64);

// A computer's folder of files, as ClipFolder in machine.py keeps it.
function folder() {
  const f = { whole: new Map(), parts: new Map(), puts: 0, trouble: null };
  f.have = async (h) => (f.whole.has(h) ? { done: true, size: f.whole.get(h).length, at: f.whole.get(h).length } : { done: false, at: f.parts.get(h)?.length || 0 });
  f.put = async (h, size, at, data) => {
    f.puts++;
    f.trouble?.(f.puts);
    const got = Buffer.concat([f.parts.get(h) || Buffer.alloc(0), Buffer.from(data.arrayBuffer ? await data.arrayBuffer() : data)]);
    if (got.length < size) return f.parts.set(h, got), { done: false, at: got.length };
    f.parts.delete(h);
    f.whole.set(h, got);
    return { done: true, at: size };
  };
  f.part = async (h, at, n) => f.whole.get(h).subarray(at, at + n);
  f.file = async (h) => new Blob([f.whole.get(h)]);
  return f;
}

test('a file goes on after a lost connection without sending a part twice', async () => {
  const data = Buffer.alloc(PART * 3 + 10, 7);
  const target = folder();
  target.trouble = (n) => {
    if (n === 2 || n === 3) throw fail(502);
  };
  const reads = [];
  const ok = await copyFile({ hash: hash('a'), size: data.length, read: async (at, n) => (reads.push(at), data.subarray(at, at + n)), target, pause: soon });
  assert.equal(ok, true);
  assert.deepEqual(reads, [0, PART, PART, PART, PART * 2, PART * 3]);
  assert.ok(target.whole.get(hash('a')).equals(data));
});

test('a refused file is given up, a connection that ended is not an error', async () => {
  const target = folder();
  target.trouble = () => {
    throw fail(413, 'full');
  };
  const file = { hash: hash('a'), size: 3, read: async () => Buffer.from('abc'), target, pause: soon };
  await assert.rejects(copyFile(file), /full/);
  let alive = true;
  target.trouble = () => {
    alive = false;
    throw fail(502);
  };
  assert.equal(await copyFile({ ...file, alive: () => alive }), false);
});

test('files go out before they are used, and missing ones are brought', async () => {
  const here = folder(),
    there = folder();
  const stored = new Map([[hash('a'), { blob: new Blob(['mine']) }]]);
  const said = [];
  const files = createFileSync({ here, there, record: async (h) => stored.get(h) || null, store: async (blob, h) => stored.set(h, { blob }), alive: () => true, onError: (t) => said.push(t), pause: soon });
  assert.equal(files.waiting([hash('a')]), true);
  for (let i = 0; i < 50 && files.waiting([hash('a')]); i++) await soon();
  assert.equal(there.whole.get(hash('a')).toString(), 'mine');
  // One that this browser does not have either holds nothing up.
  files.waiting([hash('c')]);
  await soon();
  assert.equal(files.waiting([hash('c')]), false);

  setTimeout(() => there.whole.set(hash('b'), Buffer.from('theirs')), 5); // The machine is still putting it out.
  await files.bringAll([hash('a'), hash('b')]);
  assert.equal(await stored.get(hash('b')).blob.text(), 'theirs');
  assert.deepEqual(said, []);
});

// ── The live show in the way a show machine uses it ──
function room(show) {
  const s = { doc: { show, code: {} }, version: 0, log: [], editor: '', people: 1, wake: new Set(), kept: 0 };
  s.bump = () => (s.people++, [...s.wake].forEach((w) => w()));
  s.request = async (path, body) => {
    await soon();
    const about = (client) => ({ people: s.people, members: [], locks: {}, edit: s.editor === client });
    if (path === 'live/join') return structuredClone({ room: 'r', version: s.version, doc: s.doc, said: 0, ...about(body.client) });
    if (path === 'live/change') {
      if (body.client !== s.editor) throw fail(423, 'Ben is editing this show now.');
      s.doc = applyOps(s.doc, body.ops);
      s.log.push({ version: ++s.version, ops: structuredClone(body.ops) });
      s.bump();
      return { version: s.version };
    }
    if (path === 'live/leave') return {};
    const q = new URLSearchParams(path.split('?')[1]);
    if (s.version <= +q.get('version') && s.people <= +q.get('people')) await new Promise((r) => (s.wake.add(r), setTimeout(r, 200)));
    return structuredClone({ version: s.version, said: 0, changes: s.log.filter((c) => c.version > +q.get('version')), ...about(q.get('client')) });
  };
  return s;
}
function laptop(server, show, more = {}) {
  const l = { show, ended: [], notices: [], uploading: false };
  l.live = createLiveShow({
    client: 'laptop',
    request: server.request,
    keepWhenLost: true,
    wait: soon,
    studio: { show: () => structuredClone(l.show), open: async (s) => ((l.show = structuredClone(s)), true), take: async (s) => ((l.show = structuredClone(s)), true), busy: () => false, uploading: () => l.uploading },
    on: { people() {}, status() {}, say() {}, notice: (t) => l.notices.push(t), code() {}, ended: (r) => l.ended.push(r) },
    ...more,
  });
  return l;
}
const until = async (ok) => {
  for (let i = 0; i < 600 && !ok(); i++) await soon();
  assert.ok(ok());
};

test('a whole show goes to the machine as one change, once its files are there', async () => {
  const server = room({ name: 'Old', scene: 'on air', cues: [1], notes: ['x'] });
  server.editor = 'laptop';
  const l = laptop(server, { name: 'New', scene: 'mine', cues: [2, 3], fade: 2 });
  l.uploading = true;
  const started = l.live.start(1, { push: async () => true });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(server.doc.show.name, 'Old');
  l.uploading = false;
  assert.equal(await started, true);
  assert.deepEqual(server.doc.show, { name: 'New', scene: 'on air', cues: [2, 3], fade: 2 });
  assert.equal(server.version, 1);
  assert.equal(l.show.scene, 'mine');
  l.show.fade = 4;
  l.live.changed();
  await until(() => server.doc.show.fade === 4);
  await l.live.leave();
});

test('who loses the editing keeps unsent changes and is no longer connected', async () => {
  const server = room({ name: 'Gala', fade: 1 });
  server.editor = 'laptop';
  const l = laptop(server, {});
  await l.live.start(1);
  l.show.fade = 9; // Not sent yet when somebody takes over.
  server.editor = 'other';
  server.bump();
  await until(() => l.ended.length);
  assert.equal(l.show.fade, 9);
  assert.equal(server.doc.show.fade, 1);
  assert.equal(l.live.active, false);
});

test('without unsent changes one stays on to watch, and own changes are undone', async () => {
  const server = room({ name: 'Gala', fade: 1 });
  server.editor = 'laptop';
  const l = laptop(server, {}, { watching: 'Only watching.' });
  await l.live.start(1);
  server.editor = 'other';
  server.bump();
  await until(() => !l.live.people.edit);
  assert.equal(l.live.active, true);
  l.show.fade = 5;
  l.live.changed();
  await until(() => l.notices.length);
  assert.deepEqual(l.notices, ['Only watching.']);
  await until(() => l.show.fade === 1);
  await l.live.leave();
});
