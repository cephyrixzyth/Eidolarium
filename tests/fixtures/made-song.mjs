// Made-up music for tests: chords, a tune and drums, different for each seed.
const random = (s) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export function madeSong(seed, seconds = 40, rate = 22050) {
  const r = random(seed * 7919 + 1),
    beat = 60 / (90 + r() * 60),
    out = new Float32Array(rate * seconds),
    root = Math.floor(r() * 12),
    scale = [0, 2, 3, 5, 7, 8, 10].map((x) => x + root),
    chords = Array.from({ length: 4 }, () => Math.floor(r() * 7));
  const note = (at, length, midi, gain) => {
    const start = Math.floor(at * rate),
      n = Math.min(out.length - start, Math.floor(length * rate));
    for (let h = 1; h <= 4; h++) {
      const w = (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * h) / rate;
      for (let i = 0; i < n; i++) out[start + i] += (gain / h) * Math.sin(w * i) * Math.exp((-3 * i) / n) * Math.min(1, i / 100);
    }
  };
  for (let t = 0, k = 0; t < seconds - 1; t += beat / 2, k++) {
    const c = chords[Math.floor(k / 8) % 4];
    if (k % 8 === 0) for (const d of [0, 2, 4]) note(t, beat * 4, 48 + scale[(c + d) % 7] + (c + d >= 7 ? 12 : 0), 0.12);
    if (r() < 0.7) note(t, beat * (r() < 0.5 ? 0.5 : 1), 60 + scale[Math.floor(r() * 7)] + 12 * Math.floor(r() * 2), 0.15);
    const start = Math.floor(t * rate);
    for (let i = 0; i < rate / 30 && start + i < out.length; i++) out[start + i] += 0.1 * (r() * 2 - 1) * Math.exp((-i * 120) / rate);
  }
  return out;
}
/** The same music in a room: echoes, dull treble and noise. */
export function inRoom(x, seed = 1, noise = 0.05) {
  const r = random(seed),
    out = new Float32Array(x.length);
  for (let i = 0, low = 0; i < x.length; i++) {
    low += 0.5 * (x[i] + 0.4 * (x[i - 750] || 0) + 0.3 * (x[i - 1850] || 0) - low);
    out[i] = Math.tanh(1.5 * low) + (r() * 2 - 1) * noise;
  }
  return out;
}
export function wav(x, rate = 22050) {
  const out = Buffer.alloc(44 + x.length * 2);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + x.length * 2, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36);
  out.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32000), 44 + i * 2));
  return out;
}
