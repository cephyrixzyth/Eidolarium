// Finds shapes in a picture: areas of one colour (a magic wand), bright areas,
// closed outlines, projected dots and printed markers. Pure functions over
// pixel data; positions come back as fractions of the picture.
import { project, squareToQuad } from './output-depth.js';

export function grey(rgba) {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}

// Connected areas of non-zero pixels: [{ id, size, x0, y0, x1, y1, start }] and
// the label of every pixel (0 is none). start is the first pixel in reading order.
export function areas(bits, w, h) {
  const labels = new Int32Array(w * h),
    stack = new Int32Array(w * h),
    list = [];
  for (let i = 0; i < bits.length; i++) {
    if (!bits[i] || labels[i]) continue;
    const id = list.length + 1,
      a = { id, size: 0, x0: w, y0: h, x1: 0, y1: 0, start: i };
    let top = 0;
    stack[top++] = i;
    labels[i] = id;
    while (top) {
      const k = stack[--top],
        x = k % w,
        y = (k - x) / w;
      a.size++;
      if (x < a.x0) a.x0 = x;
      if (x > a.x1) a.x1 = x;
      if (y < a.y0) a.y0 = y;
      if (y > a.y1) a.y1 = y;
      if (x && bits[k - 1] && !labels[k - 1]) (labels[k - 1] = id), (stack[top++] = k - 1);
      if (x < w - 1 && bits[k + 1] && !labels[k + 1]) (labels[k + 1] = id), (stack[top++] = k + 1);
      if (y && bits[k - w] && !labels[k - w]) (labels[k - w] = id), (stack[top++] = k - w);
      if (y < h - 1 && bits[k + w] && !labels[k + w]) (labels[k + w] = id), (stack[top++] = k + w);
    }
    list.push(a);
  }
  return { list, labels };
}

// Walks round the outside of one area, clockwise, from its first pixel.
export function trace(labels, w, h, area) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === area.id;
  const steps = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const sx = area.start % w,
    sy = Math.floor(area.start / w),
    out = [];
  let x = sx,
    y = sy,
    dir = 0;
  const limit = area.size * 4 + 8;
  for (let n = 0; n < limit; n++) {
    out.push([x, y]);
    let found = false;
    // Turn left first, then sweep clockwise.
    for (let k = 0; k < 8; k++) {
      const d = (dir + 6 + k) % 8;
      if (!at(x + steps[d][0], y + steps[d][1])) continue;
      x += steps[d][0];
      y += steps[d][1];
      dir = d;
      found = true;
      break;
    }
    if (!found || (x === sx && y === sy)) break;
  }
  return out;
}

// Drops points that stray less than `slack` from the line (Douglas-Peucker).
export function simplify(points, slack) {
  if (points.length < 4) return points;
  // Start from the two points farthest apart, so the seam is a real corner.
  let a = 0,
    b = 0;
  const farthest = (from) => points.reduce((best, p, i) => (Math.hypot(p[0] - points[from][0], p[1] - points[from][1]) > Math.hypot(points[best][0] - points[from][0], points[best][1] - points[from][1]) ? i : best), from);
  a = farthest(0);
  b = farthest(a);
  if (a > b) [a, b] = [b, a];
  const reduce = (list) => {
    const keep = new Uint8Array(list.length);
    keep[0] = keep[list.length - 1] = 1;
    const todo = [[0, list.length - 1]];
    while (todo.length) {
      const [i, j] = todo.pop(),
        [x0, y0] = list[i],
        dx = list[j][0] - x0,
        dy = list[j][1] - y0,
        len = Math.hypot(dx, dy) || 1;
      let far = 0,
        at = -1;
      for (let k = i + 1; k < j; k++) {
        const d = Math.abs((list[k][0] - x0) * dy - (list[k][1] - y0) * dx) / len;
        if (d > far) {
          far = d;
          at = k;
        }
      }
      if (far > slack) {
        keep[at] = 1;
        todo.push([i, at], [at, j]);
      }
    }
    return list.filter((_, i) => keep[i]);
  };
  const one = reduce(points.slice(a, b + 1)),
    two = reduce([...points.slice(b), ...points.slice(0, a + 1)]);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}

