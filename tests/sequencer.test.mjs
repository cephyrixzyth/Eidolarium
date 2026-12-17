import test from 'node:test';
import assert from 'node:assert/strict';
import { createSequencerClock, defaultTrack, stepAt, trackOffset, validateSequencer, MAX_TRACKS } from '../sequencer.js';

test('sequencer data is cleaned and opens stopped', () => {
  const s = validateSequencer({
    running: true,
    tracks: [
      { kind: 'value', target: 'nope', division: '9', length: 40, depth: 3, glide: 'yes', steps: [2, -1, 0.333] },
      { kind: 'trigger', action: 'clip', layer: 1.2, slot: 99, steps: [1, 0, 'x'] },
      null,
    ],
  });
  assert.equal(s.running, false);
  assert.equal(s.tracks.length, 2);
  const [v, t] = s.tracks;
  assert.deepEqual([v.target, v.division, v.length, v.depth, v.glide], ['control.intensity', '1', 16, 1, false]);
  assert.deepEqual(v.steps.slice(0, 4), [1, 0, 0.33, 0]);
  assert.equal(v.steps.length, 16);
  assert.deepEqual([t.action, t.layer, t.slot, t.steps[0], t.steps[2]], ['clip', 1, 31, 1, 1]);
  assert.equal(validateSequencer({ tracks: Array(20).fill(defaultTrack()) }).tracks.length, MAX_TRACKS);
});

test('steps follow the beat and value tracks offset their control', () => {
  const track = { ...defaultTrack('value'), division: '0.5', length: 4, steps: [1, 0, 0.5, 0.5], depth: 1, glide: false };
  assert.deepEqual(stepAt(track, 0.6), { index: 1, count: 1, phase: 0.19999999999999996 });
  assert.equal(stepAt(track, 2.1).index, 0, 'wraps after 4 eighths');
  assert.equal(trackOffset(track, 0.1), 0.5, 'intensity range 0-1, step 1 → +0.5');
  assert.equal(trackOffset(track, 0.6), -0.5);
  assert.ok(Math.abs(trackOffset({ ...track, glide: true }, 0.25) - 0) < 1e-9, 'halfway between 1 and 0');
});

test('trigger tracks fire once on entering a lit step, only while running', () => {
  const tick = createSequencerClock();
  const seq = { running: true, tracks: [{ ...defaultTrack('trigger'), division: '1', length: 4, steps: [1, 0, 1, 0] }] };
  assert.equal(tick(seq, 0.1).fire.length, 0, 'first frame only sets the position');
  assert.equal(tick(seq, 0.5).fire.length, 0);
  assert.equal(tick(seq, 1.1).fire.length, 0, 'step 2 is off');
  assert.equal(tick(seq, 2.05).fire.length, 1, 'step 3 is lit');
  assert.equal(tick(seq, 2.5).fire.length, 0);
  assert.equal(tick({ ...seq, running: false }, 4.1).fire.length, 0);
  const value = { running: true, tracks: [{ ...defaultTrack('value'), target: 'look.hue' }] };
  assert.ok(tick(value, 0).mods.has('look.hue'));
});
