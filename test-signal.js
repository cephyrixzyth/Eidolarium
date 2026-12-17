// A scripted test signal for auditioning a scene's audio reactions without
// music (like Milkwave's audio test): a 24-second loop at 120 BPM.
//   0-4 s   kick on every beat
//   4-8 s   kick and snare (snare on beats 2 and 4)
//   8-12 s  kick, snare and eighth-note hats
//  12-16 s  a sweep from 40 Hz to 16 kHz, so each band lights in turn
//  16-20 s  full groove with a held bass note
//  20-24 s  silence, to check what a scene does when the music stops
// It fills a byte spectrum and waveform as an analyser would, so band levels,
// drum triggers, hits and the log spectrum all respond as to real audio.
import { binAt } from './audio-analysis.js';

export const TEST_LOOP = 24;
export const TEST_SECTIONS = [
  [0, 'Kick'],
  [4, 'Kick and snare'],
  [8, 'Kick, snare and hats'],
  [12, 'Frequency sweep'],
  [16, 'Full groove'],
  [20, 'Silence'],
];

export const testSection = (t) => {
  const x = ((t % TEST_LOOP) + TEST_LOOP) % TEST_LOOP;
  return TEST_SECTIONS.findLast(([at]) => x >= at)[1];
};

function bump(bins, hz, amount, width, fft, rate) {
  const c = binAt(hz, fft, rate, bins.length);
  for (let i = Math.max(0, c - width); i <= Math.min(bins.length - 1, c + width); i++) {
    const v = amount * (1 - Math.abs(i - c) / (width + 1));
    if (v > bins[i]) bins[i] = Math.min(255, Math.round(v));
  }
}
function band(bins, lo, hi, amount, fft, rate) {
  const a = binAt(lo, fft, rate, bins.length),
    b = Math.min(bins.length - 1, binAt(hi, fft, rate, bins.length));
  for (let i = a; i <= b; i++) if (amount > bins[i]) bins[i] = Math.min(255, Math.round(amount));
}

// Fills `bins` (byte spectrum) and `waveform` for time t (seconds); returns
// the overall level 0..1.
export function renderTestSignal(t, bins, waveform, rate = 44100) {
  const fft = bins.length * 2;
  const x = ((t % TEST_LOOP) + TEST_LOOP) % TEST_LOOP;
  bins.fill(0);
  const beat = (x * 2) % 1; // 120 BPM: two beats a second
  const beatN = Math.floor(x * 2) % 4;
  const eighth = (x * 4) % 1;
  const decay = (p, k) => Math.exp(-p * k);
  const groove = x < 12 || (x >= 16 && x < 20);
  let level = 0;
  if (groove) {
    const kick = decay(beat, 9);
    bump(bins, 55, 250 * kick, 3, fft, rate);
    level = Math.max(level, 0.7 * kick);
    if (x >= 4 && (beatN === 1 || beatN === 3)) {
      const snare = decay(beat, 12);
      band(bins, 180, 280, 220 * snare, fft, rate);
      band(bins, 1500, 5000, 200 * snare, fft, rate);
      level = Math.max(level, 0.55 * snare);
    }
    if (x >= 8) {
      const hat = decay(eighth, 20);
      band(bins, 7000, 14000, 210 * hat, fft, rate);
      level = Math.max(level, 0.3 * hat);
    }
    if (x >= 16) {
      bump(bins, 90, 170, 4, fft, rate);
      band(bins, 400, 1200, 90, fft, rate);
      level = Math.max(level, 0.4);
    }
  } else if (x < 16) {
    const p = (x - 12) / 4;
    const hz = 40 * Math.pow(16000 / 40, p);
    bump(bins, hz, 240, 6, fft, rate);
    level = 0.5;
  }
  for (let i = 0; i < waveform.length; i++) waveform[i] = 128 + Math.round(level * 90 * Math.sin(i * 0.09 + t * 40));
  return level;
}
