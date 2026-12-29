// The chord that sounds, the key of the song and its mood, guessed from the
// spectrum, and the colours that belong to them. Pure logic.

export const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const TONE_FFT = 8192;
export const TONE_STEP = 1 / 12; // seconds between two looks
/** Numbers from 0 to 1 that can move a control. */
export const TONE_KEYS = ['chordHue', 'chordMinor', 'chordChange', 'keyHue', 'keyMinor', 'happy', 'energy', 'tense'];
export const TONE_LABELS = {
  chordHue: 'Chord, round the colour circle',
  chordMinor: 'Minor chord',
  chordChange: 'New chord',
  keyHue: 'Key, round the colour circle',
  keyMinor: 'Minor key',
  happy: 'Mood: sad to happy',
  energy: 'Mood: calm to lively',
  tense: 'Mood: tension',
};
const CHORDS = [
  ['', [0, 4, 7], 0.02],
  ['m', [0, 3, 7], 0.02],
  ['7', [0, 4, 7, 10], 0],
  ['maj7', [0, 4, 7, 11], 0],
  ['m7', [0, 3, 7, 10], 0],
  ['sus2', [0, 2, 7], -0.02],
  ['sus4', [0, 5, 7], -0.02],
  ['dim', [0, 3, 6], -0.02],
  ['aug', [0, 4, 8], -0.03],
  ['5', [0, 7], -0.03],
];
export const MOOD_WORDS = { happy: 'Happy', tense: 'Tense', sad: 'Sad', calm: 'Calm' };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mod = (n, m) => ((n % m) + m) % m;

// How well people find each note to fit a key, from listening tests (Krumhansl and Kessler, 1982).
const FITS = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};
const centre = (v) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length,
    c = v.map((x) => x - m),
    n = Math.hypot(...c) || 1;
  return c.map((x) => x / n);
};
const KEYS = ['major', 'minor'].flatMap((mode) => Array.from({ length: 12 }, (_, root) => ({ root, minor: mode === 'minor', fit: centre(Array.from({ length: 12 }, (_, i) => FITS[mode][mod(i - root, 12)])) })));
const SHAPES = CHORDS.flatMap(([kind, notes, extra]) =>
  Array.from({ length: 12 }, (_, root) => {
    // Each note also sounds a little an octave and a fifth higher.
    const v = Array(12).fill(0);
    for (const n of notes) (v[mod(root + n, 12)] += 1), (v[mod(root + n + 7, 12)] += 0.12), (v[mod(root + n + 4, 12)] += 0.04);
    const size = Math.hypot(...v);
    return { root, kind, notes, extra, v: v.map((x) => x / size) };
  }),
);

/** DJs' names for keys: 8B is C major, 8A its relative A minor; neighbours mix well. */
export function camelot({ root, minor }) {
  const fifths = mod((minor ? root + 3 : root) * 7, 12);
  return (mod(fifths + 7, 12) + 1) + (minor ? 'A' : 'B');
}
export const keyName = (k) => (k ? NOTES[k.root] + (k.minor ? ' minor' : ' major') : '');
export const chordName = (c) => (c ? NOTES[c.root] + c.kind : '');

