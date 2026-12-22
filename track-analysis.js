// Offline analysis of a song file: a steady-tempo-following beat grid, the bar
// starts and the points where the music changes section. Pure logic; it runs in
// track-worker.js so the picture keeps moving.
import { fft } from './offline-audio.js';

const HOP_SECONDS = 0.01;
const SIZE = 1024;
const BANDS = [
  [30, 150],
  [150, 400],
  [400, 1000],
  [1000, 2500],
  [2500, 5000],
  [5000, 10000],
];

// Per 10 ms: onset strength, low-end onset strength, band energies and a 12-note chroma.
export function trackFeatures(samples, rate, progress = () => {}) {
  const hop = Math.max(1, Math.round(rate * HOP_SECONDS));
  const step = hop / rate;
  const n = Math.max(0, Math.floor((samples.length - SIZE) / hop) + 1);
  const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const re = new Float64Array(SIZE),
    im = new Float64Array(SIZE),
    half = SIZE / 2;
  const prev = new Float32Array(half),
    onset = new Float32Array(n),
    low = new Float32Array(n);
  const bands = BANDS.map(() => new Float32Array(n)),
    chroma = Array.from({ length: 12 }, () => new Float32Array(n));
  const hz = rate / SIZE;
  const bandOf = Int8Array.from({ length: half }, (_, i) => BANDS.findIndex(([a, b]) => i * hz >= a && i * hz < b));
  const note = Int8Array.from({ length: half }, (_, i) => (i * hz < 200 || i * hz > 2000 ? -1 : (((Math.round(12 * Math.log2((i * hz) / 440)) % 12) + 12) % 12)));
  for (let f = 0; f < n; f++) {
    const at = f * hop;
    for (let i = 0; i < SIZE; i++) {
      re[i] = samples[at + i] * window[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let i = 1; i < half; i++) {
      const mag = Math.log1p(100 * (Math.hypot(re[i], im[i]) / half));
      const rise = Math.max(0, mag - prev[i]);
      prev[i] = mag;
      onset[f] += rise;
      if (i * hz < 150) low[f] += rise;
      if (bandOf[i] >= 0) bands[bandOf[i]][f] += mag;
      if (note[i] >= 0) chroma[note[i]][f] += mag;
    }
    if (f % 2000 === 0) progress(f / n);
  }
  // Take away the slow part, so a loud passage does not outweigh a quiet one.
  const centre = (x) => {
    const w = Math.round(0.5 / step);
    const out = new Float32Array(x.length);
    let sum = 0;
    for (let i = -w; i < x.length; i++) {
      if (i + w < x.length) sum += x[i + w];
      if (i - w - 1 >= 0) sum -= x[i - w - 1];
      if (i >= 0) out[i] = Math.max(0, x[i] - sum / (Math.min(x.length - 1, i + w) - Math.max(0, i - w) + 1));
    }
    const sd = Math.sqrt(out.reduce((s, v) => s + v * v, 0) / Math.max(1, out.length)) || 1;
    return out.map((v) => v / sd);
  };
  // A frame's time is the middle of its window, less the lag of its rise.
  // Hats and noise fill far more bins than a kick does; the low end counts double,
  // so a busy off-beat does not pull the beat over.
  const all = centre(onset),
    bass = centre(low);
  return { step, offset: SIZE / 2 / rate - step, onset: all.map((v, i) => v + 2 * bass[i]), low: bass, bands, chroma, frames: n };
}

// Beat period in frames from the autocorrelation of the onsets, preferring 120 BPM.
export function beatPeriod({ onset, step }, { min = 70, max = 180 } = {}) {
  const lo = Math.floor(60 / max / step),
    hi = Math.ceil(60 / min / step);
  const top = hi * 4 + 2;
  const ac = new Float64Array(top + 2);
  for (let lag = lo; lag <= top; lag++) {
    let sum = 0;
    for (let i = lag; i < onset.length; i++) sum += onset[i] * onset[i - lag];
    ac[lag] = sum / Math.max(1, onset.length - lag);
  }
  const near = (x) => Math.max(ac[Math.floor(x)] || 0, ac[Math.ceil(x)] || 0);
  let best = 0,
    score = -1;
  for (let lag = lo; lag <= hi; lag += 0.25) {
    const bpm = 60 / (lag * step);
    const s = (near(lag) + 0.7 * near(lag * 2) + 0.5 * near(lag * 4)) * Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.8) ** 2);
    if (s > score) {
      score = s;
      best = lag;
    }
  }
  return score > 1e-6 ? best : 0;
}

// Dynamic-programming beat tracker (after Ellis, 2007): the chain of onsets that
// is strongest while staying close to the period, so it follows small drifts.
export function trackBeats({ onset }, period, tightness = 400) {
  const n = onset.length;
  if (!period || n < period * 2) return [];
  const score = new Float64Array(n),
    from = new Int32Array(n).fill(-1);
  const a = Math.round(period / 2),
    b = Math.round(period * 2);
  const cost = Float64Array.from({ length: b + 1 }, (_, d) => (d < a ? 0 : -tightness * Math.log(d / period) ** 2));
  for (let i = 0; i < n; i++) {
    let best = 0,
      at = -1;
    for (let d = a; d <= b && d <= i; d++) {
      const s = score[i - d] + cost[d];
      if (s > best) {
        best = s;
        at = i - d;
      }
    }
    score[i] = onset[i] + best;
    from[i] = at;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - b); i < n; i++) if (score[i] > score[end]) end = i;
  const beats = [];
  for (let i = end; i >= 0; i = from[i]) beats.push(i);
  return beats.reverse();
}

