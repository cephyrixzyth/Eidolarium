// Knows a song by its sound. Each song is a set of landmarks: pairs of
// loud points in its spectrum with the time between them. A few seconds of
// what is playing give landmarks too, and the song in which many of them lie at
// the same distances is the one that is on. Pure; song-ear-ui.js has the panel.
import { fft } from './offline-audio.js';

export const RATE = 8000; // enough for the points, which lie below 3 kHz
export const HOP = 256;
export const MAX_SONGS = 4000;
const SIZE = 1024,
  LOW = 20,
  HIGH = 400, // bins: 156 Hz to 3.1 kHz
  NEAR_BINS = 10,
  NEAR_FRAMES = 5,
  LONGEST = 63, // frames between the two points of a pair
  WIDEST = 63; // bins between them
export const FRAME = HOP / RATE;

/** Mono sound at 8 kHz. `speed` above 1 plays it faster and higher, as a turntable does. */
export function toEar(planes, rate, speed = 1) {
  const from = planes[0].length,
    step = (rate * speed) / RATE,
    out = new Float32Array(Math.max(0, Math.floor((from - 1) / step)));
  // Two gentle low-passes keep what lies above 4 kHz from folding down.
  const k = 1 - Math.exp((-2 * Math.PI * 3300) / rate);
  let a = 0,
    b = 0,
    before = 0,
    next = 0;
  for (let i = 0; i < from && next < out.length; i++) {
    let x = 0;
    for (const p of planes) x += p[i];
    a += (x / planes.length - a) * k;
    before = b;
    b += (a - b) * k;
    while (next < out.length && next * step <= i) {
      const f = next * step - (i - 1);
      out[next++] = before + (b - before) * Math.max(0, f);
    }
  }
  return out;
}

const WINDOW = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));

/** The loud points: [{ t, f, v }] in order of time, at most `each` in a second. */
export function points(sound, each = 10) {
  const frames = Math.max(0, Math.floor((sound.length - SIZE) / HOP) + 1),
    bins = HIGH - LOW,
    levels = new Float32Array(frames * bins),
    re = new Float64Array(SIZE),
    im = new Float64Array(SIZE);
  let top = 0;
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < SIZE; i++) re[i] = sound[t * HOP + i] * WINDOW[i];
    im.fill(0);
    fft(re, im);
    for (let f = 0; f < bins; f++) {
      const v = Math.hypot(re[f + LOW], im[f + LOW]);
      levels[t * bins + f] = v;
      if (v > top) top = v;
    }
  }
  if (top < 0.05) return []; // silence
  // The highest within reach, in both directions: first along the frequencies, then along the time.
  const wide = new Float32Array(levels.length);
  for (let t = 0; t < frames; t++)
    for (let f = 0; f < bins; f++) {
      let m = 0;
      for (let g = Math.max(0, f - NEAR_BINS); g <= Math.min(bins - 1, f + NEAR_BINS); g++) m = Math.max(m, levels[t * bins + g]);
      wide[t * bins + f] = m;
    }
  const floor = top * 0.003,
    second = Math.round(1 / FRAME),
    out = [];
  let part = [];
  for (let t = 0; t < frames; t++) {
    for (let f = 0; f < bins; f++) {
      const v = levels[t * bins + f];
      if (v < floor || v < wide[t * bins + f]) continue;
      let peak = true;
      for (let u = Math.max(0, t - NEAR_FRAMES); peak && u <= Math.min(frames - 1, t + NEAR_FRAMES); u++)
        if (u !== t && wide[u * bins + f] > v) peak = false;
      // High notes are quieter, so they get a head start.
      if (peak) part.push({ t, f, v: v * Math.sqrt(f + LOW) });
    }
    if ((t + 1) % second === 0 || t === frames - 1) {
      part.sort((a, b) => b.v - a.v);
      out.push(...part.slice(0, each).sort((a, b) => a.t - b.t || a.f - b.f));
      part = [];
    }
  }
  return out;
}

const key = (f, df, dt) => (f << 13) | ((df + 64) << 6) | dt;

/** Landmarks of points: { keys, times }, each point paired with the next `fan` within reach. */
export function landmarks(list, fan = 4) {
  const keys = [],
    times = [];
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    let found = 0;
    for (let j = i + 1; j < list.length && found < fan; j++) {
      const b = list[j],
        dt = b.t - a.t,
        df = b.f - a.f;
      if (dt > LONGEST) break;
      if (dt < 2 || Math.abs(df) > WIDEST) continue;
      keys.push(key(a.f, df, dt));
      times.push(a.t);
      found++;
    }
  }
  return { keys: Uint32Array.from(keys), times: Uint32Array.from(times) };
}
/** Everything kept of a song. */
export const songPrint = (planes, rate) => landmarks(points(toEar(planes, rate)));

const KEYS = 1 << 22;
/** Songs in one table, to look landmarks up in. songs: [{ keys, times }]. */
export function songIndex(songs) {
  const starts = new Uint32Array(KEYS + 1);
  for (const s of songs) for (const k of s.keys) starts[k + 1]++;
  for (let k = 0; k < KEYS; k++) starts[k + 1] += starts[k];
  const total = starts[KEYS],
    song = new Uint16Array(total),
    time = new Uint32Array(total),
    at = starts.slice(0, KEYS);
  songs.forEach((s, n) => {
    for (let i = 0; i < s.keys.length; i++) {
      const place = at[s.keys[i]]++;
      song[place] = n;
      time[place] = s.times[i];
    }
  });
  return { starts, song, time, count: songs.length };
}

