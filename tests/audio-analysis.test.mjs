import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bandRanges,
  crossovers,
  createOnsetDetector,
  envelope,
  EXTRA_BANDS,
  bandLevel,
  logSpectrum,
  pushHistory,
  LOG_BANDS,
  HISTORY_ROWS,
} from '../audio-analysis.js';

test('crossovers stay ascending and inside the nyquist range', () => {
  assert.deepEqual(crossovers(250, 2500, 12000, 24000), [250, 2500, 12000]);
  const [a, b, c] = crossovers(900, 600, 500, 24000);
  assert.ok(a < b && b < c);
  assert.ok(c <= 24000);
});

test('default bands match the original analysis', () => {
  const r = bandRanges([250, 2500, 12000], 1024, 48000);
  assert.deepEqual(r.bass, [1, 5]);
  assert.deepEqual(r.mid, [5, 53]);
  assert.deepEqual(r.treble, [53, 256]);
});

test('envelope rises with attack and falls with release', () => {
  assert.equal(envelope(0, 1, 0, 0.9), 1);
  assert.ok(Math.abs(envelope(1, 0, 0, 0.9) - 0.9) < 1e-9);
});

test('onset detector fires on a jump and decays afterwards', () => {
  const d = createOnsetDetector();
  let t = 0;
  for (let i = 0; i < 120; i++) d(0.1, (t += 1 / 60));
  const hit = d(0.5, (t += 1 / 60));
  assert.equal(hit.fired, true);
  assert.equal(hit.hit, 1);
  const after = d(0.1, (t += 1 / 60));
  assert.equal(after.fired, false);
  assert.ok(after.hit < 1);
  // Refractory period: a second jump right away does not fire.
  assert.equal(d(0.6, (t += 1 / 60)).fired, false);
});

test('fixed bands read only their own frequencies', () => {
  const bins = new Uint8Array(512); // fftSize 1024 at 44.1 kHz: 43 Hz per bin
  bins[1] = 255; // 43 Hz
  assert.equal(bandLevel(bins, ...EXTRA_BANDS.sub, 1024, 44100), 1);
  assert.equal(bandLevel(bins, ...EXTRA_BANDS.air, 1024, 44100), 0);
  bins.fill(0);
  bins[70] = 255; // 3 kHz
  assert.ok(bandLevel(bins, ...EXTRA_BANDS.highMid, 1024, 44100) > 0);
  assert.equal(bandLevel(bins, ...EXTRA_BANDS.lowMid, 1024, 44100), 0);
});

test('the log spectrum spreads bands evenly in pitch and has no gaps', () => {
  const bins = new Uint8Array(4096).fill(100); // fftSize 8192: fine bins
  const out = logSpectrum(bins, 8192, 48000);
  assert.equal(out.length, LOG_BANDS);
  assert.ok(out.every((v) => v === 100), 'every band reads a bin, even the narrow low ones');

  const coarse = new Uint8Array(512);
  coarse[7] = 200; // about 300 Hz
  coarse[100] = 90; // about 4.3 kHz
  const one = logSpectrum(coarse, 1024, 44100);
  assert.equal(one.filter((v) => v === 200).length, 1, 'a bin above the narrow low bands lands in one band');
  assert.ok(one.indexOf(200) < one.indexOf(90));
  // 300 Hz sits a third of the way up a 30 Hz to 16 kHz pitch scale.
  const expected = (Math.log(300 / 30) / Math.log(16000 / 30)) * LOG_BANDS;
  assert.ok(Math.abs(one.indexOf(200) - expected) <= 1.5);
});

test('history keeps the newest frame first and drops the oldest', () => {
  const history = new Uint8Array(LOG_BANDS * HISTORY_ROWS);
  for (let frame = 1; frame <= HISTORY_ROWS + 2; frame++) pushHistory(history, new Uint8Array(LOG_BANDS).fill(frame));
  assert.equal(history[0], HISTORY_ROWS + 2);
  assert.equal(history[LOG_BANDS], HISTORY_ROWS + 1);
  assert.equal(history[history.length - 1], 3);
});