const outline = (labels, w, h, area, slack) => {
  let points = simplify(trace(labels, w, h, area), slack);
  // Up to 64 points fit in a surface.
  for (let s = slack * 1.5; points.length > 60; s *= 1.5) points = simplify(trace(labels, w, h, area), s);
  return points.map(([x, y]) => [(x + 0.5) / w, (y + 0.5) / h]);
};

// Fills holes, so a window's glazing bars or a label do not cut a shape up.
function filled(bits, w, h) {
  const outside = new Uint8Array(w * h);
  const stack = [];
  const push = (i) => {
    if (!bits[i] && !outside[i]) {
      outside[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) push(x), push((h - 1) * w + x);
  for (let y = 0; y < h; y++) push(y * w), push(y * w + w - 1);
  while (stack.length) {
    const i = stack.pop(),
      x = i % w;
    if (x) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  return outside.map((v) => (v ? 0 : 1));
}

// Magic wand: the outline of the area of similar colour round a point.
export function wand(rgba, w, h, [u, v], tolerance = 0.12) {
  const px = Math.min(w - 1, Math.max(0, Math.floor(u * w))),
    py = Math.min(h - 1, Math.max(0, Math.floor(v * h)));
  // The middle colour of a small patch, so one odd pixel does not decide.
  const patch = [[], [], []];
  for (let y = Math.max(0, py - 2); y <= Math.min(h - 1, py + 2); y++)
    for (let x = Math.max(0, px - 2); x <= Math.min(w - 1, px + 2); x++) for (let c = 0; c < 3; c++) patch[c].push(rgba[(y * w + x) * 4 + c]);
  const aim = patch.map((l) => l.sort((a, b) => a - b)[l.length >> 1]);
  const limit = tolerance * 441;
  const bits = new Uint8Array(w * h);
  for (let i = 0; i < bits.length; i++) {
    const j = i * 4;
    bits[i] = Math.hypot(rgba[j] - aim[0], rgba[j + 1] - aim[1], rgba[j + 2] - aim[2]) <= limit ? 1 : 0;
  }
  bits[py * w + px] = 1;
  const first = areas(bits, w, h),
    id = first.labels[py * w + px];
  const only = filled(first.labels.map((l) => (l === id ? 1 : 0)), w, h);
  const { list, labels } = areas(only, w, h);
  const area = list.reduce((a, b) => (b.size > a.size ? b : a));
  if (area.size < 30) return null;
  const points = outline(labels, w, h, area, Math.max(w, h) / 250);
  return points.length >= 3 ? { points, share: area.size / (w * h) } : null;
}

// Separates light from dark where the two groups are most distinct (Otsu).
export function splitLevel(g) {
  const hist = new Uint32Array(256);
  for (const v of g) hist[v]++;
  let sum = 0;
  hist.forEach((n, i) => (sum += n * i));
  let below = 0,
    belowSum = 0,
    best = 0,
    level = 128;
  for (let i = 0; i < 256; i++) {
    below += hist[i];
    if (!below || below === g.length) continue;
    belowSum += hist[i] * i;
    const a = belowSum / below,
      b = (sum - belowSum) / (g.length - below);
    const between = below * (g.length - below) * (a - b) ** 2;
    if (between > best) {
      best = between;
      level = i;
    }
  }
  return level;
}
// Every separate shape: `bright` areas, `dark` areas, or areas closed in by
// `edges`. Shapes under `least` of the picture, or touching three sides of it, are left out.
export function findShapes(rgba, w, h, { mode = 'bright', least = 0.004, most = 0.6 } = {}) {
  const g = grey(rgba),
    bits = new Uint8Array(w * h);
  if (mode === 'edges') {
    const strength = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1],
          gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
        strength[i] = Math.min(255, Math.hypot(gx, gy) / 3);
      }
    const level = Math.max(18, splitLevel(strength) * 0.8);
    // Edges thickened by a pixel close small gaps.
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        bits[i] = strength[i] > level || strength[i - 1] > level || strength[i + 1] > level || strength[i - w] > level || strength[i + w] > level ? 0 : 1;
      }
  } else {
    const level = splitLevel(g);
    for (let i = 0; i < bits.length; i++) bits[i] = g[i] > level === (mode === 'bright') ? 1 : 0;
  }
  const { list, labels } = areas(bits, w, h);
  return list
    .filter((a) => a.size >= least * w * h && a.size <= most * w * h && (a.x0 <= 1) + (a.y0 <= 1) + (a.x1 >= w - 2) + (a.y1 >= h - 2) < 3)
    .sort((a, b) => b.size - a.size)
    .slice(0, 32)
    .map((a) => ({ points: outline(labels, w, h, a, Math.max(w, h) / 200), share: a.size / (w * h) }))
    .filter((s) => s.points.length >= 3);
}

