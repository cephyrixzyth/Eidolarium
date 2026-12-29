// Screens found by a photo: every screen shows two square marks and its number,
// one photo of all of them says where each stands, how large it is and how it is
// turned, and each screen gets its own part of the picture. The marks are square
// in reality, which is enough to straighten a photo taken from the side.
// Pure functions but for drawScreen.
import { MARKER_IDS, findMarkers, markerBits } from './shape-finder.js';

const SIZE = 0.42, // of the shorter side of the screen
  EDGE = 0.06,
  FIRST = 200; // printed markers for tracking use the first ones
export const MOST_SCREENS = 64;
const IDS = MARKER_IDS.slice(FIRST, FIRST + MOST_SCREENS * 2);

const drawn = new Map();
// The marks of screen `n` (from 0), as large as the window they are shown in.
export function screenMarks(n, width, height) {
  const key = [n, width, height].join();
  if (drawn.has(key)) return drawn.get(key);
  const c = document.createElement('canvas');
  [c.width, c.height] = [width, height];
  const g = c.getContext('2d'),
    side = Math.min(width, height);
  g.fillStyle = '#d8d8d8';
  g.fillRect(0, 0, width, height);
  const mark = (id, x, y) => {
    const cell = (SIZE * side) / 7,
      at = (k) => Math.round(k * cell);
    g.fillStyle = '#000';
    g.fillRect(x, y, at(7), at(7));
    g.fillStyle = '#d8d8d8';
    markerBits(id).forEach((on, i) => on && g.fillRect(x + at(1 + (i % 5)), y + at(1 + Math.floor(i / 5)), at(2 + (i % 5)) - at(1 + (i % 5)), at(2 + Math.floor(i / 5)) - at(1 + Math.floor(i / 5))));
  };
  const near = Math.round(EDGE * side),
    far = SIZE * side + near;
  mark(IDS[n * 2], near, near);
  mark(IDS[n * 2 + 1], width - Math.round(far), height - Math.round(far));
  g.fillStyle = '#7a7a7a';
  g.font = '700 ' + Math.round(side * 0.3) + 'px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n + 1), width - near - (SIZE * side) / 2, near + (SIZE * side) / 2);
  if (drawn.size > 24) drawn.delete(drawn.keys().next().value);
  drawn.set(key, c);
  return c;
}

// The marks seen in a photo, by screen: { n, a, b }, a the upper left one.
export function seenScreens(rgba, w, h, count = MOST_SCREENS) {
  const marks = new Map(findMarkers(rgba, w, h).map((m) => [m.id, m.corners.map(([x, y]) => [(x - 0.5) * (w / h), y - 0.5])])),
    out = [];
  for (let n = 0; n < count; n++) if (marks.has(IDS[n * 2]) && marks.has(IDS[n * 2 + 1])) out.push({ n, a: marks.get(IDS[n * 2]), b: marks.get(IDS[n * 2 + 1]) });
  return out;
}

const minus = (p, q) => [p[0] - q[0], p[1] - q[1]];
const { hypot, atan2, cos, sin, abs, PI } = Math;

// The four numbers that make every mark square and both marks of a screen alike.
// The photo's level line stays level.
export function straighten(screens) {
  const through = ([b, c, g, h], [x, y]) => {
    const d = 1 + g * x + h * y;
    return [(x + b * y) / d, (c * y) / d];
  };
  const errors = (v) => {
    const out = [];
    for (const s of screens) {
      const edges = [s.a, s.b].map((q) => {
        const [p0, p1, p2, p3] = q.map((p) => through(v, p));
        return [minus(p1, p0), minus(p3, p0), minus(p2, p3), minus(p2, p1)];
      });
      const size = edges.flat().reduce((n, e) => n + hypot(...e), 0) / 8;
      for (const [top, left, bottom, right] of edges) for (const [e, f] of [[top, left], [bottom, right]]) out.push((f[0] + e[1]) / size, (f[1] - e[0]) / size);
      // Far apart on the same screen, so these say most about the slant.
      for (let k = 0; k < 4; k++) out.push((2 * (edges[0][k][0] - edges[1][k][0])) / size, (2 * (edges[0][k][1] - edges[1][k][1])) / size);
    }
    return out;
  };
  let v = [0, 1, 0, 0];
  const cost = (e) => e.reduce((n, x) => n + x * x, 0);
  let now = errors(v),
    damp = 1e-3;
  for (let round = 0; round < 60; round++) {
    const slope = v.map((_, k) => {
      const w = [...v];
      w[k] += 1e-5;
      return errors(w).map((e, i) => (e - now[i]) / 1e-5);
    });
    const m = slope.map((r, i) => [...slope.map((q, j) => r.reduce((n, x, k) => n + x * q[k], 0) * (i === j ? 1 + damp : 1) + (i === j ? 1e-9 : 0)), -r.reduce((n, x, k) => n + x * now[k], 0)]);
    for (let i = 0; i < 4; i++) {
      let p = i;
      for (let r = i + 1; r < 4; r++) if (abs(m[r][i]) > abs(m[p][i])) p = r;
      [m[i], m[p]] = [m[p], m[i]];
      for (let r = 0; r < 4; r++) if (r !== i) { const f = m[r][i] / m[i][i]; for (let k = i; k < 5; k++) m[r][k] -= f * m[i][k]; }
    }
    const step = m.map((r, i) => r[4] / r[i]),
      next = v.map((x, i) => x + step[i]),
      then = errors(next);
    if (cost(then) < cost(now)) {
      const done = cost(now) - cost(then) < 1e-12;
      [v, now, damp] = [next, then, damp / 5];
      if (done) break;
    } else if ((damp *= 6) > 1e6) break;
  }
  return { through: (p) => through(v, p), error: Math.sqrt(cost(now) / now.length) };
}

