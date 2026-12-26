import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharpness } from '../shader-sharpness.js';

function run(size, cost, frames = 400, layers = new Map()) {
  const s = createSharpness(...size, layers);
  for (let i = 0; i < frames; i++) {
    const [w, h] = s.size();
    s.sample((cost * w * h) / (1280 * 720), i * 16);
  }
  return s.size();
}
test('a light shader grows to the size of its output, at most 4K', () => {
  assert.deepEqual(run([1920, 1080], 0.2), [1920, 1080]);
  assert.deepEqual(run([3840, 2160], 0.2), [3840, 2160]);
  assert.deepEqual(run([7680, 4320], 0.1), [3840, 2160]);
});
test('a heavy shader stays at 1280 x 720', () => {
  assert.deepEqual(run([1920, 1080], 6), [1280, 720]);
  assert.deepEqual(run([3840, 2160], 30), [1280, 720]);
});
test('a small canvas is drawn at its own size', () => {
  const s = createSharpness(480, 270, new Map());
  assert.deepEqual(s.size(), [480, 270]);
  assert.equal(s.grows, false);
});
test('layers share the time, and one that became too slow steps back and stays there', () => {
  const layers = new Map(),
    busy = createSharpness(1920, 1080, layers),
    s = createSharpness(1920, 1080, layers);
  for (let i = 0; i < 40; i++) busy.sample(4.8, i);
  for (let i = 0; i < 100; i++) s.sample(0.5, i);
  assert.deepEqual(s.size(), [1280, 720]);
  busy.dispose();
  for (let i = 0; i < 100; i++) s.sample(0.5, 100 + i);
  assert.deepEqual(s.size(), [1920, 1080]);
  for (let i = 0; i < 100; i++) s.sample(12, 200 + i);
  const smaller = s.size();
  assert.ok(smaller[0] < 1920);
  for (let i = 0; i < 100; i++) s.sample(0.5, 400 + i);
  assert.deepEqual(s.size(), smaller);
});
