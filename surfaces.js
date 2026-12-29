// Mapped surfaces inside one output: any number of shapes, each showing its own
// part of the master (or its own media), with corner pins, curved edges, fit
// modes, outline effects and group chases. Pure model and geometry; surface-gl.js
// draws them and surfaces-ui.js edits them.
//
// Positions are fractions of the output, from the top left. A surface can hang
// over the edge of the output by up to half its size.
import { project, squareToQuad } from './output-depth.js';

export const MAX_SURFACES = 64;
export const MAX_PATH = 64;
export const SHAPES = [
  ['quad', 'Rectangle'],
  ['ellipse', 'Circle or ellipse'],
  ['rounded', 'Rounded rectangle'],
  ['triangle', 'Triangle'],
  ['path', 'Drawn shape'],
  ['line', 'Line'],
];
export const FITS = [
  ['stretch', 'Stretch'],
  ['cover', 'Fill, cut the overhang'],
  ['contain', 'Show all of it'],
];
export const OUTLINES = [
  ['solid', 'Steady'],
  ['draw', 'Draw on'],
  ['runner', 'Runner'],
  ['dash', 'Marching dashes'],
  ['pulse', 'Pulse'],
];
export const EFFECTS = [
  ['none', 'None'],
  ['chase', 'Chase (one at a time)'],
  ['ripple', 'Ripple'],
  ['build', 'Build up'],
  ['pulse', 'Pulse together'],
  ['random', 'Random'],
];
export const ORDERS = [
  ['forward', 'In order'],
  ['backward', 'Reverse'],
  ['bounce', 'There and back'],
  ['out', 'From the middle'],
];
export const isPath = (s) => s.shape === 'path' || s.shape === 'line';

export function newSurface(shape = 'quad', index = 0) {
  const inset = [
    [0.3, 0.3],
    [0.7, 0.3],
    [0.7, 0.7],
    [0.3, 0.7],
  ];
  return cleanSurface({
    name: 'Surface ' + (index + 1),
    shape,
    corners: inset,
    ...(shape === 'line' ? { path: [{ p: [0.3, 0.5] }, { p: [0.7, 0.5] }], outline: { width: 0.01 } } : {}),
    ...(shape === 'path' ? { path: inset.map((p) => ({ p })) } : {}),
  });
}

const num = (v, low, high) => Number.isFinite(v) && v >= low && v <= high;
const fail = (what) => {
  throw new Error('Invalid surface ' + what + '.');
};
const spot = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => num(v, -0.5, 1.5));
const convex = (q) =>
  q.every(([x, y], i) => {
    const [bx, by] = q[(i + 1) % 4],
      [cx, cy] = q[(i + 2) % 4];
    return (bx - x) * (cy - by) - (by - y) * (cx - bx) > 1e-6;
  });
const colour = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const has = (list, v) => list.some(([k]) => k === v);