const slice = (x, a, b) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i];
  return s / Math.max(1, b - a);
};
// Which beat of four starts the bar: the one with the most bass and chord changes.
export function barPhase(f, beats, beatsPerBar = 4) {
  const score = new Array(beatsPerBar).fill(0);
  let before = null;
  for (let k = 0; k + 1 < beats.length; k++) {
    const notes = f.chroma.map((c) => slice(c, beats[k], beats[k + 1]));
    const len = Math.hypot(...notes) || 1;
    const unit = notes.map((x) => x / len);
    const change = before ? 1 - unit.reduce((s, x, i) => s + x * before[i], 0) : 0;
    before = unit;
    let hit = 0;
    for (let i = Math.max(0, beats[k] - 3); i <= beats[k] + 3 && i < f.low.length; i++) hit = Math.max(hit, f.low[i]);
    score[k % beatsPerBar] += hit + 20 * change;
  }
  return score.indexOf(Math.max(...score));
}

// Bars where the music changes: a checkerboard kernel over how alike the bars are.
export function sectionBars(rows, { kernel = 8, gap = 8 } = {}) {
  const n = rows.length;
  if (n < gap * 2) return [];
  const dims = rows[0].length;
  const mean = Array.from({ length: dims }, (_, d) => rows.reduce((s, r) => s + r[d], 0) / n);
  const sd = mean.map((m, d) => Math.sqrt(rows.reduce((s, r) => s + (r[d] - m) ** 2, 0) / n));
  // A band that hardly moves says nothing; scaling its noise up would drown the rest.
  const floor = Math.max(...sd) * 0.05 || 1;
  const x = rows.map((r) => r.map((v, d) => (v - mean[d]) / Math.max(sd[d], floor)));
  const near = (a, b) => Math.exp(-x[a].reduce((s, v, d) => s + (v - x[b][d]) ** 2, 0) / dims);
  const novelty = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const w = Math.min(kernel, i, n - i);
    if (w < 2) continue;
    let same = 0,
      cross = 0;
    for (let a = 1; a <= w; a++)
      for (let b = 0; b < w; b++) {
        cross += near(i - a, i + b);
        same += (near(i - a, i - 1 - b) + near(i + a - 1, i + b)) / 2;
      }
    novelty[i] = Math.max(0, (same - cross) / (w * w)) * Math.sqrt(w / kernel);
  }
  const order = novelty.map((v, i) => [v, i]).filter(([v]) => v > 0.12).sort((a, b) => b[0] - a[0]);
  const out = [];
  for (const [, i] of order) if (i >= gap / 2 && n - i >= gap / 2 && out.every((k) => Math.abs(k - i) >= gap)) out.push(i);
  return out.sort((a, b) => a - b);
}

/** { bpm, beats: [s], bars: [s], sections: [{ time, name, energy }], duration } */
export function analyseTrack(samples, rate, { beatsPerBar = 4, min, max, progress = () => {} } = {}) {
  const duration = samples.length / rate;
  const f = trackFeatures(samples, rate, (p) => progress(p * 0.9));
  const period = beatPeriod(f, { min, max });
  const frames = trackBeats(f, period);
  if (frames.length < 8) return { bpm: null, beats: [], bars: [], sections: [{ time: 0, name: 'Part 1', energy: 1 }], duration };
  const seconds = (i) => Math.max(0, Math.round((i * f.step + f.offset) * 1000) / 1000);
  const beats = frames.map(seconds);
  // The median gap, refined over the whole steady stretch.
  const gaps = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b);
  const median = gaps[gaps.length >> 1];
  const steady = gaps.filter((g) => Math.abs(g - median) < median * 0.1);
  const bpm = Math.round((60 / (steady.reduce((s, g) => s + g, 0) / steady.length)) * 100) / 100;
  const phase = barPhase(f, frames, beatsPerBar);
  const barFrames = frames.filter((_, i) => i % beatsPerBar === phase);
  const rows = barFrames.slice(0, -1).map((a, k) => [...f.bands.map((b) => slice(b, a, barFrames[k + 1])), ...f.chroma.map((c) => slice(c, a, barFrames[k + 1]) * 0.5)]);
  const cuts = [0, ...sectionBars(rows, { gap: 8 })];
  const energy = cuts.map((a, k) => {
    const part = rows.slice(a, cuts[k + 1] ?? rows.length);
    return part.reduce((s, r) => s + r.slice(0, BANDS.length).reduce((x, y) => x + y, 0), 0) / Math.max(1, part.length);
  });
  const loud = Math.max(...energy) || 1,
    quiet = Math.min(...energy);
  const sections = cuts.map((bar, k) => {
    const e = energy[k] / loud;
    const level = cuts.length < 2 || loud - quiet < loud * 0.1 ? '' : e > 0.92 ? ' (full)' : energy[k] < quiet + (loud - quiet) * 0.35 ? ' (quiet)' : '';
    return { time: k ? seconds(barFrames[bar]) : 0, name: 'Part ' + (k + 1) + level, energy: Math.round(e * 100) / 100 };
  });
  progress(1);
  return { bpm, beats, bars: barFrames.map(seconds), sections, duration };
}

const cell = (s) => (/[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
/** Beats, bars and sections as rows other programs (and Import markers) read. */
export function analysisCsv({ sections, bars, beats }, all = false) {
  const rows = sections.map((s) => [s.time, s.name, 'section']);
  if (all) {
    const starts = new Set(bars);
    let bar = 0;
    for (const b of beats) rows.push([b, starts.has(b) ? 'Bar ' + ++bar : 'Beat', starts.has(b) ? 'bar' : 'beat']);
    rows.sort((a, b) => a[0] - b[0]);
  }
  return ['time,name,kind', ...rows.map(([t, n, k]) => [t.toFixed(3), cell(n), k].join(','))].join('\r\n') + '\r\n';
}
