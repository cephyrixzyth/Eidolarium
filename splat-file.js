// Gaussian splat files. PLY, SPLAT, KSPLAT and SPZ scenes (and plain coloured
// point clouds) are repacked into one small layout on opening: 32 bytes a splat,
// centred and scaled to about one unit, colours seen from the front only.

import { readE57 } from './e57-file.js';

export const SPLAT_MAGIC = 'EIDSPLT1';
export const MAX_SPLATS = 2_000_000;
export const SPLAT_BYTES = 32;
const HEAD = 16; // magic, count, flags
const COV = 4096; // widths are small, so they are kept larger in the half floats

const halfView = new DataView(new ArrayBuffer(4));
/** A number as 16-bit float bits. */
export function toHalf(v) {
  halfView.setFloat32(0, v);
  const bits = halfView.getUint32(0),
    sign = (bits >>> 16) & 0x8000,
    e = ((bits >>> 23) & 255) - 112,
    m = bits & 0x7fffff;
  if (e >= 31) return sign | 0x7bff;
  if (e <= 0) return e < -10 ? sign : sign | (((m | 0x800000) >> (1 - e)) + 0x1000 >> 13);
  // Rounding can carry into the exponent, which is the right result.
  return sign | Math.min(0x7bff, ((e << 10) | (m >> 13)) + ((m >> 12) & 1));
}
export function fromHalf(h) {
  const e = (h >> 10) & 31,
    m = h & 1023;
  return (h & 0x8000 ? -1 : 1) * (e ? (1 + m / 1024) * 2 ** (e - 15) : (m / 1024) * 2 ** -14);
}

/**
 * Packs { position (3), covariance (6: xx xy xz yy yz zz), color (4 bytes) } arrays.
 * Splats nobody sees are left out; past `most`, the least visible go first.
 */
export function packSplats({ position, covariance, color, upsideDown = false }, most = MAX_SPLATS) {
  const count = position.length / 3;
  let use = [];
  for (let i = 0; i < count; i++) {
    const p = i * 3, c = i * 6;
    if (color[i * 4 + 3] < 3) continue;
    if (!(Number.isFinite(position[p]) && Number.isFinite(position[p + 1]) && Number.isFinite(position[p + 2]) && Number.isFinite(covariance[c] + covariance[c + 3] + covariance[c + 5]))) continue;
    use.push(i);
  }
  if (!use.length) throw new Error('There is nothing to see in that splat file.');
  if (use.length > most) {
    const weight = (i) => color[i * 4 + 3] * Math.sqrt(covariance[i * 6] + covariance[i * 6 + 3] + covariance[i * 6 + 5]);
    use = use.map((i) => [weight(i), i]).sort((a, b) => b[0] - a[0]).slice(0, most).map((v) => v[1]).sort((a, b) => a - b);
  }
  // Scans have strays far out: the middle 96 in 100 decide the size.
  const low = [], high = [];
  for (let k = 0; k < 3; k++) {
    const all = Float32Array.from(use, (i) => position[i * 3 + k]).sort();
    low.push(all[Math.floor(all.length * 0.02)]);
    high.push(all[Math.ceil((all.length - 1) * 0.98)]);
  }
  const size = Math.max(...high.map((v, k) => v - low[k])) || 1,
    mid = high.map((v, k) => (v + low[k]) / 2);
  const out = new Uint8Array(HEAD + use.length * SPLAT_BYTES),
    view = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) out[i] = SPLAT_MAGIC.charCodeAt(i);
  view.setUint32(8, use.length, true);
  use.forEach((i, n) => {
    const at = HEAD + n * SPLAT_BYTES;
    // Most scanners have y pointing down: half a turn about x puts that right.
    const flip = upsideDown ? [1, -1, -1] : [1, 1, 1];
    for (let k = 0; k < 3; k++) view.setFloat32(at + k * 4, ((position[i * 3 + k] - mid[k]) / size) * flip[k], true);
    out.set(color.subarray(i * 4, i * 4 + 4), at + 12);
    [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].forEach(([a, b], k) => view.setUint16(at + 16 + k * 2, toHalf((covariance[i * 6 + k] / size / size) * COV * flip[a] * flip[b]), true));
  });
  return out;
}
/** The splats of a packed file: { count, texels (8 words a splat), positions }. */
export function unpackSplats(buffer) {
  const view = new DataView(buffer),
    count = buffer.byteLength >= HEAD ? view.getUint32(8, true) : 0;
  if (!count || buffer.byteLength !== HEAD + count * SPLAT_BYTES) throw new Error('Damaged splat file.');
  const texels = new Uint32Array(buffer, HEAD, count * 8),
    floats = new Float32Array(buffer, HEAD, count * 8),
    positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) positions.set(floats.subarray(i * 8, i * 8 + 3), i * 3);
  return { count, texels, positions };
}

