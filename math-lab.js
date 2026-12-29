// Mathematical shapes: strange attractors, the 17 wallpaper patterns, figures
// of sand on a singing plate, electrons round an atom, complex functions in
// colour, and pendulum drawings, as an engine of the Workshop.
import { buildForm, clamp, colorAt, targets, validStops, validateOptions } from './lab-form.js';
import { turnHue } from './dot-painter.js';
import { INKS, NOISE, inksOf, paintField } from './shared-gl.js';
import { chance } from './weather-lab.js';

const limits = {
  seed: [1, 65535, 1],
  points: [5000, 150000, 1000],
  a: [0, 1, 0.001],
  b: [0, 1, 0.001],
  size: [0.1, 6, 0.01],
  x: [-1, 1, 0.001],
  y: [-1, 1, 0.001],
  turn: [-180, 180, 0.5],
  spin: [-1, 1, 0.005],
  tilt: [-90, 90, 0.5],
  pace: [0, 4, 0.01],
  sharp: [0, 1, 0.01],
  light: [0.1, 3, 0.01],
  flow: [-1, 1, 0.01],
  response: [0, 2, 0.01],
};
const NAMES = {
  seed: 'Chance',
  points: 'Points',
  a: 'First shape number',
  b: 'Second shape number',
  size: 'Size',
  x: 'Left or right',
  y: 'Down or up',
  turn: 'Turned',
  spin: 'Turns',
  tilt: 'Tilted',
  pace: 'Speed of change',
  sharp: 'Lines',
  light: 'Brightness',
  flow: 'Colours flow',
  response: 'Audio response',
};
export const SHAPES = {
  attractor: 'Strange attractor', wallpaper: 'Wallpaper pattern', plate: 'Sand on a singing plate', atom: 'Electron round an atom', phase: 'Complex function in colour', pendulum: 'Pendulum drawing',
};

// Each step gives the change of x, y and z; the last numbers are the time step
// and what makes it fill the picture. k is the first shape number, -1 to 1.
export const ATTRACTORS = {
  lorenz: ['Lorenz', (x, y, z, k) => [10 * (y - x), x * (32 + 6 * k - z) - y, x * y - 2.667 * z], 0.006, 0.032, [0, 0, -28]],
  aizawa: ['Aizawa', (x, y, z, k) => [(z - 0.7) * x - 3.5 * y, 3.5 * x + (z - 0.7) * y, 0.6 + (0.95 + 0.04 * k) * z - z ** 3 / 3 - (x * x + y * y) * (1 + 0.25 * z) + 0.1 * z * x ** 3], 0.01, 0.6, [0, 0, -0.6]],
  thomas: ['Thomas', (x, y, z, k) => [Math.sin(y) - (0.195 + 0.004 * k) * x, Math.sin(z) - (0.195 + 0.004 * k) * y, Math.sin(x) - (0.195 + 0.004 * k) * z], 0.06, 0.24, [0, 0, 0]],
  halvorsen: ['Halvorsen', (x, y, z, k) => [-(1.4 + 0.06 * k) * x - 4 * y - 4 * z - y * y, -(1.4 + 0.06 * k) * y - 4 * z - 4 * x - z * z, -(1.4 + 0.06 * k) * z - 4 * x - 4 * y - x * x], 0.005, 0.085, [3, 3, 3]],
  rossler: ['Rössler', (x, y, z, k) => [-y - z, x + 0.2 * y, 0.2 + z * (x - 5.7 - k)], 0.02, 0.06, [0, 2, -4]],
  dadras: ['Dadras', (x, y, z, k) => [y - 3 * x + 2.7 * y * z, (1.7 + 0.15 * k) * y - x * z + z, 2 * x * y - 9 * z], 0.007, 0.095, [0, 0, 0]],
  fourwing: ['Four wings', (x, y, z, k) => [(0.2 + 0.02 * k) * x + y * z, 0.01 * x - 0.4 * y - x * z, -z - x * y], 0.05, 0.36, [0, 0, 0]],
  // These two jump from point to point, on a sheet.
  clifford: ['Clifford', (x, y, z, k) => [Math.sin(-1.4 * y) + (1 + 0.1 * k) * Math.cos(-1.4 * x), Math.sin((1.6 + 0.08 * k) * x) + 0.7 * Math.cos((1.6 + 0.08 * k) * y), 0.4 * Math.sin(3 * x)], 0, 0.44, [0, 0, 0]],
  dejong: ['De Jong', (x, y, z, k) => [Math.sin((1.4 + 0.2 * k) * y) - Math.cos(-2.3 * x), Math.sin(2.4 * x) - Math.cos((-2.1 + 0.15 * k) * y), 0.4 * Math.cos(2 * y)], 0, 0.42, [0, 0, 0]],
};
/** The next point of an attractor, by the midpoint of the step (or the jump). */
export function stepOf(name, p, k) {
  const [, f, dt] = ATTRACTORS[name],
    d = f(...p, k);
  if (!dt) return d;
  const m = f(p[0] + (d[0] * dt) / 2, p[1] + (d[1] * dt) / 2, p[2] + (d[2] * dt) / 2, k);
  return [p[0] + m[0] * dt, p[1] + m[1] * dt, p[2] + m[2] * dt];
}

