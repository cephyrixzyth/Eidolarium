import test from 'node:test';
import assert from 'node:assert/strict';
import { DISPLAYS, bandsOf, levelsOf, likeness, meterDefaults, validateMeters, vuOf } from '../meter-lab.js';
import { createOfflineAnalyser } from '../offline-audio.js';

const sine = (n, size, shift = 0) => Uint8Array.from({ length: n }, (_, i) => Math.round(128 + 127 * size * Math.sin((i / 64) * 2 * Math.PI + shift)));

test('settings are kept, and an unknown display is refused', () => {
  const s = validateMeters(meterDefaults());
  assert.deepEqual(validateMeters(s), s);
  assert.throws(() => validateMeters({ ...s, display: 'toaster' }));
  for (const display of Object.keys(DISPLAYS)) assert.equal(validateMeters({ ...s, display }).display, display);
});

test('bands reach over the chosen part and miss no loud note', () => {
  const log = new Uint8Array(64);
  log[40] = 255;
  assert.equal(Math.max(...bandsOf(log, 8)), 1, 'few bands still show it');
  assert.equal(bandsOf(log, 64)[40], 1);
  assert.equal(Math.max(...bandsOf(log, 16, 0, 0.5)), 0);
  assert.ok(bandsOf(log, 16, 0.5, 1).indexOf(1) < 6);
});

test('levels, needles and the likeness of two sides', () => {
  const full = levelsOf(sine(1024, 1));
  assert.ok(Math.abs(full.peak) < 0.1 && Math.abs(full.rms + 3.01) < 0.1);
  assert.equal(levelsOf(new Uint8Array(64).fill(128)).rms, -60);
  assert.ok(Math.abs(vuOf(-14) - 0.71) < 1e-9, '0 VU');
  assert.ok(vuOf(-34) < 0.08);
  assert.equal(vuOf(6), 1.04);
  assert.ok(likeness(sine(1024, 0.5), sine(1024, 0.9)) > 0.99);
  assert.ok(likeness(sine(1024, 0.5), sine(1024, 0.5, Math.PI)) < -0.99);
  assert.ok(Math.abs(likeness(sine(1024, 0.5), sine(1024, 0.5, Math.PI / 2))) < 0.01);
});

test('a song in a video export has its two sides', () => {
  const left = Float32Array.from({ length: 44100 }, (_, i) => 0.5 * Math.sin(i / 20)),
    right = new Float32Array(44100),
    sample = createOfflineAnalyser(left.map((v) => v / 2), 44100, { sides: [left, right] }),
    { stereo } = sample(0.5);
  assert.ok(levelsOf(stereo.left).rms > -10);
  assert.equal(levelsOf(stereo.right).rms, -60);
});
