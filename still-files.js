// Still pictures that browsers can't open: TIFF, Photoshop (.psd, .psb) and
// Targa (.tga). The first page of a TIFF and the flattened picture of a
// Photoshop file are read, in 8, 16 or 32 bits a channel, as 8-bit RGBA.
import { toScreen } from './hdr-image.js';

const MOST = 16384; // pixels along an edge
const PIXELS = 120e6;

/** 'tiff', 'psd', 'tga' or '' from the first bytes and the name: Targa has no mark of its own. */
export function stillKind(bytes, name = '') {
  const mark = String.fromCharCode(...bytes.slice(0, 4));
  if (mark === 'II*\0' || mark === 'MM\0*') return 'tiff';
  if (mark === '8BPS') return 'psd';
  if (/\.tga$/i.test(name) && bytes[1] <= 1 && [1, 2, 3, 9, 10, 11].includes(bytes[2])) return 'tga';
  return '';
}
function checkSize(width, height) {
  if (!(width > 0 && height > 0)) throw new Error('This picture file is damaged.');
  if (width > MOST || height > MOST || width * height > PIXELS) throw new Error('This picture is too large to read here. Save it smaller first.');
}
const rgba = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

/** The PackBits runs that TIFF and Photoshop share. */
export function unpackBits(src, size) {
  const out = new Uint8Array(size);
  for (let i = 0, o = 0; i < src.length && o < size; ) {
    const n = src[i++];
    if (n < 128) {
      const run = src.subarray(i, i + n + 1).subarray(0, size - o);
      out.set(run, o);
      i += n + 1;
      o += n + 1;
    } else if (n > 128) {
      out.fill(src[i++], o, o + 257 - n);
      o += 257 - n;
    }
  }
  return out;
}
/** TIFF's LZW: codes of 9 to 12 bits, highest bit first, one code early. */
export function unpackLzw(src, size) {
  const out = new Uint8Array(size),
    from = new Uint16Array(4097),
    last = new Uint8Array(4097),
    length = new Uint16Array(4097);
  for (let i = 0; i < 256; i++) {
    last[i] = i;
    length[i] = 1;
  }
  let next = 258,
    bits = 9,
    held = 0,
    have = 0,
    before = -1,
    o = 0;
  const first = (code) => {
    while (length[code] > 1) code = from[code];
    return last[code];
  };
  for (let i = 0; o < size; ) {
    while (have < bits && i < src.length) {
      held = ((held << 8) | src[i++]) & 0xffffff;
      have += 8;
    }
    if (have < bits) break;
    const code = (held >> (have - bits)) & ((1 << bits) - 1);
    have -= bits;
    if (code === 257) break;
    if (code === 256) {
      next = 258;
      bits = 9;
      before = -1;
      continue;
    }
    if (before >= 0 && next < 4096) {
      if (code > next) throw new Error('This TIFF file is damaged.');
      from[next] = before;
      last[next] = first(code === next ? before : code);
      length[next] = length[before] + 1;
      next++;
    } else if (code >= next) throw new Error('This TIFF file is damaged.');
    const n = length[code];
    for (let c = code, k = n - 1; k >= 0; k--) {
      if (o + k < size) out[o + k] = last[c];
      c = from[c];
    }
    o += n;
    before = code;
    if (next >= (1 << bits) - 1 && bits < 12) bits++;
  }
  return out;
}
async function inflate(src, size) {
  const reader = new Blob([src]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(),
    out = new Uint8Array(size);
  let o = 0;
  try {
    while (o < size) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value.subarray(0, size - o), o);
      o += value.length;
    }
  } catch {
    if (!o) throw new Error('This picture file is damaged.');
  }
  void reader.cancel().catch(() => {});
  return out;
}
const half = (h) => {
  const e = (h >> 10) & 31,
    f = h & 1023,
    v = e === 31 ? (f ? 0 : Infinity) : e ? 2 ** (e - 15) * (1 + f / 1024) : 2 ** -14 * (f / 1024);
  return h & 0x8000 ? -v : v;
};
/** Reads sample n of packed samples as 0 to 255. float: light, not screen values. */
function sampler(bytes, bits, little, float) {
  if (bits === 8) return (n) => bytes[n];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bits === 16 && !float) return (n) => view.getUint16(n * 2, little) / 257;
  if (bits === 16) return (n) => toScreen(Math.min(1, Math.max(0, half(view.getUint16(n * 2, little))))) * 255;
  if (float) return (n) => toScreen(Math.min(1, Math.max(0, view.getFloat32(n * 4, little) || 0))) * 255;
  return (n) => view.getUint32(n * 4, little) / 16843009;
}