// The 17 ways a pattern can repeat over a plane. Each entry says where a point
// goes, in parts of the cell: [xx, xy, x0, yx, yy, y0].
const at = (...list) => list.map((m) => (m.length === 4 ? [m[0], m[1], 0, m[2], m[3], 0] : m));
const half = (list) => [...list, ...list.map(([a, b, c, d, e, f]) => [a, b, c + 0.5, d, e, f + 0.5])];
const three = at([1, 0, 0, 1], [0, -1, 1, -1], [-1, 1, -1, 0]),
  six = [...three, ...at([-1, 0, 0, -1], [0, 1, -1, 1], [1, -1, 1, 0])],
  mirrorsA = at([0, -1, -1, 0], [-1, 1, 0, 1], [1, 0, 1, -1]),
  mirrorsB = at([0, 1, 1, 0], [1, -1, 0, -1], [-1, 0, -1, 1]),
  four = at([1, 0, 0, 1], [-1, 0, 0, -1], [0, -1, 1, 0], [0, 1, -1, 0]),
  pmm = at([1, 0, 0, 1], [-1, 0, 0, -1], [-1, 0, 0, 1], [1, 0, 0, -1]);
export const GROUPS = {
  p1: ['p1, only moved', 'skew', at([1, 0, 0, 1])],
  p2: ['p2, half turns', 'skew', at([1, 0, 0, 1], [-1, 0, 0, -1])],
  pm: ['pm, mirrors one way', 'long', at([1, 0, 0, 1], [-1, 0, 0, 1])],
  pg: ['pg, footsteps', 'long', at([1, 0, 0, 1], [-1, 0, 0, 0, 1, 0.5])],
  cm: ['cm, mirrors and footsteps', 'long', half(at([1, 0, 0, 1], [-1, 0, 0, 1]))],
  pmm: ['pmm, mirrors both ways', 'long', pmm],
  pmg: ['pmg, mirrors and half turns', 'long', at([1, 0, 0, 1], [-1, 0, 0, -1], [-1, 0, 0.5, 0, 1, 0], [1, 0, 0.5, 0, -1, 0])],
  pgg: ['pgg, footsteps both ways', 'long', at([1, 0, 0, 1], [-1, 0, 0, -1], [-1, 0, 0.5, 0, 1, 0.5], [1, 0, 0.5, 0, -1, 0.5])],
  cmm: ['cmm, bricks', 'long', half(pmm)],
  p4: ['p4, quarter turns', 'square', four],
  p4m: ['p4m, tiles with mirrors', 'square', [...four, ...at([-1, 0, 0, 1], [1, 0, 0, -1], [0, 1, 1, 0], [0, -1, -1, 0])]],
  p4g: ['p4g, pinwheels', 'square', [...four, ...at([-1, 0, 0.5, 0, 1, 0.5], [1, 0, 0.5, 0, -1, 0.5], [0, 1, 0.5, 1, 0, 0.5], [0, -1, 0.5, -1, 0, 0.5])]],
  p3: ['p3, thirds of a turn', 'hex', three],
  p3m1: ['p3m1, triangles', 'hex', [...three, ...mirrorsA]],
  p31m: ['p31m, whirled triangles', 'hex', [...three, ...mirrorsB]],
  p6: ['p6, sixths of a turn', 'hex', six],
  p6m: ['p6m, snowflakes', 'hex', [...six, ...mirrorsA, ...mirrorsB]],
};
// From places in the picture to parts of a cell.
const CELLS = { skew: [1, -0.32, 0, 1.15], long: [1, 0, 0, 0.72], square: [1, 0, 0, 1], hex: [1, 0.57735, 0, 1.1547] };
/** The waves a wallpaper is made of: [across, up, shift, strength] four times. */
export function wavesOf(seed) {
  const r = chance(seed),
    ways = [[1, 0], [0, 1], [1, 1], [1, -1], [2, 1], [1, 2], [2, -1], [3, 1], [1, 3], [2, 0], [0, 2], [2, 3]],
    out = [];
  for (let i = 0; i < 4; i++) out.push(...ways.splice(Math.floor(r() * (i ? ways.length : 6)), 1)[0], r() * 2 * Math.PI, 1 / (1 + 0.45 * i));
  return out;
}
/** Which state of an electron: n from 1 to 6, l below n, m up to l. */
export function stateOf(seed) {
  const r = chance(seed),
    n = 2 + Math.floor(r() * 5),
    l = Math.floor(r() * n);
  return [n, l, Math.floor(r() * (l + 1))];
}

