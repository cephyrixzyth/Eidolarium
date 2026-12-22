// Finds where the LEDs of a strip are with a camera. Every LED blinks its own
// number in binary, each step followed by its inverse, so one short run finds
// them all however the strip is hung. Also reads and writes pixel maps as CSV.
import { luminance } from './structured-light.js';

export const mapBits = (count) => Math.max(1, Math.ceil(Math.log2(Math.max(2, count))));
const parity = (i) => {
  let p = 0;
  for (; i; i >>= 1) p ^= i & 1;
  return p;
};

/** The steps to show: all on, all off, then each bit and a check bit, with inverses. */
export function mapSteps(count) {
  const steps = [{ kind: 'on' }, { kind: 'off' }];
  for (let bit = 0; bit <= mapBits(count); bit++) steps.push({ bit, inv: false }, { bit, inv: true });
  return steps;
}

/** Colours of every pixel for a step. */
export function stepColours(step, count, level = 255) {
  const bits = mapBits(count);
  return Array.from({ length: count }, (_, i) => {
    const on = step.kind ? step.kind === 'on' : ((step.bit === bits ? parity(i) : (i >> step.bit) & 1) === 1) !== step.inv;
    return on ? [level, level, level] : [0, 0, 0];
  });
}

/** frames: one luminance array per step. Returns [x, y] in camera pixels for each LED, or null where it was not seen. */
export function findPixels(frames, width, height, count, { minContrast = 20 } = {}) {
  const bits = mapBits(count);
  const sum = Array.from({ length: count }, () => [0, 0, 0, 0]);
  let top = 0;
  for (let p = 0; p < width * height; p++) top = Math.max(top, frames[0][p] - frames[1][p]);
  const floor = Math.max(minContrast, top * 0.25);
  const read = new Int32Array(width * height).fill(-1);
  for (let p = 0; p < width * height; p++) {
    const light = frames[0][p] - frames[1][p];
    if (light < floor) continue;
    let id = 0,
      check = 0,
      clear = true;
    for (let bit = 0; bit <= bits; bit++) {
      const d = frames[2 + bit * 2][p] - frames[3 + bit * 2][p];
      // Between two LEDs both can shine in: such pixels are no evidence.
      if (Math.abs(d) < light * 0.4) {
        clear = false;
        break;
      }
      if (d > 0) {
        if (bit === bits) check = 1;
        else id |= 1 << bit;
      }
    }
    if (clear && id < count && parity(id) === check) read[p] = id;
  }
  for (let p = 0; p < read.length; p++) {
    const id = read[p];
    if (id < 0) continue;
    const w = frames[0][p] - frames[1][p];
    // Reflections are dimmer than the LED itself, so the square weights them down.
    const s = sum[id];
    s[0] += (p % width) * w * w;
    s[1] += Math.floor(p / width) * w * w;
    s[2] += w * w;
  }
  return sum.map(([x, y, w]) => (w ? [x / w + 0.5, y / w + 0.5] : null));
}

/** Camera positions as places on the picture. LEDs that were not seen go between their neighbours.
 *  fit: 'fill' stretches the shape over the whole picture, 'shape' keeps its proportions, 'view' takes the camera's view as the picture. */
export function toPicture(found, width, height, { fit = 'shape', mirror = false, aspect = 16 / 9 } = {}) {
  const seen = found.map((p, i) => [p, i]).filter(([p]) => p);
  if (seen.length < 2) return null;
  const xs = seen.map(([p]) => p[0]),
    ys = seen.map(([p]) => p[1]);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys),
    w = Math.max(1e-6, Math.max(...xs) - x0),
    h = Math.max(1e-6, Math.max(...ys) - y0);
  const place = ([x, y]) => {
    if (fit === 'view') return [x / width, y / height];
    if (fit === 'fill') return [0.02 + (0.96 * (x - x0)) / w, 0.02 + (0.96 * (y - y0)) / h];
    const scale = Math.min((0.96 * aspect) / w, 0.96 / h);
    return [0.5 + ((x - x0 - w / 2) * scale) / aspect, 0.5 + (y - y0 - h / 2) * scale];
  };
  const out = found.map((p) => {
    if (!p) return null;
    const [x, y] = place(p);
    return [mirror ? 1 - x : x, y];
  });
  for (let i = 0; i < out.length; i++) {
    if (out[i]) continue;
    let a = i - 1,
      b = i + 1;
    while (b < out.length && !found[b]) b++;
    const before = a >= 0 ? out[a] : null,
      after = b < out.length ? out[b] : null;
    // Earlier gaps are filled already, so `a` is always the pixel just before.
    out[i] = before && after ? [before[0] + (after[0] - before[0]) / (b - a), before[1] + (after[1] - before[1]) / (b - a)] : [...(before || after)];
  }
  return out.map((p) => p.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4));
}

/** One line per pixel: its number, DMX address and place on the picture. */
export function pixelMapCsv(fixture, places, channelsPerPixel) {
  const perUniverse = Math.floor(512 / channelsPerPixel);
  const first = Math.floor((513 - fixture.address) / channelsPerPixel);
  const rows = places.map(([x, y], i) => {
    const later = i - first;
    const [universe, address] = later < 0 ? [fixture.universe, fixture.address + i * channelsPerPixel] : [fixture.universe + 1 + Math.floor(later / perUniverse), 1 + (later % perUniverse) * channelsPerPixel];
    return [i + 1, universe, address, Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4].join(',');
  });
  return ['pixel,universe,address,x,y', ...rows].join('\r\n') + '\r\n';
}

/** Places from a pixel map: columns x and y (any scale; fitted when they are not 0 to 1), in the order of the pixels. */
export function readPixelMap(text) {
  const lines = String(text).split(/\r?\n/).filter((l) => l.trim());
  const sep = /;/.test(lines[0] || '') ? ';' : /\t/.test(lines[0] || '') ? '\t' : ',';
  const cells = lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')));
  const head = (cells[0] || []).map((c) => c.toLowerCase());
  const named = head.includes('x') && head.includes('y');
  const xAt = named ? head.indexOf('x') : 0,
    yAt = named ? head.indexOf('y') : 1;
  const number = (c) => (c === undefined || c === '' ? NaN : Number(sep === ';' ? c.replace(',', '.') : c));
  const points = cells.slice(named ? 1 : 0).map((c) => [number(c[xAt]), number(c[yAt])]);
  if (!points.length || !points.every((p) => p.every(Number.isFinite))) throw new Error('A pixel map needs a table with the columns x and y, one row for each pixel.');
  if (points.every((p) => p.every((v) => v >= 0 && v <= 1))) return points;
  const size = points.length === 1 ? null : toPicture(points, 1, 1, { fit: 'shape' });
  if (!size) throw new Error('A pixel map needs at least two pixels.');
  return size;
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Runs the whole capture. `show(colours or null)` lights the strip; `grab()` gives { width, height, data } of the camera. */
export async function captureMap({ count, show, grab, settle = 300, level = 255, cancelled = () => false, onStep = () => {}, sleep = wait }) {
  const steps = mapSteps(count);
  const frames = [];
  let width = 0,
    height = 0;
  try {
    for (const [k, step] of steps.entries()) {
      if (cancelled()) return null;
      show(stepColours(step, count, level));
      onStep(k, steps.length);
      await sleep(settle);
      const image = await grab();
      ({ width, height } = image);
      frames.push(luminance(image.data));
    }
  } finally {
    show(null);
  }
  return { found: findPixels(frames, width, height, count), width, height };
}
