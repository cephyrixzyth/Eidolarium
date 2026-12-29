// Pictures you can hear. The picture is read as a score: across is time, up is
// pitch, bright is loud, red sits left and blue right. Everything here is
// arithmetic; the voices also run on the audio thread (picture-sound-worklet.js).
export const PICTURE_MODES = [
  ['sweep', 'A line crosses the picture'],
  ['plucked', 'A line crosses, and plucks what it meets'],
  ['whole', 'The whole picture at once'],
  ['wave', 'A line of the picture is the wave'],
];
export const SWEEPS = [
  ['right', 'From left to right'],
  ['left', 'From right to left'],
  ['swing', 'There and back'],
  ['down', 'From top to bottom'],
  ['round', 'Round, like a radar'],
];
export const SCALES = {
  free: ['No scale, gliding pitches', null],
  chromatic: ['All twelve notes', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]],
  major: ['Major', [0, 2, 4, 5, 7, 9, 11]],
  minor: ['Minor', [0, 2, 3, 5, 7, 8, 10]],
  major5: ['Major, five notes', [0, 2, 4, 7, 9]],
  minor5: ['Minor, five notes', [0, 3, 5, 7, 10]],
  blues: ['Blues', [0, 3, 5, 6, 7, 10]],
  dorian: ['Dorian', [0, 2, 3, 5, 7, 9, 10]],
  hijaz: ['Hijaz', [0, 1, 4, 5, 7, 8, 10]],
  whole: ['Whole tones', [0, 2, 4, 6, 8, 10]],
  octaves: ['Octaves and fifths', [0, 7]],
};
export const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const GRID = 128; // the picture is read as this many points each way
export const MAX_VOICES = 96;
const MAX_KEYS = 4;

export const PICTURE_SOUND = { from: 'live', mode: 'sweep', sweep: 'right', beats: 0, seconds: 6, low: 36, high: 96, voices: 48, scale: 'minor5', root: 0, quiet: 0.15, stereo: 1, level: 0.5, invert: false, keys: false, line: false };
const num = (v, low, high, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : d);
const has = (list, v) => list.some(([id]) => id === v);

export function validatePictureSound(raw) {
  const r = raw && typeof raw === 'object' ? raw : {},
    d = PICTURE_SOUND;
  const low = Math.round(num(r.low, 12, 108, d.low));
  const out = {
    from: ['live', 'file'].includes(r.from) ? r.from : d.from,
    mode: has(PICTURE_MODES, r.mode) ? r.mode : d.mode,
    sweep: has(SWEEPS, r.sweep) ? r.sweep : d.sweep,
    beats: num(r.beats, 0, 128, 0),
    seconds: num(r.seconds, 0.25, 600, d.seconds),
    low,
    high: Math.max(low + 6, Math.round(num(r.high, 18, 132, d.high))),
    voices: Math.round(num(r.voices, 4, MAX_VOICES, d.voices)),
    scale: Object.hasOwn(SCALES, r.scale) ? r.scale : d.scale,
    root: Math.round(num(r.root, 0, 11, 0)),
    quiet: num(r.quiet, 0, 0.95, d.quiet),
    stereo: num(r.stereo, 0, 1, 1),
    level: num(r.level, 0, 1, d.level),
    invert: r.invert === true,
    keys: r.keys === true,
    line: r.line === true,
  };
  if (/^[0-9a-f]{64}$/.test(r.hash)) Object.assign(out, { hash: r.hash, name: typeof r.name === 'string' ? r.name.slice(0, 120) : 'Picture' });
  else out.from = 'live';
  return out;
}

