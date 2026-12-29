// Splits a song into drums, bass, voice and the rest without a model, in a few
// seconds. Every short moment is taken apart into frequencies. What stands out
// upwards (a click, a hit) is drums; what stands out sideways (a held note) is
// music, and that is divided by pitch and by how much it sits in the middle of
// the stereo picture, where singers are. It is a rough split, made for driving
// pictures. For clean parts there is Demucs (stem_split.py).
import { fft } from './offline-audio.js';
import { createLevelMeter } from './stems.js';

export const PARTS = ['drums', 'bassline', 'voice', 'rest'];
const SIZE = 2048,
  HOP = SIZE / 4,
  BINS = SIZE / 2 + 1,
  SIDE = 8, // moments on each side for the held notes, bins on each side for the hits
  BLOCK = 128;

const ramp = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));

/** The middle value of a window that slides over `n` values; read(i) gives them, write(i, v) takes the result. */
export function slidingMedian(n, side, read, write) {
  const win = new Float32Array(side * 2 + 1);
  let size = 0;
  const place = (v) => {
    let lo = 0,
      hi = size;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (win[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const add = (v) => {
    const at = place(v);
    win.copyWithin(at + 1, at, size++);
    win[at] = v;
  };
  const drop = (v) => {
    const at = place(v);
    win.copyWithin(at, at + 1, size--);
  };
  for (let i = 0; i < Math.min(side, n); i++) add(read(i));
  for (let i = 0; i < n; i++) {
    if (i + side < n) add(read(i + side));
    if (i - side > 0) drop(read(i - side - 1));
    write(i, win[size >> 1]);
  }
}

/**
 * channels: one or two Float32Arrays. onPart(part, [left, right], from) gets
 * finished stretches of sound in order. Answers the level curves by part.
 */
export function splitSong(channels, sampleRate, { onProgress = () => {}, onPart = null } = {}) {
  const left = channels[0],
    right = channels[1] || channels[0],
    length = left.length,
    frames = Math.ceil(length / HOP) + 3;
  const hann = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const hz = (b) => (b * sampleRate) / SIZE;
  const low = Float32Array.from({ length: BINS }, (_, b) => 1 - ramp(hz(b), 170, 260)),
    sung = Float32Array.from({ length: BINS }, (_, b) => ramp(hz(b), 130, 220) * (1 - ramp(hz(b), 5000, 9000)));
  const span = BLOCK + SIDE * 2;
  // Spectra of the moments in this block and its neighbours, left and right packed in one.
  const re = Array.from({ length: span }, () => new Float32Array(SIZE)),
    im = Array.from({ length: span }, () => new Float32Array(SIZE)),
    loud = Array.from({ length: span }, () => new Float32Array(BINS)),
    held = Array.from({ length: BLOCK }, () => new Float32Array(BINS)),
    hits = new Float32Array(BINS);
  const wr = new Float32Array(SIZE),
    wi = new Float32Array(SIZE);
  const meters = Object.fromEntries(PARTS.map((p) => [p, createLevelMeter(sampleRate)]));
  // Sound still being added up: frames overlap by three quarters.
  const tail = Object.fromEntries(PARTS.map((p) => [p, [new Float32Array(BLOCK * HOP + SIZE), new Float32Array(BLOCK * HOP + SIZE)]]));

  function analyse(frame, k) {
    const r = re[k],
      i = im[k],
      m = loud[k],
      from = (frame - 3) * HOP;
    if (frame < 0 || frame >= frames) {
      r.fill(0);
      i.fill(0);
      m.fill(0);
      return;
    }
    for (let n = 0; n < SIZE; n++) {
      const at = from + n,
        w = at >= 0 && at < length ? hann[n] : 0;
      r[n] = w ? left[at] * w : 0;
      i[n] = w ? right[at] * w : 0;
    }
    fft(r, i);
    for (let b = 0; b < BINS; b++) {
      const c = (SIZE - b) % SIZE;
      const lr = r[b] + r[c],
        li = i[b] - i[c],
        rr = i[b] + i[c],
        ri = r[c] - r[b];
      m[b] = (Math.hypot(lr, li) + Math.hypot(rr, ri)) / 2;
    }
  }

  const masks = Object.fromEntries(PARTS.map((p) => [p, new Float32Array(BINS)]));
  function separate(j) {
    const k = j + SIDE,
      r = re[k],
      i = im[k],
      m = loud[k];
    slidingMedian(BINS, SIDE, (b) => m[b], (b, v) => (hits[b] = v));
    for (let b = 0; b < BINS; b++) {
      const c = (SIZE - b) % SIZE,
        lr = r[b] + r[c],
        li = i[b] - i[c],
        rr = i[b] + i[c],
        ri = r[c] - r[b];
      const h = held[j][b] ** 2,
        p = hits[b] ** 2,
        all = h + p;
      const drum = all > 1e-12 ? p / all : 0.5;
      // 1 when both sides carry the same, less the further to one side.
      const power = lr * lr + li * li + rr * rr + ri * ri,
        middle = power > 1e-12 ? Math.max(0, (2 * (lr * rr + li * ri)) / power) : 0;
      const bass = (1 - drum) * low[b],
        voice = (1 - drum - bass) * sung[b] * middle ** 4;
      masks.drums[b] = drum;
      masks.bassline[b] = bass;
      masks.voice[b] = voice;
      masks.rest[b] = Math.max(0, 1 - drum - bass - voice);
    }
    for (const part of PARTS) {
      const mask = masks[part];
      // The same share of both sides, so the packed spectrum is scaled as it is.
      // An inverse transform is a forward one with the two halves swapped.
      for (let n = 0; n < SIZE; n++) {
        const g = mask[n < BINS ? n : SIZE - n];
        wr[n] = i[n] * g;
        wi[n] = r[n] * g;
      }
      fft(wr, wi);
      const [L, R] = tail[part],
        at = j * HOP;
      for (let n = 0; n < SIZE; n++) {
        const w = hann[n] / (SIZE * 1.5);
        L[at + n] += wi[n] * w;
        R[at + n] += wr[n] * w;
      }
    }
  }

  for (let k = 0; k < SIDE * 2; k++) analyse(k - SIDE, k);
  for (let start = 0; start < frames; start += BLOCK) {
    for (let k = SIDE * 2; k < span; k++) analyse(start - SIDE + k, k);
    for (let b = 0; b < BINS; b++) slidingMedian(span, SIDE, (k) => loud[k][b], (k, v) => k >= SIDE && k < SIDE + BLOCK && (held[k - SIDE][b] = v));
    for (let j = 0; j < BLOCK && start + j < frames; j++) separate(j);
    // Everything before the next block's first frame is complete.
    const from = (start - 3) * HOP,
      skip = Math.max(0, -from),
      end = Math.min(BLOCK * HOP, length - from);
    for (const part of PARTS) {
      const planes = tail[part];
      if (end > skip) {
        const done = planes.map((p) => p.slice(skip, end));
        meters[part].add(done);
        onPart?.(part, done, from + skip);
      }
      for (const p of planes) {
        p.copyWithin(0, BLOCK * HOP);
        p.fill(0, SIZE);
      }
    }
    // Keep the moments that the next block needs around it.
    for (const ring of [re, im, loud]) ring.unshift(...ring.splice(BLOCK));
    onProgress(Math.min(1, (start + BLOCK) / frames));
  }
  return Object.fromEntries(PARTS.map((p) => [p, meters[p].finish()]));
}