/** How large a state is at a place, along the axis of the atom (y) and beside it. */
export function stateAt([n, l, m], x, y) {
  const r = Math.max(1e-3, Math.hypot(x, y)),
    c = y / r,
    rho = (2 * r) / n;
  let [lag, before] = [1, 0];
  for (let k = 0; k < n - l - 1; k++) [lag, before] = [((2 * k + 2 + 2 * l - rho) * lag - (k + 2 * l + 1) * before) / (k + 1), lag];
  let [leg, low] = [Math.sqrt(Math.max(0, 1 - c * c)) ** m, 0];
  for (let k = m; k < l; k++) [leg, low] = [((2 * k + 1) * c * leg - (k + m) * low) / (k - m + 1), leg];
  return Math.exp(-rho / 2) * rho ** l * lag * leg;
}
const peaks = new Map();
// Its largest value away from the core, so that every state is as bright as the next.
function peakOf(state) {
  const key = state.join();
  if (!peaks.has(key)) {
    let most = 1e-9;
    const far = state[0] ** 2 * 2.4 + 3;
    for (let i = 0; i < 50; i++) for (let j = 0; j < 50; j++) {
      const [x, y] = [((i + 0.5) / 50) * far, ((j + 0.5) / 50) * far];
      if (state[0] === 1 || Math.hypot(x, y) > far * 0.08) most = Math.max(most, Math.abs(stateAt(state, x, y)));
    }
    peaks.set(key, most);
  }
  return peaks.get(key);
}

