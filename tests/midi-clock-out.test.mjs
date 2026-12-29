import assert from 'node:assert/strict';
import test from 'node:test';
import { createMidiClock } from '../tempo-clock.js';
import { createMidiClockOut, pulsesUntil } from '../midi-clock-out.js';

// The studio at 120 BPM from time `from`, asked every 40 ms.
function run(state, from, until, beatOf, options) {
  const out = [];
  for (let t = from; t < until; t += 40) out.push(...pulsesUntil(state, { beatsPerBar: 4, ...beatOf(t) }, t, t + 160, options));
  return out;
}
const at120 = (t) => ({ bpm: 120, beats: t / 500 });

test('24 even pulses go out to the beat', () => {
  const out = run({}, 1010, 3010, at120);
  assert.ok(out.every((m) => m.byte === 0xf8));
  const gaps = out.slice(1).map((m, i) => m.at - out[i].at);
  assert.ok(gaps.every((g) => Math.abs(g - 500 / 24) < 0.01), String(Math.max(...gaps)));
  // The studio's own clock follower reads the tempo and the beat back.
  const clock = createMidiClock();
  let last;
  for (const m of out) last = clock.receive(m.byte, m.at);
  assert.equal(last.bpm, 120);
});

test('start goes out on the first beat of a bar and stop when the show pauses', () => {
  const state = {};
  const out = run(state, 1010, 4000, at120, { transport: true, playing: true });
  const starts = out.filter((m) => m.byte === 0xfa);
  assert.equal(starts.length, 1);
  assert.ok(Math.abs(starts[0].at - 1999) < 0.01);
  assert.ok(Math.abs(out[out.indexOf(starts[0]) + 1].at - 2000) < 0.01);
  const paused = run(state, 4000, 4400, at120, { transport: true, playing: false });
  assert.deepEqual(paused.filter((m) => m.byte !== 0xf8).map((m) => m.byte), [0xfc]);
  assert.ok(paused.length > 5, 'the clock itself goes on');
});

test('small corrections keep the count and a new place starts the pattern again', () => {
  const state = {};
  run(state, 1000, 4000, at120, { transport: true });
  const next = state.next;
  const nudged = run(state, 4000, 4080, (t) => ({ bpm: 121, beats: t / 500 + 0.05 }), { transport: true });
  assert.ok(nudged.every((m, i) => m.byte === 0xf8 && (!i || m.at - nudged[i - 1].at >= 1)));
  assert.ok(state.next > next);
  const moved = run(state, 4080, 7000, (t) => ({ bpm: 120, beats: t / 500 + 101.7 }), { transport: true });
  assert.deepEqual(moved.filter((m) => m.byte !== 0xf8).map((m) => m.byte), [0xfc, 0xfa]);
});

test('the clock goes to the outputs that are named, and says so when there is none', async () => {
  const got = { a: [], b: [] },
    said = [];
  const o = { on: true, port: 'drum', transport: true, shift: 0 };
  const out = createMidiClockOut({
    options: () => o,
    beat: (t) => ({ ...at120(t), beatsPerBar: 4 }),
    playing: () => true,
    midiOutputs: async () => [{ name: 'Drum Machine', send: (b) => got.a.push(b[0]) }, { name: 'Synth', send: (b) => got.b.push(b[0]) }],
    notify: (m) => said.push(m),
  });
  await out.apply();
  assert.ok(got.a.length > 3 && !got.b.length && out.sending);
  o.port = 'nothing';
  await out.apply();
  assert.ok(!out.sending);
  assert.match(said[0], /no MIDI output has/);
  out.dispose();
});

test('a page that was busy for a moment sends the pulses it missed', () => {
  for (const [stall, transport] of [[420, false], [420, true], [900, true]]) {
    const state = {},
      before = run(state, 1000, 4000, at120, { transport }),
      after = run(state, 4000 + stall, 6000 + stall, at120, { transport }),
      all = [...before, ...after];
    assert.equal(all.filter((m) => m.byte === 0xfc).length, 0, 'the pattern is not stopped');
    const pulses = all.filter((m) => m.byte === 0xf8),
      beats = (pulses.at(-1).at - pulses[0].at) / 500;
    assert.ok(Math.abs(pulses.length - 1 - beats * 24) < 0.5, `${pulses.length - 1} pulses in ${beats} beats`);
    assert.ok(pulses.every((m, i) => !i || m.at - pulses[i - 1].at >= 0.999));
  }
  // After a long sleep the beat is taken up where it is.
  const state = {};
  run(state, 1000, 2000, at120);
  assert.ok(run(state, 60_000, 60_040, at120).length < 12);
});
