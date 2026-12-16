// Pure helpers for tunable audio analysis: band edges, attack/release envelopes
// and onset ("hit") detection. Kept free of Web Audio so they can be unit tested.

export const FFT_SIZES = [512, 1024, 2048, 4096, 8192];

// Clean crossover frequencies: ascending, inside the audible range, at least a
// small gap apart so each band covers at least one FFT bin.
export function crossovers(low = 250, high = 2500, top = 12000, nyquist = 24000) {
  const lo = Math.min(Math.max(20, low), nyquist / 4);
  const hi = Math.min(Math.max(lo * 1.25, high), nyquist / 2);
  const tp = Math.min(Math.max(hi * 1.25, top), nyquist);
  return [lo, hi, tp];
}

// FFT bin index for a frequency, clamped to [1, bins - 1].
export function binAt(hz, fftSize, sampleRate, bins = fftSize / 2) {
  return Math.min(bins - 1, Math.max(1, Math.round((hz * fftSize) / sampleRate)));
}

// Bin ranges [start, end) for bass, mid and treble.
export function bandRanges(edges, fftSize, sampleRate) {
  const bins = fftSize / 2;
  const [lo, hi, top] = edges.map((hz) => binAt(hz, fftSize, sampleRate, bins));
  return {
    bass: [1, Math.max(2, lo)],
    mid: [lo, Math.max(lo + 1, hi)],
    treble: [hi, Math.max(hi + 1, top)],
  };
}

// One-pole follower with separate rise (attack) and fall (release) coefficients.
// 0 follows instantly; values near 1 move slowly.
export function envelope(previous, target, attack, release) {
  const k = target > previous ? attack : release;
  return previous * k + target * (1 - k);
}

// Onset detection on a level stream: a hit fires when the level jumps above
// its recent average by the sensitivity ratio, with a short refractory period.
// The returned value decays from 1 towards 0 so scenes can use it directly.
export function createOnsetDetector() {
  let average = 0,
    hit = 0,
    lastHit = -Infinity,
    presence = 0,
    count = 0;
  return function detect(level, now, { sensitivity = 1.5, refractory = 0.12, decay = 0.88, window = 4 } = {}) {
    // Average over roughly `window` seconds of frames at about 60 fps.
    const alpha = 1 / Math.max(2, window * 60);
    average = count++ ? average * (1 - alpha * 6) + level * alpha * 6 : level;
    presence = presence * (1 - alpha) + level * alpha;
    let fired = false;
    if (level > 0.04 && level > average * sensitivity && now - lastHit >= refractory) {
      hit = 1;
      lastHit = now;
      fired = true;
    } else hit *= decay;
    return { hit, fired, presence: Math.min(1, presence * 1.6) };
  };
}

// Fixed bands that LFOs can follow beside the adjustable bass, mid and treble.
export const EXTRA_BANDS = {
  sub: [20, 60],
  lowMid: [250, 500],
  highMid: [2000, 4000],
  air: [8000, 16000],
};

// Mean level 0..1 of the FFT bins between two frequencies.
export function bandLevel(bins, lowHz, highHz, fftSize, sampleRate) {
  const count = bins.length;
  const start = binAt(lowHz, fftSize, sampleRate, count);
  const end = Math.max(start + 1, Math.min(count, binAt(highHz, fftSize, sampleRate, count)));
  let sum = 0;
  for (let i = start; i < end; i++) sum += bins[i];
  return sum / ((end - start) * 255);
}

// Log-frequency spectrum for shaders: `out.length` bands spaced evenly in pitch
// from lowHz to highHz, each the loudest FFT bin it covers. A band narrower than
// one bin reads the nearest bin, so low bands repeat a bin instead of showing gaps.
export const LOG_BANDS = 64;
export const HISTORY_ROWS = 64;
export function logSpectrum(bins, fftSize, sampleRate, out = new Uint8Array(LOG_BANDS), lowHz = 30, highHz = 16000) {
  const count = bins.length;
  const top = Math.min(highHz, sampleRate / 2);
  const ratio = top / lowHz;
  const hzPerBin = sampleRate / fftSize;
  for (let b = 0; b < out.length; b++) {
    const from = (lowHz * Math.pow(ratio, b / out.length)) / hzPerBin;
    const to = (lowHz * Math.pow(ratio, (b + 1) / out.length)) / hzPerBin;
    // Bins whose centre falls inside the band, or else the nearest one.
    let start = Math.ceil(from);
    let end = Math.min(count, Math.ceil(to));
    if (end <= start) {
      start = Math.min(count - 1, Math.round((from + to) / 2));
      end = start + 1;
    }
    let peak = 0;
    for (let i = start; i < end; i++) if (bins[i] > peak) peak = bins[i];
    out[b] = peak;
  }
  return out;
}

// Scrolling spectrum history: row 0 is the newest frame, the last row the oldest.
export function pushHistory(history, row) {
  history.copyWithin(row.length, 0, history.length - row.length);
  history.set(row, 0);
  return history;
}