// Four corners in order (top left, top right, bottom right, bottom left).
export function orderCorners(points) {
  const cx = points.reduce((n, p) => n + p[0], 0) / 4,
    cy = points.reduce((n, p) => n + p[1], 0) / 4;
  const round = [...points].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  const first = round.reduce((best, p, i) => (p[0] + p[1] < round[best][0] + round[best][1] ? i : best), 0);
  return [0, 1, 2, 3].map((k) => round[(first + k) % 4]);
}
// The four dots lit in one camera picture and not in the other.
export function findDots(lit, dark, w, h) {
  const a = grey(lit),
    b = grey(dark);
  const gain = new Uint8Array(w * h);
  let top = 0;
  for (let i = 0; i < gain.length; i++) {
    gain[i] = Math.max(0, a[i] - b[i]);
    if (gain[i] > top) top = gain[i];
  }
  if (top < 25) return null;
  const { list, labels } = areas(gain.map((v) => (v > top * 0.5 ? 1 : 0)), w, h);
  const dots = list.sort((p, q) => q.size - p.size).slice(0, 4);
  if (dots.length < 4 || dots[3].size < dots[0].size * 0.08) return null;
  const centres = dots.map((d) => {
    let n = 0,
      x = 0,
      y = 0;
    for (let j = d.y0; j <= d.y1; j++)
      for (let i = d.x0; i <= d.x1; i++)
        if (labels[j * w + i] === d.id) {
          const v = gain[j * w + i];
          n += v;
          x += v * (i + 0.5);
          y += v * (j + 0.5);
        }
    return [x / n / w, y / n / h];
  });
  return orderCorners(centres);
}

export function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m,
    A = e * i - f * h,
    B = f * g - d * i,
    C = d * h - e * g,
    det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
}
export const multiply3 = (p, q) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => p[r * 3] * q[c] + p[r * 3 + 1] * q[c + 3] + p[r * 3 + 2] * q[c + 6]));
// The matrix that sends the four points `from` to the four points `to`.
export function quadToQuad(from, to) {
  const back = invert3(squareToQuad(from));
  return back && multiply3(squareToQuad(to), back);
}

// ---- Printed markers ----
// The classic 5 x 5 square markers (ids 0 to 1023) inside a black frame.

