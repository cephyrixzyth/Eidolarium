import assert from 'node:assert/strict';
import test from 'node:test';
import { createSongWatch } from '../audio-triggers.js';
import { burnPose } from '../milk-burn.js';
import { MOVES, createHits, drawMoving, thrownBy } from '../overlay-moves.js';
import { validateOverlays } from '../overlays.js';
import { parseSendText, sendText } from '../show-control.js';

/** A context that only counts, and keeps track of save and restore. */
function fakeContext(canvas = {}) {
  let depth = 0;
  const calls = [];
  const ctx = { canvas, globalAlpha: 1, calls, get depth() { return depth; }, save: () => depth++, restore: () => depth-- };
  for (const name of ['translate', 'rotate', 'scale', 'beginPath', 'rect', 'arc', 'clip', 'drawImage'])
    ctx[name] = (...args) => {
      for (const a of args) if (typeof a === 'number') assert.ok(Number.isFinite(a), name + ' got ' + a);
      calls.push(name);
    };
  return ctx;
}

test('every move draws something on the way in, and the plain picture at the end', () => {
  const box = { x: 40, y: 20, w: 100, h: 60 };
  for (const [move] of MOVES)
    for (const k of [0.05, 0.5, 0.95, 1]) {
      const ctx = fakeContext(),
        sheet = fakeContext({ id: 1 });
      let painted = 0;
      drawMoving(ctx, move, k, { w: 320, h: 180, box, layer: () => sheet, paint: () => painted++ });
      assert.equal(painted, 1, move + ' at ' + k);
      assert.equal(ctx.depth, 0);
      if (k === 1) assert.deepEqual(ctx.calls, [], move);
    }
  let painted = 0;
  drawMoving(fakeContext(), 'slam', 0, { paint: () => painted++ });
  assert.equal(painted, 0);
});

test('a hit lasts a moment and a second one starts anew', () => {
  const hits = createHits();
  assert.equal(hits.on('o1', 0), 0);
  hits.throw('o1', 0, 2);
  assert.equal(hits.on('o1', 1999), 1);
  hits.throw('o1', 1999, 2);
  assert.equal(hits.on('o1', 2500), 2);
  assert.equal(hits.on('o1', 4000), 0);
  assert.equal(hits.any, false);
});

test('the key throws the chosen overlays, or else the first logo', () => {
  const png = 'data:image/png;base64,AA==';
  const list = validateOverlays([{ id: 'oaaaaaa', kind: 'text' }, { id: 'obbbbbb', kind: 'image', images: [png], enter: 'slam', leave: 'x', stays: 1, burns: true }]);
  assert.equal(list[1].enter, 'slam');
  assert.equal(list[1].leave, undefined);
  assert.equal(list[1].burns, true);
  assert.deepEqual(thrownBy(list).map((o) => o.id), ['obbbbbb']);
  list[0].thrown = true;
  assert.deepEqual(thrownBy(list).map((o) => o.id), ['oaaaaaa']);
  assert.deepEqual(thrownBy([]), []);
  const send = parseSendText('overlay Big logo hit');
  assert.deepEqual(send, { kind: 'overlay', name: 'Big logo', on: true, hit: true });
  assert.equal(sendText(send), 'overlay Big logo hit');
});

test('a burnt logo lies where its overlay lies', () => {
  const pose = burnPose({ x: 0.75, y: 0.5, size: 0.25 }, { width: 200, height: 100 }, { width: 1920, height: 1080 });
  assert.deepEqual([pose.SpriteX, pose.SpriteY, pose.SpriteSX], [0.5, 0, 0.25 - 1]);
});

test('a new song is heard after a pause, and not in a short break or a quiet part', () => {
  const run = (parts) => {
    const hear = createSongWatch();
    let t = 0;
    const heard = [];
    for (const [seconds, level] of parts)
      for (let end = t + seconds; t < end; t += 0.05) if (hear(level, t) && !(heard.at(-1) > t - 1)) heard.push(Math.round(t));
    return heard;
  };
  assert.deepEqual(run([[30, 0.5], [1.5, 0.002], [30, 0.4]]), [32]);
  assert.deepEqual(run([[30, 0.5], [0.4, 0], [30, 0.4]]), [], 'a break in the beat');
  assert.deepEqual(run([[30, 0.5], [5, 0.1], [30, 0.4]]), [], 'a quiet part');
  assert.deepEqual(run([[30, 0.5], [2, 0.03], [30, 0.4]]), [32], 'over the hum of a room');
  assert.deepEqual(run([[3, 0.5], [2, 0], [3, 0.5]]), [], 'talking between songs is not a song');
});
