import test from 'node:test';
import assert from 'node:assert/strict';
import { PICTURE_MODES, PICTURE_SOUND, SWEEPS, levels, noteHz, pitches, pointAt, renderPicture, validatePictureSound, waveOf } from '../picture-sound.js';
import { fragmentFor, isShaderSound, samplesOf } from '../shader-sound.js';

const SIZE = 32;
const picture = (paint) => {
  const g = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) g.set([...paint(x / SIZE, y / SIZE), 255], 4 * (y * SIZE + x));
  return g;
};
const opts = (more) => validatePictureSound({ ...PICTURE_SOUND, scale: 'free', voices: 24, ...more });
// How much of frequency f there is in the samples.
const tone = (plane, f, rate) => {
  let [a, b] = [0, 0];
  for (let i = 0; i < plane.length; i++) (a += plane[i] * Math.cos((2 * Math.PI * f * i) / rate)), (b += plane[i] * Math.sin((2 * Math.PI * f * i) / rate));
  return Math.hypot(a, b) / plane.length;
};
const loud = (plane) => Math.sqrt(plane.reduce((s, v) => s + v * v, 0) / plane.length);

test('a bright line rising through the picture is a rising tone', () => {
  const o = opts({ low: 48, high: 84 });
  const up = picture((x, y) => (Math.abs(1 - y - x) < 0.05 ? [255, 255, 255] : [0, 0, 0]));
  const [l] = renderPicture(up, SIZE, o, 2, 8000),
    ps = pitches(o).map(noteHz);
  const begin = l.subarray(1000, 3500),
    end = l.subarray(12500, 15000);
  const highest = (part) => ps.reduce((best, f) => (tone(part, f, 8000) > tone(part, best, 8000) ? f : best), ps[0]);
  assert.ok(highest(begin) < highest(end) / 1.8, highest(begin) + ' ' + highest(end));
  assert.ok(l.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
});
test('black is silent, red sounds left and blue right', () => {
  assert.equal(loud(renderPicture(picture(() => [0, 0, 0]), SIZE, opts(), 0.5, 8000)[0]), 0);
  const [l, r] = renderPicture(picture((x, y) => (y < 0.2 ? [255, 0, 0] : [0, 0, 0])), SIZE, opts(), 0.5, 8000);
  assert.ok(loud(l) > 0.02 && loud(r) < loud(l) / 20);
  const other = renderPicture(picture((x, y) => (y < 0.2 ? [0, 0, 255] : [0, 0, 0])), SIZE, opts(), 0.5, 8000);
  assert.ok(loud(other[1]) > 0.02 && loud(other[0]) < loud(other[1]) / 20);
  assert.ok(loud(renderPicture(picture(() => [0, 0, 0]), SIZE, opts({ invert: true }), 0.5, 8000)[0]) > 0.02, 'dark parts sound when turned round');
});
test('every way of reading stays within bounds and makes sound', () => {
  const some = picture((x, y) => ((x * 8 + y * 5) % 1 > 0.6 ? [200, 120, 80] : [0, 0, 0]));
  for (const [mode] of PICTURE_MODES)
    for (const [sweep] of SWEEPS) {
      const [l, r] = renderPicture(some, SIZE, opts({ mode, sweep }), 0.6, 8000);
      assert.ok(loud(l) > 0.005 && [...l, ...r].every((v) => Math.abs(v) <= 1), mode + ' ' + sweep + ' ' + loud(l));
      for (const p of [0, 0.5, 1]) for (const v of [0, 1]) assert.ok(pointAt(sweep, p, v).every((n) => n >= -1e-9 && n <= 1 + 1e-9));
    }
});
test('a plucked note dies away, a held one stays', () => {
  const block = picture((x, y) => (x > 0.1 && y < 0.3 ? [255, 255, 255] : [0, 0, 0]));
  const late = (mode) => loud(renderPicture(block, SIZE, opts({ mode }), 3, 8000)[0].subarray(18000, 23000));
  assert.ok(late('plucked') < late('sweep') / 5);
});
test('scales keep to their notes, and the settings are checked', () => {
  const o = validatePictureSound({ scale: 'major5', root: 2, low: 40, high: 90, voices: 96 });
  assert.ok(pitches(o).every((n) => [2, 4, 6, 9, 11].includes(n % 12)));
  assert.equal(pitches({ ...o, voices: 5 }).length, 5);
  const bad = validatePictureSound({ low: 200, high: 1, voices: 1e9, scale: 'constructor', mode: 'x', hash: 'no', from: 'file' });
  assert.deepEqual([bad.high > bad.low, bad.voices, bad.scale, bad.mode, bad.from], [true, 96, 'minor5', 'sweep', 'live']);
});
test('a line of the picture as a wave has no step and no offset', () => {
  const w = waveOf(picture((x, y) => [y * 255, y * 255, y * 255]), SIZE, opts({ mode: 'wave' }), 0.5);
  assert.ok(Math.abs(w[0] - w.at(-1)) < 0.05);
  const l = levels(picture(() => [255, 255, 255]), SIZE, opts(), 0, 4);
  assert.deepEqual([...l.left], [1, 1, 1, 1]);
});
test('sound from a shader: both ways of writing it, and the samples back from pixels', () => {
  assert.match(fragmentFor('vec2 mainSound(float time){return vec2(0);}'), /mainSound\(time\)/);
  assert.match(fragmentFor('vec2 mainSound( in int samp, float time ){return vec2(0);}'), /mainSound\(samp, time\)/);
  assert.equal(isShaderSound('void mainImage()'), false);
  const [l, r] = samplesOf(Uint8Array.from([255, 255, 0, 0]), 1);
  assert.deepEqual([l[0], r[0]], [1, -1]);
});
