import test from 'node:test';
import assert from 'node:assert/strict';
import { loopPlan } from '../loop-prep.js';

test('the loop is one crossfade shorter and its end flows into its start', () => {
  const { frames, length, fade } = loopPlan(10, 1, 10);
  assert.equal(fade, 1);
  assert.equal(frames.length, 90);
  assert.equal(length, 9);
  assert.deepEqual(frames[0], { a: 1, b: null, mix: 0 });
  // The crossfade covers the last second of the output, from 8 s.
  assert.equal(frames[79].b, null);
  assert.deepEqual(frames[80], { a: 9, b: 0, mix: 0 });
  const last = frames.at(-1);
  assert.ok(Math.abs(last.a - 9.9) < 1e-9 && Math.abs(last.b - 0.9) < 1e-9 && Math.abs(last.mix - 0.9) < 1e-9);
  // Mixing toward the source at `b` means the frame after the last one is the source at 1 s: frame 0.
  assert.ok(Math.abs(last.b + 0.1 - frames[0].a) < 1e-9);
});

test('the crossfade is at most a third of the clip, and very short clips are refused', () => {
  assert.equal(loopPlan(3, 5, 10).fade, 1);
  assert.throws(() => loopPlan(0.5, 0.2), /too short/);
});
