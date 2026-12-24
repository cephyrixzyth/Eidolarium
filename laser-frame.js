// Turns line drawings into points for a laser projector: the order of the lines, dark
// travel between them, extra points on corners, zones that stay dark, and the checks
// that keep a beam from standing still. Pure, so it is unit tested in Node.
//
// Paths are { points: [[x, y], ...], closed, color: [r, g, b] } in picture fractions
// (0,0 top left) with colours from 0 to 1. A frame is an array of { x, y, r, g, b }
// with x and y from -1 to 1 (y up) and colours from 0 to 1.
export const LASER_KEY = 'eidolarium.laser.v1';
export const SOURCES = [
  ['picture', 'Outlines of the picture'],
  ['text', 'Text'],
  ['shape', 'A shape'],
  ['file', 'An ILDA file'],
  ['test', 'Test pattern'],
];
export const SHAPES = [['circle', 'Circle'], ['wave', 'Wave'], ['star', 'Star'], ['square', 'Square'], ['line', 'Line'], ['spiral', 'Spiral']];
export const DEVICES = [
  ['etherdream', 'Ether Dream (network)'],
  ['idn', 'IDN, ILDA Digital Network'],
  ['helios', 'Helios DAC (USB, from this browser)'],
];
export const MIN_SIZE = 0.06; // A lit frame smaller than this (of 2) stays dark.
const STILL = 0.01; // Lit points this close together count as one spot,
const STILL_MS = 2; // which may be lit this long.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d);
const pick = (list, v) => (list.some(([k]) => k === v) ? v : list[0][0]);
const HEX = /^#[0-9a-f]{6}$/i;
export const hexColor = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Saved settings, cleaned. Whether the laser is armed is never saved. */
export function sanitizeLaser(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const corners = Array.isArray(s.corners) && s.corners.length === 4 && s.corners.every((c) => Array.isArray(c) && c.length === 2 && c.every(Number.isFinite)) ? s.corners.map((c) => c.map((v) => clamp(v, 0, 1))) : [[0, 0], [1, 0], [1, 1], [0, 1]];
  return {
    device: pick(DEVICES, s.device),
    host: typeof s.host === 'string' && /^[A-Za-z0-9.-]{0,120}$/.test(s.host.trim()) ? s.host.trim() : '',
    source: pick(SOURCES, s.source),
    text: typeof s.text === 'string' ? s.text.slice(0, 60) : 'EIDOLARIUM',
    shape: pick(SHAPES, s.shape),
    color: HEX.test(s.color) ? s.color : '#00ff66',
    ownColor: s.ownColor !== false,
    size: num(s.size, 0.1, 1, 0.8),
    spin: num(s.spin, -2, 2, 0),
    pulse: num(s.pulse, 0, 1, 0.3),
    levels: Math.round(num(s.levels, 1, 4, 1)),
    threshold: num(s.threshold, 0.1, 0.9, 0.4),
    // A fifth of full power until somebody turns it up on purpose.
    level: num(s.level, 0, 1, 0.2),
    pps: Math.round(num(s.pps, 5000, 45000, 20000)),
    colorDelay: Math.round(num(s.colorDelay, -20, 20, 0)),
    flipX: s.flipX === true,
    flipY: s.flipY === true,
    corners,
    // Rectangles of the output that stay dark: [x, y, width, height].
    masks: (Array.isArray(s.masks) ? s.masks : []).slice(0, 12).flatMap((m) =>
      Array.isArray(m) && m.length === 4 && m.every(Number.isFinite) ? [[clamp(m[0], 0, 1), clamp(m[1], 0, 1), clamp(m[2], 0.01, 1), clamp(m[3], 0.01, 1)]] : []),
  };
}

