// TIFF, Photoshop and Targa pictures. The TIFF and Targa samples were written
// by Pillow from the pattern below; the Photoshop file is put together here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readStill, stillKind, unpackBits } from '../still-files.js';
import { MOST_CHARS, PICTURE_SIZES, pictureBytes } from '../picture-sizes.js';
import { validateMedia } from '../media-model.js';

const W = 37,
  H = 23,
  files = JSON.parse(fs.readFileSync(new URL('./fixtures/still-pictures.json', import.meta.url)));
const colour = (x, y) => [Math.floor((x * 255) / (W - 1)), Math.floor((y * 255) / (H - 1)), (x * 7 + y * 13) % 256, Math.floor(((x + y) * 255) / (W + H - 2))];
function worst(image, want) {
  let most = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) want(...colour(x, y)).forEach((v, c) => (most = Math.max(most, Math.abs(v - image.data[(y * W + x) * 4 + c]))));
  return most;
}
const read = (bytes, name = '') => readStill(new Blob([bytes]), stillKind(bytes, name));

for (const [name, text] of Object.entries(files))
  test('reads ' + name, async () => {
    const image = await read(Buffer.from(text, 'base64'), name.startsWith('tga') ? 'picture.TGA' : '');
    assert.deepEqual([image.width, image.height], [W, H]);
    const want = /gray|16/.test(name) ? (r, g, b) => [b, b, b, 255] : /rgba|rle/.test(name) ? (...c) => c : (r, g, b) => [r, g, b, 255];
    assert.ok(worst(image, want) <= 1);
  });

function psd({ packed, clear }) {
  const out = [],
    u16 = (v) => out.push(v >> 8, v & 255),
    u32 = (v) => (u16(v >>> 16), u16(v & 65535));
  out.push(...Buffer.from('8BPS'));
  u16(1);
  out.push(0, 0, 0, 0, 0, 0);
  u16(clear ? 4 : 3);
  u32(H);
  u32(W);
  u16(8);
  u16(3);
  u32(0);
  u32(0);
  if (clear) {
    u32(6);
    u32(2);
    u16(65535); // -1 layers
  } else u32(0);
  u16(packed ? 1 : 0);
  const rows = [];
  for (let c = 0; c < (clear ? 4 : 3); c++)
    for (let y = 0; y < H; y++)
      rows.push(
        Array.from({ length: W }, (_, x) => {
          const k = colour(x, y);
          return !clear || c === 3 ? k[c] : Math.round((k[c] * k[3]) / 255 + 255 - k[3]); // laid on white
        }),
      );
  if (packed) for (let i = 0; i < rows.length; i++) u16(W + 1);
  for (const row of rows) out.push(...(packed ? [W - 1] : []), ...row);
  return Buffer.from(out);
}
test('reads the flattened picture of a Photoshop file', async () => {
  for (const packed of [false, true]) assert.equal(worst(await read(psd({ packed })), (r, g, b) => [r, g, b, 255]), 0);
  const image = await read(psd({ packed: true, clear: true }));
  // Where hardly anything is left of a colour, it can't come back exactly.
  assert.ok(worst(image, (r, g, b, a) => (a < 40 ? [] : [r, g, b, a])) <= 4);
});
test('runs of bytes', () => assert.deepEqual([...unpackBits(new Uint8Array([254, 7, 128, 1, 3, 4]), 5)], [7, 7, 7, 3, 4]));
test('damaged and unknown files say so', async () => {
  const tiff = Buffer.from(files['tiff-tiff_lzw'], 'base64');
  await assert.rejects(read(tiff.subarray(0, 40)), /damaged/);
  await assert.rejects(read(psd({ packed: false }).subarray(0, 900)), /ends too early/);
  assert.equal(stillKind(Buffer.from('II*\0')), 'tiff');
  assert.equal(stillKind(Buffer.from([0, 0, 2, 0]), 'a.png'), '');
});
test('a show takes pictures of every size in the settings, and no larger', () => {
  const head = Buffer.from('RIFF\0\0\0\0WEBPVP8 ').toString('base64').slice(0, 20);
  const image = (width, chars) => ({ name: 'a', width, height: 9, data: 'data:image/webp;base64,' + head + 'A'.repeat(chars) });
  for (const [edge] of PICTURE_SIZES) assert.equal(validateMedia({ source: 'image', image: image(edge, Math.ceil(pictureBytes(edge) / 3) * 4 - 20) }).image.width, edge);
  assert.throws(() => validateMedia({ source: 'image', image: image(3841, 40) }), /payload/);
  assert.throws(() => validateMedia({ source: 'image', image: image(1600, MOST_CHARS) }), /payload/);
});
