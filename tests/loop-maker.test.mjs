import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOPS, LOOP_FPS, loopFrames } from '../loop-maker.js';

test('a loop lasts exactly its bars in whole frames', () => {
  for (const seconds of [2, 60 / 128 * 4, 60 / 174 * 16]) {
    const { count, duration } = loopFrames(seconds);
    assert.ok(Number.isInteger(count));
    assert.ok(Math.abs(count * duration - seconds * 1e6) < 1e-3);
    assert.ok(Math.abs(1e6 / duration - LOOP_FPS) < 1);
  }
  for (const seconds of [0, NaN, 61]) assert.throws(() => loopFrames(seconds), /60 seconds/);
});
test('every loop has its own id and name', () => {
  assert.equal(new Set(LOOPS.map((l) => l.id)).size, LOOPS.length);
  assert.equal(new Set(LOOPS.map((l) => l.name)).size, LOOPS.length);
});