const TAU = Math.PI * 2;
/** Moving test shapes, round the middle of the picture. t in seconds, pulse 0 to 1. */
export function shapePaths(shape, { t = 0, size = 0.8, spin = 0, color = [0, 1, 0.4], aspect = 16 / 9 } = {}) {
  const r = size / 2,
    a = t * spin * TAU,
    at = (x, y) => [0.5 + (x * Math.cos(a) - y * Math.sin(a)) / aspect, 0.5 + x * Math.sin(a) + y * Math.cos(a)];
  const ring = (n, radius) => Array.from({ length: n }, (_, i) => at(radius(i) * Math.cos((i / n) * TAU), radius(i) * Math.sin((i / n) * TAU)));
  if (shape === 'line') return [{ points: [at(-r, 0), at(r, 0)], closed: false, color }];
  if (shape === 'square') return [{ points: [at(-r, -r), at(r, -r), at(r, r), at(-r, r)], closed: true, color }];
  if (shape === 'star') return [{ points: ring(10, (i) => (i % 2 ? r * 0.45 : r)), closed: true, color }];
  if (shape === 'spiral') return [{ points: Array.from({ length: 121 }, (_, i) => at((r * (0.1 + 0.9 * i / 120)) * Math.cos((i / 40) * TAU), (r * (0.1 + 0.9 * i / 120)) * Math.sin((i / 40) * TAU))), closed: false, color }];
  if (shape === 'wave') return [{ points: Array.from({ length: 81 }, (_, i) => at((i / 40 - 1) * r, Math.sin((i / 80) * TAU * 2 + t * 3) * r * 0.3)), closed: false, color }];
  return [{ points: ring(60, () => r), closed: true, color }];
}
/** The outer edge, a cross and the three colours, to set size, zone and colour delay. */
export function testPaths() {
  const box = (i) => [[i, i], [1 - i, i], [1 - i, 1 - i], [i, 1 - i]];
  return [
    { points: box(0), closed: true, color: [1, 1, 1] },
    { points: [[0.1, 0.5], [0.9, 0.5]], closed: false, color: [1, 0, 0] },
    { points: [[0.5, 0.1], [0.5, 0.9]], closed: false, color: [0, 1, 0] },
    { points: box(0.25), closed: true, color: [0, 0, 1] },
  ];
}

/** Traced outlines (in cells of a w by h picture) as paths in the picture's colours, at full strength. */
export function tracedPaths(loops, w, h, pixels, color = null) {
  const at = ([x, y]) => [(x + 0.5) / w, (y + 0.5) / h];
  if (color) return loops.map((l) => ({ points: l.points.map(at), closed: true, color }));
  // The brightest colour next to the outline, which itself runs along the dark edge.
  const colour = ([x, y]) => {
    let best = null, most = -1;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const i = (clamp(Math.round(y) + dy, 0, h - 1) * w + clamp(Math.round(x) + dx, 0, w - 1)) * 4,
          v = pixels[i] + pixels[i + 1] + pixels[i + 2];
        if (v > most) [best, most] = [i, v];
      }
    const top = Math.max(pixels[best], pixels[best + 1], pixels[best + 2], 1);
    return [0, 1, 2].map((k) => pixels[best + k] / top);
  };
  const out = [];
  for (const { points } of loops) {
    const ring = [...points, points[0]];
    let path = null;
    ring.forEach((p, i) => {
      const c = colour(p);
      path?.points.push(at(p));
      if (i < ring.length - 1 && (!path || c.some((v, k) => Math.abs(v - path.color[k]) > 0.25))) out.push((path = { points: [at(p)], closed: false, color: c }));
    });
  }
  return out;
}

