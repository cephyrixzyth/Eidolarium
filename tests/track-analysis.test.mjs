import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseTrack, analysisCsv, sectionBars } from '../track-analysis.js';
import { parseMarkerText } from '../marker-import.js';

const RATE = 22050;
// A made-up song: kick on every beat with a stronger first, a chord per bar, and
// hats and a lead only in the middle part.
function song({ bpm = 126, bars = 48, from = 16, to = 32, lead = 0.37 }) {
  const beat = 60 / bpm;
  const out = new Float32Array(Math.ceil((lead + bars * 4 * beat) * RATE));
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const add = (t, length, f) => {
    const a = Math.round(t * RATE);
    for (let i = 0; i < length * RATE && a + i < out.length; i++) out[a + i] += f(i / RATE);
  };
  const chords = [220, 261.6, 196, 293.7];
  for (let b = 0; b < bars * 4; b++) {
    const t = lead + b * beat,
      bar = Math.floor(b / 4);
    add(t, 0.18, (s) => (b % 4 ? 0.35 : 0.6) * Math.sin(2 * Math.PI * 60 * s) * Math.exp(-s * 18));
    if (b % 4 === 0) add(t, beat * 4, (s) => 0.08 * (Math.sin(2 * Math.PI * chords[bar % 4] * s) + Math.sin(3 * Math.PI * chords[bar % 4] * s)));
    if (bar >= from && bar < to) {
      add(t + beat / 2, 0.05, (s) => 0.25 * noise() * Math.exp(-s * 60));
      add(t, beat, (s) => 0.1 * Math.sign(Math.sin(2 * Math.PI * 880 * s)));
    }
  }
  return { samples: out, beat, lead, change: [lead + from * 4 * beat, lead + to * 4 * beat] };
}

test('finds the tempo, the beats, the bar starts and the sections of a song', () => {
  for (const bpm of [92, 126, 140]) {
    const s = song({ bpm });
    const r = analyseTrack(s.samples, RATE);
    assert.ok(Math.abs(r.bpm - bpm) < 0.5, bpm + ' read as ' + r.bpm);
    const middle = r.beats.slice(8, -8);
    const off = middle.map((b) => Math.abs((((b - s.lead) / s.beat + 0.5) % 1) - 0.5) * s.beat).sort((a, b) => a - b);
    assert.ok(off[Math.floor(off.length * 0.9)] < 0.03, 'beats are off by ' + off[Math.floor(off.length * 0.9)]);
    const barOff = r.bars.slice(2, -2).map((b) => Math.round((b - s.lead) / s.beat) % 4);
    assert.ok(barOff.every((x) => x === 0), 'bars start on beat ' + barOff.slice(0, 8));
    assert.equal(r.sections.length, 3, JSON.stringify(r.sections));
    s.change.forEach((t, i) => assert.ok(Math.abs(r.sections[i + 1].time - t) < 0.1, r.sections[i + 1].time + ' is not ' + t));
    assert.match(r.sections[1].name, /full/);
  }
});

test('silence and very short files give one part and no beats', () => {
  for (const samples of [new Float32Array(RATE * 20), new Float32Array(100)]) {
    const r = analyseTrack(samples, RATE);
    assert.equal(r.bpm, null);
    assert.deepEqual(r.beats, []);
    assert.equal(r.sections.length, 1);
  }
  assert.deepEqual(sectionBars([]), []);
});

test('the exported table reads back as markers', () => {
  const csv = analysisCsv({ sections: [{ time: 0, name: 'Part 1' }, { time: 30.5, name: 'Part 2, "loud"' }], bars: [0.5], beats: [0.5, 1] }, false);
  assert.deepEqual(parseMarkerText(csv), [{ time: 0, name: 'Part 1' }, { time: 30.5, name: 'Part 2, "loud"' }]);
  assert.equal(analysisCsv({ sections: [], bars: [0.5], beats: [0.5, 1] }, true).split('\r\n')[1], '0.500,Bar 1,bar');
});