// Where each screen stands: its middle, width, height and turn (clockwise, in degrees).
export function placeScreens(screens) {
  if (!screens.length) return { screens: [], error: 0 };
  const { through, error } = straighten(screens);
  let found = screens.map(({ n, a, b }) => {
    const [p, q] = [a, b].map((s) => s.map(through)),
      along = [minus(p[1], p[0]), minus(p[2], p[3]), minus(q[1], q[0]), minus(q[2], q[3])].reduce((s, e) => [s[0] + e[0] / 4, s[1] + e[1] / 4], [0, 0]),
      edge = hypot(...along),
      x = [along[0] / edge, along[1] / edge],
      y = [-x[1], x[0]],
      out = (edge * EDGE) / SIZE,
      from = [0, 1].map((k) => p[0][k] - out * (x[k] + y[k])),
      to = [0, 1].map((k) => q[2][k] + out * (x[k] + y[k])),
      over = minus(to, from);
    return { n, x: (from[0] + to[0]) / 2, y: (from[1] + to[1]) / 2, w: over[0] * x[0] + over[1] * x[1], h: over[0] * y[0] + over[1] * y[1], turn: (atan2(x[1], x[0]) * 180) / PI };
  });
  // The camera was held a little crooked: most screens stand upright.
  const lean = found.map((s) => s.turn - Math.round(s.turn / 90) * 90).filter((t) => abs(t) < 12).sort((a, b) => a - b),
    tilt = lean.length ? lean[Math.floor(lean.length / 2)] : 0,
    [c, s] = [cos((-tilt * PI) / 180), sin((-tilt * PI) / 180)];
  found = found.map((f) => ({ ...f, x: f.x * c - f.y * s, y: f.x * s + f.y * c, turn: f.turn - tilt }));
  return { screens: found, error };
}
export const cornersOf = ({ x, y, w, h, turn }) => {
  const c = cos((turn * PI) / 180),
    s = sin((turn * PI) / 180);
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([a, b]) => [x + (a * c - b * s) / 2, y + (a * s + b * c) / 2]);
};

// The part of a picture (`aspect` wide, 1 high) for each screen. The group of screens
// is laid as large as possible on the picture. Upright screens get a plain source
// area; turned ones a surface that turns the picture back.
export function shareOut(screens, aspect) {
  const all = screens.flatMap(cornersOf),
    [left, top] = [0, 1].map((k) => Math.min(...all.map((p) => p[k]))),
    [right, bottom] = [0, 1].map((k) => Math.max(...all.map((p) => p[k]))),
    k = Math.min(aspect / (right - left), 1 / (bottom - top)),
    fit = (v, most) => Math.max(0, Math.min(most, v));
  return screens.map((s) => {
    const x = ((s.x - (left + right) / 2) * k + aspect / 2) / aspect,
      y = (s.y - (top + bottom) / 2) * k + 0.5,
      w = s.w * k,
      h = s.h * k,
      wide = fit(w / aspect, 1),
      high = fit(h, 1);
    const part = { n: s.n, crop: [fit(x - wide / 2, 1 - wide), fit(y - high / 2, 1 - high), wide, high], view: null, corners: cornersOf(s).map((p) => [((p[0] - (left + right) / 2) * k) / aspect + 0.5, (p[1] - (top + bottom) / 2) * k + 0.5]) };
    if (abs(s.turn) < 1.5) return part;
    const a = w / h,
      zoom = (a > aspect ? aspect : a) / w,
      turn = (s.turn * PI) / 180,
      // How the picture moves for a step across and down the screen, see pictureMatrix in surfaces.js.
      m = [(cos(turn) * w) / aspect, (-sin(turn) * h) / aspect, sin(turn) * w, cos(turn) * h],
      det = m[0] * m[3] - m[1] * m[2],
      [dx, dy] = [0.5 - x, 0.5 - y];
    part.view = { x: (dx * m[3] - dy * m[1]) / det, y: (dy * m[0] - dx * m[2]) / det, zoom, turn: -s.turn };
    return part;
  });
}