const ROWS = [
  [1, 0, 0, 0, 0],
  [1, 0, 1, 1, 1],
  [0, 1, 0, 0, 1],
  [0, 1, 1, 1, 0],
];
export const markerBits = (id) => [8, 6, 4, 2, 0].flatMap((shift) => ROWS[(id >> shift) & 3]);
const turnedBits = (bits) => Array.from({ length: 25 }, (_, i) => bits[(i % 5) * 5 + 4 - Math.floor(i / 5)]);
const readBits = (bits) => {
  let id = 0;
  for (let r = 0; r < 5; r++) {
    const k = ROWS.findIndex((row) => row.every((v, c) => v === bits[r * 5 + c]));
    if (k < 0) return -1;
    id = (id << 2) | k;
  }
  return id;
};
// Some markers also read as a marker when turned; those are not offered or read.
export function clearMarker(id) {
  let bits = markerBits(id);
  for (let t = 0; t < 3; t++) if (readBits((bits = turnedBits(bits))) >= 0) return false;
  return true;
}
export const MARKER_IDS = Array.from({ length: 1024 }, (_, id) => id).filter(clearMarker);
export function markerSvg(id, size = 200) {
  const bits = markerBits(id);
  // White surround, black frame, then the bits: nine cells a side.
  const cells = bits.flatMap((on, i) => (on ? [`<rect x="${2 + (i % 5)}" y="${2 + Math.floor(i / 5)}" width="1.01" height="1.01" fill="#fff"/>`] : []));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 9 9"><rect width="9" height="9" fill="#fff"/><rect x="1" y="1" width="7" height="7"/>${cells.join('')}</svg>`;
}
function readMarker(g, w, h, quad) {
  const m = squareToQuad(quad);
  const light = (u, v) => {
    const [x, y] = project(m, [u, v]);
    const i = Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)));
    return g[i];
  };
  const cells = [];
  let low = 255,
    high = 0;
  for (let r = 0; r < 7; r++)
    for (let c = 0; c < 7; c++) {
      let sum = 0;
      for (const [a, b] of [[0.5, 0.5], [0.35, 0.5], [0.65, 0.5], [0.5, 0.35], [0.5, 0.65]]) sum += light((c + a) / 7, (r + b) / 7);
      const v = sum / 5;
      cells.push(v);
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  if (high - low < 30) return null;
  const mid = (low + high) / 2;
  for (let i = 0; i < 49; i++) if ((i < 7 || i > 41 || i % 7 === 0 || i % 7 === 6) && cells[i] > mid) return null;
  let bits = Array.from({ length: 25 }, (_, i) => (cells[(Math.floor(i / 5) + 1) * 7 + (i % 5) + 1] > mid ? 1 : 0));
  for (let turn = 0; turn < 4; turn++) {
    const id = readBits(bits);
    // The marker was seen turned `turn` quarter turns: start from its own top left.
    if (id >= 0) return !clearMarker(id) ? null : { id, corners: [0, 1, 2, 3].map((k) => quad[(k + turn) % 4]) };
    bits = turnedBits(bits);
  }
  return null;
}
export function findMarkers(rgba, w, h) {
  const g = grey(rgba);
  // A threshold from the surroundings copes with uneven light.
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g[y * w + x];
      sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + row;
    }
  }
  const reach = Math.max(8, Math.round(Math.max(w, h) / 16)),
    bits = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - reach),
        x1 = Math.min(w, x + reach + 1),
        y0 = Math.max(0, y - reach),
        y1 = Math.min(h, y + reach + 1);
      const mean = (sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      bits[y * w + x] = g[y * w + x] < mean - 7 ? 1 : 0;
    }
  const { list, labels } = areas(bits, w, h);
  const out = [];
  for (const a of list) {
    const aw = a.x1 - a.x0 + 1,
      ah = a.y1 - a.y0 + 1;
    if (aw < 14 || ah < 14 || a.size < aw * ah * 0.15) continue;
    const edge = trace(labels, w, h, a);
    const q = simplify(edge, Math.max(1.5, edge.length * 0.025));
    if (q.length !== 4) continue;
    const found = readMarker(g, w, h, orderCorners(q));
    if (found && !out.some((m) => m.id === found.id)) out.push({ id: found.id, corners: found.corners.map(([x, y]) => [(x + 0.5) / w, (y + 0.5) / h]) });
  }
  return out;
}