function cleanSource(s) {
  if (!s || s.type === 'program') return { type: 'program' };
  if (s.type === 'colour') return colour(s.colour) ? { type: 'colour', colour: s.colour } : fail('colour');
  if (s.type !== 'media' || !Array.isArray(s.items) || s.items.length > 64) fail('source');
  const items = s.items.map((m) => {
    if (typeof m?.name !== 'string') fail('media');
    const name = m.name.slice(0, 128);
    if (/^[0-9a-f]{64}$/.test(m.hash)) {
      if (!num(m.width, 1, 32768) || !num(m.height, 1, 32768)) fail('media');
      return { name, hash: m.hash, width: m.width, height: m.height, duration: Number(m.duration) || 0, bytes: Number(m.bytes) || 0 };
    }
    if (typeof m.data !== 'string' || m.data.length > 400000 || !/^data:image\/(webp|png|jpeg);base64,/.test(m.data) || !num(m.width, 1, 8192) || !num(m.height, 1, 8192))
      fail('media');
    return { name, data: m.data, width: m.width, height: m.height };
  });
  const seconds = s.seconds === undefined ? 0 : s.seconds;
  if (!num(seconds, 0, 86400)) fail('playlist time');
  return { type: 'media', items, seconds, ...(s.shuffle ? { shuffle: true } : {}) };
}
function cleanPath(path, shape) {
  if (!Array.isArray(path) || path.length < (shape === 'line' ? 2 : 3) || path.length > MAX_PATH) fail('path');
  return path.map((n) => {
    if (!spot(n?.p) || (n.in && !spot(n.in)) || (n.out && !spot(n.out))) fail('path point');
    return { p: [...n.p], ...(n.in ? { in: [...n.in] } : {}), ...(n.out ? { out: [...n.out] } : {}) };
  });
}
// Fills in what is missing and refuses what makes no sense.
export function cleanSurface(s) {
  if (!s || typeof s !== 'object') fail('data');
  const v = {
    name: '',
    shape: 'quad',
    fit: 'stretch',
    opacity: 1,
    crop: [0, 0, 1, 1],
    ...s,
  };
  if (typeof v.name !== 'string') fail('name');
  if (!has(SHAPES, v.shape)) fail('shape');
  if (!has(FITS, v.fit)) fail('fit');
  if (!num(v.opacity, 0, 1)) fail('opacity');
  if (!Array.isArray(v.crop) || v.crop.length !== 4 || !v.crop.every((n) => num(n, 0, 1.000000001)) || v.crop[2] < 0.005 || v.crop[3] < 0.005 || v.crop[0] + v.crop[2] > 1.000001 || v.crop[1] + v.crop[3] > 1.000001)
    fail('source area');
  if (!Array.isArray(v.corners) || v.corners.length !== 4 || !v.corners.every(spot) || !convex(v.corners)) fail('corners');
  const out = {
    name: v.name.slice(0, 60),
    shape: v.shape,
    corners: v.corners.map((p) => [...p]),
    crop: [...v.crop],
    fit: v.fit,
    opacity: v.opacity,
    source: cleanSource(v.source),
  };
  if (isPath(v)) out.path = cleanPath(v.path, v.shape);
  if (v.hidden) out.hidden = true;
  if (v.locked) out.locked = true;
  if (v.additive) out.additive = true;
  if (v.mirror) out.mirror = true;
  for (const [key, low, high, def] of [
    ['radius', 0, 0.5, 0.15],
    ['soft', 0, 0.5, 0],
    ['bulge', -1, 1, 0],
    ['wrap', -170, 170, 0],
    ['wrapY', -170, 170, 0],
  ]) {
    if (v[key] === undefined || v[key] === def || (key === 'radius' && v.shape !== 'rounded')) continue;
    if (!num(v[key], low, high)) fail(key);
    out[key] = v[key];
  }
  if (v.bows?.some?.(Boolean)) {
    if (v.bows.length !== 4 || !v.bows.every((n) => num(n, -0.5, 0.5))) fail('edge curve');
    out.bows = [...v.bows];
  }
  if (v.view) {
    const w = { x: 0, y: 0, zoom: 1, turn: 0, ...v.view };
    if (!num(w.x, -2, 2) || !num(w.y, -2, 2) || !num(w.zoom, 0.05, 20) || !num(w.turn, -360, 360)) fail('picture position');
    if (w.x || w.y || w.zoom !== 1 || w.turn) out.view = { x: w.x, y: w.y, zoom: w.zoom, turn: w.turn };
  }
  if (v.outline || v.shape === 'line') {
    const o = { width: 0.006, colour: '#ffffff', effect: 'solid', beats: 4, length: 0.2, ...v.outline };
    if (!num(o.width, 0, 0.2) || !colour(o.colour) || !has(OUTLINES, o.effect) || !num(o.beats, 0.25, 256) || !num(o.length, 0.01, 1)) fail('outline');
    out.outline = { width: o.width, colour: o.colour, effect: o.effect, beats: o.beats, length: o.length, ...(o.picture ? { picture: true } : {}) };
  }
  if (v.group) {
    if (typeof v.group !== 'string') fail('group');
    out.group = v.group.slice(0, 40);
    if (v.span) out.span = true;
  }
  if (v.track) {
    const t = v.track;
    if (typeof t.to !== 'string' || !/^(marker:\d{1,4}|person:(head|left|right|body))$/.test(t.to)) fail('tracking');
    // Where the target was when the surface was attached to it.
    const from = Array.isArray(t.from) && t.from.length === 4 && t.from.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => num(n, -20, 20))) ? t.from.map((p) => [...p]) : null;
    out.track = { to: t.to, smooth: num(t.smooth, 0, 0.98) ? t.smooth : 0.6, ...(t.whole ? { whole: true } : {}), ...(from ? { from } : {}) };
  }
  if (v.array) {
    // One of several that follow each other: see followArrays.
    const { id, kind, count, step, k, aspect } = v.array;
    if (typeof id !== 'string' || !/^[\w-]{1,24}$/.test(id) || !has(ARRAYS, kind) || !num(step, -400, 400) || !num(aspect, 0.05, 20) || ![count, k].every(Number.isInteger) || !num(count, 2, MAX_SURFACES) || !num(k, 0, count - 1)) fail('copies');
    out.array = { id, kind, count, step, k, aspect };
  }
  return out;
}
export function cleanSurfaces(list) {
  if (!Array.isArray(list) || list.length > MAX_SURFACES) throw new Error('An output holds up to ' + MAX_SURFACES + ' surfaces.');
  return list.map(cleanSurface);
}
// Group effects are shared by a group, so they are kept once per output.
export function cleanGroups(groups) {
  const out = {};
  for (const [name, g] of Object.entries(groups || {})) {
    if (!has(EFFECTS, g?.effect) || !has(ORDERS, g.order || 'forward') || !num(g.beats, 0.25, 256)) throw new Error('Invalid surface group.');
    if (g.effect !== 'none') out[name.slice(0, 40)] = { effect: g.effect, beats: g.beats, order: g.order || 'forward' };
  }
  return out;
}

