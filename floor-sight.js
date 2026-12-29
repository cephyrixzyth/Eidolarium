// What people do on the floor or at the wall, for the games (floor-games.js):
// where someone stands or reaches, and how fast. A camera or a depth sensor
// sees the area at a slant; its four corners are given, and it is straightened.
import { createFollower, createScene, findShapes } from './camera-watch.js';

export const GRID_H = 45;
export const gridWidth = (box) => Math.max(16, Math.min(160, Math.round(GRID_H * box)));

/** The 8 numbers that take a point of the unit square to the quad of 4 corners, clockwise from the top left. */
export function squareToQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const sx = x0 - x1 + x2 - x3,
    sy = y0 - y1 + y2 - y3,
    dx1 = x1 - x2,
    dx2 = x3 - x2,
    dy1 = y1 - y2,
    dy2 = y3 - y2,
    d = dx1 * dy2 - dx2 * dy1 || 1e-9,
    g = (sx * dy2 - dx2 * sy) / d,
    h = (dx1 * sy - sx * dy1) / d;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h];
}
export function through([a, b, c, d, e, f, g, h], x, y) {
  const w = g * x + h * y + 1;
  return [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
}
/** For each cell of the area, the cell of the camera's picture to read. */
export function sightMap(corners, mirror, w, h, fromW, fromH) {
  const m = squareToQuad(corners),
    out = new Int32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w,
        [px, py] = through(m, mirror ? 1 - u : u, (y + 0.5) / h),
        i = Math.floor(px * fromW),
        j = Math.floor(py * fromH);
      out[y * w + x] = i >= 0 && j >= 0 && i < fromW && j < fromH ? j * fromW + i : -1;
    }
  return out;
}

/**
 * Turns pictures of the area into { people, front, moved }. people: [{ id, x, y,
 * size, dx, dy }], x and y from 0 to 1 with y downwards, dx and dy in heights a
 * second. mode 'change' finds what differs from the empty area, 'light' what is
 * bright (a depth sensor's white shapes), 'moving' only what moves.
 */
export function createSight(box) {
  const w = gridWidth(box),
    h = GRID_H;
  let scene = createScene(0.01),
    follow = createFollower({ reach: 0.25, patience: 0.4 }),
    past = new Map(),
    at = null;
  return {
    w,
    h,
    reset() {
      scene = createScene(0.01);
      follow = createFollower({ reach: 0.25, patience: 0.4 });
      past = new Map();
      at = null;
    },
    look(gray, seconds, mode, least = 8) {
      const dt = at === null ? 1 / 15 : Math.min(1, Math.max(0.001, seconds - at)),
        { front, moved } = scene(gray, dt),
        cells = mode === 'light' ? Uint8Array.from(gray, (v) => (v > 110 ? 1 : 0)) : mode === 'moving' ? moved : front;
      at = seconds;
      const people = follow(findShapes(cells, w, h, least), seconds).map((s) => {
        const was = past.get(s.id),
          y = 1 - s.y,
          k = Math.min(1, dt * 12);
        const dx = was ? was.dx + (((s.x - was.x) * box) / dt - was.dx) * k : 0,
          dy = was ? was.dy + ((y - was.y) / dt - was.dy) * k : 0;
        return { id: s.id, x: s.x, y, size: Math.sqrt(s.size * box), dx, dy };
      });
      past = new Map(people.map((p) => [p.id, p]));
      return { people, front: cells, moved };
    },
  };
}
/** Two pretend visitors, so that the games also run while nobody is there. */
export function visitors(t, box) {
  return [0, 1].map((i) => {
    const at = (u) => [0.5 + 0.36 * Math.sin(u * (0.37 + i * 0.11) + i * 2.1), 0.5 + 0.34 * Math.sin(u * (0.53 - i * 0.09) + i * 4.2)],
      [x, y] = at(t),
      [x2, y2] = at(t + 0.05);
    return { id: -1 - i, x, y, size: 0.12, dx: ((x2 - x) * box) / 0.05, dy: (y2 - y) / 0.05 };
  });
}
