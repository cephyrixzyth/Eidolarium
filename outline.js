// Outlines: SVG files, traced pictures and text as lists of points, and those
// lists filled with triangles or pushed out into solid shapes. Nothing here
// needs a page except readSvg.

export const MAX_PATHS = 600;
export const MAX_POINTS = 12000;

// ---- SVG ----

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
const SIZES = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

function curve(out, from, points, steps) {
  const n = points.length;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps,
      u = 1 - t;
    out.push(
      n === 3
        ? [0, 1].map((k) => u * u * u * from[k] + 3 * u * u * t * points[0][k] + 3 * u * t * t * points[1][k] + t * t * t * points[2][k])
        : [0, 1].map((k) => u * u * from[k] + 2 * u * t * points[0][k] + t * t * points[1][k]),
    );
  }
}
function arc(out, from, rx, ry, turn, large, sweep, to) {
  if (!rx || !ry || (from[0] === to[0] && from[1] === to[1])) return void out.push(to);
  [rx, ry] = [Math.abs(rx), Math.abs(ry)];
  const p = (turn * Math.PI) / 180,
    c = Math.cos(p),
    s = Math.sin(p);
  const dx = (from[0] - to[0]) / 2,
    dy = (from[1] - to[1]) / 2;
  const x = c * dx + s * dy,
    y = -s * dx + c * dy;
  const grow = Math.sqrt(Math.max(1, (x * x) / (rx * rx) + (y * y) / (ry * ry)));
  rx *= grow;
  ry *= grow;
  const f = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y * y - ry * ry * x * x) / (rx * rx * y * y + ry * ry * x * x))) * (large === sweep ? -1 : 1);
  const cx = (f * rx * y) / ry,
    cy = (-f * ry * x) / rx;
  const a0 = Math.atan2((y - cy) / ry, (x - cx) / rx);
  let da = Math.atan2((-y - cy) / ry, (-x - cx) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(da) / 0.2));
  for (let i = 1; i <= steps; i++) {
    const a = a0 + (da * i) / steps,
      ex = rx * Math.cos(a) + cx,
      ey = ry * Math.sin(a) + cy;
    out.push([c * ex - s * ey + (from[0] + to[0]) / 2, s * ex + c * ey + (from[1] + to[1]) / 2]);
  }
}
/** The lines of a path's "d": [{ points, closed }], curves cut into short straight pieces. */
export function parsePath(d, steps = 12) {
  const out = [];
  let line = null,
    at = [0, 0],
    start = [0, 0],
    last = null,
    lastKind = '';
  const begin = () => {
    if (!line) out.push((line = { points: [at], closed: false }));
    return line.points;
  };
  for (const [, letter, rest] of String(d || '').matchAll(/([mlhvcsqtaz])([^mlhvcsqtaz]*(?:e[+-]?\d[^mlhvcsqtaz]*)*)/gi)) {
    const kind = letter.toLowerCase(),
      relative = letter === kind;
    if (kind === 'z') {
      if (line) line.closed = true;
      line = null;
      at = start;
      lastKind = 'z';
      continue;
    }
    // Arc flags may be written without spaces: "a1 1 0 011 1".
    const text = kind === 'a' ? rest.replace(/((?:[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[\s,]*){3})([01])[\s,]*([01])/gi, '$1 $2 $3 ') : rest;
    const n = (text.match(NUMBER) || []).map(Number),
      size = SIZES[kind];
    for (let i = 0; i + size <= n.length; i += size) {
      const v = n.slice(i, i + size),
        pt = (k) => [v[k] + (relative ? at[0] : 0), v[k + 1] + (relative ? at[1] : 0)];
      if (kind === 'm' && i === 0) {
        at = start = pt(0);
        line = null;
      } else if (kind === 'm' || kind === 'l') begin().push((at = pt(0)));
      else if (kind === 'h') begin().push((at = [v[0] + (relative ? at[0] : 0), at[1]]));
      else if (kind === 'v') begin().push((at = [at[0], v[0] + (relative ? at[1] : 0)]));
      else if (kind === 'a') {
        const to = pt(5);
        arc(begin(), at, v[0], v[1], v[2], !!v[3], !!v[4], to);
        at = to;
      } else {
        const cubic = kind === 'c' || kind === 's',
          mirror = (cubic ? 'cs' : 'qt').includes(lastKind) && last ? [2 * at[0] - last[0], 2 * at[1] - last[1]] : at;
        const points = kind === 'c' ? [pt(0), pt(2), pt(4)] : kind === 's' ? [mirror, pt(0), pt(2)] : kind === 'q' ? [pt(0), pt(2)] : [mirror, pt(0)];
        curve(begin(), at, points, steps);
        last = points.at(-2);
        at = points.at(-1);
      }
      lastKind = kind;
    }
  }
  return out.filter((l) => l.points.length > 1);
}
const IDENTITY = [1, 0, 0, 1, 0, 0];
const multiply = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export function parseTransform(text) {
  let m = IDENTITY;
  for (const [, name, list] of String(text || '').matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const v = (list.match(NUMBER) || []).map(Number),
      a = ((v[0] || 0) * Math.PI) / 180;
    const next =
      name === 'matrix' && v.length === 6 ? v
      : name === 'translate' ? [1, 0, 0, 1, v[0] || 0, v[1] || 0]
      : name === 'scale' ? [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]
      : name === 'rotate' ? multiply(multiply([1, 0, 0, 1, v[1] || 0, v[2] || 0], [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]), [1, 0, 0, 1, -(v[1] || 0), -(v[2] || 0)])
      : name === 'skewX' ? [1, 0, Math.tan(a), 1, 0, 0]
      : name === 'skewY' ? [1, Math.tan(a), 0, 1, 0, 0]
      : IDENTITY;
    m = multiply(m, next);
  }
  return m;
}
const HIDDEN = new Set(['defs', 'clippath', 'mask', 'pattern', 'symbol', 'marker', 'lineargradient', 'radialgradient', 'style', 'script', 'foreignobject', 'metadata', 'title', 'desc', 'text']);
const NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', lime: '#00ff00', blue: '#0000ff', yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', orange: '#ffa500', purple: '#800080', gray: '#808080', grey: '#808080', silver: '#c0c0c0', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', pink: '#ffc0cb', gold: '#ffd700', brown: '#a52a2a' };
/** '#rrggbb', null for none, or the fallback for what cannot be read (gradients, currentColor). */
export function svgColor(text, fallback) {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t) return fallback;
  if (t === 'none' || t === 'transparent') return null;
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{8}$/.test(t)) return t.slice(0, 7);
  if (/^#[0-9a-f]{3,4}$/.test(t)) return '#' + [1, 2, 3].map((i) => t[i] + t[i]).join('');
  const rgb = /^rgba?\(([^)]*)\)/.exec(t)?.[1].match(/[\d.]+%?/g);
  if (rgb?.length >= 3) return '#' + rgb.slice(0, 3).map((v) => Math.max(0, Math.min(255, Math.round(v.endsWith('%') ? parseFloat(v) * 2.55 : parseFloat(v)))).toString(16).padStart(2, '0')).join('');
  return NAMED[t] || fallback || '#ffffff';
}
/** The drawn shapes under an <svg> element: [{ points, closed, fill, line }]. */
export function svgShapes(root) {
  const out = [];
  let budget = 40000; // points, before anything is simplified
  const visit = (node, m, look, depth) => {
    const tag = String(node.tagName || '').toLowerCase().replace(/^svg:/, '');
    if (HIDDEN.has(tag) || depth > 60 || budget < 0) return;
    const get = (k) => node.getAttribute(k);
    const style = Object.fromEntries(String(get('style') || '').split(';').map((s) => s.split(':').map((v) => v.trim())).filter((v) => v.length === 2));
    const own = (k) => style[k] ?? get(k);
    if (own('display') === 'none' || own('visibility') === 'hidden') return;
    m = multiply(m, parseTransform(get('transform')));
    look = { fill: svgColor(own('fill'), look.fill), line: svgColor(own('stroke'), look.line) };
    const n = (k, d = 0) => (Number.isFinite(parseFloat(get(k))) ? parseFloat(get(k)) : d);
    let lines = [];
    const ellipse = (cx, cy, rx, ry) => `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`;
    if (tag === 'path') lines = parsePath(get('d'));
    else if (tag === 'rect') {
      const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((k) => n(k));
      const rx = Math.min(w / 2, n('rx', n('ry'))),
        ry = Math.min(h / 2, n('ry', n('rx')));
      if (w > 0 && h > 0)
        lines = parsePath(rx && ry ? `M${x + rx} ${y}h${w - 2 * rx}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${h - 2 * ry}a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${2 * rx - w}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}v${2 * ry - h}a${rx} ${ry} 0 0 1 ${rx} ${-ry}z` : `M${x} ${y}h${w}v${h}h${-w}z`);
    } else if (tag === 'circle' && n('r') > 0) lines = parsePath(ellipse(n('cx'), n('cy'), n('r'), n('r')));
    else if (tag === 'ellipse' && n('rx') > 0 && n('ry') > 0) lines = parsePath(ellipse(n('cx'), n('cy'), n('rx'), n('ry')));
    else if (tag === 'line') lines = [{ points: [[n('x1'), n('y1')], [n('x2'), n('y2')]], closed: false }];
    else if (tag === 'polyline' || tag === 'polygon') {
      const v = (String(get('points') || '').match(NUMBER) || []).map(Number),
        points = [];
      for (let i = 0; i + 1 < v.length; i += 2) points.push([v[i], v[i + 1]]);
      if (points.length > 1) lines = [{ points, closed: tag === 'polygon' }];
    }
    if (look.fill || look.line)
      for (const l of lines) {
        budget -= l.points.length;
        out.push({ closed: l.closed, points: l.points.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]), fill: look.fill, line: look.line });
      }
    for (const child of node.children || []) visit(child, m, look, depth + 1);
  };
  visit(root, IDENTITY, { fill: '#000000', line: null }, 0);
  return out;
}
export function readSvg(text) {
  if (text.length > 4_000_000) throw new Error('Choose an SVG under 4 MB.');
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.tagName.toLowerCase() !== 'svg') throw new Error('That file is not an SVG drawing.');
  const shapes = svgShapes(doc.documentElement);
  if (!shapes.length) throw new Error('Nothing in that SVG can be drawn as lines. Turn text and linked objects into paths first.');
  return fitShapes(shapes);
}

