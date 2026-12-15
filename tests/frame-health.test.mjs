import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFrameHealth } from '../frame-health.js';

test('frame health measures rate, stalls and keeps only the recent window', () => {
  const health = createFrameHealth({ windowMs: 1000, now: () => 0 });
  assert.deepEqual(health.summary(0), { frames: 0, fps: 0, worstMs: 0, stalls: 0, sinceLastMs: Infinity });
  let t = 0;
  for (let i = 0; i < 30; i++) health.record((t += 20));
  health.record((t += 250));
  for (let i = 0; i < 10; i++) health.record((t += 20));
  const s = health.summary(t + 5);
  assert.equal(s.stalls, 1);
  assert.equal(s.worstMs, 250);
  assert.equal(s.sinceLastMs, 5);
  assert.ok(s.fps > 20 && s.fps < 50, String(s.fps));
  for (let i = 0; i < 100; i++) health.record((t += 16));
  const later = health.summary(t);
  assert.equal(later.stalls, 0);
  assert.ok(later.frames <= 64);
});
