import test from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, slidingMedian, splitSong } from '../song-split.js';
import { createStems, stemOf } from '../stems.js';

const RATE = 44100;

test('a sliding median is the median of what it covers', () => {
  const v = Array.from({ length: 40 }, (_, i) => (i * 7919) % 101),
    out = [];
  slidingMedian(v.length, 3, (i) => v[i], (i, m) => (out[i] = m));
  v.forEach((_, i) => {
    const near = v.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b);
    assert.equal(out[i], near[near.length >> 1], 'at ' + i);
  });
});

// Clicks twice a second, a bass note, a sung note in the middle that stops half
// way, and a pad that is only on the left.
function song(seconds = 6) {
  const n = seconds * RATE,
    L = new Float32Array(n),
    R = new Float32Array(n);
  let seed = 1;
  const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / RATE,
      beat = t % 0.5;
    const hit = beat < 0.012 ? noise() * 0.8 * (1 - beat / 0.012) : 0,
      bass = 0.3 * Math.sin(2 * Math.PI * 70 * t),
      voice = t < seconds / 2 ? 0.25 * Math.sin(2 * Math.PI * 660 * t) : 0,
      pad = 0.2 * Math.sin(2 * Math.PI * 990 * t);
    L[i] = hit + bass + voice + pad;
    R[i] = hit + bass + voice;
  }
  return [L, R];
}
const power = (planes, from, to) => {
  let sum = 0;
  for (const p of planes) for (let i = Math.floor(from * RATE); i < to * RATE; i++) sum += p[i] ** 2;
  return Math.sqrt(sum / ((to - from) * RATE * planes.length));
};

test('hits, bass, voice and the rest come apart, and add up to the song', () => {
  const channels = song(),
    n = channels[0].length,
    parts = Object.fromEntries(PARTS.map((p) => [p, [new Float32Array(n), new Float32Array(n)]]));
  let last = 0;
  const next = Object.fromEntries(PARTS.map((p) => [p, 0]));
  const levels = splitSong(channels, RATE, {
    onProgress: (d) => (last = d),
    onPart(part, planes, from) {
      assert.equal(from, next[part]);
      next[part] += planes[0].length;
      planes.forEach((p, c) => parts[part][c].set(p, from));
    },
  });
  assert.equal(last, 1);
  for (const p of PARTS) assert.equal(next[p], n);
  // Together they are the song again.
  let off = 0;
  for (let i = 0; i < n; i += 97) for (const c of [0, 1]) off = Math.max(off, Math.abs(PARTS.reduce((s, p) => s + parts[p][c][i], 0) - channels[c][i]));
  assert.ok(off < 1e-3, 'off by ' + off);
  assert.ok(power(parts.bassline, 1, 5) > 0.19 && power(parts.bassline, 1, 5) < 0.23);
  assert.ok(power(parts.voice, 0.6, 2.4) > 0.14, 'the voice is there');
  assert.ok(power(parts.voice, 3.6, 5.4) < 0.02, 'and gone when it stops');
  assert.ok(power([parts.rest[0]], 3.6, 5.4) > 0.12, 'the pad on one side is the rest');
  // The drums jump on the hits.
  assert.ok(power(parts.drums, 2, 2.012) > 5 * power(parts.drums, 2.2, 2.4));
  assert.equal(levels.voice.length, 300);
  assert.ok(levels.voice[100] > 0.8 && levels.voice[220] < 0.1);
});

test('a song with one channel, and one shorter than a moment', () => {
  const levels = splitSong([song(1)[0]], RATE);
  assert.ok(Object.values(levels).every((l) => l.length === 50 && l.every(Number.isFinite)));
  assert.equal(splitSong([new Float32Array(100)], RATE).drums.length, 1);
});

test('more stems have names of their own', () => {
  assert.equal(stemOf('song - other.wav'), 'rest');
  assert.equal(stemOf('song_guitar.flac'), 'guitar');
  assert.equal(stemOf('song piano.wav'), 'piano');
  const stems = createStems();
  stems.put({ voice: Float32Array.of(1, 1), nonsense: Float32Array.of(1) }, 'Quick split');
  const signal = { voice: 0 };
  stems.apply(signal, 0.02);
  assert.deepEqual([signal, stems.names], [{ voice: 1 }, [{ stem: 'voice', name: 'Quick split' }]]);
});
