import assert from 'node:assert/strict';
import test from 'node:test';
import { audioTempoActive, beatInfo, createMidiClock } from '../tempo-clock.js';

test('beat info reports beat, phase and bar', () => {
  const b = beatInfo(120, 1000, 1000 + 500 * 5.25);
  assert.equal(b.beat, 5);
  assert.ok(Math.abs(b.beatPhase - 0.25) < 1e-9);
  assert.equal(b.bar, 1);
  assert.equal(b.beatInBar, 1);
});

test('midi clock pulses settle on the sent tempo', () => {
  const clock = createMidiClock();
  assert.equal(clock.receive(0xfa, 0).type, 'start');
  const perPulse = 60000 / 128 / 24;
  let last;
  for (let i = 0; i < 60; i++) last = clock.receive(0xf8, i * perPulse);
  assert.equal(last.bpm, 128);
  assert.equal(clock.running, true);
  // Pulse 48 is the start of beat 2.
  const c2 = createMidiClock();
  c2.receive(0xfa, 0);
  const seen = [];
  for (let i = 0; i < 49; i++) seen.push(c2.receive(0xf8, i * 20));
  assert.equal(seen[48].downbeat, true);
  assert.equal(seen[48].beat, 2);
  assert.equal(clock.receive(0xfc, 0).type, 'stop');
});

test('a long gap restarts the tempo estimate', () => {
  const clock = createMidiClock();
  for (let i = 0; i < 30; i++) clock.receive(0xf8, i * 20);
  const r = clock.receive(0xf8, 5000);
  assert.equal(r.bpm, null);
});

test('automatic audio detection only owns tempo when tap or typed tempo is selected', () => {
  assert.equal(audioTempoActive('tap', true), true);
  assert.equal(audioTempoActive('tap', false), false);
  for (const source of ['midi', 'link', 'djlink']) assert.equal(audioTempoActive(source, true), false);
});

test('autopilot starts on the change beat, or early enough to land on it', async () => {
  const { autopilotStep } = await import('../tempo-clock.js');
  const beatMs = 500; // 120 BPM
  const starts = (fade, land) =>
    Array.from({ length: 40 }, (_, beat) => [beat, autopilotStep(beat, 16, fade, beatMs, land)]).filter(([, f]) => f !== null);
  assert.deepEqual(starts(2, false), [[16, 2], [32, 2]]);
  assert.deepEqual(starts(2, true), [[12, 2], [28, 2]], 'a 4-beat fade starts 4 beats early');
  assert.deepEqual(starts(1.1, true), [[14, 1], [30, 1]], 'rounded to whole beats');
  assert.deepEqual(starts(0, true), [[16, 0], [32, 0]], 'a cut needs no lead');
  assert.deepEqual(starts(20, true), [[16, 8], [32, 8]], 'a fade longer than the interval fills it');
});