// ---- Fewer points ----

/** Drops points closer than `tolerance` to the line between the ones that stay. */
export function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length),
    stack = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(),
      [ax, ay] = points[a],
      dx = points[b][0] - ax,
      dy = points[b][1] - ay,
      length = Math.hypot(dx, dy);
    let far = 0,
      at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = points[i];
      const away = length > 1e-12 ? Math.abs((x - ax) * dy - (y - ay) * dx) / length : Math.hypot(x - ax, y - ay);
      if (away > far) [far, at] = [away, i];
    }
    if (far > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
/** Shapes moved to the middle, the longer side 1, small enough to save with a show. */
export function fitShapes(shapes) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of shapes)
    for (const [x, y] of s.points) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  const size = Math.max(x1 - x0, y1 - y0);
  if (!(size > 0) || !Number.isFinite(size)) throw new Error('That drawing has no size.');
  const moved = shapes.map((s) => ({ ...s, points: s.points.map(([x, y]) => [(x - (x0 + x1) / 2) / size, (y - (y0 + y1) / 2) / size]) }));
  let tolerance = 0.0005,
    out;
  do {
    out = moved.map((s) => ({ ...s, points: simplify(s.points, tolerance) })).filter((s) => s.points.length > 1);
    tolerance *= 1.6;
  } while (out.reduce((n, s) => n + s.points.length, 0) > MAX_POINTS && tolerance < 0.05);
  if (out.length > MAX_PATHS) {
    const reach = (s) => Math.max(...s.points.map((p) => p[0])) - Math.min(...s.points.map((p) => p[0])) + Math.max(...s.points.map((p) => p[1])) - Math.min(...s.points.map((p) => p[1]));
    const large = new Set([...out].sort((a, b) => reach(b) - reach(a)).slice(0, MAX_PATHS));
    out = out.filter((s) => large.has(s));
  }
  return out;
}
/** For saving: points as one list of whole numbers, 20000 to the longer side. */
export const packShapes = (shapes) => shapes.map((s) => ({ p: s.points.flatMap((q) => q.map((v) => Math.round(v * 20000))), ...(s.closed && { c: 1 }), ...(s.fill && { f: s.fill }), ...(s.line && { l: s.line }) }));
export function unpackShapes(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_PATHS) throw new Error('Invalid drawing.');
  let count = 0;
  const color = (v) => (v === undefined ? null : typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v) ? v : undefined);
  return raw.map((s) => {
    const fill = color(s?.f),
      line = color(s?.l);
    count += s?.p?.length || 0;
    if (!Array.isArray(s?.p) || s.p.length < 4 || s.p.length % 2 || count > MAX_POINTS * 2 + 4 || !s.p.every((v) => Number.isInteger(v) && Math.abs(v) <= 20000) || fill === undefined || line === undefined) throw new Error('Invalid drawing.');
    const points = [];
    for (let i = 0; i < s.p.length; i += 2) points.push([s.p[i] / 20000, s.p[i + 1] / 20000]);
    return { points, closed: s.c === 1, fill, line };
  });
}

