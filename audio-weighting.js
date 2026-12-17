// Frequency weighting for the analyser, so band levels follow how loud a sound
// seems rather than its raw energy: A (quiet listening), C (loud, flatter),
// D (aircraft noise, emphasises 2-8 kHz) and ITU-R 468 (broadcast noise).
// Curves are the standard formulas, normalised to 0 dB at 1 kHz.

export const WEIGHTINGS = [
  ['none', 'None (flat)'],
  ['A', 'A-weighting'],
  ['C', 'C-weighting'],
  ['D', 'D-weighting'],
  ['468', 'ITU-R 468'],
];

function raw(type, f) {
  const f2 = f * f;
  if (type === 'A') {
    return (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  }
  if (type === 'C') return (12194 ** 2 * f2) / ((f2 + 20.6 ** 2) * (f2 + 12194 ** 2));
  if (type === 'D') {
    const h = ((1037918.48 - f2) ** 2 + 1080768.16 * f2) / ((9837328 - f2) ** 2 + 11723776 * f2);
    return (f / 6.8966888496476e-5) * Math.sqrt(h / ((f2 + 79919.29) * (f2 + 1345600)));
  }
  if (type === '468') {
    const h1 = -4.737338981378384e-24 * f ** 6 + 2.04382833606125e-15 * f ** 4 - 1.363894795463638e-7 * f2 + 1;
    const h2 = 1.306612257412824e-19 * f ** 5 - 2.118150887518656e-11 * f ** 3 + 5.559488023498642e-4 * f;
    return (1.246332637532143e-4 * f) / Math.sqrt(h1 * h1 + h2 * h2);
  }
  return 1;
}

// Gain in dB at `hz`, 0 at 1 kHz.
export function weightingDb(type, hz) {
  if (type === 'none' || !(hz > 0)) return 0;
  return 20 * Math.log10(raw(type, hz) / raw(type, 1000));
}

// Per-bin offsets in byte steps for an AnalyserNode's byte spectrum, which maps
// minDecibels..maxDecibels to 0..255. Cached per shape.
const cache = new Map();
export function weightingTable(type, bins, sampleRate, dbRange = 70) {
  if (type === 'none') return null;
  const key = type + ':' + bins + ':' + sampleRate + ':' + dbRange;
  if (cache.has(key)) return cache.get(key);
  const table = new Float32Array(bins);
  const hzPerBin = sampleRate / 2 / bins;
  for (let i = 0; i < bins; i++) table[i] = (Math.max(-60, weightingDb(type, (i + 0.5) * hzPerBin)) * 255) / dbRange;
  cache.set(key, table);
  return table;
}

// Applies a table to a byte spectrum in place.
export function applyWeighting(bins, table) {
  if (!table) return bins;
  for (let i = 0; i < bins.length; i++) bins[i] = Math.max(0, Math.min(255, bins[i] + table[i]));
  return bins;
}