// ---- Outline ----

export function flattenPath(path, closed, perCurve = 16) {
  const out = [];
  const last = closed ? path.length : path.length - 1;
  for (let i = 0; i < last; i++) {
    const a = path[i],
      b = path[(i + 1) % path.length];
    out.push([...a.p]);
    if (!a.out && !b.in) continue;
    const c1 = a.out || a.p,
      c2 = b.in || b.p;
    for (let k = 1; k < perCurve; k++) {
      const t = k / perCurve,
        s = 1 - t;
      out.push([0, 1].map((n) => s * s * s * a.p[n] + 3 * s * s * t * c1[n] + 3 * s * t * t * c2[n] + t * t * t * b.p[n]));
    }
  }
  if (!closed) out.push([...path[path.length - 1].p]);
  return out;
}

const bowed = (bows, u, v) => {
  if (!bows) return [u, v];
  const [t, r, b, l] = bows;
  const pu = 4 * u * (1 - u),
    pv = 4 * v * (1 - v);
  return [u + r * pv * u - l * pv * (1 - u), v - t * pu * (1 - v) + b * pu * v];
};
// Where a point of the surface's own unit square lands on the output.
export function place(s, matrix, [u, v]) {
  return project(matrix, bowed(s.bows, u, v));
}

// The surface's edge as points on the output.
export function outlineOf(s) {
  if (isPath(s)) return flattenPath(s.path, s.shape === 'path');
  const m = squareToQuad(s.corners),
    N = 64,
    unit = [];
  if (s.shape === 'ellipse') for (let i = 0; i < N; i++) unit.push([0.5 + 0.5 * Math.cos((i / N) * 2 * Math.PI), 0.5 + 0.5 * Math.sin((i / N) * 2 * Math.PI)]);
  else if (s.shape === 'triangle') {
    const k = [
      [0.5, 0],
      [1, 1],
      [0, 1],
    ];
    k.forEach((a, i) => {
      for (let j = 0; j < 8; j++) unit.push([0, 1].map((n) => a[n] + ((k[(i + 1) % 3][n] - a[n]) * j) / 8));
    });
  } else {
    // The radius is a share of the shorter side, so corners stay round.
    const wide = sideLengths(s.corners),
      r = s.shape === 'rounded' ? (s.radius ?? 0.15) : 0,
      short = Math.min(...wide),
      rx = (r * short) / wide[0],
      ry = (r * short) / wide[1];
    for (const [cx, cy, from] of [
      [rx, ry, Math.PI],
      [1 - rx, ry, 1.5 * Math.PI],
      [1 - rx, 1 - ry, 0],
      [rx, 1 - ry, 0.5 * Math.PI],
    ]) {
      const arc = r ? 6 : 0;
      for (let i = 0; i <= arc; i++) {
        const a = from + (arc ? (i / arc) * (Math.PI / 2) : 0);
        unit.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
      }
      // Points along the side let a curved edge show.
      const p = unit.at(-1),
        next = { [Math.PI]: [1 - rx, 0], [1.5 * Math.PI]: [1, 1 - ry], 0: [rx, 1], [0.5 * Math.PI]: [0, ry] }[from];
      for (let i = 1; i < 12; i++) unit.push([0, 1].map((n) => p[n] + ((next[n] - p[n]) * i) / 12));
    }
  }
  return unit.map((p) => place(s, m, p));
}

