import test from 'node:test';
import assert from 'node:assert/strict';
import { createDrumDetector, createAudioDelay, DRUM_NAMES } from '../drum-triggers.js';
import { binAt } from '../audio-analysis.js';
import { sourceValue, MOD_SOURCES } from '../modulation.js';
import { SHAPES } from '../performance-model.js';

const FFT = 2048,
  SR = 48000;
function frame(hzList, level = 220) {
  const bins = new Uint8Array(FFT / 2);
  for (let i = 1; i < bins.length; i++) bins[i] = 6;
  for (const [lo, hi] of hzList) for (let i = binAt(lo, FFT, SR); i <= binAt(hi, FFT, SR); i++) bins[i] = level;
  return bins;
}

// Runs two seconds of quiet then one burst; returns the drums that fired on the burst.
function fire(burst) {
  const detect = createDrumDetector();
  const quiet = frame([]);
  let t = 0;
  for (; t < 2; t += 1 / 60) detect(quiet, FFT, SR, t);
  return detect(burst, FFT, SR, t).fired;
}

test('a low thump fires the kick only', () => {
  assert.deepEqual(fire(frame([[45, 110]])), ['kick']);
});
test('body plus crack fires the snare; crack or body alone does not', () => {
  assert.ok(fire(frame([[190, 270], [1600, 4800]])).includes('snare'));
  assert.ok(!fire(frame([[1600, 4800]])).includes('snare'));
  assert.ok(!fire(frame([[190, 270]])).includes('snare'));
});
test('a top-octave tick fires the hat only', () => {
  assert.deepEqual(fire(frame([[7500, 13000]])), ['hat']);
});
test('drum values decay after a hit and are sources for modulation and LFOs', () => {
  const detect = createDrumDetector();
  const quiet = frame([]);
  let t = 0;
  for (; t < 2; t += 1 / 60) detect(quiet, FFT, SR, t);
  const hit = detect(frame([[45, 110]]), FFT, SR, t).kick;
  const later = detect(quiet, FFT, SR, t + 0.05).kick;
  assert.equal(hit, 1);
  assert.ok(later < 1 && later > 0);
  for (const d of DRUM_NAMES) {
    assert.ok(MOD_SOURCES.some(([id]) => id === 'audio:' + d), d);
    assert.ok(SHAPES.some(([id]) => id === 'audio-' + d), d);
  }
  assert.equal(sourceValue('audio:kick', { audio: { kick: 0.5 } }), 0.5);
});

test('the audio delay returns the frame from the given time ago', () => {
  const delay = createAudioDelay();
  const out = [];
  for (let ms = 0; ms <= 300; ms += 50) out.push(delay({ level: ms / 1000, bass: 0 }, ms, 100).level);
  assert.deepEqual(out, [0, 0, 0, 0.05, 0.1, 0.15, 0.2]);
  // Readers in the same frame share one push and see the same values.
  const s = { level: 0.9 };
  assert.equal(delay(s, 300, 100, 'same').level, 0.2);
  assert.equal(delay({ level: 0.9 }, 300, 100, 'same').level, 0.2);
  // Zero delay passes straight through.
  assert.equal(delay({ level: 0.7 }, 400, 0).level, 0.7);
});