export const noteHz = (note) => 440 * 2 ** ((note - 69) / 12);
/** The pitches the picture plays, low to high. */
export function pitches({ low, high, voices, scale, root }) {
  const steps = SCALES[scale][1];
  if (!steps) return Array.from({ length: voices }, (_, i) => low + ((high - low) * i) / (voices - 1));
  const all = [];
  for (let n = low; n <= high; n++) if (steps.includes((((n - root) % 12) + 12) % 12)) all.push(n);
  if (all.length <= voices) return all;
  return Array.from({ length: voices }, (_, i) => all[Math.round((i * (all.length - 1)) / (voices - 1))]);
}
/** Where the line is after `phase` (0 to 1) of its way. */
const swing = (sweep, phase) => (sweep === 'left' ? 1 - phase : sweep === 'swing' ? 1 - Math.abs(1 - 2 * phase) : phase);
/** The place in the picture (0 to 1 each way) of pitch v (0 low, 1 high) at this moment. */
export function pointAt(sweep, phase, v) {
  const p = swing(sweep, phase);
  if (sweep === 'down') return [v, p];
  if (sweep === 'round') {
    const a = p * 2 * Math.PI - Math.PI / 2;
    return [0.5 + Math.cos(a) * v * 0.5, 0.5 + Math.sin(a) * v * 0.5];
  }
  return [p, 1 - v];
}
/** How loud each pitch is, left and right. `grid` is RGBA, `size` points each way. */
export function levels(grid, size, opts, phase, count, out = { left: new Float32Array(count), right: new Float32Array(count) }) {
  const steps = opts.mode === 'whole' ? 32 : 1;
  for (let i = 0; i < count; i++) {
    let [l, r] = [0, 0];
    for (let s = 0; s < steps; s++) {
      const [x, y] = pointAt(steps > 1 && opts.sweep === 'swing' ? 'right' : opts.sweep, steps > 1 ? (s + 0.5) / steps : phase, count > 1 ? i / (count - 1) : 0.5);
      const at = 4 * (Math.min(size - 1, Math.floor(y * size)) * size + Math.min(size - 1, Math.floor(x * size)));
      let [red, green, blue] = [grid[at] / 255, grid[at + 1] / 255, grid[at + 2] / 255];
      if (opts.invert) [red, green, blue] = [1 - red, 1 - green, 1 - blue];
      let bright = Math.max(red, green, blue);
      bright = bright <= opts.quiet ? 0 : ((bright - opts.quiet) / (1 - opts.quiet)) ** 1.6;
      const side = (blue - red) * opts.stereo;
      l += bright * (1 - Math.max(0, side));
      r += bright * (1 - Math.max(0, -side));
    }
    out.left[i] = l / steps;
    out.right[i] = r / steps;
  }
  return out;
}
/** One line of the picture as one turn of a wave, without a step where it starts again. */
export function waveOf(grid, size, opts, phase, length = 256) {
  const wave = new Float32Array(length);
  let mean = 0;
  for (let i = 0; i < length; i++) {
    // The line lies across the way the sweep goes.
    const [x, y] = pointAt(opts.sweep, phase, i / (length - 1));
    const at = 4 * (Math.min(size - 1, Math.floor(y * size)) * size + Math.min(size - 1, Math.floor(x * size)));
    wave[i] = ((grid[at] + grid[at + 1] + grid[at + 2]) / 382.5 - 1) * (opts.invert ? -1 : 1);
    mean += wave[i] / length;
  }
  const edge = length >> 3,
    step = wave[length - 1] - wave[0];
  for (let i = 0; i < length; i++) {
    wave[i] -= mean;
    if (i >= length - edge) wave[i] -= (step * (i - (length - edge) + 1)) / edge;
  }
  return wave;
}