const length = (p) => p.reduce((n, q, i) => (i ? n + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
/** Lines in an order with little dark travel. An open line may turn round, a closed one starts nearest. */
export function orderPaths(paths) {
  const left = paths.filter((p) => p.points.length > 1).map((p) => ({ ...p })),
    out = [];
  let at = [0.5, 0.5];
  const far = (q) => (q[0] - at[0]) ** 2 + (q[1] - at[1]) ** 2;
  while (left.length) {
    let best = null;
    left.forEach((p, i) => {
      const starts = p.closed ? p.points.keys() : [0, p.points.length - 1];
      for (const k of starts) {
        const d = far(p.points[k]);
        if (!best || d < best.d) best = { d, i, k };
      }
    });
    const [p] = left.splice(best.i, 1);
    if (p.closed) p.points = [...p.points.slice(best.k), ...p.points.slice(0, best.k), p.points[best.k]];
    else if (best.k) p.points = [...p.points].reverse();
    out.push(p);
    at = p.points.at(-1);
  }
  return out;
}

/** The map from picture fractions onto the output's four corners (top left, clockwise). */
export function cornerMap(corners) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2,
    sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3,
    den = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(den) < 1e-9) return null;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return w > 1e-6 ? [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w] : null;
  };
}

const DARK_STEP = 0.08, // Furthest move between two points, of an output 2 wide: dark
  LIT_STEP = 0.03, // and lit.
  SETTLE = 4; // Dark points before and after a line, while the mirrors come to rest.
export const MIN_RATE = 20; // Fewer drawings a second than this flicker badly.

/** One frame of points for the paths. Drops the shortest lines when it would take too long to draw. */
export function buildFrame(paths, settings) {
  const s = settings,
    map = cornerMap(s.corners);
  if (!map) return { points: [], dropped: 0 };
  const limit = Math.floor(s.pps / MIN_RATE);
  let kept = paths.filter((p) => p.points.length > 1);
  const total = kept.length;
  // A line takes at least this many points, so more lines than that never fit. Ordering
  // thousands of them first would hold up the whole picture.
  const most = Math.max(1, Math.floor(limit / (SETTLE * 2 + 1)));
  if (total > most) {
    const long = new Map(kept.map((p) => [p, length(p.points)]));
    kept = [...kept].sort((a, b) => long.get(b) - long.get(a)).slice(0, most);
  }
  let points = draw(kept);
  while (points.length > limit && kept.length > 1) {
    const share = limit / points.length;
    kept = [...kept].sort((a, b) => length(b.points) - length(a.points)).slice(0, Math.max(1, Math.min(kept.length - 1, Math.ceil(kept.length * share))));
    points = draw(kept);
  }
  // One long line: draw it coarser rather than not at all.
  for (let step = 1.5; points.length > limit && step < 4; step += 0.5) points = draw(kept, step);
  return { points: guard(shiftColors(points.slice(0, limit * 2), s.colorDelay), s.pps), dropped: total - kept.length };

  function place([u, v]) {
    const q = map(clamp(u, 0, 1), clamp(v, 0, 1)) || [0.5, 0.5];
    const x = clamp(q[0], 0, 1), y = clamp(q[1], 0, 1);
    return [(s.flipX ? 1 - x : x) * 2 - 1, 1 - (s.flipY ? 1 - y : y) * 2];
  }
  function hidden(x, y) {
    const u = (x + 1) / 2, v = (1 - y) / 2;
    return s.masks.some(([mx, my, w, h]) => u >= mx && u <= mx + w && v >= my && v <= my + h);
  }
  function draw(list, coarse = 1) {
    const out = [];
    let at = null, first = null;
    const dot = (x, y, c) => {
      const on = c && !hidden(x, y);
      out.push({ x, y, r: on ? c[0] * s.level : 0, g: on ? c[1] * s.level : 0, b: on ? c[2] * s.level : 0 });
    };
    const travel = (to) => {
      if (at) {
        const n = Math.ceil(Math.hypot(to[0] - at[0], to[1] - at[1]) / DARK_STEP);
        for (let i = 1; i <= n; i++) dot(at[0] + ((to[0] - at[0]) * i) / n, at[1] + ((to[1] - at[1]) * i) / n, null);
      }
      for (let i = 0; i < SETTLE; i++) dot(...to, null);
    };
    for (const p of orderPaths(list)) {
      const c = p.color.map((v) => clamp(v, 0, 1)),
        q = p.points.map(place);
      first ||= q[0];
      travel(q[0]);
      for (let i = 1; i < q.length; i++) {
        const [a, b] = [q[i - 1], q[i]],
          d = Math.hypot(b[0] - a[0], b[1] - a[1]),
          n = Math.max(1, Math.ceil(d / (LIT_STEP * coarse)));
        for (let k = 1; k <= n; k++) dot(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, c);
        // Sharp corners get a moment more, or the mirrors round them off.
        const e = q[i + 1];
        if (e && d > 1e-6) {
          const turn = ((b[0] - a[0]) * (e[0] - b[0]) + (b[1] - a[1]) * (e[1] - b[1])) / (d * (Math.hypot(e[0] - b[0], e[1] - b[1]) || 1));
          if (turn < 0.7) for (let k = 0; k < (turn < 0 ? 4 : 2); k++) dot(...b, c);
        }
      }
      at = q.at(-1);
      for (let i = 0; i < SETTLE; i++) dot(...at, null);
    }
    if (first) travel(first);
    return out;
  }
}
/** Colours moved by some points, for projectors whose light is slower or faster than their mirrors. */
export function shiftColors(points, by) {
  if (!by || !points.length) return points;
  const n = points.length;
  return points.map((p, i) => {
    const c = points[(((i - by) % n) + n) % n];
    return { x: p.x, y: p.y, r: c.r, g: c.g, b: c.b };
  });
}
/** Turns the light off where the beam would stand still, and altogether for a picture too small to spread it. */
export function guard(points, pps) {
  const most = Math.max(4, Math.floor((pps * STILL_MS) / 1000));
  let x0 = 9, x1 = -9, y0 = 9, y1 = -9, spot = null, held = 0;
  const lit = (p) => p.r > 0 || p.g > 0 || p.b > 0;
  const out = points.map((p) => {
    if (!lit(p)) return p;
    // Dark moments do not clear the count: a dot that blinks is still a dot.
    if (spot && Math.hypot(p.x - spot.x, p.y - spot.y) < STILL) held++;
    else [spot, held] = [p, 1];
    if (held > most) return { x: p.x, y: p.y, r: 0, g: 0, b: 0 };
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
    return p;
  });
  return Math.max(x1 - x0, y1 - y0) >= MIN_SIZE ? out : out.map(({ x, y }) => ({ x, y, r: 0, g: 0, b: 0 }));
}

