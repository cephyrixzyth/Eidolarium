import test from 'node:test';
import assert from 'node:assert/strict';
import { createClipboard, pickCueTiming, applyCueTiming, pickWarp, validWarp } from '../clipboard.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
};

test('one slot per kind, shared through storage, fresh copies', () => {
  const storage = memory();
  const a = createClipboard(storage),
    b = createClipboard(storage);
  assert.equal(a.has('warp'), false);
  a.copy('warp', { corners: [[0, 0]] });
  a.copy('cue-timing', { fade: 2 });
  assert.deepEqual(b.get('warp'), { corners: [[0, 0]] });
  const one = b.get('cue-timing');
  one.fade = 9;
  assert.equal(b.get('cue-timing').fade, 2);
  assert.throws(() => a.copy('big', 'x'.repeat(300000)), /too large/);
});

test('cue timing copies how a cue plays, not what it shows', () => {
  const from = { scene: 's1', controls: { a: 1 }, seconds: 30, fade: 2, curve: 'ease', notes: 'hi', sends: [1], preWait: 1 };
  const t = pickCueTiming(from);
  assert.deepEqual(t, { fade: 2, curve: 'ease', preWait: 1, seconds: 30 });
  const to = { scene: 's2', seconds: 10, transition: 'blend-add', notes: 'keep' };
  applyCueTiming(to, t);
  assert.deepEqual(to, { scene: 's2', seconds: 30, fade: 2, curve: 'ease', preWait: 1, notes: 'keep' });
});

test('warps carry corners and the mesh, and are checked', () => {
  const out = { corners: [[0, 0], [1, 0], [1, 1], [0, 1]], mesh: [[0, 0], [1, 0], [0, 1], [1, 1]], meshSize: [2, 2] };
  const w = pickWarp(out);
  assert.ok(validWarp(w));
  w.corners[0][0] = 0.5;
  assert.equal(out.corners[0][0], 0);
  assert.ok(validWarp(pickWarp({ corners: out.corners, mesh: null })));
  assert.equal(validWarp({ corners: [[0, 0]] }), false);
  assert.equal(validWarp({ corners: out.corners, mesh: [[0, 'x']] }), false);
});