// A ribbon along a line: triangle strip points with how far along (0..1) and
// across (-1..1) each one is. `aspect` is the output's width over its height,
// and width is a share of the output's height.
export function ribbon(points, width, closed, aspect) {
  const pts = points.filter((p, i) => !i || Math.hypot((p[0] - points[i - 1][0]) * aspect, p[1] - points[i - 1][1]) > 1e-6);
  if (closed && pts.length > 2) pts.push(pts[0]);
  if (pts.length < 2) return [];
  const at = pts.map(([x, y]) => [x * aspect, y]);
  const lengths = [0];
  for (let i = 1; i < at.length; i++) lengths.push(lengths[i - 1] + Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]));
  const total = lengths.at(-1) || 1;
  const direction = (a, b) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  };
  const out = [];
  at.forEach((p, i) => {
    const prev = i ? direction(at[i - 1], p) : closed ? direction(at[at.length - 2], p) : null;
    const next = i < at.length - 1 ? direction(p, at[i + 1]) : closed ? direction(p, at[1]) : null;
    const a = prev || next,
      b = next || prev;
    let nx = -(a[1] + b[1]),
      ny = a[0] + b[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    // A mitred join, held to three widths on sharp corners.
    const stretch = Math.min(3, 1 / Math.max(0.2, Math.abs(nx * -a[1] + ny * a[0])));
    for (const side of [-1, 1]) {
      const k = (side * width * stretch) / 2;
      out.push([(p[0] + nx * k) / aspect, p[1] + ny * k, lengths[i] / total, side]);
    }
  });
  return out;
}

// Splits a simple outline into triangles (ear clipping). Returns point indexes.
export function triangulate(points) {
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let area = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    area += p[0] * q[1] - q[0] * p[1];
  });
  const left = [...points.keys()];
  if (area < 0) left.reverse();
  const out = [];
  let guard = left.length * 2;
  while (left.length > 3 && guard-- > 0) {
    let cut = false;
    for (let i = 0; i < left.length; i++) {
      const a = left[(i + left.length - 1) % left.length],
        b = left[i],
        c = left[(i + 1) % left.length];
      const turn = cross(points[a], points[b], points[c]);
      if (turn < 0) continue;
      if (turn > 1e-12 && left.some((k) => k !== a && k !== b && k !== c && cross(points[a], points[b], points[k]) > 0 && cross(points[b], points[c], points[k]) > 0 && cross(points[c], points[a], points[k]) > 0)) continue;
      if (turn > 1e-12) out.push(a, b, c);
      left.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break; // The outline crosses itself: draw what could be cut.
  }
  if (left.length === 3) out.push(...left);
  return out;
}

export function boundsOf(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(1e-6, Math.max(...xs) - x), h: Math.max(1e-6, Math.max(...ys) - y) };
}
export const surfaceBounds = (s) => boundsOf(isPath(s) ? outlineOf(s) : s.corners);

// Mean side lengths of four corners, in output heights when given an aspect.
export function sideLengths([a, b, c, d], aspect = 16 / 9) {
  const len = (p, q) => Math.hypot((p[0] - q[0]) * aspect, p[1] - q[1]);
  return [(len(a, b) + len(d, c)) / 2 || 1e-6, (len(a, d) + len(b, c)) / 2 || 1e-6];
}