export async function readTiff(buffer) {
  const bytes = new Uint8Array(buffer),
    view = new DataView(buffer),
    little = bytes[0] === 0x49,
    u16 = (at) => view.getUint16(at, little),
    u32 = (at) => view.getUint32(at, little),
    tags = new Map();
  const dir = u32(4);
  for (let i = 0, n = u16(dir); i < n; i++) {
    const at = dir + 2 + i * 12,
      type = u16(at + 2),
      count = u32(at + 4),
      size = { 1: 1, 3: 2, 4: 4 }[type];
    if (!size || count > 1e6) continue;
    const from = size * count > 4 ? u32(at + 8) : at + 8;
    tags.set(u16(at), Array.from({ length: count }, (_, k) => (size === 1 ? bytes[from + k] : size === 2 ? u16(from + k * 2) : u32(from + k * 4))));
  }
  const tag = (id, other) => tags.get(id)?.[0] ?? other,
    width = tag(256, 0),
    height = tag(257, 0),
    packing = tag(259, 1),
    photo = tag(262, 2),
    channels = tag(277, 1),
    bits = tag(258, 1),
    float = tag(339, 1) === 3,
    predictor = tag(317, 1),
    planar = tag(284, 1) === 2,
    colours = tags.get(320),
    tiled = tags.has(322);
  checkSize(width, height);
  if (![1, 5, 8, 32773, 32946].includes(packing)) throw new Error('This TIFF is packed in a way that can’t be read here. Save it with LZW, ZIP or no compression.');
  const whole = bits === 8 || bits === 16 || bits === 32;
  if (!whole && !(channels === 1 && [1, 2, 4].includes(bits))) throw new Error('This TIFF has an unusual bit depth. Save it with 8 or 16 bits a channel.');
  if (![0, 1, 2, 3, 5].includes(photo) || (photo === 3 && !colours) || (photo === 2 && channels < 3) || (photo === 5 && channels < 4))
    throw new Error('This TIFF uses colours that can’t be read here. Save it as RGB.');
  if (channels > 32 || predictor > 2) throw new Error('This TIFF can’t be read here. Save it as PNG, or as an ordinary TIFF.');
  const tileW = tiled ? tag(322) : width,
    tileH = tiled ? tag(323) : Math.min(height, tag(278, height)),
    offsets = tags.get(tiled ? 324 : 273),
    sizes = tags.get(tiled ? 325 : 279);
  if (!offsets || !sizes || !(tileW > 0 && tileH > 0) || tileW * tileH > PIXELS) throw new Error('This TIFF file is damaged.');
  const out = rgba(width, height),
    across = Math.ceil(width / tileW),
    down = Math.ceil(height / tileH),
    inTile = planar ? 1 : channels,
    base = photo === 2 ? 3 : photo === 5 ? 4 : 1,
    extra = tags.get(338)?.[0] ?? 0,
    alpha = channels > base && extra > 0 ? base : -1,
    row = Math.ceil((tileW * inTile * bits) / 8),
    values = new Uint8ClampedArray(planar ? width * height * Math.min(channels, base + 1) : 0);
  const paint = (pixel, get) => {
    const p = pixel * 4,
      d = out.data;
    if (photo === 3) {
      const c = get(0),
        n = colours.length / 3;
      for (let k = 0; k < 3; k++) d[p + k] = colours[k * n + c] / 257;
    } else if (photo === 5) {
      const k = 255 - get(3);
      for (let c = 0; c < 3; c++) d[p + c] = ((255 - get(c)) * k) / 255;
    } else if (photo === 2) for (let c = 0; c < 3; c++) d[p + c] = get(c);
    else d[p] = d[p + 1] = d[p + 2] = photo === 0 ? 255 - get(0) : get(0);
    const a = alpha < 0 ? 255 : get(alpha);
    d[p + 3] = a;
    // Colours already multiplied by the transparency are brought back.
    if (extra === 1 && a > 0 && a < 255) for (let c = 0; c < 3; c++) d[p + c] = (d[p + c] * 255) / a;
  };
  for (let t = 0; t < offsets.length; t++) {
    const plane = planar ? Math.floor(t / (across * down)) : 0,
      place = planar ? t % (across * down) : t;
    if (place >= across * down || (planar && plane > base)) continue;
    const x0 = (place % across) * tileW,
      y0 = Math.floor(place / across) * tileH,
      rows = tiled ? tileH : Math.min(tileH, height - y0),
      src = bytes.subarray(offsets[t], offsets[t] + sizes[t]),
      size = row * rows;
    let raw = packing === 5 ? unpackLzw(src, size) : packing === 32773 ? unpackBits(src, size) : packing === 1 ? src.slice() : await inflate(src, size);
    if (raw.length < size) {
      const full = new Uint8Array(size);
      full.set(raw);
      raw = full;
    }
    if (predictor === 2 && whole) {
      const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength),
        step = bits / 8;
      for (let y = 0; y < rows; y++)
        for (let at = y * row + inTile * step, end = (y + 1) * row, back = inTile * step; at < end; at += step)
          if (step === 1) raw[at] += raw[at - back];
          else if (step === 2) v.setUint16(at, v.getUint16(at, little) + v.getUint16(at - back, little), little);
          else v.setUint32(at, v.getUint32(at, little) + v.getUint32(at - back, little), little);
    }
    const get = whole ? sampler(raw, bits, little, float) : null,
      scale = photo === 3 ? 1 : 255 / (2 ** bits - 1);
    for (let y = 0; y < rows && y0 + y < height; y++)
      for (let x = 0; x < tileW && x0 + x < width; x++) {
        const pixel = (y0 + y) * width + x0 + x;
        if (!whole) {
          const v = (raw[y * row + ((x * bits) >> 3)] >> (8 - bits - ((x * bits) & 7))) & (2 ** bits - 1);
          paint(pixel, () => v * scale);
        } else {
          const at = (y * tileW + x) * inTile;
          if (planar) values[plane * width * height + pixel] = get(at);
          else paint(pixel, (c) => get(at + c));
        }
      }
  }
  if (planar && whole) for (let i = 0; i < width * height; i++) paint(i, (c) => values[c * width * height + i]);
  return out;
}

