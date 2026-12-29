// The shapes a swarm can form, as points: x to the right and y up from −1 to 1,
// z towards the viewer. Points of every shape are put in the same order, near ones
// next to each other, so that a dot flies to a place close by. No page needed.
import { randomFrom } from './particle-life.js';

const TAU = Math.PI * 2,
  GOLD = Math.PI * (3 - Math.sqrt(5));
const { sin, cos, sqrt, floor, abs } = Math;

// Outlines and surfaces, from a number 0 to 1 along the swarm (u) and its place in line (i of n).
const MADE = {
  ball: { title: 'Ball', at: (u, i) => { const y = 1 - 2 * u, r = sqrt(1 - y * y); return [r * cos(i * GOLD) * 0.85, y * 0.85, r * sin(i * GOLD) * 0.85]; } },
  cube: { title: 'Cube', at: (u, i, n, random) => {
    // The twelve edges, then a sprinkling on the faces.
    const e = i % 12, k = random() * 2 - 1, a = e & 1 ? 1 : -1, b = e & 2 ? 1 : -1, way = floor(e / 4);
    return (way === 0 ? [k, a, b] : way === 1 ? [a, k, b] : [a, b, k]).map((v) => v * 0.6);
  } },
  ring: { title: 'Ring', at: (u, i, n, random) => { const r = 0.86 + 0.08 * random(); return [r * cos(u * TAU), r * sin(u * TAU), 0]; } },
  doughnut: { title: 'Doughnut', at: (u, i) => { const a = u * TAU, b = i * GOLD; return [(0.62 + 0.26 * cos(b)) * cos(a), 0.26 * sin(b), (0.62 + 0.26 * cos(b)) * sin(a)]; } },
  helix: { title: 'Double helix', at: (u, i, n, random) => {
    const a = u * TAU * 2.5, y = u * 1.8 - 0.9;
    if (i % 5 === 0) { const k = random() * 2 - 1, b = floor(u * 26) / 26; return [k * 0.42 * cos(b * TAU * 2.5), b * 1.8 - 0.9, k * 0.42 * sin(b * TAU * 2.5)]; }
    const side = i % 2 ? 0 : Math.PI;
    return [0.42 * cos(a + side), y, 0.42 * sin(a + side)];
  } },
  galaxy: { title: 'Galaxy', at: (u, i, n, random) => { const r = 0.04 + 0.92 * u ** 0.8, a = (i % 3) * (TAU / 3) + r * 5 + (random() - 0.5) * 0.7; return [r * cos(a), (random() - 0.5) * 0.18 * (1 - r), r * sin(a)]; } },
  wave: { title: 'Wave', at: (u, i, n) => { const w = Math.ceil(sqrt(n)), x = ((i % w) / (w - 1)) * 2 - 1, z = (floor(i / w) / (w - 1)) * 2 - 1; return [x, 0.22 * sin(x * 5 + z * 3), z]; } },
  pyramid: { title: 'Pyramid', at: (u, i, n, random) => {
    const corner = [[-0.7, -0.55, -0.7], [0.7, -0.55, -0.7], [0.7, -0.55, 0.7], [-0.7, -0.55, 0.7]], k = random(), e = i % 8, a = corner[e % 4], b = e < 4 ? corner[(e + 1) % 4] : [0, 0.75, 0];
    return a.map((v, d) => v + (b[d] - v) * k);
  } },
  heart: { title: 'Heart', inside: (x, y) => { const a = x * 1.25, b = y * 1.25 + 0.12; return (a * a + b * b - 0.75) ** 3 - a * a * b ** 3 * 1.6 < 0; } },
  star: { title: 'Star', inside: (x, y) => {
    // k: how far round from the nearest point of the star; then a straight line from point to notch.
    const part = TAU / 5, a = Math.atan2(x, y + 0.05), k = abs(a - Math.round(a / part) * part), r = Math.hypot(x, y + 0.05), nx = 0.38 * cos(part / 2), ny = 0.38 * sin(part / 2);
    return (r * cos(k) - 0.95) * ny - r * sin(k) * (nx - 0.95) < 0;
  } },
  flower: { title: 'Flower', inside: (x, y) => { const r = Math.hypot(x, y); return r < 0.3 + 0.6 * abs(sin(Math.atan2(y, x) * 3)) && !(r > 0.2 && r < 0.26); } },
  moon: { title: 'Moon', inside: (x, y) => Math.hypot(x, y) < 0.88 && Math.hypot(x - 0.42, y - 0.2) > 0.72 },
  bird: { title: 'Bird', inside: (x, y) => { const w = abs(x), wing = 0.42 * sin(Math.min(1, w) * 2.7) - 0.12; return (w < 0.95 && y < wing && y > wing - 0.26 * (1 - w) - 0.03) || (w < 0.09 - 0.05 * abs(y) && abs(y) < 0.4); } },
  person: { title: 'Person', inside: (x, y) => {
    const near = (ax, ay, bx, by, r) => { const dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, ((abs(x) - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(abs(x) - ax - k * dx, y - ay - k * dy) < r; };
    return Math.hypot(x, y - 0.72) < 0.16 || near(0, 0.42, 0, -0.1, 0.17) || near(0.16, 0.42, 0.52, 0.82, 0.07) || near(0.09, -0.15, 0.24, -0.92, 0.085);
  } },
  ground: { title: 'On the ground', at: (u, i, n) => { const w = Math.ceil(sqrt(n * 3)); return [((i % w) / (w - 1)) * 1.7 - 0.85, -0.95, (floor(i / w) / (n / w)) * 0.6 - 0.3]; } },
  sky: { title: 'Scattered', at: (u, i, n, random) => [random() * 3 - 1.5, random() * 2 - 1, random() * 1.6 - 0.8] },
};
export const SHAPES = Object.fromEntries(Object.entries(MADE).map(([id, m]) => [id, m.title]));
export const PICTURE = 'picture';
export const MOST_STEPS = 24;

// "heart", "picture", or anything else, which is a word to write. Quotes force a word.
export function readSteps(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MOST_STEPS)
    .map((line) => {
      const name = line.toLowerCase();
      if (Object.hasOwn(MADE, name)) return { shape: name };
      if (name === PICTURE) return { picture: true };
      return { word: line.replace(/^"(.*)"$/, '$1').slice(0, 40) };
    });
}

// How far along a line that visits every part of a square before it goes on to the next.
export function placeInLine(x, y) {
  let d = 0;
  x = Math.max(0, Math.min(1023, floor((x + 1.6) * 320)));
  y = Math.max(0, Math.min(1023, floor((y + 1.6) * 320)));
  for (let s = 512; s > 0; s >>= 1) {
    const rx = x & s ? 1 : 0,
      ry = y & s ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (!ry) {
      if (rx) [x, y] = [1023 - x, 1023 - y];
      [x, y] = [y, x];
    }
  }
  return d;
}
function sorted(points, count) {
  const order = Array.from({ length: points.length }, (_, i) => i),
    line = points.map((p) => placeInLine(p[0], p[1]));
  order.sort((a, b) => line[a] - line[b] || a - b);
  const out = { p: new Float32Array(count * 3), rgb: null };
  // More places than dots: every so many. Fewer: some places get two.
  for (let i = 0; i < count; i++) {
    const from = points[order[Math.min(order.length - 1, floor(((i + 0.5) * order.length) / count))]];
    out.p.set(from.slice(0, 3), i * 3);
    if (from.length > 3) (out.rgb ||= new Uint8Array(count * 3)).set(from.slice(3, 6), i * 3);
  }
  return out;
}

export function shapePoints(name, count) {
  const made = MADE[name],
    random = randomFrom(name.length * 97 + count);
  if (made.at) return sorted(Array.from({ length: count }, (_, i) => made.at((i + 0.5) / count, i, count, random)), count);
  // A flat shape is laid out as a grid with about as many places as there are dots.
  let inside = 0;
  const each = (gap, use) => {
    for (let j = 0, y = -1; y <= 1; y += gap * 0.866, j++) for (let x = -1 + (j % 2 ? gap / 2 : 0); x <= 1; x += gap) if (made.inside(x, y)) use(x, y);
  };
  each(0.02, () => inside++);
  const points = [];
  each(0.02 * sqrt(inside / count), (x, y) => points.push([x, y, 0]));
  return sorted(points, count);
}

// The lit parts of a small picture: `data` as from a canvas. Words are drawn in white,
// so only colourful pictures and emoji bring colours of their own.
export function picturePoints(data, w, h, count, colours = false) {
  const lit = (x, y) => data[(y * w + x) * 4 + 3] > 110;
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 110) n++;
  if (!n) return shapePoints('sky', count);
  const gap = Math.max(1, sqrt(n / count)),
    points = [],
    size = Math.max(w, h) / 2;
  for (let y = gap / 2; y < h; y += gap)
    for (let x = gap / 2; x < w; x += gap) {
      const a = floor(x),
        b = floor(y),
        k = (b * w + a) * 4;
      if (lit(a, b)) points.push([(x - w / 2) / size, (h / 2 - y) / size, 0, ...(colours ? data.slice(k, k + 3) : [])]);
    }
  return points.length ? sorted(points, count) : shapePoints('sky', count);
}

