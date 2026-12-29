// Kick, snare and hat triggers, and the audio reaction delay. Pure logic over
// FFT bins, so it runs the same on live input and in tests.
import { bandLevel, createOnsetDetector } from './audio-analysis.js';
import { STRUCTURE_KEYS } from './music-structure.js';
import { TONE_KEYS } from './music-tones.js';

// Frequency regions each drum stands out in. The snare is its crack (the
// noisy 1.5-5 kHz burst) weighed with its body; the hat is the top octave.
export const DRUMS = {
  kick: [[40, 120]],
  snare: [[180, 280], [1500, 5000]],
  hat: [[7000, 14000]],
};
export const DRUM_NAMES = Object.keys(DRUMS);

// Returns detect(bins, fftSize, sampleRate, t, sensitivity) → { kick, snare,
// hat } decaying from 1 on each hit, plus `fired`, the drums that hit now.
export function createDrumDetector() {
  const onsets = Object.fromEntries(DRUM_NAMES.map((d) => [d, createOnsetDetector()]));
  const state = { kick: 0, snare: 0, hat: 0, fired: [] };
  return function detect(bins, fftSize, sampleRate, t, sensitivity = 1.5) {
    state.fired = [];
    for (const name of DRUM_NAMES) {
      const bands = DRUMS[name].map(([lo, hi]) => bandLevel(bins, lo, hi, fftSize, sampleRate));
      // Snare: both its body and crack must be present, so a bass note alone does not fire it.
      const level = name === 'snare' ? Math.min(bands[0], bands[1]) : bands[0];
      const o = onsets[name](level, t, {
        sensitivity,
        refractory: name === 'hat' ? 0.06 : 0.1,
        decay: name === 'hat' ? 0.8 : 0.86,
      });
      state[name] = o.hit;
      if (o.fired) state.fired.push(name);
    }
    return state;
  };
}

// Fields of an analysis frame worth delaying (the arrays are left live).
export const DELAYED = ['level', 'bass', 'mid', 'treble', 'hit', 'presence', 'sub', 'lowMid', 'highMid', 'air', 'kick', 'snare', 'hat', ...STRUCTURE_KEYS, ...TONE_KEYS];

// Delays audio reactions by `ms`, for a sound system that is heard later than
// the picture is seen (delay towers, a long wireless chain, streaming). Keeps
// up to two seconds of frames; returns the frame from `ms` ago.
export function createAudioDelay(max = 2000) {
  const frames = [];
  let lastKey,
    pick = null;
  // key identifies the analysis frame: several readers in one frame share one push.
  return function delay(signal, now, ms, key = now) {
    if (!(ms > 0)) {
      frames.length = 0;
      lastKey = undefined;
      return signal;
    }
    if (key === lastKey && pick) {
      for (const k of DELAYED) if (k in pick) signal[k] = pick[k];
      return signal;
    }
    lastKey = key;
    const frame = { at: now };
    for (const k of DELAYED) frame[k] = signal[k];
    frames.push(frame);
    while (frames.length && now - frames[0].at > max) frames.shift();
    pick = null;
    for (let i = frames.length - 1; i >= 0; i--)
      if (now - frames[i].at >= ms) {
        pick = frames[i];
        break;
      }
    if (!pick) pick = frames[0];
    for (const k of DELAYED) if (k in pick) signal[k] = pick[k];
    return signal;
  };
}