/** How strong each of the twelve notes is, from a spectrum in decibels: { all, bass, total }. */
export function notesIn(db, sampleRate, out = { all: new Float64Array(12), bass: new Float64Array(12), total: 0 }) {
  out.all.fill(0);
  out.bass.fill(0);
  out.total = 0;
  const hz = sampleRate / (db.length * 2),
    last = Math.min(db.length - 3, Math.ceil(2100 / hz));
  let loudest = -Infinity;
  for (let i = Math.max(2, Math.floor(55 / hz)); i <= last; i++) if (db[i] > loudest) loudest = db[i];
  if (!(loudest > -85)) return out;
  for (let i = Math.max(2, Math.floor(55 / hz)); i <= last; i++) {
    const v = db[i];
    if (v < loudest - 42 || v <= db[i - 1] || v < db[i + 1]) continue;
    // Only what stands out from its surroundings is a note; a drum is broad.
    const reach = Math.max(3, Math.round((i * hz * 0.045) / hz));
    if (v - Math.max(-140, (db[Math.max(0, i - reach)] + db[Math.min(db.length - 1, i + reach)]) / 2) < 6) continue;
    const a = Math.max(-140, db[i - 1]),
      b = Math.max(-140, db[i + 1]),
      bend = a - 2 * v + b,
      f = (i + (bend ? (0.5 * (a - b)) / bend : 0)) * hz,
      pitch = 69 + 12 * Math.log2(f / 440),
      note = Math.round(pitch),
      off = Math.abs(pitch - note),
      power = 10 ** ((v - loudest) / 40) * (1 - 1.2 * off); // the root of the loudness, or one voice drowns the rest
    if (power <= 0) continue;
    const high = clamp((f - 700) / 1400);
    out.all[mod(note, 12)] += power * (1 - 0.7 * high);
    if (f < 260) out.bass[mod(note, 12)] += power;
    out.total += power;
  }
  return out;
}

/** The chord in twelve strengths: { root, kind, notes, sure } or null. */
export function chordIn(all, bass = null) {
  const size = Math.hypot(...all);
  if (!size) return null;
  const low = bass ? Math.max(...bass) : 0;
  let best = null,
    second = 0;
  for (const s of SHAPES) {
    let fit = s.extra;
    for (let i = 0; i < 12; i++) fit += (all[i] / size) * s.v[i];
    if (low) fit += (0.07 * bass[s.root]) / low;
    if (!best || fit > best.fit) (second = best?.fit || 0), (best = { ...s, fit });
    else if (fit > second) second = fit;
  }
  return best.fit < 0.72 ? null : { root: best.root, kind: best.kind, notes: best.notes, sure: clamp((best.fit - 0.7) * 3), fit: best.fit };
}
/** The key that fits twelve strengths best: { root, minor, sure } or null. */
export function keyIn(all) {
  if (!Math.hypot(...all)) return null;
  const v = centre([...all]);
  const list = KEYS.map((k) => ({ k, fit: k.fit.reduce((n, f, i) => n + f * v[i], 0) })).sort((a, b) => b.fit - a.fit);
  return list[0].fit < 0.4 ? null : { root: list[0].k.root, minor: list[0].k.minor, sure: clamp((list[0].fit - list[1].fit) * 6), fit: list[0].fit };
}

// ---- Colours ----

