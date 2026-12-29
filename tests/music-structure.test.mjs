import test from 'node:test';
import assert from 'node:assert/strict';
import { createMusicStructure, STRUCTURE_KEYS } from '../music-structure.js';
import { createStems, levelAt, stemLevels, stemOf } from '../stems.js';
import { validateTriggers } from '../audio-triggers.js';
import { MOD_SOURCES } from '../modulation.js';
import { SHAPES } from '../performance-model.js';

// A log spectrum with bands [from, to] at a byte level.
function spectrum(...parts) {
  const s = new Uint8Array(64);
  for (const [from, to, v] of parts) for (let b = from; b <= to; b++) s[b] = Math.max(s[b], v);
  return s;
}
const pulse = (t, perSecond, decay) => Math.exp(-((t * perSecond) % 1) * decay);
// 24 s of groove, 16 s of build-up without bass, then the groove again with more on top.
function song(t) {
  t += 0.001;
  if (t < 24 || t >= 40)
    return spectrum(
      [4, 12, 40 + 190 * pulse(t, 2, 9)],
      [14, 20, 120],
      [24, 40, 90],
      [50, 63, 120 * pulse(t, 4, 14)],
      ...(t >= 40 ? [[30, 48, 130]] : []),
    );
  const p = (t - 24) / 16;
  return spectrum([24, 40, 90], [40, 63, 90 + 110 * p], [26, 50, 90 + 120 * pulse(t, 2 * (1 + Math.floor(p * 3)), 8)]);
}
function run(make, from, to, fps = 60) {
  const structure = createMusicStructure();
  const events = [],
    peak = {},
    at = {};
  for (let i = 0; i <= (to - from) * fps; i++) {
    const t = from + i / fps;
    const s = structure(make(t), t);
    for (const name of s.fired) events.push([name, t]);
    for (const k of STRUCTURE_KEYS) peak[k] = Math.max(peak[k] || 0, s[k]);
    if (i % fps === 0) at[Math.round(t)] = { ...s };
  }
  return { events, peak, at };
}

test('a build-up rises, the drop fires once when the bass returns, and sections are marked', () => {
  for (const fps of [30, 60, 144]) {
    const { events, at } = run(song, 0, 60, fps);
    const drops = events.filter(([n]) => n === 'drop').map(([, t]) => t);
    assert.equal(drops.length, 1, fps + ' fps: ' + drops);
    assert.ok(Math.abs(drops[0] - 40) < 0.5, 'drop at ' + drops[0]);
    assert.ok(at[20].build < 0.15, 'no build in a steady groove: ' + at[20].build);
    assert.ok(at[34].build > 0.6, 'build at 34 s: ' + at[34].build);
    assert.ok(at[45].build < 0.1, 'build is over after the drop');
    const sections = events.filter(([n]) => n === 'section').map(([, t]) => t);
    assert.equal(sections.length, 2, fps + ' fps: ' + sections);
  }
});

test('silence and a steady tone fire nothing', () => {
  assert.deepEqual(run(() => new Uint8Array(64), 0, 30).events, []);
  assert.deepEqual(run(() => spectrum([20, 24, 180]), 0, 30).events, []);
});

test('hits read as percussive, held notes as harmonic', () => {
  const held = run(() => spectrum([30, 31, 200], [38, 38, 180]), 0, 4).at[3];
  assert.ok(held.harmonic > 3 * held.percussive, JSON.stringify(held));
  assert.ok(held.voice > held.bassline);
  const hits = run((t) => spectrum([0, 63, 220 * pulse(t, 2, 14)]), 0, 4);
  assert.ok(hits.peak.percussive > 2 * hits.at[3].harmonic, JSON.stringify(hits.peak));
  assert.ok(hits.peak.drums > 0.5);
  const bass = run(() => spectrum([12, 13, 220]), 0, 4).at[3];
  assert.ok(bass.bassline > 0.25 && bass.voice < 0.05, JSON.stringify(bass));
});

test('structure values are offered as LFO shapes, sources and triggers', () => {
  for (const k of STRUCTURE_KEYS) {
    assert.ok(SHAPES.some(([id]) => id === 'audio-' + k));
    assert.ok(MOD_SOURCES.some(([id]) => id === 'audio:' + k));
  }
  assert.equal(validateTriggers({ list: [{ source: 'drop' }] }).list[0].source, 'drop');
});

test('stems are told apart by file name', () => {
  assert.equal(stemOf('My song (Vocals).wav'), 'voice');
  assert.equal(stemOf('Drum and Bass Anthem - vox.flac'), 'voice');
  assert.equal(stemOf('song_drums.mp3'), 'drums');
  assert.equal(stemOf('03 BASS.wav'), 'bassline');
  assert.equal(stemOf('song_other.wav'), 'rest');
  assert.equal(stemOf('song.wav'), '');
});

test('stem levels follow the track position', async () => {
  // One second of silence, then one second of tone.
  const rate = 8000;
  const data = Float32Array.from({ length: rate * 2 }, (_, i) => (i < rate ? 0 : 0.2 * Math.sin(i * 0.4)));
  const levels = stemLevels([data], rate);
  assert.equal(levels.length, 100);
  assert.equal(levelAt(levels, 0.5), 0);
  assert.ok(levelAt(levels, 1.5) > 0.9);
  assert.equal(levelAt(levels, 9), 0);
  assert.ok(stemLevels([new Float32Array(rate)], rate).every((v) => v === 0));
  const stems = createStems();
  const file = { name: 'drums.wav', arrayBuffer: async () => null };
  const decode = async () => ({ numberOfChannels: 1, sampleRate: rate, getChannelData: () => data });
  assert.equal(await stems.add(file, decode), 'drums');
  const signal = { drums: 0.3, voice: 0.4 };
  assert.equal(stems.apply(signal, 1.5), true);
  assert.ok(signal.drums > 0.9);
  assert.equal(signal.voice, 0.4, 'no vocals stem: the estimate stays');
});
