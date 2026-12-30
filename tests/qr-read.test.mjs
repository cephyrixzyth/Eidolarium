import assert from 'node:assert/strict';
import test from 'node:test';
import { qrcode as maker } from './fixtures/qrcode-generator-2.0.4.mjs';
import { checkBytes, qrCode } from '../qr.js';
import { correct, decodeGrid, readQr } from '../qr-read.js';

// Another maker's codes, so both sides cannot share a mistake.
const theirs = (text, version, level, mode) => {
  const q = maker(version, level);
  q.addData(text, mode);
  q.make();
  return Array.from({ length: q.getModuleCount() }, (_, r) => Array.from({ length: q.getModuleCount() }, (_, c) => q.isDark(r, c)));
};
// A picture of a code: seen through a projective map, with a slope of light and some noise.
function photo(m, w, h, unmap, noise = 0) {
  const n = m.length,
    gray = new Uint8Array(w * h);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * noise;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let ink = 0;
      for (const [a, b] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const [u, v] = unmap(x + a, y + b);
        if (m[Math.floor(v * n)]?.[Math.floor(u * n)]) ink += 0.25;
      }
      gray[y * w + x] = Math.max(0, Math.min(255, (210 - 170 * ink) * (0.55 + (0.45 * x) / w) + random()));
    }
  return gray;
}

test('every version and level is decoded', () => {
  for (let v = 1; v <= 10; v++)
    for (const level of 'LMQH') {
      assert.equal(decodeGrid(theirs('v' + v + level, v, level, 'Byte')), 'v' + v + level);
      assert.equal(decodeGrid(theirs('0123456', v, level, 'Numeric')), '0123456');
      assert.equal(decodeGrid(theirs('GO 7:', v, level, 'Alphanumeric')), 'GO 7:');
    }
  assert.equal(decodeGrid(qrCode('Größe ✓ https://example.com/a?b=c')), 'Größe ✓ https://example.com/a?b=c');
  assert.equal(decodeGrid(Array.from({ length: 21 }, () => Array(21).fill(false))), null);
});

test('damage is corrected up to half the check bytes', () => {
  const data = Array.from({ length: 40 }, (_, i) => (i * 37) % 256),
    whole = [...data, ...checkBytes(data, 10)];
  const hurt = [...whole];
  for (const i of [0, 7, 20, 41, 49]) hurt[i] ^= 0x5a + i;
  assert.ok(correct(hurt, 10));
  assert.deepEqual(hurt, whole);
  for (const i of [1, 2, 3, 4, 5, 6]) hurt[i] ^= 99;
  assert.ok(!correct(hurt, 10) || hurt.join() !== whole.join());
});

test('codes are read from pictures: turned, leaning, mirrored and noisy', () => {
  const text = 'https://example.com/go/3';
  const turned = (deg, size, cx, cy, lean = 0, flip = 1) => (x, y) => {
    const a = (deg * Math.PI) / 180,
      dx = (x - cx) * flip,
      dy = y - cy,
      u = dx * Math.cos(a) + dy * Math.sin(a),
      v = -dx * Math.sin(a) + dy * Math.cos(a),
      z = 1 + (lean * v) / size;
    return [u / z / size + 0.5, v / z / size + 0.5];
  };
  for (const [deg, lean, flip, noise] of [[0, 0, 1, 0], [20, 0, 1, 20], [90, 0, 1, 20], [200, 0.12, 1, 20], [-35, 0.18, 1, 10], [10, 0, -1, 10]])
    assert.equal(readQr(photo(qrCode(text), 480, 270, turned(deg, 150, 250, 135, lean, flip), noise), 480, 270), text, [deg, lean, flip].join());
  assert.equal(readQr(photo(theirs('x'.repeat(80), 7, 'Q', 'Byte'), 480, 270, turned(5, 200, 240, 135, 0.05), 10), 480, 270), 'x'.repeat(80));
  assert.equal(readQr(photo([[false]], 480, 270, turned(0, 100, 200, 100), 60), 480, 270), null);
});