const STEPS = 16;
// The filled part: positions on the output, the surface's own coordinates and
// triangle indexes. A plain straight rectangle still gets a grid, because
// perspective needs one.
export function fillGeometry(s) {
  if (s.shape === 'line') return null;
  if (s.shape === 'path') {
    const points = outlineOf(s),
      b = boundsOf(points);
    return { points, unit: points.map(([x, y]) => [(x - b.x) / b.w, (y - b.y) / b.h]), index: triangulate(points) };
  }
  const m = squareToQuad(s.corners),
    points = [],
    unit = [],
    index = [];
  for (let r = 0; r <= STEPS; r++)
    for (let c = 0; c <= STEPS; c++) {
      const p = [c / STEPS, r / STEPS];
      unit.push(p);
      points.push(place(s, m, p));
      if (r < STEPS && c < STEPS) {
        const i = r * (STEPS + 1) + c;
        index.push(i, i + 1, i + STEPS + 2, i, i + STEPS + 2, i + STEPS + 1);
      }
    }
  return { points, unit, index };
}

// How the picture sits in the surface: a matrix from the surface's unit square
// to the picture's own (row major 2x3). `surface` and `picture` are aspects.
export function pictureMatrix(fit, view, surface, picture) {
  let sx = 1,
    sy = 1;
  if (fit !== 'stretch') {
    const wider = surface > picture;
    if ((fit === 'cover') === wider) sy = picture / surface;
    else sx = surface / picture;
  }
  const { x = 0, y = 0, zoom = 1, turn = 0 } = view || {};
  const a = (-turn * Math.PI) / 180,
    cos = Math.cos(a) / zoom,
    sin = Math.sin(a) / zoom;
  // Turn in square pixels, then scale to the picture.
  const m = [cos * sx, (-sin * sx) / surface, 0, sin * sy * surface, cos * sy, 0];
  m[2] = 0.5 - 0.5 * m[0] - 0.5 * m[1] - (x * m[0] + y * m[1]);
  m[5] = 0.5 - 0.5 * m[3] - 0.5 * m[4] - (x * m[3] + y * m[4]);
  return m;
}

// Surfaces that span share one picture: each shows the part of it that lies
// under its own place in the group.
export function spanCrops(surfaces) {
  const groups = new Map();
  surfaces.forEach((s, i) => {
    if (!s.group || !s.span || s.hidden) return;
    if (!groups.has(s.group)) groups.set(s.group, []);
    groups.get(s.group).push(i);
  });
  const crops = new Map();
  for (const members of groups.values()) {
    const boxes = members.map((i) => surfaceBounds(surfaces[i]));
    const all = boundsOf(boxes.flatMap((b) => [[b.x, b.y], [b.x + b.w, b.y + b.h]]));
    const [cx, cy, cw, ch] = surfaces[members[0]].crop;
    boxes.forEach((b, k) => crops.set(members[k], [cx + ((b.x - all.x) / all.w) * cw, cy + ((b.y - all.y) / all.h) * ch, (b.w / all.w) * cw, (b.h / all.h) * ch]));
  }
  return crops;
}

// ---- Group effects ----

export function orderIndex(k, n, order, round = 0) {
  if (order === 'backward') return n - 1 - k;
  if (order === 'bounce') return round % 2 ? n - 1 - k : k;
  if (order === 'out') return Math.floor(Math.abs(k - (n - 1) / 2));
  return k;
}
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
// Brightness (0..1) of member k of n at a beat position. `beats` is the length
// of one whole round. Changes are eased, and never faster than a chase step.
export function groupLevel(g, k, n, beat) {
  if (!g || g.effect === 'none' || !n) return 1;
  const round = Math.floor(beat / g.beats),
    t = beat / g.beats - round;
  const steps = g.order === 'out' ? Math.ceil(n / 2) : n;
  const at = orderIndex(k, n, g.order, round);
  if (g.effect === 'chase') return Math.floor(t * steps) === at ? 1 : 0;
  if (g.effect === 'build') return t * steps >= at ? 1 : 0;
  if (g.effect === 'random') {
    // One member at a time, never the same twice running.
    const pick = (step) => Math.floor(hash(step) * n);
    const step = Math.floor(beat / (g.beats / n));
    const now = pick(step) === pick(step - 1) ? (pick(step) + 1) % n : pick(step);
    return now === k ? 1 : 0;
  }
  const phase = g.effect === 'ripple' ? t - at / steps : t;
  return 0.5 + 0.5 * Math.cos(phase * 2 * Math.PI);
}

