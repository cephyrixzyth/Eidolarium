// Finer stills: the picture is drawn at twice the size and averaged down, which
// smooths edges and fine detail. Averaging four pixels also gives steps between
// the 256 levels of the screen, and a 16-bit PNG keeps them for later grading.

import { isFine } from './fine-colour.js';
import { encodeExr, lightRows } from './exr-file.js';

/** Averages factor × factor blocks of RGBA bytes into 16-bit values. */
export function averageDown(pixels, width, height, factor) {
  const w = Math.floor(width / factor),
    h = Math.floor(height / factor),
    out = new Uint16Array(w * h * 4),
    // 255 becomes 65535.
    k = 257 / (factor * factor);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let j = 0; j < factor; j++) {
          let i = ((y * factor + j) * width + x * factor) * 4 + c;
          for (let n = 0; n < factor; n++, i += 4) sum += pixels[i];
        }
        out[(y * w + x) * 4 + c] = Math.round(sum * k);
      }
  return out;
}

const table = Uint32Array.from({ length: 256 }, (_, k) => {
  let c = k;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) crc = (crc >>> 8) ^ table[(crc ^ out[i]) & 255];
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}

/** A PNG with 16 bits a channel. `rows` gives RGBA Uint16 rows from the top, in blocks. */
export async function png16(width, height, rows) {
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head.set([16, 6, 0, 0, 0], 8); // 16-bit RGBA
  const packer = new CompressionStream('deflate');
  const packed = new Response(packer.readable).arrayBuffer();
  const writer = packer.writable.getWriter();
  for await (const block of rows) {
    const count = block.length / (width * 4);
    // Each row starts with its filter: 1 stores the difference to the pixel on the left, which packs better.
    const line = 1 + width * 8;
    const bytes = new Uint8Array(line * count);
    for (let y = 0; y < count; y++) {
      const at = y * line;
      bytes[at] = 1;
      for (let i = 0; i < width * 4; i++) {
        const v = block[y * width * 4 + i];
        const o = at + 1 + i * 2;
        const before = i < 4 ? 0 : block[y * width * 4 + i - 4];
        bytes[o] = (v >> 8) - (before >> 8);
        bytes[o + 1] = v - before;
      }
    }
    await writer.write(bytes);
  }
  await writer.close();
  return new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', new Uint8Array(await packed)), chunk('IEND', new Uint8Array())], { type: 'image/png' });
}

/** Turns a canvas drawn `factor` times too large into a picture file: a PNG with 8 or 16 bits a channel, or an EXR.
 *  `deep` is false, true or 'exr'. */
export async function smoothPng(canvas, factor, deep, { signal, progress = () => {} } = {}) {
  const w = Math.floor(canvas.width / factor),
    h = Math.floor(canvas.height / factor),
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  // A canvas that keeps more than 256 levels gives them all, on the same 0 to 255 scale.
  const float = isFine(canvas);
  function read(y, rows) {
    if (!float) return ctx.getImageData(0, y, w * factor, rows).data;
    const { data } = ctx.getImageData(0, y, w * factor, rows, { pixelFormat: 'rgba-float16' });
    return Float32Array.from(data, (v) => (data instanceof Uint8ClampedArray ? v : Math.min(1, Math.max(0, v)) * 255));
  }
  // A band at a time: an 8K picture is 130 MB and more.
  const BAND = 64;
  async function* bands() {
    for (let y = 0; y < h; y += BAND) {
      signal?.throwIfAborted();
      const n = Math.min(BAND, h - y);
      yield { y, n, data: averageDown(read(y * factor, n * factor), w * factor, n * factor, factor) };
      progress((y + n) / h);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  if (deep === 'exr')
    return encodeExr(w, h, (async function* () {
      for await (const b of bands()) yield lightRows(b.data);
    })());
  if (deep)
    return png16(w, h, (async function* () {
      for await (const b of bands()) yield b.data;
    })());
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const to = out.getContext('2d');
  for await (const b of bands()) to.putImageData(new ImageData(Uint8ClampedArray.from(b.data, (v) => v / 257), w, b.n), 0, b.y);
  const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
  out.width = 1;
  return blob;
}
