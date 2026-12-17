import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlashGuard, createFlashMeter, frameCells, frameSwing } from '../performance-model.js';
import { createFlashScans, verdict } from '../flash-scan.js';

const N = 32 * 18;
// A frame of RGBA bytes: `share` of the cells (from the start) get colour `on`, the rest `off`.
function frame(share, on, off = [40, 40, 40]) {
  const px = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) {
    const c = i < N * share ? on : off;
    px.set([...c, 255], i * 4);
  }
  return frameCells(px);
}

test('frame cells measure luminance and saturated red', () => {
  const white = frameCells(Uint8ClampedArray.of(255, 255, 255, 255));
  assert.ok(Math.abs(white.lum[0] - 1) < 1e-6);
  assert.equal(white.red[0], 0);
  const red = frameCells(Uint8ClampedArray.of(255, 0, 0, 255));
  assert.equal(red.red[0], 320);
  const orange = frameCells(Uint8ClampedArray.of(255, 140, 0, 255));
  assert.equal(orange.red[0], 0);
});

test('a flashing quarter of the picture counts even when the average barely moves', () => {
  const dark = frame(0.3, [40, 40, 40]);
  const lit = frame(0.3, [110, 110, 110]);
  const sw = frameSwing(dark, lit, 0.1);
  assert.equal(sw.kind, 'area');
  assert.equal(sw.dir, 1);
  // A small flashing patch (10 %) does not.
  assert.equal(frameSwing(frame(0.1, [40, 40, 40]), frame(0.1, [250, 250, 250]), 0.1)?.kind ?? null, null);
});

test('saturated red flashing counts as a red swing', () => {
  const sw = frameSwing(frame(0.5, [20, 0, 0]), frame(0.5, [90, 0, 0]), 0.1);
  assert.equal(sw.kind, 'red');
});

function run(guard, a, b, hz, max) {
  let soft = 0;
  guard.check(a, 0);
  for (let i = 1; i <= hz; i++) if (guard.check(i % 2 ? b : a, (i * 1000) / hz, { maxFlashes: max, threshold: 0.1 }) < 1) soft++;
  return soft;
}

test('the guard softens area and red flashing past the limit', () => {
  const g = createFlashGuard();
  assert.ok(run(g, frame(0.3, [40, 40, 40]), frame(0.3, [110, 110, 110]), 20, 3) > 0);
  assert.equal(g.lastKind, 'area');
  const r = createFlashGuard();
  assert.ok(run(r, frame(0.5, [20, 0, 0]), frame(0.5, [90, 0, 0]), 20, 3) > 0);
  assert.equal(r.lastKind, 'red');
  // Two flashes a second pass untouched.
  assert.equal(run(createFlashGuard(), frame(0.3, [40, 40, 40]), frame(0.3, [110, 110, 110]), 4, 3), 0);
});

test('the meter counts flashes per second by kind', () => {
  const m = createFlashMeter();
  const a = frame(1, [0, 0, 0]),
    b = frame(1, [255, 255, 255]);
  for (let i = 0; i <= 30; i++) m.add(i % 2 ? b : a, i * 100); // 5 flashes a second
  const r = m.result(3);
  assert.equal(r.risky, true);
  assert.deepEqual(r.kinds, ['general']);
  assert.ok(r.worst >= 4.5, String(r.worst));
  const calm = createFlashMeter();
  for (let i = 0; i <= 30; i++) calm.add(frame(1, [i * 8, i * 8, i * 8]), i * 100);
  assert.equal(calm.result().risky, false);
  assert.equal(calm.result().worst, 0);
});

test('scan results are stored and described', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const scans = createFlashScans(storage);
  let heard = null;
  scans.onChange((id) => (heard = id));
  scans.set('scene:x', { worst: 4.5, kinds: ['red'], risky: true });
  assert.equal(heard, 'scene:x');
  assert.equal(createFlashScans(storage).get('scene:x').risky, true);
  assert.match(verdict(scans.get('scene:x')), /^Flash risk: up to 4.5 flashes a second from red flashes/);
  assert.match(verdict({ worst: 0, kinds: [], risky: false }), /passed: no flashes/);
  assert.equal(verdict(null), 'Not checked for flashes yet.');
});