// ---- Arranging ----

export function mapSurface(s, fn) {
  const next = { ...s, corners: s.corners.map(fn) };
  if (s.path) next.path = s.path.map((n) => ({ p: fn(n.p), ...(n.in ? { in: fn(n.in) } : {}), ...(n.out ? { out: fn(n.out) } : {}) }));
  return next;
}
export const moveSurface = (s, dx, dy) => mapSurface(s, ([x, y]) => [x + dx, y + dy]);
// Scale and turn (degrees) about a point, keeping true proportions.
export function transformSurface(s, { cx, cy, sx = 1, sy = 1, turn = 0, aspect = 16 / 9 }) {
  const a = (turn * Math.PI) / 180,
    cos = Math.cos(a),
    sin = Math.sin(a);
  return mapSurface(s, ([x, y]) => {
    const dx = (x - cx) * sx * aspect,
      dy = (y - cy) * sy;
    return [cx + (dx * cos - dy * sin) / aspect, cy + dx * sin + dy * cos];
  });
}
export function alignSurfaces(list, how) {
  const boxes = list.map(surfaceBounds);
  const all = boundsOf(boxes.flatMap((b) => [[b.x, b.y], [b.x + b.w, b.y + b.h]]));
  if (how === 'space-x' || how === 'space-y') {
    if (list.length < 3) return list;
    const [p, l] = how === 'space-x' ? ['x', 'w'] : ['y', 'h'];
    const order = [...boxes.keys()].sort((a, b) => boxes[a][p] - boxes[b][p]);
    const gap = (all[l] - boxes.reduce((n, b) => n + b[l], 0)) / (list.length - 1);
    const out = [...list];
    let at = all[p];
    for (const i of order) {
      const d = at - boxes[i][p];
      out[i] = moveSurface(list[i], p === 'x' ? d : 0, p === 'y' ? d : 0);
      at += boxes[i][l] + gap;
    }
    return out;
  }
  return list.map((s, i) => {
    const b = boxes[i];
    const d = {
      left: [all.x - b.x, 0],
      right: [all.x + all.w - b.x - b.w, 0],
      centre: [all.x + all.w / 2 - b.x - b.w / 2, 0],
      top: [0, all.y - b.y],
      bottom: [0, all.y + all.h - b.y - b.h],
      middle: [0, all.y + all.h / 2 - b.y - b.h / 2],
    }[how];
    return moveSurface(s, ...d);
  });
}
// Cuts one four-cornered surface into columns x rows pieces, each keeping its
// part of the picture.
export function splitSurface(s, columns, rows, gap = 0) {
  if (isPath(s)) throw new Error('Only four-cornered surfaces can be split.');
  const m = squareToQuad(s.corners),
    out = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      const x0 = c / columns + gap / 2,
        x1 = (c + 1) / columns - gap / 2,
        y0 = r / rows + gap / 2,
        y1 = (r + 1) / rows - gap / 2;
      const [cx, cy, cw, ch] = s.crop;
      const { bows: _bows, array: _array, ...rest } = s;
      out.push({
        ...structuredClone(rest),
        name: s.name + ' ' + (r * columns + c + 1),
        corners: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => project(m, p)),
        crop: [cx + x0 * cw, cy + y0 * ch, (x1 - x0) * cw, (y1 - y0) * ch],
      });
    }
  return out;
}
export const ARRAYS = [
  ['row', 'Row'],
  ['column', 'Column'],
  ['ring', 'Ring round the middle'],
  ['fan', 'Fan from the bottom'],
  ['mirror-x', 'Mirror left to right'],
  ['mirror-y', 'Mirror top to bottom'],
];
// Seen in a mirror. The corners swap ends too, so the picture is not mirrored.
function mirrored(s, axis) {
  const m = mapSurface(s, (p) => p.map((v, i) => (i === axis ? 1 - v : v)));
  const [a, b, c, d] = m.corners;
  m.corners = axis ? [d, c, b, a] : [b, a, d, c];
  if (m.path) m.path = m.path.reverse().map((n) => ({ p: n.p, ...(n.out ? { in: n.out } : {}), ...(n.in ? { out: n.in } : {}) }));
  if (m.bows) {
    const [top, right, bottom, left] = m.bows;
    m.bows = axis ? [bottom, right, top, left] : [top, left, bottom, right];
  }
  return m;
}
// The k-th of several from the first one, or with back the first one from the k-th.
function placeCopy(s, { kind, count, step, aspect }, k, back = false) {
  const n = back ? -k : k;
  if (!k) return s;
  if (kind === 'mirror-x' || kind === 'mirror-y') return mirrored(s, kind === 'mirror-x' ? 0 : 1);
  if (kind === 'row') return moveSurface(s, step * n, 0);
  if (kind === 'column') return moveSurface(s, 0, step * n);
  if (kind === 'ring') return transformSurface(s, { cx: 0.5, cy: 0.5, turn: (360 / count) * n, aspect });
  return transformSurface(s, { cx: 0.5, cy: 1, turn: step * 100 * n, aspect });
}
const copyName = (name, k, count) => (name + ' copy' + (count > 2 ? ' ' + k : '')).slice(0, 60);
export const freeOfArray = ({ array: _array, ...s }) => s;
// Copies of the chosen surfaces (the originals stay as they are).
export function arrayCopies(list, kind, count, amount, aspect = 16 / 9) {
  const all = kind.startsWith('mirror') ? 2 : count;
  return Array.from({ length: all - 1 }, (_, i) => i + 1).flatMap((k) => list.map((s) => ({ ...structuredClone(freeOfArray(placeCopy(s, { kind, count: all, step: amount, aspect }, k))), name: copyName(s.name, k, all) })));
}
// One surface as the first of several that follow each other. The one that is
// given can be any of an earlier set; `id` tells this set from others.
export function linkedArray(s, { kind, count, step, aspect = 16 / 9 }, id) {
  const array = { id, kind, count: kind.startsWith('mirror') ? 2 : count, step, aspect };
  const first = freeOfArray(s);
  return Array.from({ length: array.count }, (_, k) => ({ ...structuredClone(placeCopy(first, array, k)), name: k ? copyName(first.name, k, array.count) : first.name, array: { ...array, k } }));
}
// After an edit: when one of a set changed, the others take its settings and
// their own place beside it. Each may show its own part of the picture. `before`
// holds the surfaces as they were; those that did not change are the same objects.
export function followArrays(before, next) {
  const was = new Set(before), lead = new Map(), old = (a) => before.find((s) => s.array?.id === a.id && s.array.k === a.k);
  for (const s of next) if (s.array && !was.has(s) && old(s.array) && !(lead.get(s.array.id)?.array.k < s.array.k)) lead.set(s.array.id, s);
  if (!lead.size) return next;
  return next.map((s) => {
    const from = s.array && lead.get(s.array.id);
    if (!from || s === from) return s;
    const first = placeCopy(from, from.array, from.array.k, true);
    const own = !was.has(s) || String(s.crop) !== String(old(from.array).crop);
    return { ...structuredClone(placeCopy(first, s.array, s.array.k)), name: s.name, array: s.array, ...(own && { crop: [...s.crop] }) };
  });
}
// Snaps a moving box to the output's edges and middle and to other boxes.
export function snapBox(box, others, tol = 0.012) {
  const fix = (p, l) => {
    const lines = [0, 0.5, 1, ...others.flatMap((o) => [o[p], o[p] + o[l] / 2, o[p] + o[l]])];
    let best = 0,
      gap = tol;
    for (const mine of [box[p], box[p] + box[l] / 2, box[p] + box[l]])
      for (const line of lines)
        if (Math.abs(line - mine) < gap) {
          gap = Math.abs(line - mine);
          best = line - mine;
        }
    return best;
  };
  return [fix('x', 'w'), fix('y', 'h')];
}
