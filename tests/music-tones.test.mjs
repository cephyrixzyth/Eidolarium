import assert from 'node:assert/strict';
import test from 'node:test';
import { fft } from '../offline-audio.js';
import { NOTES, SCHEMES, TONE_FFT, camelot, chordName, createMusicTones, createToneTheme, hueOf, keyName, moodColours, moodWord, notesIn, tonesColours } from '../music-tones.js';

const RATE = 44100;
/** Sound of notes (MIDI numbers) with overtones, and noise bursts as drums. */
function sound(seconds, notesAt, { drums = 0, gain = 0.08 } = {}) {
  const x = new Float32Array(Math.round(seconds * RATE));
  let seed = 1;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE;
    for (const n of notesAt(t)) for (let h = 1; h <= 5; h++) x[i] += (gain / h ** 1.3) * Math.sin(2 * Math.PI * 440 * 2 ** ((n - 69) / 12) * h * t);
    if (drums) {
      seed = (seed * 16807) % 2147483647;
      x[i] += (seed / 1073741823 - 1) * 0.35 * Math.exp(-((t * drums) % 1) * 14);
    }
  }
  return x;
}
function spectrum(x, end) {
  const re = new Float32Array(TONE_FFT),
    im = new Float32Array(TONE_FFT);
  for (let i = 0; i < TONE_FFT; i++) {
    const u = i / TONE_FFT;
    re[i] = (x[end - TONE_FFT + i] || 0) * (0.42 - 0.5 * Math.cos(2 * Math.PI * u) + 0.08 * Math.cos(4 * Math.PI * u));
  }
  fft(re, im);
  return Float32Array.from({ length: TONE_FFT / 2 }, (_, i) => 20 * Math.log10(Math.hypot(re[i], im[i]) / TONE_FFT + 1e-12));
}
function listen(x, signalAt = () => ({ level: 0.4 }), each = () => {}) {
  const hear = createMusicTones();
  let out;
  for (let t = 0.1; t < x.length / RATE; t += 1 / 12) {
    out = hear(spectrum(x, Math.round(t * RATE)), RATE, signalAt(t), t);
    each(out, t);
  }
  return out;
}

test('chords are named, with their bass, and through drums', () => {
  const chords = { C: [48, 60, 64, 67], Am: [45, 60, 64, 69], G7: [43, 59, 62, 65, 67], 'F♯m': [42, 57, 61, 66], 'B♭': [46, 58, 62, 65], Dm7: [50, 57, 60, 65], Bdim: [47, 59, 62, 65], Esus4: [40, 57, 59, 64], Cmaj7: [48, 60, 64, 67, 71] };
  for (const [name, notes] of Object.entries(chords)) assert.equal(chordName(listen(sound(1.2, () => notes)).chord), name);
  for (const name of ['C', 'Am']) assert.equal(chordName(listen(sound(2.4, () => chords[name], { drums: 4 })).chord), name);
});

test('a song gets its key, and each new chord is a pulse', () => {
  // C, G, Am, F, a second each: C major. The same moved up by three notes is E flat.
  const song = [[48, 60, 64, 67], [43, 59, 62, 67], [45, 60, 64, 69], [41, 57, 60, 65]];
  for (const up of [0, 3]) {
    let changes = 0,
      last = '';
    const out = listen(sound(12, (t) => song[Math.floor(t) % 4].map((n) => n + up)), undefined, (o) => {
      const name = chordName(o.chord);
      if (name && name !== last && o.chordChange > 0.9) changes++;
      if (name) last = name;
    });
    assert.equal(keyName(out.key), NOTES[up] + ' major');
    assert.ok(changes >= 10 && changes <= 14, changes + ' changes');
  }
  const minor = [[45, 57, 60, 64], [38, 57, 62, 65], [40, 56, 59, 64], [45, 57, 60, 64]];
  assert.equal(keyName(listen(sound(12, (t) => minor[Math.floor(t) % 4])).key), 'A minor');
});

test('keys have their DJ names', () => {
  assert.deepEqual([[0, false], [9, true], [7, false], [5, false], [11, false], [8, true]].map(([root, minor]) => camelot({ root, minor })), ['8B', '8A', '9B', '7B', '1B', '1A']);
});

test('silence and noise have no chord', () => {
  assert.equal(notesIn(new Float32Array(4096).fill(-Infinity), RATE).total, 0);
  assert.equal(listen(new Float32Array(RATE)).chord, null);
  assert.equal(listen(sound(3, () => [], { drums: 3 })).chord, null);
});

test('the mood tells lively major from slow minor', () => {
  const fast = listen(sound(12, (t) => [[48, 60, 64, 67], [41, 57, 60, 65], [43, 59, 62, 67]][Math.floor(t * 2) % 3]), (t) => ({ level: 0.5, hit: (t * 3) % 1 < 0.3 ? 1 : 0, treble: 0.4, bass: 0.4, mid: 0.4 }));
  const slow = listen(sound(12, (t) => [[45, 57, 60, 64], [38, 57, 62, 65]][Math.floor(t / 3) % 2]), (t) => ({ level: t < 1 ? 0.6 : 0.12, hit: 0, treble: 0.03, bass: 0.3, mid: 0.3 }));
  assert.equal(moodWord(fast.mood), 'happy', JSON.stringify(fast.mood));
  assert.equal(moodWord(slow.mood), 'sad', JSON.stringify(slow.mood));
});

test('colours are whole, differ by note, and turn slowly', () => {
  for (const scheme of Object.keys(SCHEMES)) {
    assert.ok(new Set(Array.from({ length: 12 }, (_, n) => hueOf(n, scheme))).size >= 11, scheme);
    for (let n = 0; n < 12; n++) for (const minor of [false, true]) assert.ok(tonesColours(n, null, minor, scheme).every((v) => v >= 0 && v <= 1));
  }
  const light = (c) => c[3] + c[4] + c[5];
  assert.ok(light(tonesColours(0, null, false)) > light(tonesColours(0, null, true)));
  assert.ok(moodColours({ happy: 0, energy: 0 })[5] > moodColours({ happy: 0, energy: 0 })[3], 'sad is blue');
  assert.ok(moodColours({ happy: 1, energy: 1 })[3] > 0.9, 'happy is warm');
  const theme = createToneTheme(1);
  theme(Array(9).fill(0), 0);
  const half = theme(Array(9).fill(1), 0.7)[0];
  assert.ok(half > 0.4 && half < 0.6);
});