const FIELD = 'uniform float time, sharp, light, flow, loud, na, nb;\nuniform vec2 middle;\nuniform vec4 way;\n' + INKS + `
vec2 place() { vec2 p = (uv - 0.5) * vec2(size.x / size.y, 1.0) * 2.0 - middle; return vec2(way.x * p.x + way.y * p.y, way.z * p.x + way.w * p.y); }
vec3 round_(float k) { k = fract(k); return ink(1.0 - abs(2.0 * k - 1.0)); }
`;
const SHADERS = {
  wallpaper: FIELD + `uniform vec3 ops[24];
uniform float many;
uniform vec4 cell, w0, w1, w2, w3;
void main() {
  vec2 p = place() * 1.4;
  vec2 u = vec2(cell.x * p.x + cell.y * p.y, cell.z * p.x + cell.w * p.y);
  vec2 v = vec2(0.0);
  for (int i = 0; i < 12; i++) {
    if (float(i) >= many) break;
    vec3 a = ops[i * 2], b = ops[i * 2 + 1];
    vec2 q = vec2(dot(a.xy, u) + a.z, dot(b.xy, u) + b.z) * 6.2831853;
    v += vec2(cos(dot(w0.xy, q) + w0.z + time * 0.5) * w0.w + cos(dot(w1.xy, q) + w1.z - time * 0.37) * w1.w,
      cos(dot(w2.xy, q) + w2.z + time * 0.23) * w2.w + cos(dot(w3.xy, q) + w3.z - time * 0.61) * w3.w);
  }
  v /= sqrt(many);
  float k = 0.5 + 0.22 * (v.x + (na * 2.0 - 0.6) * v.y) + 0.12 * loud * v.y;
  float ring = k * (3.0 + nb * 9.0);
  float edge = abs(fract(ring) - 0.5) / max(1e-4, fwidth(ring));
  vec3 c = mix(round_(k * 1.3 + flow), round_(floor(ring) * 0.21 + flow), 0.65);
  c *= mix(1.0, smoothstep(0.3, 1.6, edge), sharp);
  c *= 0.75 + 0.35 * sin(v.y * 3.0 + v.x);
  color = vec4(min(c * light, vec3(1.0)), 1.0);
}`,
  plate: FIELD + NOISE + `uniform float circle;
float bessel(float n, float x) {
  float s = 0.0;
  for (int i = 0; i < 24; i++) { float t = (float(i) + 0.5) * 0.1308997; s += cos(n * t - x * sin(t)); }
  return s / 24.0;
}
float mode(vec2 p, float n, float m) {
  if (circle > 0.5) return 2.2 * bessel(n, length(p) * (3.0 + m * 3.1)) * cos(n * atan(p.y, p.x));
  vec2 q = (p + 1.0) * 1.5707963;
  return cos(n * q.x) * cos(m * q.y) + cos(m * q.x) * cos(n * q.y);
}
void main() {
  vec2 p = place();
  float inside = circle > 0.5 ? 1.0 - length(p) : 1.0 - max(abs(p.x), abs(p.y));
  if (inside < -0.012) { color = vec4(0.0); return; }
  // One figure melts into the next, as when the note changes.
  float step_ = floor(time * 0.25), k = smoothstep(0.55, 1.0, fract(time * 0.25));
  vec2 a = floor(vec2(hash(vec2(step_, na)), hash(vec2(step_ + 0.5, na))) * vec2(5.0, 6.0) + vec2(1.0, 2.0));
  vec2 b = floor(vec2(hash(vec2(step_ + 1.0, na)), hash(vec2(step_ + 1.5, na))) * vec2(5.0, 6.0) + vec2(1.0, 2.0));
  a.y += step(abs(a.x - a.y), 0.5); b.y += step(abs(b.x - b.y), 0.5);
  float v = mix(mode(p, a.x, a.y), mode(p, b.x, b.y), k);
  float grain = noise(p * 260.0) * 0.6 + noise(p * 130.0 + 7.0) * 0.5;
  float shake = 0.35 * loud + 0.5 * k * (1.0 - k) * 4.0;
  float sand = exp(-abs(v) * mix(3.0, 13.0, sharp) * (1.0 - 0.6 * min(1.0, shake)));
  sand = smoothstep(0.28, 0.6, sand * (0.45 + 0.9 * grain));
  vec3 metal = ink(0.0) * (0.7 + 0.35 * sin(p.x * 2.0 + p.y * 3.0 + 1.0) * nb) + 0.05 * abs(v) * nb;
  float rim = smoothstep(0.0, 0.02, inside);
  vec3 c = mix(metal, ink(0.35 + 0.65 * grain) * (0.8 + 0.3 * grain), sand) * mix(0.5, 1.0, rim) * light;
  color = vec4(min(c, vec3(1.0)), 1.0) * smoothstep(-0.012, 0.0, inside);
}`,
  atom: FIELD + `uniform vec3 first, other;
uniform vec2 most;
float state(vec3 s, vec2 p) {
  float r = max(1e-3, length(p)), c = p.y / r, sine = sqrt(max(0.0, 1.0 - c * c));
  float n = s.x, l = s.y, m = s.z;
  float rho = 2.0 * r / n;
  float lag = 1.0, before = 0.0, al = 2.0 * l + 1.0;
  for (int k = 0; k < 6; k++) {
    float f = float(k);
    if (f >= n - l - 1.0) break;
    float next = ((2.0 * f + 1.0 + al - rho) * lag - (f + al) * before) / (f + 1.0);
    before = lag; lag = next;
  }
  float leg = 1.0;
  for (int k = 0; k < 6; k++) if (float(k) < m) leg *= sine;
  float low = 0.0;
  for (int k = 0; k < 6; k++) {
    float f = float(k) + m;
    if (f >= l) break;
    float next = ((2.0 * f + 1.0) * c * leg - (f + m) * low) / (f - m + 1.0);
    low = leg; leg = next;
  }
  return exp(-rho * 0.5) * pow(rho, l) * lag * leg * sign(p.x == 0.0 || mod(m, 2.0) < 0.5 ? 1.0 : p.x);
}
void main() {
  vec2 p = place() * (first.x * first.x * 2.1 + 3.0);
  float a = state(first, p) / most.x, b = state(other, p) / most.y;
  // Two states at once: the cloud swings between them.
  float mixed = na * 0.8, wave = time * 1.3;
  float re = a * (1.0 - mixed) + b * mixed * cos(wave), im = b * mixed * sin(wave);
  float d = sqrt(re * re + im * im) * (1.1 + 0.9 * loud) * light;
  float k = 1.0 - exp(-d * 2.4);
  vec3 c = ink(k) * (re < 0.0 ? vec3(1.0) : mix(vec3(1.0), ink(1.0 - 0.6 * k), nb));
  float ring = abs(fract(log(d + 1e-4) * 1.6) - 0.5);
  c *= mix(1.0, 0.7 + 0.6 * smoothstep(0.0, 0.18, ring), sharp);
  k = smoothstep(0.03, 0.4, k);
  color = vec4(min(c, vec3(1.0)) * k, k);
}`,
  phase: FIELD + `uniform vec4 z0, z1, z2, z3;
vec2 times(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 over(vec2 a, vec2 b) { return vec2(dot(a, b), a.y * b.x - a.x * b.y) / max(1e-6, dot(b, b)); }
void main() {
  vec2 z = place() * 1.5;
  vec2 f = times(times(z - z0.xy, z - z0.zw), times(z - z1.xy, z - z1.zw));
  f = over(f, times(z - z2.xy, z - z2.zw));
  f = over(f, z - z3.xy);
  f = times(f, vec2(cos(time * 0.4), sin(time * 0.4)));
  vec2 e = exp(clamp(f.x * 0.35, -4.0, 4.0)) * vec2(cos(f.y * 0.35), sin(f.y * 0.35));
  f = mix(f, e, na);
  float angle = atan(f.y, f.x) / 6.2831853, far = log(length(f) + 1e-6) / 0.6931472;
  vec3 c = round_(angle + 0.5 + flow);
  float r = fract(far + loud * 0.6), s = fract(angle * 12.0);
  c *= mix(1.0, (0.6 + 0.4 * r) * (0.72 + 0.28 * s), sharp);
  c = mix(c, vec3(1.0), nb * smoothstep(2.0, 7.0, far) * 0.9);
  c *= mix(1.0, smoothstep(-7.0, -2.0, far), nb);
  color = vec4(min(c * light, vec3(1.0)), 1.0);
}`,
};
export const MATH_SHADERS = SHADERS;