export async function readPsd(buffer) {
  const view = new DataView(buffer),
    bytes = new Uint8Array(buffer),
    large = view.getUint16(4) === 2,
    channels = view.getUint16(12),
    height = view.getUint32(14),
    width = view.getUint32(18),
    bits = view.getUint16(22),
    mode = view.getUint16(24);
  checkSize(width, height);
  const base = { 1: 1, 2: 1, 3: 3, 4: 4, 8: 1 }[mode];
  if (!base || ![8, 16, 32].includes(bits)) throw new Error('This Photoshop file uses a colour mode that can’t be read here. Save it as RGB.');
  let at = 26;
  const paletteAt = at + 4;
  at += 4 + view.getUint32(at);
  at += 4 + view.getUint32(at);
  // Transparency is a layer property: a negative number of layers says that the first extra channel is it.
  const layersAt = at + (large ? 8 : 4),
    layersSize = large ? Number(view.getBigUint64(at)) : view.getUint32(at),
    infoSize = layersSize ? (large ? Number(view.getBigUint64(layersAt)) : view.getUint32(layersAt)) : 0,
    clear = infoSize > 0 && view.getInt16(layersAt + (large ? 8 : 4)) < 0;
  at = layersAt + layersSize;
  const packing = view.getUint16(at);
  at += 2;
  if (packing > 1) throw new Error('This Photoshop file is packed in a way that can’t be read here. Save it again with “Maximize Compatibility”.');
  const used = Math.min(channels, base + (clear ? 1 : 0)),
    row = (width * bits) / 8,
    planes = [];
  if (used < base) throw new Error('This Photoshop file is damaged.');
  let rowAt = at + (packing ? channels * height * (large ? 4 : 2) : 0);
  for (let c = 0; c < used; c++) {
    const plane = new Uint8ClampedArray(width * height);
    for (let y = 0; y < height; y++) {
      const n = c * height + y,
        size = !packing ? row : large ? view.getUint32(at + n * 4) : view.getUint16(at + n * 2),
        line = packing ? unpackBits(bytes.subarray(rowAt, rowAt + size), row) : bytes.slice(rowAt, rowAt + row),
        get = sampler(line, bits, false, bits === 32);
      if (line.length < row) throw new Error('This Photoshop file ends too early. Save it again with “Maximize Compatibility”.');
      for (let x = 0; x < width; x++) plane[y * width + x] = get(x);
      rowAt += size;
    }
    planes.push(plane);
  }
  const out = rgba(width, height),
    d = out.data,
    see = clear ? planes[base] : null;
  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    for (let c = 0; c < 3; c++) {
      if (mode === 2) d[p + c] = bytes[paletteAt + c * 256 + planes[0][i]];
      // Photoshop stores ink upside down: 255 is none.
      else if (mode === 4) d[p + c] = (planes[c][i] * planes[3][i]) / 255;
      else d[p + c] = planes[base === 3 ? c : 0][i];
    }
    const a = see ? see[i] : 255;
    d[p + 3] = a;
    // The flattened picture is laid on white.
    if (a > 0 && a < 255) for (let c = 0; c < 3; c++) d[p + c] = ((d[p + c] - 255 + a) * 255) / a;
  }
  return out;
}