export const SCHEMES = {
  fifths: 'Neighbours in harmony get neighbouring colours',
  rainbow: 'From red at C up the keyboard',
  scriabin: 'As the composer Scriabin saw them',
  newton: 'As Newton painted them',
};
const HUES = {
  fifths: Array.from({ length: 12 }, (_, n) => mod(n * 7, 12) * 30),
  rainbow: Array.from({ length: 12 }, (_, n) => n * 30),
  // C red, G orange, D yellow, A green, E sky, B blue, F♯ bright blue, D♭ violet, A♭ purple, E♭ and B♭ steel, F deep red.
  scriabin: [0, 275, 55, 215, 195, 350, 235, 28, 300, 120, 200, 215],
  // The seven of the rainbow over D to C, with the black keys between.
  newton: [280, 320, 0, 14, 28, 55, 85, 120, 160, 200, 220, 240],
};
export const hueOf = (note, scheme = 'fifths') => (HUES[scheme] || HUES.fifths)[mod(note, 12)];
function hsl(h, s, l) {
  const f = (n) => {
    const k = mod(n + h / 30, 12);
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
/** Shadows, midtones and highlights for a chord or key, as nine numbers. */
export function tonesColours(root, notes, minor, scheme = 'fifths', mood = null) {
  const deep = hueOf(root, scheme),
    third = hueOf(root + (notes?.[1] ?? (minor ? 3 : 4)), scheme),
    fifth = hueOf(root + (notes?.[2] ?? 7), scheme),
    glow = mood ? mood.energy : 0.5;
  return [...hsl(deep, 0.75, minor ? 0.05 : 0.08), ...hsl(minor ? deep : third, minor ? 0.5 + 0.25 * glow : 0.72 + 0.2 * glow, minor ? 0.36 : 0.48), ...hsl(fifth, minor ? 0.55 : 0.9, minor ? 0.76 : 0.84)];
}
/** Colours for a mood: warm and light when happy, red when tense, blue when sad, green and soft when calm. */
export function moodColours({ happy, energy, tense = 0 }) {
  const corner = {
    happy: [26, 0.95, 0.09, 40, 0.95, 0.53, 54, 1, 0.84],
    tense: [350, 0.85, 0.06, 2, 0.85, 0.42, 22, 0.95, 0.74],
    sad: [232, 0.6, 0.05, 218, 0.5, 0.34, 205, 0.5, 0.72],
    calm: [178, 0.5, 0.07, 158, 0.42, 0.42, 96, 0.5, 0.84],
  };
  const x = clamp(happy - 0.25 * tense),
    weights = { happy: x * energy, tense: (1 - x) * energy, sad: (1 - x) * (1 - energy), calm: x * (1 - energy) },
    out = Array(9).fill(0);
  // Mixed as light, so that no strange hue turns up on the way.
  for (const [name, w] of Object.entries(weights)) {
    const c = corner[name],
      rgb = [0, 3, 6].flatMap((i) => hsl(c[i], c[i + 1], c[i + 2]));
    // Sharper than a plain mix: the nearest mood leads.
    rgb.forEach((v, i) => (out[i] += v * w ** 1.5));
  }
  const whole = Object.values(weights).reduce((a, w) => a + w ** 1.5, 0) || 1;
  return out.map((v) => v / whole);
}
export const moodWord = ({ happy, energy }) => (energy >= 0.5 ? (happy >= 0.5 ? 'happy' : 'tense') : happy >= 0.5 ? 'calm' : 'sad');

/** Listens on. hear(db, sampleRate, signal, t) returns { chord, key, mood, ...numbers }. */
export function createMusicTones() {
  const short = new Float64Array(12),
    bass = new Float64Array(12),
    long = new Float64Array(12),
    found = { all: new Float64Array(12), bass: new Float64Array(12), total: 0 },
    out = { chord: null, key: null, mood: null, notes: short, ...Object.fromEntries(TONE_KEYS.map((k) => [k, 0])) };
  let last = null,
    chord = null,
    maybe = null,
    since = 0,
    changedAt = -Infinity,
    key = null,
    keyFor = 0,
    silent = 0,
    hits = 0,
    before = 0,
    level = 0,
    top = 0.2,
    bright = 0.4,
    major = 0.5,
    rough = 0,
    heard = 0;
  const same = (a, b) => (a ? chordName(a) : '') === (b ? chordName(b) : '');
  function reset() {
    long.fill(0);
    short.fill(0);
    bass.fill(0);
    key = chord = maybe = null;
    hits = level = rough = heard = keyFor = 0;
    major = 0.5;
    out.mood = null;
    for (const k of TONE_KEYS) out[k] = 0;
  }
  function hear(db, sampleRate, signal, t) {
    if (last !== null && t >= last && t - last < TONE_STEP) return settle(t);
    const dt = last === null || t < last ? TONE_STEP : Math.min(0.5, t - last);
    if (last !== null && (t < last || t - last > 8)) reset();
    last = t;
    notesIn(db, sampleRate, found);
    if (!found.total) {
      silent += dt;
      if (silent > 0.6) chord = maybe = null;
      // A few seconds of silence is a new song.
      if (silent > 4) reset();
      return settle(t);
    }
    silent = 0;
    heard += dt;
    const quick = 1 - Math.exp(-dt / 0.22),
      slow = 1 - Math.exp(-dt / 18),
      scale = Math.hypot(...found.all) || 1;
    for (let i = 0; i < 12; i++) {
      short[i] += (found.all[i] / scale - short[i]) * quick;
      bass[i] += (found.bass[i] / scale - bass[i]) * quick;
      long[i] += (found.all[i] / scale - long[i]) * slow;
    }
    // A chord has to stand for a moment before it counts.
    const now = chordIn(short, bass);
    if (same(now, chord)) maybe = null;
    else if (!same(now, maybe)) (maybe = now), (since = 0);
    else if ((since += dt) > (chord && now ? 0.16 : 0.24)) {
      if (now) changedAt = t;
      chord = now;
      maybe = null;
    }
    if (chord && same(now, chord)) chord = now;
    if (heard > 3) {
      const k = keyIn(long);
      if (k && (!key || (k.root === key.root && k.minor === key.minor))) (key = k), (keyFor = 0);
      else if (k && (keyFor += dt) > 5) (key = k), (keyFor = 0);
    }
    // The mood: how loud for this song, how many hits, how bright, major or minor, how rough.
    const ease = 1 - Math.exp(-dt / 5);
    top = Math.max(0.05, top * Math.exp(-dt / 90), signal.level || 0);
    level += ((signal.level || 0) / top - level) * ease;
    if ((signal.hit || 0) > 0.55 && before <= 0.55) hits += 1;
    before = signal.hit || 0;
    hits *= Math.exp(-dt / 5);
    bright += (clamp((signal.treble || 0) / ((signal.bass || 0) + (signal.mid || 0) + 0.05)) - bright) * ease;
    if (chord) {
      const isMajor = ['', '7', 'maj7', 'aug'].includes(chord.kind) ? 1 : ['m', 'm7', 'dim'].includes(chord.kind) ? 0 : 0.5;
      major += (isMajor - major) * ease;
    }
    rough += ((chord ? (['dim', 'aug', '7'].includes(chord.kind) ? 0.8 : 0.1) : 0.6) - rough) * ease;
    const energy = clamp(0.08 + 0.45 * level + 0.055 * hits + 0.25 * bright),
      mode = key ? (key.minor ? 0 : 1) * key.sure + 0.5 * (1 - key.sure) : 0.5,
      happy = clamp(0.5 + 0.55 * (major - 0.5) + 0.35 * (mode - 0.5) + 0.2 * (bright - 0.3) + 0.12 * (energy - 0.5) - 0.2 * rough + 0.04);
    out.mood = heard > 4 ? { happy, energy, tense: rough } : null;
    return settle(t);
  }
  function settle(t) {
    out.chord = chord;
    out.key = key;
    if (chord) {
      out.chordHue = hueOf(chord.root) / 360;
      out.chordMinor = ['m', 'm7', 'dim'].includes(chord.kind) ? 1 : 0;
    }
    out.chordChange = Math.exp((changedAt - t) / 0.3);
    if (!(out.chordChange <= 1)) out.chordChange = 0;
    if (key) {
      out.keyHue = hueOf(key.minor ? key.root + 3 : key.root) / 360;
      out.keyMinor = key.minor ? 1 : 0;
    }
    if (out.mood) ({ happy: out.happy, energy: out.energy, tense: out.tense } = out.mood);
    return out;
  }
  return hear;
}

/** Colours that change slowly: give the wanted nine numbers, get the ones to show. */
export function createToneTheme(seconds = 0.6) {
  let now = null,
    last = 0;
  return (want, t) => {
    if (!want) return now;
    if (!now) now = [...want];
    const k = 1 - Math.exp(-Math.max(0, Math.min(1, t - last)) / seconds);
    last = t;
    now = now.map((v, i) => v + (want[i] - v) * k);
    return now;
  };
}
