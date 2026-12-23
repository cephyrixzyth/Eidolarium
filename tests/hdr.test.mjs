import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeExr, lightRows } from '../exr-file.js';
import { figureDefaults, validateFigure } from '../figure-model.js';
import { autoExposure, hdrKind, readHdr, shoulder, toLight, toPicture, toScreen } from '../hdr-image.js';
import { lift, lifted } from '../hdr-output.js';
import { modelType } from '../media-assets.js';

const picture = (width, height, at) => ({ width, height, channels: 4, data: Float32Array.from({ length: width * height * 4 }, (_, i) => at(((i / 4) | 0) % width, (i / 4 / width) | 0, i % 4)) });

test('HDR files are told apart by their first bytes', () => {
  assert.equal(hdrKind(new TextEncoder().encode('#?RADIANCE\nFORMAT')), 'hdr');
  assert.equal(hdrKind(new TextEncoder().encode('#?RGBE\n')), 'hdr');
  assert.equal(hdrKind(Uint8Array.of(0x76, 0x2f, 0x31, 1, 2)), 'exr');
  assert.equal(hdrKind(Uint8Array.of(137, 80, 78, 71)), '');
  assert.equal(modelType(Uint8Array.of(0x76, 0x2f, 0x31, 1, 2, 0, 0, 0)), 'image/x-exr');
});

test('An EXR still reads back as it was written', async () => {
  const w = 21, h = 37; // rows do not fill the last block
  const p = picture(w, h, (x, y, c) => (c === 3 ? 1 : (x + 1) * (c + 1) * 0.25 + y));
  async function* rows() {
    for (let y = 0; y < h; y += 5) yield p.data.subarray(y * w * 4, Math.min(h, y + 5) * w * 4);
  }
  const back = await readHdr(await encodeExr(w, h, rows()));
  assert.deepEqual([back.width, back.height, back.channels], [w, h, 4]);
  for (const i of [0, 1, 2, 3, w * 4 + 5, 20 * w * 4 + 8, w * h * 4 - 4]) assert.ok(Math.abs(back.data[i] - p.data[i]) <= Math.abs(p.data[i]) / 1000, i + ': ' + back.data[i] + ' / ' + p.data[i]);
  await assert.rejects(encodeExr(w, h + 1, rows()), /incomplete/);
});

test('A Radiance file reads top row first', async () => {
  // Two pixels wide is stored flat: red above, dim blue below, both beyond or below white.
  const head = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n');
  const px = (r, g, b, e) => [r, g, b, e];
  const image = await readHdr(new Blob([head, Uint8Array.from([...px(128, 0, 0, 131), ...px(128, 0, 0, 131), ...px(0, 0, 128, 127), ...px(0, 0, 128, 127)])]));
  const row = image.width * image.channels;
  assert.ok(Math.abs(image.data[0] - 4) < 0.05, 'four times white');
  assert.ok(Math.abs(image.data[row + 2] - 0.25) < 0.01);
});

test('Pictures that fit are left alone, bright ones are brought down with their hue', () => {
  const plain = picture(8, 8, (x, y, c) => (c === 3 ? 1 : 0.5));
  assert.equal(autoExposure(plain), 1);
  assert.equal(toPicture(plain, 1)[0], Math.round(toScreen(0.5) * 255));
  const sun = picture(8, 8, (x, y, c) => (c === 3 ? 1 : x < 4 ? 10 : [2000, 1000, 0][c]));
  const k = autoExposure(sun);
  assert.ok(k < 0.1);
  const out = toPicture(sun, k);
  const [r, g, b] = out.slice(7 * 4, 7 * 4 + 3);
  assert.ok(r > 250 && b === 0);
  assert.ok(Math.abs(toLight(g / 255) / toLight(r / 255) - 0.5) < 0.02);
  assert.equal(toPicture(picture(1, 1, () => NaN), 1)[0], 0);
  assert.equal(shoulder(0.5), 0.5);
  assert.ok(shoulder(50) <= 1 && shoulder(2) > shoulder(1));
});

test('Only the brightest parts are lifted beyond white', () => {
  assert.equal(lift(0.5, 0.7, 3), 1);
  assert.equal(lift(1, 0.7, 3), 3);
  assert.ok(Math.abs(lifted(0.5, 0.7, 3) - 0.5) < 1e-6);
  assert.ok(Math.abs(toLight(lifted(1, 0.7, 3)) - 3) < 1e-6);
  let last = 0;
  for (let v = 0; v <= 1; v += 0.01) assert.ok(lifted(v, 0.3, 8) >= last && (last = lifted(v, 0.3, 8)) >= 0);
});

test('16-bit screen values become light, alpha stays', () => {
  const [r, g, b, a] = lightRows(Uint16Array.of(65535, 0, 32768, 32768));
  assert.deepEqual([r, g], [1, 0]);
  assert.ok(Math.abs(b - 0.214) < 0.001 && Math.abs(a - 0.5) < 0.001);
});

test('A model keeps the surrounding that lights it', () => {
  const sky = { name: 'field.exr', hash: 'ab'.repeat(32), bytes: 12, extra: 1 };
  const s = validateFigure({ ...figureDefaults, sky, skyShown: true });
  assert.deepEqual(s.sky, { name: 'field.exr', hash: 'ab'.repeat(32), bytes: 12 });
  assert.equal(validateFigure({}).sky, null);
  assert.throws(() => validateFigure({ sky: { name: 'x', hash: 'nope', bytes: 1 } }), /Damaged/);
});