export async function readTga(buffer) {
  const b = new Uint8Array(buffer),
    u16 = (at) => b[at] | (b[at + 1] << 8),
    kind = b[2] & 7,
    runs = b[2] > 8,
    width = u16(12),
    height = u16(14),
    step = Math.ceil(b[16] / 8),
    mapStep = Math.ceil(b[7] / 8),
    mapAt = 18 + b[0],
    size = width * height * step;
  checkSize(width, height);
  if (![1, 2, 3, 4].includes(step) || (kind === 1 && (step > 2 || !b[1])) || (kind === 2 && step < 2)) throw new Error('This Targa file can’t be read here. Save it as PNG.');
  let at = mapAt + (b[1] ? u16(5) * mapStep : 0),
    raw = b.subarray(at, at + size);
  if (runs) {
    raw = new Uint8Array(size);
    for (let o = 0; o < size && at < b.length; ) {
      const head = b[at++],
        n = ((head & 127) + 1) * step;
      if (head < 128) {
        raw.set(b.subarray(at, at + n).subarray(0, size - o), o);
        at += n;
      } else {
        for (let k = 0; k < n && o + k < size; k++) raw[o + k] = b[at + (k % step)];
        at += step;
      }
      o += n;
    }
  }
  if (raw.length < size) throw new Error('This Targa file ends too early.');
  const out = rgba(width, height),
    d = out.data,
    see = (b[17] & 15) > 0;
  let any = false;
  const put = (p, src, i, n) => {
    if (n === 2) {
      const v = src[i] | (src[i + 1] << 8);
      d[p] = ((v >> 10) & 31) * 8.226;
      d[p + 1] = ((v >> 5) & 31) * 8.226;
      d[p + 2] = (v & 31) * 8.226;
      d[p + 3] = 255;
    } else {
      d[p] = src[i + 2];
      d[p + 1] = src[i + 1];
      d[p + 2] = src[i];
      d[p + 3] = n === 4 && see ? src[i + 3] : 255;
    }
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * step,
        p = ((b[17] & 32 ? y : height - 1 - y) * width + (b[17] & 16 ? width - 1 - x : x)) * 4;
      if (kind === 2) put(p, raw, i, step);
      else if (kind === 1) put(p, b, mapAt + ((step === 2 ? raw[i] | (raw[i + 1] << 8) : raw[i]) - u16(3)) * mapStep, mapStep);
      else {
        d[p] = d[p + 1] = d[p + 2] = raw[i];
        d[p + 3] = step === 2 && see ? raw[i + 1] : 255;
      }
      any ||= d[p + 3] > 0;
    }
  // Some programs write an empty transparency channel for a solid picture.
  if (!any) for (let p = 3; p < d.length; p += 4) d[p] = 255;
  return out;
}

const READERS = { tiff: readTiff, psd: readPsd, tga: readTga };
export async function readStill(blob, kind) {
  try {
    return await READERS[kind](await blob.arrayBuffer());
  } catch (error) {
    if (error instanceof RangeError || error instanceof TypeError) throw new Error('This picture file is damaged.', { cause: error });
    throw error;
  }
}
/** The file as a canvas that can be drawn like any picture. */
export async function stillCanvas(blob, kind) {
  const image = await readStill(blob, kind);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d').putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return canvas;
}