const TABLE = Float32Array.from({ length: 2049 }, (_, i) => Math.sin((i / 2048) * 2 * Math.PI));
/** The voices themselves: many sines with their own loudness, or one wave, for up to four keys. */
export class PictureVoices {
  constructor(rate) {
    this.rate = rate;
    this.hz = new Float32Array(0);
    this.sounding = new Map(); // key -> { ratio, gain, held, phases, at }
    this.set({ hz: [], left: [], right: [], keys: [0] });
    this.gain = 0;
  }
  /** hz, left, right: the score at this moment. keys: semitones up or down that sound. wave: for mode "wave". */
  set(next) {
    Object.assign(this, next);
    const n = this.hz.length;
    if (this.now?.[0].length !== n) {
      this.now = [new Float32Array(n), new Float32Array(n)];
      this.before = new Float32Array(n);
      for (const k of this.sounding.values()) k.phases = new Float32Array(n).map((_, i) => (i * 0.618) % 1);
    }
    if (next.keys) {
      for (const [key, k] of this.sounding) k.held = next.keys.includes(key);
      for (const key of next.keys.slice(-MAX_KEYS)) if (!this.sounding.has(key)) this.sounding.set(key, { ratio: 2 ** (key / 12), gain: 0, held: true, at: 0, phases: new Float32Array(n).map((_, i) => (i * 0.618) % 1) });
    }
    // A pluck starts where the line meets something new.
    if (this.plucked && next.left)
      for (let i = 0; i < n; i++) {
        const loud = Math.max(this.left[i], this.right[i]);
        if (loud > 0.08 && loud > this.before[i] + 0.12) {
          this.now[0][i] = Math.max(this.now[0][i], this.left[i]);
          this.now[1][i] = Math.max(this.now[1][i], this.right[i]);
        }
        this.before[i] = loud;
      }
  }
  fill(left, right) {
    const count = left.length,
      { rate, hz } = this,
      n = hz.length,
      ease = this.plucked ? 1 : 1 - Math.exp(-count / (rate * 0.02)),
      dies = this.plucked ? Math.exp(-count / (rate * 0.45)) : 1;
    left.fill(0);
    right.fill(0);
    let power = 0;
    const starts = [this.last0 || new Float32Array(n), this.last1 || new Float32Array(n)];
    for (let i = 0; i < n; i++) {
      if (this.plucked) (this.now[0][i] *= dies), (this.now[1][i] *= dies);
      else for (const [c, want] of [this.left, this.right].entries()) this.now[c][i] += ((want[i] || 0) - this.now[c][i]) * ease;
      power += Math.max(this.now[0][i], this.now[1][i]) ** 2;
    }
    // Many voices at once stay as loud as a few.
    const wanted = (0.42 * (this.level ?? 1)) / Math.max(1, Math.sqrt(power));
    this.last0 = starts[0].length === n ? starts[0] : new Float32Array(n);
    this.last1 = starts[1].length === n ? starts[1] : new Float32Array(n);
    for (const [key, k] of this.sounding) {
      const g0 = k.gain;
      k.gain += ((k.held ? 1 : 0) - k.gain) * (1 - Math.exp(-count / (rate * (k.held ? 0.008 : 0.12))));
      if (!k.held && k.gain < 0.0004) {
        this.sounding.delete(key);
        continue;
      }
      const g1 = k.gain;
      if (this.wave) {
        const old = this.waveBefore || this.wave,
          step = (this.base * k.ratio * this.wave.length) / rate,
          m = this.wave.length;
        for (let s = 0; s < count; s++) {
          const a = Math.floor(k.at),
            f = k.at - a,
            t = s / count,
            y = (old[a] + (old[(a + 1) % m] - old[a]) * f) * (1 - t) + (this.wave[a] + (this.wave[(a + 1) % m] - this.wave[a]) * f) * t,
            v = y * 0.35 * (this.level ?? 1) * (g0 + (g1 - g0) * t);
          left[s] += v;
          right[s] += v;
          k.at = (k.at + step) % m;
        }
        continue;
      }
      for (let i = 0; i < n; i++) {
        const [l0, r0, l1, r1] = [this.last0[i] * this.gain * g0, this.last1[i] * this.gain * g0, this.now[0][i] * wanted * g1, this.now[1][i] * wanted * g1];
        const f = hz[i] * k.ratio,
          step = f / rate;
        if (f > rate * 0.45 || l0 + r0 + l1 + r1 < 1e-5) {
          k.phases[i] = (k.phases[i] + step * count) % 1;
          continue;
        }
        // The ear hears high notes louder, so they are played softer.
        const tilt = Math.min(1, (330 / f) ** 0.35);
        let p = k.phases[i];
        for (let s = 0; s < count; s++) {
          const y = TABLE[(p * 2048) | 0] * tilt,
            t = s / count;
          left[s] += y * (l0 + (l1 - l0) * t);
          right[s] += y * (r0 + (r1 - r0) * t);
          p += step;
          if (p >= 1) p -= 1;
        }
        k.phases[i] = p;
      }
    }
    if (this.wave) this.waveBefore = this.wave;
    this.last0.set(this.now[0]);
    this.last1.set(this.now[1]);
    this.gain = wanted;
    for (const side of [left, right]) for (let s = 0; s < count; s++) if (Math.abs(side[s]) > 0.8) side[s] = Math.sign(side[s]) * (0.8 + 0.2 * Math.tanh((Math.abs(side[s]) - 0.8) / 0.2));
    return this.sounding.size > 0;
  }
}
/** What the voices are told at this moment. */
export function scoreAt(grid, size, opts, phase, keys = [0]) {
  if (opts.mode === 'wave') return { hz: [], left: [], right: [], wave: waveOf(grid, size, opts, phase), base: noteHz(opts.low + 12), keys, level: opts.level, plucked: false };
  const hz = pitches(opts).map(noteHz);
  return { hz: Float32Array.from(hz), ...levels(grid, size, opts, phase, hz.length), wave: null, keys, level: opts.level, plucked: opts.mode === 'plucked' };
}
/** The whole way of the line as sound: two planes of samples. */
export function renderPicture(grid, size, opts, seconds, rate = 44100) {
  const total = Math.round(seconds * rate),
    out = [new Float32Array(total), new Float32Array(total)],
    voices = new PictureVoices(rate);
  for (let i = 0; i < total; i += 256) {
    const end = Math.min(total, i + 256);
    voices.set(scoreAt(grid, size, opts, i / total));
    voices.fill(out[0].subarray(i, end), out[1].subarray(i, end));
  }
  const fade = Math.min(total, Math.round(rate * 0.01));
  for (const plane of out) for (let i = 0; i < fade; i++) plane[total - 1 - i] *= i / fade;
  return out;
}