// ---- Tracing ----

/** Outlines of the parts of a w x h field at or above `level`: closed loops, in cells. */
export function contours(field, w, h, level) {
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : field[y * w + x]);
  // Each crossed cell side is a point; key by its place on the grid.
  const next = new Map();
  const mix = (a, b) => Math.max(0.001, Math.min(0.999, (level - a) / (b - a)));
  const across = (x, y) => [x + mix(at(x, y), at(x + 1, y)), y],
    down = (x, y) => [x, y + mix(at(x, y), at(x, y + 1))];
  const A = (x, y) => ((y + 1) * (w + 2) + x + 1) * 2,
    D = (x, y) => A(x, y) + 1;
  const place = new Map();
  const add = (from, fp, to, tp) => {
    next.set(from, to);
    place.set(from, fp);
    place.set(to, tp);
  };
  for (let y = -1; y < h; y++)
    for (let x = -1; x < w; x++) {
      const a = at(x, y) >= level,
        b = at(x + 1, y) >= level,
        c = at(x + 1, y + 1) >= level,
        d = at(x, y + 1) >= level;
      const code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
      if (!code || code === 15) continue;
      const T = [A(x, y), () => across(x, y)],
        R = [D(x + 1, y), () => down(x + 1, y)],
        B = [A(x, y + 1), () => across(x, y + 1)],
        L = [D(x, y), () => down(x, y)];
      // Always with the filled side on the same hand, so the pieces join up.
      const go = (p, q) => add(p[0], p[1](), q[0], q[1]());
      switch (code) {
        case 1: go(L, B); break;
        case 2: go(B, R); break;
        case 3: go(L, R); break;
        case 4: go(R, T); break;
        case 5: go(L, T), go(R, B); break;
        case 6: go(B, T); break;
        case 7: go(L, T); break;
        case 8: go(T, L); break;
        case 9: go(T, B); break;
        case 10: go(T, R), go(B, L); break;
        case 11: go(T, R); break;
        case 12: go(R, L); break;
        case 13: go(R, B); break;
        case 14: go(B, L); break;
      }
    }
  const loops = [];
  while (next.size) {
    const [first] = next.keys(),
      loop = [];
    let key = first;
    while (next.has(key)) {
      loop.push(place.get(key));
      const to = next.get(key);
      next.delete(key);
      key = to;
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

// ---- Filling and pushing out ----

export const area = (p) => p.reduce((n, [x, y], i) => n + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2;
export function contains(polygon, [x, y]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i],
      [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Closed outlines sorted into { outer, holes }: a loop inside an odd number of others is a hole. */
export function nest(loops) {
  const list = loops.map((points) => ({ points, size: Math.abs(area(points)) })).filter((l) => l.points.length > 2 && l.size > 1e-9).sort((a, b) => b.size - a.size);
  const out = [];
  list.forEach((l, i) => {
    const around = list.slice(0, i).filter((o) => contains(o.points, l.points[0]));
    if (around.length % 2 === 0) {
      l.group = { outer: area(l.points) > 0 ? l.points : [...l.points].reverse(), holes: [] };
      out.push(l.group);
    } else around.at(-1).group?.holes.push(area(l.points) < 0 ? l.points : [...l.points].reverse());
  });
  return out;
}
const turnOf = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
/** Triangles (as point triples) filling an outline with holes. */
export function triangulate({ outer, holes }) {
  // Each hole is joined to the outline by a cut, starting from the rightmost.
  let ring = [...outer];
  for (const hole of [...holes].sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])))) {
    let h = 0;
    hole.forEach((p, i) => p[0] > hole[h][0] && (h = i));
    const from = hole[h];
    // The first side hit when looking to the right.
    let hit = Infinity,
      best = -1;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      // Only sides that leave the filled area, not the far side of an earlier cut.
      if (a[1] > from[1] || b[1] <= from[1]) return;
      const x = a[0] + ((from[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
      if (x >= from[0] && x < hit) {
        hit = x;
        best = a[0] > b[0] ? i : (i + 1) % ring.length;
      }
    });
    if (best < 0) continue;
    // A corner inside the triangle to that point would block the cut: take the nearest such.
    const seen = [hit, from[1]],
      tip = ring[best];
    let angle = Infinity;
    ring.forEach((p, i) => {
      if (i === best || p[0] < from[0]) return;
      const s = [turnOf(from, seen, p), turnOf(seen, tip, p), turnOf(tip, from, p)];
      if (!(s.every((v) => v >= 0) || s.every((v) => v <= 0))) return;
      const slope = Math.abs(p[1] - from[1]) / Math.max(1e-12, p[0] - from[0]);
      if (slope < angle && turnOf(ring[(i + ring.length - 1) % ring.length], p, ring[(i + 1) % ring.length]) <= 0) [angle, best] = [slope, i];
    });
    // Earlier cuts leave the same point in the ring more than once: use the corner that opens towards the hole.
    const opens = (i) => {
      const [a, p, b] = [ring[(i + ring.length - 1) % ring.length], ring[i], ring[(i + 1) % ring.length]];
      const sides = [turnOf(a, p, from) > 0, turnOf(p, b, from) > 0];
      return turnOf(a, p, b) > 0 ? sides[0] && sides[1] : sides[0] || sides[1];
    };
    const twin = ring.findIndex((p, i) => p[0] === ring[best][0] && p[1] === ring[best][1] && opens(i));
    if (twin >= 0) best = twin;
    ring = [...ring.slice(0, best + 1), ...hole.slice(h), ...hole.slice(0, h + 1), ...ring.slice(best)];
  }
  const next = ring.map((_, i) => (i + 1) % ring.length),
    prev = ring.map((_, i) => (i + ring.length - 1) % ring.length),
    out = [];
  let left = ring.length,
    i = 0,
    missed = 0;
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  while (left > 3 && missed <= left) {
    const [a, b, c] = [ring[prev[i]], ring[i], ring[next[i]]],
      turn = turnOf(a, b, c);
    let ear = turn > 0;
    if (ear)
      for (let j = next[next[i]]; j !== prev[i]; j = next[j]) {
        const p = ring[j];
        if (same(p, a) || same(p, b) || same(p, c)) continue;
        if (turnOf(a, b, p) >= 0 && turnOf(b, c, p) >= 0 && turnOf(c, a, p) >= 0) {
          ear = false;
          break;
        }
      }
    // Flat corners go without a triangle; after a full round without an ear, any corner does.
    if (ear || Math.abs(turn) < 1e-14 || missed === left) {
      if (turn > 1e-14) out.push([a, b, c]);
      next[prev[i]] = next[i];
      prev[next[i]] = prev[i];
      left--;
      missed = 0;
      i = prev[i];
    } else {
      missed++;
      i = next[i];
    }
  }
  if (left === 3 && turnOf(ring[prev[i]], ring[i], ring[next[i]]) > 1e-14) out.push([ring[prev[i]], ring[i], ring[next[i]]]);
  return out;
}
/** Outlines (y down) as a solid { points, faces } of the given depth (y up, front towards +z). */
export function extrude(groups, depth) {
  const points = [],
    faces = [],
    ids = new Map();
  const id = (x, y, z) => {
    const key = x + ',' + y + ',' + z;
    if (!ids.has(key)) {
      ids.set(key, points.length);
      points.push([x, -y, z]);
    }
    return ids.get(key);
  };
  const front = depth / 2,
    back = -depth / 2;
  for (const g of groups) {
    for (const [a, b, c] of triangulate(g)) {
      faces.push([id(...a, front), id(...c, front), id(...b, front)]);
      if (depth) faces.push([id(...a, back), id(...b, back), id(...c, back)]);
    }
    if (depth)
      for (const ring of [g.outer, ...g.holes])
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length];
          faces.push([id(...a, front), id(...b, front), id(...b, back)], [id(...a, front), id(...b, back), id(...a, back)]);
        });
  }
  return { points, faces };
}
