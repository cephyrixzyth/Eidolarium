import test from 'node:test';
import assert from 'node:assert/strict';
import { createMetronome, nextBeat, nudgeAnchor } from '../metronome.js';

test('nudging moves the beat without changing the tempo', () => {
  assert.equal(nudgeAnchor(1000, 1, 200), 990, 'forward: beats arrive 10 ms sooner');
  assert.equal(nudgeAnchor(1000, -1, 200), 1010);
  assert.deepEqual(nextBeat(1000, 0, 500), { index: 2, at: 1000 });
  assert.deepEqual(nextBeat(1001, 0, 500), { index: 3, at: 1500 });
});

test('the click is scheduled once per beat, ahead of time, accented on the downbeat', () => {
  const started = [];
  const node = () => ({ connect() {}, gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, pan: { value: 0 } });
  const ctx = {
    state: 'running',
    currentTime: 10,
    destination: {},
    createGain: node,
    createStereoPanner: node,
    createOscillator: () => ({ ...node(), frequency: { value: 0 }, start: (t) => started.push(t), stop() {} }),
    resume() {},
  };
  const m = createMetronome({ audioContext: () => ctx });
  m.configure({ pan: 'left', level: 2 });
  assert.equal(m.tick(0, 0, 500, 4).accent, true, 'beat 0 is a downbeat');
  assert.equal(m.tick(10, 0, 500, 4), null, 'not twice');
  assert.equal(m.tick(300, 0, 500, 4), null, 'too far ahead');
  const second = m.tick(400, 0, 500, 4);
  assert.deepEqual(second, { index: 1, accent: false });
  assert.equal(started[1], 10.1, 'scheduled 100 ms ahead');
});
