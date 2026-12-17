import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTestSignal, testSection } from '../test-signal.js';
import { createDrumDetector } from '../drum-triggers.js';
import { bandLevel } from '../audio-analysis.js';

test('the test signal walks through its sections and drives the drum detector', () => {
  const bins = new Uint8Array(512),
    wave = new Uint8Array(1024);
  const detect = createDrumDetector();
  const hits = { kick: [], snare: [], hat: [] };
  for (let t = 0; t < 24; t += 1 / 60) {
    renderTestSignal(t, bins, wave, 44100);
    const d = detect(bins, 1024, 44100, t, 1.5);
    for (const name of d.fired) hits[name].push(t);
  }
  const within = (list, a, b) => list.filter((t) => t >= a && t < b).length;
  assert.ok(within(hits.kick, 0, 4) >= 6, 'kicks in the first section');
  assert.equal(within(hits.snare, 0, 4), 0, 'no snare before 4 s');
  assert.ok(within(hits.snare, 4, 8) >= 3, 'snares from 4 s');
  assert.equal(within(hits.hat, 0, 8), 0, 'no hats before 8 s');
  assert.ok(within(hits.hat, 8, 12) >= 8, 'hats from 8 s');
  assert.equal(within(hits.kick, 20.5, 24), 0, 'silence at the end');
  assert.equal(testSection(13), 'Frequency sweep');
  assert.equal(testSection(25), 'Kick');
});

test('the sweep moves up the spectrum', () => {
  const bins = new Uint8Array(512),
    wave = new Uint8Array(1024);
  renderTestSignal(12.2, bins, wave);
  const low = bandLevel(bins, 30, 120, 1024, 44100);
  renderTestSignal(15.8, bins, wave);
  const high = bandLevel(bins, 8000, 16000, 1024, 44100);
  assert.ok(low > 0.1 && high > 0.02, low + ' ' + high);
});
