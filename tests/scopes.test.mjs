import test from 'node:test';
import assert from 'node:assert/strict';
import { chroma, clipping, histogram, waveform } from '../scopes.js';

const pixels = (...rgb) => Uint8ClampedArray.from(rgb.flatMap(([r, g, b]) => [r, g, b, 255]));

test('histogram, waveform and clipping read RGBA data', () => {
  const data = pixels([255, 255, 255], [0, 0, 0], [255, 0, 0], [0, 0, 0]);
  const h = histogram(data);
  assert.equal(h.r[255], 2);
  assert.equal(h.l[0], 2);
  assert.equal(h.l[255], 1);
  const w = waveform(data, 2, 2, 4);
  // Column 0 holds white (top row) and red (low luma); column 1 is black twice.
  assert.equal(w[0 * 2 + 0], 1);
  assert.equal(w[3 * 2 + 1], 2);
  const c = clipping(data);
  assert.equal(c.black, 0.5);
  assert.equal(c.white, 0.5);
});

test('vectorscope chroma is zero for greys and signed for colours', () => {
  const [cb, cr] = chroma(128, 128, 128);
  assert.ok(Math.abs(cb) < 1e-9 && Math.abs(cr) < 1e-9);
  const [, redCr] = chroma(255, 0, 0);
  assert.ok(redCr > 0.4);
  const [blueCb] = chroma(0, 0, 255);
  assert.ok(blueCb > 0.4);
});