// A plain coloured point cloud: every point becomes a small round splat.
function pointCloud(loader, buffer, text) {
  // The colours are taken as the file holds them: the loader's own conversion rounds dark ones away.
  const [, type, prefix = ''] = /property\s+(\S+)\s+(diffuse_)?red\b/.exec(text) || [],
    full = /^(uchar|uint8|char|int8)$/.test(type) ? 255 : /^(ushort|uint16)$/.test(type) ? 65535 : 1;
  if (type) loader.setCustomPropertyNameMapping({ ink: ['red', 'green', 'blue'].map((k) => prefix + k) });
  const geometry = loader.parse(buffer),
    position = geometry.getAttribute('position')?.array,
    tint = geometry.getAttribute('ink')?.array;
  if (!position?.length) throw new Error('There are no points in that PLY file.');
  if (geometry.index) throw new Error('That PLY file is a surface, not splats. Open it as a 3D object.');
  const color = new Uint8Array((position.length / 3) * 4).fill(255);
  if (tint) for (let i = 0; i < position.length / 3; i++) for (let k = 0; k < 3; k++) color[i * 4 + k] = Math.round(255 * Math.min(1, Math.max(0, tint[i * 3 + k] / full)));
  return round({ position, color });
}
// Points as balls about as wide as the space between them.
function round({ position, color }) {
  const n = position.length / 3,
    low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i++) {
    const k = i % 3;
    if (position[i] < low[k]) low[k] = position[i];
    if (position[i] > high[k]) high[k] = position[i];
  }
  const r = (Math.max(...high.map((v, k) => v - low[k])) / Math.sqrt(n)) * 0.6,
    covariance = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) covariance[i * 6] = covariance[i * 6 + 3] = covariance[i * 6 + 5] = r * r;
  return { position, covariance, color };
}
/** Any splat file as { file: packed File, count, upsideDown }. */
export async function readSplats(file) {
  const kind = file.name.toLowerCase().split('.').pop();
  const T = await import('./vendor/three-0.188.0.min.js');
  const buffer = await file.arrayBuffer();
  let geometry,
    plain = null;
  try {
    if (kind === 'ply') {
      const text = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(65536, buffer.byteLength)));
      if (!text.startsWith('ply')) throw new Error('no ply');
      if (/property\s+\S+\s+f_dc_0/.test(text)) geometry = new T.GaussianSplatPLYLoader().parse(buffer);
      else plain = pointCloud(new T.PLYLoader(), buffer, text);
    } else if (kind === 'e57') plain = round(readE57(buffer, MAX_SPLATS));
    else {
      const Loader = { splat: T.SPLATLoader, ksplat: T.KSPLATLoader, spz: T.SPZLoader }[kind];
      if (!Loader) throw new Error('Use a PLY, SPLAT, KSPLAT, SPZ or E57 file.');
      geometry = await new Loader().parse(buffer);
    }
  } catch (e) {
    if (/^(Use a|That PLY|That E57|That is not an E57|The points of|There are)/.test(e.message)) throw e;
    throw new Error('That splat file could not be read. ' + e.message.replace(/^THREE\.\w+: /, ''));
  }
  const get = (name) => geometry.getAttribute(name).array;
  // SPZ files and point clouds have y upwards already.
  const upsideDown = !plain && kind !== 'spz';
  const bytes = packSplats({ ...(plain || { position: get('position'), covariance: get('covariance'), color: get('color') }), upsideDown });
  return { file: new File([bytes], file.name), count: (bytes.length - HEAD) / SPLAT_BYTES };
}

/** Orders splats back to front along `dir` (counting sort). */
export function sortSplats(positions, [x, y, z], order = new Uint32Array(positions.length / 3)) {
  const n = positions.length / 3,
    depth = new Float32Array(n);
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < n; i++) {
    const d = (depth[i] = positions[i * 3] * x + positions[i * 3 + 1] * y + positions[i * 3 + 2] * z);
    if (d < low) low = d;
    if (d > high) high = d;
  }
  const BINS = 65536,
    scale = (BINS - 1) / (high - low || 1),
    starts = new Uint32Array(BINS + 1),
    bin = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    bin[i] = (high - depth[i]) * scale;
    starts[bin[i] + 1]++;
  }
  for (let i = 0; i < BINS; i++) starts[i + 1] += starts[i];
  for (let i = 0; i < n; i++) order[starts[bin[i]]++] = i;
  return order;
}