/** For the launcher: seven bytes a point, x and y as 16-bit numbers, then red, green and blue. */
export function encodePoints(points) {
  const out = new Uint8Array(points.length * 7),
    view = new DataView(out.buffer);
  points.forEach((p, i) => {
    view.setInt16(i * 7, Math.round(clamp(p.x, -1, 1) * 32767));
    view.setInt16(i * 7 + 2, Math.round(clamp(p.y, -1, 1) * 32767));
    [p.r, p.g, p.b].forEach((c, k) => (out[i * 7 + 4 + k] = Math.round(clamp(c, 0, 1) * 255)));
  });
  return out;
}

// -- ILDA files (.ild) ------------------------------------------------------------
// The standard's 64 colours, for files without colours of their own.
const PALETTE = (() => {
  const out = [];
  const ramp = (from, to, n) => {
    for (let i = 0; i < n; i++) out.push(from.map((v, k) => (v + ((to[k] - v) * i) / n)));
  };
  ramp([1, 0, 0], [1, 1, 0], 16);
  ramp([1, 1, 0], [0, 1, 0], 8);
  ramp([0, 1, 0], [0, 1, 1], 8);
  ramp([0, 1, 1], [0, 0, 1], 8);
  ramp([0, 0, 1], [1, 0, 1], 8);
  ramp([1, 0, 1], [1, 1, 1], 8);
  while (out.length < 64) out.push([1, 1, 1]);
  return out;
})();
export const MAX_ILDA_FRAMES = 3000;
/** Frames of an ILDA file, each an array of points like buildFrame's. */
export function readIlda(buffer) {
  const view = new DataView(buffer),
    frames = [];
  let at = 0,
    palette = PALETTE;
  const tag = (i) => String.fromCharCode(...new Uint8Array(buffer, i, 4));
  while (at + 32 <= buffer.byteLength) {
    if (tag(at) !== 'ILDA') break;
    const format = view.getUint8(at + 7),
      count = view.getUint16(at + 24),
      size = { 0: 8, 1: 6, 2: 3, 4: 10, 5: 8 }[format];
    at += 32;
    if (!count) break;
    if (!size) throw new Error('This ILDA file uses a format this studio does not know (' + format + ').');
    if (at + count * size > buffer.byteLength) throw new Error('This ILDA file is cut short.');
    if (format === 2) {
      palette = Array.from({ length: count }, (_, i) => [0, 1, 2].map((k) => view.getUint8(at + i * 3 + k) / 255));
    } else {
      if (frames.length >= MAX_ILDA_FRAMES) break;
      const own = format > 3,
        flat = format === 1 || format === 5;
      frames.push(Array.from({ length: count }, (_, i) => {
        const o = at + i * size,
          c = o + (flat ? 4 : 6),
          dark = view.getUint8(c) & 64;
        const [r, g, b] = dark ? [0, 0, 0] : own ? [3, 2, 1].map((k) => view.getUint8(c + k) / 255) : palette[view.getUint8(c + 1)] || [1, 1, 1];
        return { x: view.getInt16(o) / 32768, y: view.getInt16(o + 2) / 32768, r, g, b };
      }));
    }
    at += count * size;
  }
  if (!frames.length) throw new Error('This is not an ILDA file, or it has no frames.');
  return frames;
}
/** Frames as an ILDA file with true colours (format 5). */
export function writeIlda(frames, name = 'Eidolar') {
  const list = frames.filter((f) => f.length).map((f) => f.slice(0, 65535)),
    out = new Uint8Array(list.reduce((n, f) => n + 32 + f.length * 8, 32)),
    view = new DataView(out.buffer);
  let at = 0;
  const words = (text, o) => [...text.slice(0, 8)].forEach((c, i) => (out[o + i] = c.charCodeAt(0) & 127));
  const head = (count, i) => {
    words('ILDA', at);
    out[at + 7] = 5;
    words(name, at + 8);
    words('Eidolar', at + 16);
    view.setUint16(at + 24, count);
    view.setUint16(at + 26, i);
    view.setUint16(at + 28, list.length);
    at += 32;
  };
  list.forEach((f, i) => {
    head(f.length, i);
    f.forEach((p, k) => {
      view.setInt16(at, Math.round(clamp(p.x, -1, 1) * 32767));
      view.setInt16(at + 2, Math.round(clamp(p.y, -1, 1) * 32767));
      out[at + 4] = (k === f.length - 1 ? 128 : 0) | (p.r || p.g || p.b ? 0 : 64);
      [p.b, p.g, p.r].forEach((c, n) => (out[at + 5 + n] = Math.round(clamp(c, 0, 1) * 255)));
      at += 8;
    });
  });
  head(0, 0);
  return out;
}
/** An ILDA frame as paths, so that it goes through the same zone, level and checks as everything else. */
export function framePaths(frame) {
  const out = [];
  let path = null;
  frame.forEach((p, i) => {
    const from = frame[i - 1];
    if (!from || !(p.r || p.g || p.b)) return void (path = null);
    const color = [p.r, p.g, p.b],
      at = [(p.x + 1) / 2, (1 - p.y) / 2];
    if (!path || path.color.some((c, k) => Math.abs(c - color[k]) > 0.02)) out.push((path = { points: [[(from.x + 1) / 2, (1 - from.y) / 2]], closed: false, color }));
    const [u, v] = path.points.at(-1);
    if (Math.hypot(at[0] - u, at[1] - v) > 1e-4) path.points.push(at);
  });
  return out.filter((p) => p.points.length > 1);
}