export const FLIGHTS = { glide: 'Straight there', swirl: 'In a swirl', burst: 'Burst and gather', wave: 'One after another', rain: 'Drop and rise', cloud: 'Through a cloud' };

// Where every dot is at `at`: 2.4 means 40 % of the way from shape 2 to shape 3.
// Written into `out`, three numbers a dot. The same input always gives the same picture.
export function fly(out, from, to, k, flight, chance, spread) {
  const n = out.length / 3;
  for (let i = 0; i < n; i++) {
    const a = i * 3,
      c = chance[a],
      d = chance[a + 1],
      e = chance[a + 2];
    // Dots leave at slightly different times; one after another, in line.
    const late = flight === 'wave' ? (i / n) * 0.65 : c * 0.25 * spread,
      room = flight === 'wave' ? 0.35 : 1 - 0.25 * spread;
    let u = Math.max(0, Math.min(1, (k - late) / room));
    u = u * u * u * (u * (u * 6 - 15) + 10);
    const way = sin(u * Math.PI) * spread;
    let x = from[a] + (to[a] - from[a]) * u,
      y = from[a + 1] + (to[a + 1] - from[a + 1]) * u,
      z = from[a + 2] + (to[a + 2] - from[a + 2]) * u;
    if (flight === 'swirl') {
      const turn = way * (1.2 + d),
        s = sin(turn),
        q = cos(turn),
        px = x;
      x = px * q - z * s;
      z = px * s + z * q;
    } else if (flight === 'burst') {
      const r = Math.hypot(x, y, z) + 0.05;
      x += (x / r) * way * (0.5 + d);
      y += (y / r) * way * (0.5 + d);
      z += (e - 0.5) * way * 1.6;
    } else if (flight === 'rain') y -= way * (1 + d);
    else if (flight === 'cloud') {
      x += (c - 0.5) * way * 2.4;
      y += (d - 0.5) * way * 1.5;
      z += (e - 0.5) * way * 1.5;
    } else {
      // A little arc each, so that paths don't look like rulers.
      x += (d - 0.5) * way * 0.25;
      y += (e - 0.5) * way * 0.25;
      z += (c - 0.5) * way * 0.5;
    }
    out[a] = x;
    out[a + 1] = y;
    out[a + 2] = z;
  }
}

// Seconds → which shape and how far to the next: hold, fly, hold, fly…
export function timed(t, count, hold, flight) {
  if (count < 2) return 0;
  const one = hold + flight,
    round = (((t / one) % count) + count) % count,
    i = floor(round),
    inside = (round - i) * one;
  return i + Math.max(0, (inside - hold) / Math.max(0.001, flight));
}