const START = {
  attractor: { a: 0.5, b: 0.3, sharp: 0.5, spin: 0.12, tilt: 15, flow: 0, palette: ['#10206a', '#2a7cff', '#50e8ff', '#ffe9a0', '#ffffff'] },
  wallpaper: { a: 0.5, b: 0.35, sharp: 0.7, spin: 0, tilt: 0, flow: 0.05, palette: ['#14213d', '#b8336a', '#f3a712', '#f7f0e0', '#2a9d8f'] },
  plate: { a: 0.3, b: 0.6, sharp: 0.6, spin: 0, tilt: 0, flow: 0, palette: ['#1c1f26', '#8a6a3a', '#d9b26a', '#fff0c8'] },
  atom: { a: 0.35, b: 0.5, sharp: 0.3, spin: 0.03, tilt: 0, flow: 0, palette: ['#05010f', '#43108a', '#e0337a', '#ffa040', '#fff6d0'] },
  phase: { a: 0, b: 0.5, sharp: 0.7, spin: 0, tilt: 0, flow: 0.04, palette: ['#e63946', '#f4a020', '#2ab07f', '#2176d2', '#7a3fd0'] },
  pendulum: { a: 0.4, b: 0.3, sharp: 0.4, spin: 0.03, tilt: 0, flow: 0.05, palette: ['#ff5f6d', '#ffc371', '#7afcff', '#8a7bff'] },
};
const stops = (list) => list.map((color, i) => ({ color, at: i / (list.length - 1) }));
export function mathDefaults(shape = 'attractor') {
  return { shape, attractor: 'lorenz', group: 'p6m', plate: 'square', seed: 5, points: 60000, size: 1, x: 0, y: 0, turn: 0, pace: 1, light: 1, response: 0.7, ...START[shape], palette: stops(START[shape].palette) };
}
export function validateMath(value) {
  const s = validateOptions(value, mathDefaults(), limits, { shape: Object.keys(SHAPES), attractor: Object.keys(ATTRACTORS), group: Object.keys(GROUPS), plate: ['square', 'round'] });
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateMath, edit);
  const what = form.group('Shape');
  const pick = form.select(what, 'shape', 'Shape', SHAPES);
  pick.onchange = () => form.change({ shape: pick.value, ...START[pick.value], palette: stops(START[pick.value].palette) });
  const only = (shapes, control) => form.bindings.push((s) => (control.closest('label').hidden = !shapes.includes(s.shape)));
  only(['attractor'], form.select(what, 'attractor', 'Attractor', Object.fromEntries(Object.entries(ATTRACTORS).map(([k, [n]]) => [k, n]))));
  only(['wallpaper'], form.select(what, 'group', 'How it repeats', Object.fromEntries(Object.entries(GROUPS).map(([k, [n]]) => [k, n]))));
  only(['plate'], form.select(what, 'plate', 'Plate', { square: 'Square', round: 'Round' }));
  only(['wallpaper', 'atom', 'phase', 'pendulum', 'plate'], form.range(what, 'seed', NAMES.seed, limits.seed));
  only(['attractor'], form.range(what, 'points', NAMES.points, limits.points));
  for (const key of ['a', 'b', 'sharp', 'light', 'pace', 'response']) form.range(what, key, NAMES[key], limits[key]);
  const place = form.group('Place');
  for (const key of ['size', 'x', 'y', 'turn', 'spin', 'tilt']) form.range(place, key, NAMES[key], limits[key], key === 'turn' || key === 'tilt' ? '°' : '');
  const look = form.group('Colours');
  form.range(look, 'flow', NAMES.flow, limits.flow);
  form.palette(look);
  form.sync();
  return () => form.dispose();
}

