// HDR pictures (.hdr and .exr) brought down to what a show picture can hold.
// The values are light, with 1 as paper white; lamps and sky go far above it.
// Reading the files is left to three.js. The rest is pure functions.

/** 'hdr', 'exr' or '' from the first bytes of a file. */
export function hdrKind(bytes) {
  if (bytes[0] === 0x76 && bytes[1] === 0x2f && bytes[2] === 0x31 && bytes[3] === 0x01) return 'exr';
  return /^#\?(RADIANCE|RGBE)/.test(String.fromCharCode(...bytes.slice(0, 10))) ? 'hdr' : '';
}
/** Light to the coding of an ordinary screen, both 0 to 1. */
export const toScreen = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
export const toLight = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
/** Below 0.8 untouched; above it, ever closer to 1. */
export const shoulder = (x) => (x <= 0.8 ? x : 1 - 0.2 * Math.exp((0.8 - x) / 0.2));

/** How much to multiply a picture's light by, so that it is neither dark nor washed out. */
export function autoExposure({ data, width, height, channels }) {
  const count = width * height,
    step = Math.max(1, Math.floor(count / 40000)),
    levels = [];
  let sum = 0;
  for (let i = 0; i < count; i += step) {
    const p = i * channels,
      y = channels < 3 ? data[p] : 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
    if (!Number.isFinite(y)) continue;
    levels.push(y);
    sum += Math.log(Math.max(y, 1e-4));
  }
  if (!levels.length) return 1;
  levels.sort((a, b) => a - b);
  // A picture that already fits is left alone.
  if (levels[Math.floor((levels.length - 1) * 0.995)] <= 1) return 1;
  return Math.min(16, Math.max(1 / 4096, 0.18 / Math.exp(sum / levels.length)));
}
/** RGBA bytes for a canvas. Bright colours keep their hue. */
export function toPicture({ data, width, height, channels }, exposure) {
  const out = new Uint8ClampedArray(width * height * 4),
    safe = (v) => (v > 0 ? Math.min(v, 1e6) : 0); // also turns NaN into 0
  for (let i = 0; i < width * height; i++) {
    const p = i * channels,
      r = safe(data[p]) * exposure,
      g = channels < 3 ? r : safe(data[p + 1]) * exposure,
      b = channels < 3 ? r : safe(data[p + 2]) * exposure,
      peak = Math.max(r, g, b),
      k = peak > 0.8 ? shoulder(peak) / peak : 1;
    out[i * 4] = toScreen(r * k) * 255;
    out[i * 4 + 1] = toScreen(g * k) * 255;
    out[i * 4 + 2] = toScreen(b * k) * 255;
    out[i * 4 + 3] = channels === 4 ? Math.min(1, safe(data[p + 3])) * 255 : 255;
  }
  return out;
}

/** Reads a file to { data, width, height, channels }, its top row first. */
export async function readHdr(blob) {
  const buffer = await blob.arrayBuffer(),
    kind = hdrKind(new Uint8Array(buffer, 0, Math.min(16, buffer.byteLength)));
  const T = await import('./vendor/three-0.188.0.min.js');
  let read;
  try {
    read = new (kind === 'exr' ? T.EXRLoader : T.HDRLoader)().setDataType(T.FloatType).parse(buffer);
  } catch (error) {
    throw new Error('That ' + kind.toUpperCase() + ' picture could not be read' + (error?.message ? ': ' + String(error.message).replace(/^THREE\.\w+: /, '') : '.'));
  }
  const { data, width, height } = read,
    channels = data.length / (width * height);
  if (kind === 'exr') {
    // three.js hands EXR rows over from the bottom up.
    const line = width * channels,
      spare = new Float32Array(line);
    for (let a = 0, b = height - 1; a < b; a++, b--) {
      spare.set(data.subarray(a * line, (a + 1) * line));
      data.copyWithin(a * line, b * line, (b + 1) * line);
      data.set(spare, b * line);
    }
  }
  return { data, width, height, channels };
}
/** An HDR file as a canvas that can be drawn like any picture. */
export async function hdrCanvas(blob) {
  const image = await readHdr(blob);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').putImageData(new ImageData(toPicture(image, autoExposure(image)), image.width, image.height), 0, 0);
  return canvas;
}