const SLOPES = Array.from({ length: 17 }, (_, i) => 0.92 + i * 0.01);
/** Looks a few seconds of sound (from toEar) up. Null, or { song, at, score, second }:
 * `at` is where in the song the sound began, in seconds. */
export function findSong(index, sound, least = 9) {
  const { keys, times } = landmarks(points(sound, 20), 8),
    hits = new Map(); // song: [times in the song, times here, ...]
  for (let i = 0; i < keys.length; i++) {
    const f = keys[i] >> 13,
      df = ((keys[i] >> 6) & 127) - 64,
      dt = keys[i] & 63;
    // The notes are a little off when the point fell between two bins or frames.
    for (let a = f - 1; a <= f + 1; a++)
      for (let b = df - 1; b <= df + 1; b++)
        for (let c = dt - 1; c <= dt + 1; c++) {
          if (a < 0 || a >= HIGH - LOW || Math.abs(b) > WIDEST || c < 2 || c > LONGEST) continue;
          const k = key(a, b, c);
          for (let p = index.starts[k]; p < index.starts[k + 1]; p++) {
            const s = index.song[p];
            if (!hits.has(s)) hits.set(s, []);
            hits.get(s).push(index.time[p], times[i]);
          }
        }
  }
  let best = null,
    second = 0;
  for (const [song, list] of hits) {
    if (list.length / 2 < Math.max(least, best ? second : 0)) continue;
    let score = 0,
      at = 0;
    // A song at another tempo and the same pitch drifts, so a few tempos are tried.
    for (const slope of SLOPES) {
      const bins = new Map();
      for (let i = 0; i < list.length; i += 2) {
        const bin = Math.round((list[i] - list[i + 1] * slope) / 2);
        let here = bins.get(bin);
        if (!here) bins.set(bin, (here = new Set()));
        here.add(list[i + 1]); // Each moment counts once, however many pairs start there.
      }
      for (const [bin, here] of bins) {
        const size = here.size + (bins.get(bin + 1)?.size || 0) * 0.5 + (bins.get(bin - 1)?.size || 0) * 0.5 + (slope === 1 ? 0.25 : 0);
        if (size > score) {
          score = size;
          at = bin * 2;
        }
      }
    }
    if (!best || score > best.score) {
      second = best?.score || 0;
      best = { song, at: at * FRAME, score };
    } else if (score > second) second = score;
  }
  return best && best.score >= least && best.score >= second * 1.6 ? { ...best, second } : null;
}

// Turntables and players change pitch and tempo together. The usual speed is tried most often.
export const SPEEDS = [1, 1.02, 0.98, 1.04, 0.96, 1.06, 0.94, 1.08, 0.92];

/** Listens on: push() sound, and look() now and then. */
export function createEar(seconds = 10) {
  let held = [],
    length = 0,
    rate = 0,
    turn = 0,
    speed = 1,
    heard = 0, // seconds since the start
    last = null;
  return {
    push(planes, sampleRate) {
      if (sampleRate !== rate) {
        held = [];
        length = 0;
        rate = sampleRate;
      }
      const mono = new Float32Array(planes[0].length);
      for (const p of planes) for (let i = 0; i < mono.length; i++) mono[i] += p[i] / planes.length;
      held.push(mono);
      length += mono.length;
      heard += mono.length / rate;
      while (length - held[0].length >= seconds * rate) length -= held.shift().length;
    },
    get ready() {
      return rate > 0 && length >= 4 * rate;
    },
    clear() {
      held = [];
      length = 0;
      last = null;
    },
    /** { song, position (now, in seconds), speed } once it is sure, else null. */
    look(index) {
      if (!this.ready || !index.count) return null;
      const all = new Float32Array(length);
      let at = 0;
      for (const part of held) {
        all.set(part, at);
        at += part.length;
      }
      // The speed that worked last, the usual one, and two others in turn.
      const others = SPEEDS.filter((s) => s !== speed && s !== 1),
        tries = [...new Set([speed, 1, others[turn++ % others.length], others[turn++ % others.length]])];
      let found = null;
      for (const s of tries) {
        // A right answer gains about three points a second; chance finds more when more speeds are tried.
        const hit = findSong(index, toEar([all], rate, 1 / s), Math.max(9, (1.7 * length) / rate) * (s === 1 ? 1 : 1.25));
        if (hit && (!found || hit.score > found.score)) found = { ...hit, speed: s };
        if (hit && s === speed && hit.score > 20) break;
      }
      if (!found) {
        last = null;
        return null;
      }
      speed = found.speed;
      const position = found.at + (length / rate) * found.speed,
        gone = last ? heard - last.heard : 0,
        // Another look has to find the same song, further on by as long as it took.
        again = last?.song === found.song && gone > 0.4 && Math.abs(position - last.position - gone * found.speed) < 0.3;
      last = { song: found.song, position, heard };
      return again || found.score >= 30 ? { song: found.song, position, speed: found.speed, score: found.score } : null;
    },
  };
}