const RING = 150000;
function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d');
  let s = initial,
    last = null,
    clock = 0,
    turned = 0,
    bump = 0,
    ring = null, // the points of the attractor, the newest over the oldest
    head = 0,
    full = 0,
    p = null,
    ringOf = '',
    sheet = null,
    dark = null, // how many points lie on each dot of the sheet
    speeds = null,
    inks = null,
    inksKey = '',
    table = null;
  function attractor(w, h, v, dt, hue, glow) {
    ring ||= new Float32Array(RING * 4);
    const name = s.attractor,
      [, , , fit, off] = ATTRACTORS[name];
    if (ringOf !== name) (ringOf = name), (head = full = 0), (p = [0.11, 0.07, 0.13]);
    const want = Math.round(v.points),
      k = clamp((v.a - 0.5) * 2 + 0.25 * bump * v.response, -1, 1);
    // A full picture at once, then a stream of new points.
    let make = full < want ? want : Math.min(want, Math.ceil(want * Math.min(1, dt * v.pace * 0.5)));
    if (!full) for (let i = 0; i < 400; i++) p = stepOf(name, p, k);
    while (make-- > 0) {
      const q = stepOf(name, p, k);
      if (!(Math.abs(q[0]) + Math.abs(q[1]) + Math.abs(q[2]) < 1e4)) {
        p = [0.1 + 0.01 * (make % 7), 0.1, 0.1];
        continue;
      }
      ring[head * 4] = q[0] + off[0];
      ring[head * 4 + 1] = q[1] + off[1];
      ring[head * 4 + 2] = q[2] + off[2];
      ring[head * 4 + 3] = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      p = q;
      head = (head + 1) % RING;
      full = Math.min(RING, full + 1);
    }
    const scale = Math.min(1, Math.sqrt(420_000 / (w * h))),
      [a, b] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
    sheet ||= document.createElement('canvas').getContext('2d');
    if (sheet.canvas.width !== a || sheet.canvas.height !== b) Object.assign(sheet.canvas, { width: a, height: b }), (dark = new Float32Array(a * b)), (speeds = new Float32Array(a * b));
    dark.fill(0);
    speeds.fill(0);
    const n = Math.min(want, full),
      zoom = b * 0.5 * fit * v.size * 1.35,
      [ty, tx, tz] = [turned, (v.tilt * Math.PI) / 180, (v.turn * Math.PI) / 180],
      [cy, sy, cx, sx, cz, sz] = [Math.cos(ty), Math.sin(ty), Math.cos(tx), Math.sin(tx), Math.cos(tz), Math.sin(tz)],
      [mx, my] = [a * (0.5 + v.x / 2), b * (0.5 - v.y / 2)];
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const j = ((head - 1 - i + RING) % RING) * 4,
        [X, Y, Z, fast] = [ring[j], ring[j + 1], ring[j + 2], ring[j + 3]],
        x1 = X * cy + Y * sy,
        d1 = -X * sy + Y * cy,
        y2 = Z * cx - d1 * sx,
        d2 = Z * sx + d1 * cx,
        near = 1 / Math.max(0.3, 1 + d2 * fit * 0.28), // what is nearer is larger
        px = Math.floor(mx + (x1 * cz + y2 * sz) * zoom * near),
        py = Math.floor(my - (y2 * cz - x1 * sz) * zoom * near);
      mean += fast;
      if (px < 0 || py < 0 || px >= a || py >= b) continue;
      const to = py * a + px;
      dark[to] += near;
      speeds[to] += fast;
    }
    mean /= n || 1;
    const out = sheet.createImageData(a, b),
      data = out.data,
      gain = ((0.35 + 1.4 * (1 - v.sharp)) * v.light * glow * (a * b)) / n / 7;
    for (let i = 0; i < dark.length; i++) {
      if (!dark[i]) continue;
      const lit = 1 - Math.exp(-dark[i] * gain),
        rush = speeds[i] / (dark[i] * mean + 1e-9), // fast parts and crowded parts get other colours
        c = table[Math.round(clamp(lit * (1 - v.b) + v.b * clamp(rush * 0.45, 0, 1), 0, 1) * 63)];
      [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]] = c;
      data[i * 4 + 3] = 255 * Math.min(1, lit * 1.5);
    }
    sheet.putImageData(out, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(sheet.canvas, 0, 0, w, h);
  }
  function pendulum(w, h, v, glow) {
    const r = chance(s.seed),
      base = 2 + Math.floor(r() * 3),
      beside = base + 1 + Math.floor(r() * 2),
      far = [0, 1, 2, 3].map(() => r() * 2 * Math.PI),
      drift = 0.001 + v.b * 0.02,
      lines = 5200,
      size = h * 0.43 * v.size,
      co = Math.cos(turned + (v.turn * Math.PI) / 180),
      si = Math.sin(turned + (v.turn * Math.PI) / 180);
    g.lineWidth = Math.max(0.6, h * 0.0016 * (2.2 - 1.6 * v.sharp));
    g.globalAlpha = glow;
    let [px, py] = [0, 0];
    for (let i = 0; i <= lines; i++) {
      const t = (i / lines) * 150,
        fade = Math.exp(-t * (0.004 + 0.016 * v.a)),
        now = clock * v.pace * 0.35,
        x = fade * (0.62 * Math.sin(t * base * (1 + drift) + far[0] + now) + 0.38 * Math.sin(t * beside + far[1])),
        y = fade * (0.62 * Math.sin(t * beside * (1 - drift * 0.7) + far[2] - now * 0.7) + 0.38 * Math.sin(t * base + far[3])),
        X = w * (0.5 + v.x / 2) + (x * co - y * si) * size,
        Y = h * (0.5 - v.y / 2) + (x * si + y * co) * size * Math.cos((v.tilt * Math.PI) / 180);
      if (i % 65 === 0) {
        if (i) g.stroke();
        const k = i / lines + clock * v.flow * 0.2;
        g.strokeStyle = 'rgb(' + table[Math.round((1 - Math.abs(2 * (k - Math.floor(k)) - 1)) * 63)].join() + ')';
        g.beginPath();
        g.moveTo(i ? px : X, i ? py : Y);
      }
      g.lineTo(X, Y);
      [px, py] = [X, Y];
    }
    g.stroke();
  }
  return {
    setSettings(next) {
      s = next;
    },
    clearHistory() {
      last = null;
      clock = turned = bump = 0;
      ringOf = '';
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {},
        { width: w, height: h } = canvas;
      let dt = last === null ? 0 : t < last ? 0 : Math.min(options.offline ? 2 : 0.1, t - last);
      last = t;
      dt *= 0.45 + 1.375 * controls.motion;
      clock += dt;
      turned += dt * v.spin * Math.PI * (1 + 0.6 * v.response * (heard.level || 0));
      bump = Math.max(heard.hit || 0, bump * Math.exp(-dt * 6));
      v.size *= (0.5 + controls.scale) * (1 + 0.05 * bump * v.response);
      const glow = Math.min(1, 0.61 + 0.6 * controls.intensity),
        key = JSON.stringify([s.palette, controls.hue]);
      if (key !== inksKey) {
        inksKey = key;
        inks = inksOf(colorAt, s.palette, controls.hue, turnHue);
        table = Array.from({ length: 64 }, (_, i) => turnHue(colorAt(s.palette, i / 63), controls.hue).map(Math.round));
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, w, h);
      if (s.shape === 'attractor') attractor(w, h, v, dt, controls.hue, glow);
      else if (s.shape === 'pendulum') pendulum(w, h, v, glow);
      else {
        const k = Math.min(1, Math.sqrt(900_000 / (w * h))),
          a = turned + (v.turn * Math.PI) / 180,
          [co, si] = [Math.cos(a) / v.size, Math.sin(a) / v.size],
          squeeze = 1 / Math.max(0.05, Math.cos((v.tilt * Math.PI) / 180)),
          values = {
            time: clock * v.pace, sharp: v.sharp, light: v.light, flow: clock * v.flow * 0.2, loud: v.response * Math.max(bump * 0.6, heard.level || 0), na: v.a, nb: v.b, inks,
            middle: [(v.x * w) / h, v.y], way: [co, si * squeeze, -si, co * squeeze],
          };
        if (s.shape === 'wallpaper') {
          const [, cell, ops] = GROUPS[s.group],
            waves = wavesOf(s.seed);
          Object.assign(values, { many: ops.length, cell: CELLS[cell], w0: waves.slice(0, 4), w1: waves.slice(4, 8), w2: waves.slice(8, 12), w3: waves.slice(12) });
          values.ops = Float32Array.from({ length: 72 }, (_, i) => ops[Math.floor(i / 6)]?.[i % 6] ?? 0);
        } else if (s.shape === 'plate') (values.circle = s.plate === 'round' ? 1 : 0), (values.na = v.a + (s.seed % 97) * 0.37), (values.time *= 0.8), (values.way = values.way.map((x) => x * 1.12));
        else if (s.shape === 'atom') (values.first = stateOf(s.seed)), (values.other = stateOf(s.seed + 1)), (values.most = [values.first, values.other].map(peakOf));
        else {
          const r = chance(s.seed);
          ['z0', 'z1', 'z2', 'z3'].forEach((z) => {
            values[z] = [0, 1].flatMap(() => {
              const [far, from, speed] = [0.3 + r() * 1.1, r() * 2 * Math.PI, (r() - 0.5) * 0.7];
              return [Math.cos(from + values.time * speed) * far, Math.sin(from + values.time * speed) * far];
            });
          });
        }
        g.globalAlpha = glow;
        paintField(g, SHADERS[s.shape], values, Math.round(w * k), Math.round(h * k), { width: w, height: h });
      }
      g.globalAlpha = 1;
    },
    dispose() {},
  };
}

export const mathLab = {
  id: 'math',
  title: 'Mathematical shapes',
  defaults: () => mathDefaults(),
  validate: validateMath,
  motionTargets: targets(Object.fromEntries(['a', 'b', 'size', 'x', 'y', 'turn', 'spin', 'tilt', 'pace', 'sharp', 'light', 'flow', 'response'].map((k) => [k, NAMES[k]])), limits, mathDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
