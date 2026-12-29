// Weather and sky: fireworks, snow, rain, lightning, aurora, clouds, sea,
// embers, leaves, fog and star trails, as an engine of the Workshop.
import { buildForm, clamp, colorAt, targets, validStops, validateOptions } from './lab-form.js';
import { createDots, fade, pack, turnHue } from './dot-painter.js';
import { INKS, NOISE, inksOf, paintField } from './shared-gl.js';

const limits = {
  amount: [0, 1, 0.005],
  pace: [0, 4, 0.01],
  wind: [-1, 1, 0.01],
  size: [0.2, 4, 0.01],
  level: [0, 1, 0.005],
  trail: [0, 1, 0.01],
  sky: [0, 1, 0.01],
  seed: [1, 65535, 1],
  response: [0, 2, 0.01],
};
const NAMES = {
  amount: 'How much',
  pace: 'Speed',
  wind: 'Wind',
  size: 'Size',
  level: 'Height of the ground or horizon',
  trail: 'Trails',
  sky: 'Sky behind it',
  seed: 'Chance',
  response: 'Audio response',
};
export const WEATHERS = {
  fireworks: 'Fireworks', snow: 'Snow', rain: 'Rain', lightning: 'Lightning', aurora: 'Northern lights', clouds: 'Clouds', sea: 'Sea at the horizon',
  embers: 'Embers of a fire', leaves: 'Falling leaves', fog: 'Fog', trails: 'Star trails',
};
// What suits each one when it is chosen.
export const WEATHER_START = {
  fireworks: { amount: 0.5, trail: 0.55, level: 0, wind: 0.05, sky: 0, palette: ['#ff4060', '#ffb030', '#fff0c0', '#60e0ff', '#b070ff'] },
  snow: { amount: 0.5, trail: 0, wind: 0.15, sky: 0, palette: ['#9fc4ff', '#cfe2ff', '#ffffff'] },
  rain: { amount: 0.6, trail: 0.1, wind: 0.2, level: 0.15, sky: 0, palette: ['#5f86a8', '#9cc3e0', '#e6f5ff'] },
  lightning: { amount: 0.4, trail: 0, wind: 0, level: 0.1, sky: 0.7, palette: ['#0a0c1e', '#4a4f9a', '#cfd6ff', '#ffffff'] },
  aurora: { amount: 0.7, trail: 0, wind: 0.1, level: 0.25, sky: 0.5, palette: ['#0affa0', '#3affc0', '#30a0ff', '#a040ff', '#ff4080'] },
  clouds: { amount: 0.55, trail: 0, wind: 0.3, level: 0, sky: 1, palette: ['#1c3f86', '#4f86c9', '#f4c9a0', '#ffffff'] },
  sea: { amount: 0.5, trail: 0, wind: 0.2, level: 0.55, sky: 1, palette: ['#041022', '#0c3a58', '#e0683c', '#ffd89a', '#fff6e0'] },
  embers: { amount: 0.5, trail: 0.35, wind: 0.1, level: 0, sky: 0, palette: ['#ff2a00', '#ff7a10', '#ffd060'] },
  leaves: { amount: 0.4, trail: 0, wind: 0.35, sky: 0, palette: ['#7a2e0e', '#c8501a', '#f0a020', '#d8c040', '#7f9a30'] },
  fog: { amount: 0.55, trail: 0, wind: 0.2, level: 0.5, sky: 0, palette: ['#39424e', '#8f9aa8', '#e8edf2'] },
  trails: { amount: 0.55, trail: 0.6, wind: 0, level: 0.35, sky: 0, palette: ['#8fb4ff', '#ffffff', '#ffd9a8'] },
};
const stops = (list) => list.map((color, i) => ({ color, at: i / (list.length - 1) }));
export function weatherDefaults(kind = 'fireworks') {
  return { kind, amount: 0.5, pace: 1, wind: 0, size: 1, level: 0, trail: 0, sky: 0, seed: 7, response: 0.8, ...WEATHER_START[kind], palette: stops(WEATHER_START[kind].palette) };
}
export function validateWeather(value) {
  const s = validateOptions(value, weatherDefaults(), limits, { kind: Object.keys(WEATHERS) });
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateWeather, edit);
  const what = form.group('Weather');
  const pick = form.select(what, 'kind', 'Weather', WEATHERS);
  // Each one starts with colours and amounts that suit it.
  pick.onchange = () => form.change({ kind: pick.value, ...WEATHER_START[pick.value], palette: stops(WEATHER_START[pick.value].palette) });
  for (const key of ['amount', 'pace', 'wind', 'size', 'level', 'trail', 'sky', 'response', 'seed']) form.range(what, key, NAMES[key], limits[key]);
  form.palette(form.group('Colours'));
  form.sync();
  return () => form.dispose();
}

const COMMON = 'uniform float time, amount, wind, big, level, sky, loud, seed;\n' + INKS + NOISE;
const SHADERS = {
  aurora: COMMON + `void main() {
  float wide = size.x / size.y;
  vec2 p = vec2((uv.x - 0.5) * wide, uv.y);
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float f = float(i), t = time * (0.10 + 0.03 * f);
    float x = p.x / big + f * 3.7 + seed + wind * time * 0.12;
    float fold = noise(vec2(x * 1.3, t)) + 0.5 * noise(vec2(x * 3.1 + 5.0, t * 1.7));
    float foot = level + 0.1 * f + (fold - 0.7) * 0.42;
    float up = (p.y - foot) / (big * (0.35 + 0.25 * noise(vec2(x * 2.0, t + 9.0))));
    float ray = 0.45 + 0.75 * noise(vec2(x * 26.0 + fold * 9.0, t * 4.0));
    float light = smoothstep(-0.045, 0.015, up) * exp(-max(up, 0.0) * 2.6) * ray;
    light *= smoothstep(0.15, 0.75, noise(vec2(x * 0.7 + 20.0, t * 0.8)) + amount * 0.45);
    c += ink(clamp(up * 0.85 + 0.06 * f, 0.0, 1.0)) * light * (0.32 + 0.55 * amount + 0.8 * loud);
  }
  vec3 back = mix(vec3(0.01, 0.015, 0.05), vec3(0.02, 0.06, 0.1), 1.0 - uv.y) * sky;
  vec2 g = floor(gl_FragCoord.xy / max(1.0, size.y / 420.0));
  back += sky * step(0.9985, hash(g)) * hash(g + 3.0);
  float a = clamp(max(sky, max(c.r, max(c.g, c.b))), 0.0, 1.0);
  color = vec4(min(c + back, vec3(1.0)), a);
}`,
  clouds: COMMON + `void main() {
  vec2 p = vec2((uv.x - 0.5) * size.x / size.y, uv.y) * 2.6 / big + vec2(seed + wind * time * 0.25, time * 0.02);
  vec2 q = vec2(cloud(p + time * 0.03), cloud(p + 4.7 - time * 0.02));
  float d = cloud(p + q * 1.5);
  float lit = cloud(p + q * 1.5 + vec2(0.12, 0.2));
  float cover = smoothstep(0.74 - amount * 0.72, 1.0 - amount * 0.62, d + 0.12 * loud);
  float light = clamp(0.55 + (d - lit) * 3.2 + 0.25 * uv.y + 0.4 * loud, 0.0, 1.0);
  vec3 c = mix(ink(0.45), ink(1.0), light);
  vec3 back = mix(ink(0.33), ink(0.0), uv.y);
  float a = max(cover, sky);
  color = vec4(mix(back * sky, c, cover), 1.0) * vec4(vec3(1.0), 0.0) + vec4(0.0, 0.0, 0.0, a);
}`,
  fog: COMMON + `void main() {
  vec2 p = vec2((uv.x - 0.5) * size.x / size.y, uv.y * 1.8) * 1.7 / big + seed;
  float n = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = float(i) + 1.0;
    n += cloud(p * (0.6 + 0.5 * f) + vec2(wind * time * 0.22 * f + f * 9.0, time * 0.04 * f)) / 3.0;
  }
  float low = smoothstep(level * 1.6 + 0.15, level * 0.4 - 0.2, uv.y) ;
  float a = clamp(smoothstep(0.62 - amount * 0.5, 0.95 - amount * 0.35, n + 0.1 * loud) * mix(low, 1.0, level * level), 0.0, 1.0);
  vec3 c = ink(clamp(n * 1.3 - 0.15 + 0.25 * loud, 0.0, 1.0));
  a = max(a, sky * 0.35);
  color = vec4(c * a, a);
}`,
  sea: COMMON + `float wave(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    p += vec2(time * (0.35 + 0.1 * float(i)), time * 0.6);
    s += a * (1.0 - abs(2.0 * noise(p) - 1.0));
    p = mat2(1.7, 1.1, -1.1, 1.7) * p;
    a *= 0.48;
  }
  return s;
}
void main() {
  float wide = size.x / size.y;
  float x = (uv.x - 0.5) * wide, sun = 0.0;
  vec3 low = ink(0.62), high = ink(0.25);
  float y = uv.y - level;
  if (y >= 0.0) {
    float d = length(vec2(x, y - 0.13));
    vec3 c = mix(low, high, clamp(y * 1.9, 0.0, 1.0));
    c = mix(c, c * 0.75 + ink(0.78) * 0.35, smoothstep(0.5, 0.85, cloud(vec2(x * 1.6 + wind * time * 0.05 + seed, y * 7.0))) * 0.7);
    c += ink(1.0) * (smoothstep(0.066, 0.06, d) + 0.35 * exp(-d * 7.0) * (1.0 + loud));
    float a = max(sky, smoothstep(0.066, 0.06, d));
    color = vec4(min(c, vec3(1.0)) * a, a);
    return;
  }
  float far = 0.16 / max(0.004, -y);
  vec2 p = vec2(x * far * 3.2 + wind * time * 0.4, far * 3.0) / big + seed;
  float e = 0.05 + 0.02 * far;
  float h = wave(p), hx = wave(p + vec2(e, 0.0)), hy = wave(p + vec2(0.0, e));
  vec2 slope = vec2(h - hx, h - hy) / e * (0.12 + 0.5 * amount + 0.35 * loud);
  float up = clamp(0.35 + slope.y * 0.5, 0.0, 1.0);
  vec3 c = mix(ink(0.0), ink(0.25), up);
  c = mix(c, low, 0.55 * exp(y * 9.0));
  float path = exp(-pow((x + slope.x * 0.35) / (0.05 + 0.22 * -y), 2.0) * 1.4);
  c += ink(0.9) * path * pow(clamp(up + 0.12, 0.0, 1.0), 3.0) * 1.8;
  c += ink(1.0) * smoothstep(0.86, 0.98, h) * 0.35 * amount * exp(y * 1.2);
  color = vec4(min(c, vec3(1.0)), 1.0);
}`,
  flash: COMMON + `void main() {
  vec2 p = vec2((uv.x - 0.5) * size.x / size.y, uv.y) * 2.2 / big + vec2(seed + wind * time * 0.2, time * 0.03);
  float d = cloud(p + cloud(p + time * 0.04) * 1.4);
  float up = smoothstep(level, 1.0, uv.y);
  vec3 c = mix(ink(0.0), ink(0.36), d * up) * (0.6 + 0.4 * up) + ink(0.7) * loud * smoothstep(0.25, 0.85, d) * up * 0.8;
  color = vec4(c * sky, sky);
}`,
};
export const WEATHER_SHADERS = SHADERS;

export function chance(seed) {
  let a = (seed * 7919) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const part = (v) => v - Math.floor(v);
/** The jagged way of a bolt from the top to the ground, with its branches: [[points, width], …]. */
export function boltAt(seed, ground = 0) {
  const r = chance(seed),
    out = [];
  const run = (x, y, toX, toY, wide, deep) => {
    let pts = [[x, y], [toX, toY]];
    for (let k = 0, off = Math.hypot(toX - x, toY - y) * 0.2; k < 6; k++, off *= 0.52)
      pts = pts.flatMap((p, i) => (i ? [[(p[0] + pts[i - 1][0]) / 2 + (r() - 0.5) * off * 2, (p[1] + pts[i - 1][1]) / 2 + (r() - 0.5) * off * 0.6], p] : [p]));
    out.push([pts, wide]);
    if (deep) for (let i = 0; i < 2 + r() * 3; i++) {
      const at = pts[Math.floor((0.15 + r() * 0.7) * pts.length)],
        long = (0.12 + r() * 0.3) * (at[1] - ground);
      run(...at, at[0] + (r() - 0.5) * long * 2, at[1] - long, wide * 0.45, deep - 1);
    }
  };
  const x = (r() - 0.5) * 1.3;
  run(x, 1.02, x + (r() - 0.5) * 0.7, ground, 1, 2);
  return out;
}

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d'),
    dots = createDots({ steady: !!options.offline });
  let s = initial,
    last = null,
    clock = 0,
    heardHit = 0,
    bump = 0,
    loud = 0,
    sparks = [],
    rockets = [],
    nextAt = 0,
    bolt = null,
    random = chance(s.seed),
    seeds = null,
    seedsOf = '',
    inks = null,
    inksKey = '';
  // The same drops, flakes and stars all the time, each with its own numbers.
  function many(n) {
    const key = s.seed + ' ' + n;
    if (key !== seedsOf) {
      const r = chance(s.seed);
      seedsOf = key;
      seeds = Float32Array.from({ length: n * 5 }, r);
    }
    return seeds;
  }
  const colour = (k, hue) => pack(...turnHue(colorAt(s.palette, k), hue));
  const css = (k, hue, a = 1) => 'rgba(' + turnHue(colorAt(s.palette, k), hue).map(Math.round).join() + ',' + a + ')';

  function burst(x, y, size, hue) {
    const kinds = ['ball', 'ball', 'ring', 'willow', 'double', 'palm', 'crackle'],
      kind = kinds[Math.floor(random() * kinds.length)],
      n = Math.round({ ball: 130, ring: 60, willow: 110, double: 150, palm: 26, crackle: 120 }[kind] * (0.6 + 0.6 * s.amount)),
      k = random(),
      other = random(),
      tilt = random() * 3;
    for (let i = 0; i < n; i++) {
      const a = random() * 2 * Math.PI,
        u = random() * 2 - 1,
        flat = Math.sqrt(1 - u * u);
      let v = size * (0.42 + 0.06 * random());
      let [vx, vy] = [Math.cos(a) * flat, u];
      if (kind === 'ring') [vx, vy] = [Math.cos((i / n) * 2 * Math.PI) * Math.cos(tilt), Math.sin((i / n) * 2 * Math.PI) * 0.9 + Math.cos((i / n) * 2 * Math.PI) * Math.sin(tilt) * 0.4];
      if (kind === 'double' && i % 3 === 0) v *= 0.5;
      if (kind === 'palm') v *= 1.25;
      const life = { willow: 2.6, palm: 1.9, crackle: 1.7 }[kind] || 1.5;
      sparks.push({ x, y, px: x, py: y, vx: vx * v, vy: vy * v, age: 0, life: life * (0.75 + 0.4 * random()), n: colour(kind === 'double' && i % 3 === 0 ? other : kind === 'willow' ? 0.35 : k, hue), heavy: kind === 'willow' ? 0.5 : 1, crackle: kind === 'crackle', wide: kind === 'palm' ? 1.8 : 1 });
    }
    if (sparks.length > 2600) sparks.splice(0, sparks.length - 2600);
  }
  const kinds = {
    fireworks(w, h, v, dt, hue, hit, glow) {
      fade(g, w, h, v.trail, dt);
      nextAt -= dt * v.pace;
      const launch = () => rockets.push({ x: 0.5 + (random() - 0.5) * 0.8, y: v.level, top: 0.55 + random() * 0.33, age: 0, up: 0.75 + random() * 0.3 });
      if (nextAt <= 0 && v.amount > 0) launch(), (nextAt = (0.25 + random() * 1.5) / (0.25 + 2.2 * v.amount));
      // On a hit one bursts at once, so that it lies on the beat.
      if (hit && v.response > 0) burst(w * (0.15 + 0.7 * random()), h * (0.12 + 0.4 * random()), h * v.size * (0.6 + 0.35 * v.response), hue);
      g.globalCompositeOperation = 'lighter';
      g.lineCap = 'round';
      dots.begin('light');
      rockets = rockets.filter((r) => {
        r.age += dt * v.pace;
        const k = Math.min(1, r.age / r.up),
          y = r.y + (r.top - r.y) * (1 - (1 - k) ** 2);
        g.globalAlpha = 0.8;
        dots.put(g, colour(0.5, hue), r.x * w + Math.sin(r.age * 23) * h * 0.002, h * (1 - y), h * 0.008 * v.size);
        if (k < 1) return true;
        burst(r.x * w, h * (1 - r.top), h * v.size * (0.55 + 0.35 * random()), hue);
        return false;
      });
      const step = dt * v.pace,
        slow = Math.exp(-step * 1.7);
      sparks = sparks.filter((p) => {
        p.age += step;
        if (p.age >= p.life) return false;
        p.vx = p.vx * slow + v.wind * h * 0.1 * step;
        p.vy = p.vy * slow + h * 0.16 * p.heavy * step;
        [p.px, p.py] = [p.x, p.y];
        p.x += p.vx * step;
        p.y += p.vy * step;
        const k = 1 - p.age / p.life;
        g.globalAlpha = glow * Math.min(1, k * 1.6) * (p.crackle && k < 0.5 ? (random() > 0.6 ? 1 : 0.1) : 1);
        const r = h * 0.0065 * v.size ** 0.5 * p.wide * (0.5 + 0.6 * k),
          far = Math.min(6, Math.ceil(Math.hypot(p.x - p.px, p.y - p.py) / r));
        for (let i = 0; i < far; i++) dots.put(g, p.n, p.px + ((p.x - p.px) * (i + 1)) / far, p.py + ((p.y - p.py) * (i + 1)) / far, r);
        return true;
      });
    },
    snow(w, h, v, dt, hue, hit, glow) {
      fade(g, w, h, v.trail, dt);
      const n = Math.round(1500 * v.amount ** 1.4),
        r = many(1500);
      dots.begin('light');
      g.globalAlpha = glow;
      for (let i = 0; i < n; i++) {
        const near = 0.25 + 0.75 * r[i * 5 + 2] ** 2,
          fall = clock * v.pace * (0.05 + 0.13 * near) * (1 + 0.5 * loud),
          y = part(r[i * 5 + 1] - fall),
          x = part(r[i * 5] + clock * v.pace * v.wind * 0.2 * near + (0.012 + 0.012 * near) * Math.sin(clock * (0.5 + r[i * 5 + 3]) * 1.7 + r[i * 5 + 4] * 9)) * 1.04 - 0.02;
        dots.put(g, colour(near, hue), x * w, h * (1.03 - y * 1.06), h * 0.011 * near * v.size * (1 + 0.5 * bump * v.response));
      }
    },
    rain(w, h, v, dt, hue, hit, glow) {
      fade(g, w, h, v.trail, dt);
      const n = Math.round(1100 * v.amount ** 1.3 * (1 + 0.4 * loud)),
        r = many(1600),
        lean = v.wind * 0.35;
      g.lineCap = 'round';
      for (const layer of [0, 1, 2]) {
        const near = 0.4 + layer * 0.3,
          long = 0.05 * near * v.size;
        g.strokeStyle = css(0.2 + layer * 0.4, hue);
        g.globalAlpha = glow * (0.25 + 0.25 * layer);
        g.lineWidth = Math.max(0.6, h * 0.0016 * near * v.size);
        g.beginPath();
        for (let i = layer; i < n; i += 3) {
          const run = r[i * 5 + 1] + clock * v.pace * (0.9 + 0.5 * near) * (0.9 + 0.2 * r[i * 5 + 3]),
            ground = v.level * (0.2 + 0.8 * r[i * 5 + 2]), // further away lands higher up
            y = 1.08 - part(run) * (1.08 - ground + 0.12),
            x = (part(r[i * 5] + Math.floor(run) * 0.377) * 1.4 - 0.2) + (1 - y) * lean;
          if (y > ground) {
            g.moveTo(x * w, h * (1 - y));
            g.lineTo((x - (lean * long * h) / w) * w, h * (1 - Math.min(1.1, y + long)));
          } else if (v.level > 0) {
            // It splashes: a ring that widens on the ground.
            const k = (ground - y) / 0.12,
              wide = h * 0.02 * k * (0.5 + near);
            g.moveTo((x + (y - ground) * lean) * w + wide, h * (1 - ground));
            g.ellipse((x + (y - ground) * lean) * w, h * (1 - ground), wide, wide * 0.3, 0, 0, 2 * Math.PI);
          }
        }
        g.stroke();
      }
    },
    lightning(w, h, v, dt, hue, hit, glow) {
      nextAt -= dt * v.pace;
      if ((nextAt <= 0 && v.amount > 0) || (hit && v.response > 0)) {
        bolt = { way: boltAt(1 + Math.floor(random() * 1e6), v.level), age: 0 };
        nextAt = (0.6 + random() * 3) / (0.15 + 1.6 * v.amount);
      }
      let light = 0;
      if (bolt) {
        bolt.age += dt;
        const a = bolt.age;
        light = Math.max(Math.exp(-a * 9), a > 0.13 ? 0.75 * Math.exp(-(a - 0.13) * 6) : 0);
        if (a > 1.2) bolt = null;
      }
      g.clearRect(0, 0, w, h);
      if (v.sky > 0) field('flash', w, h, v, hue, light, glow);
      if (!bolt || light < 0.02) return;
      g.lineJoin = g.lineCap = 'round';
      g.globalCompositeOperation = 'lighter';
      for (const [wide, alpha, k] of [[0.03, 0.12, 0.66], [0.011, 0.3, 0.75], [0.0038, 1, 1]])
        for (const [pts, thick] of bolt.way) {
          g.strokeStyle = css(k, hue);
          g.globalAlpha = Math.min(1, light * alpha * glow * 1.3);
          g.lineWidth = Math.max(0.5, h * wide * thick * v.size);
          g.beginPath();
          pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](w / 2 + (x * w) / 1.7, h * (1 - y)));
          g.stroke();
        }
    },
    embers(w, h, v, dt, hue, hit, glow) {
      fade(g, w, h, v.trail, dt);
      g.globalCompositeOperation = 'lighter';
      const n = Math.round(700 * v.amount ** 1.2 * (1 + 0.3 * loud)),
        r = many(1000);
      dots.begin('light');
      for (let i = 0; i < n; i++) {
        const speed = 0.08 + 0.16 * r[i * 5 + 2],
          run = r[i * 5 + 1] + clock * v.pace * speed * (1 + 0.2 * loud),
          k = part(run),
          sway = Math.sin(k * 7 + r[i * 5 + 4] * 40 + clock * 0.7) * 0.05 * k + Math.sin(k * 19 + r[i * 5 + 3] * 30) * 0.012,
          x = part(r[i * 5] + Math.floor(run) * 0.618) + sway + v.wind * k * 0.5,
          y = v.level + k * (1.05 - v.level),
          flicker = 0.6 + 0.4 * Math.sin(clock * (8 + 9 * r[i * 5 + 3]) + i);
        g.globalAlpha = clamp((1 - k) * 1.5 * flicker * glow * (1 + bump * v.response * 0.6), 0, 1);
        dots.put(g, colour(1 - k * 0.9, hue), x * w, h * (1 - y), h * 0.009 * v.size * (0.4 + r[i * 5 + 3]) * (1 - 0.5 * k));
      }
    },
    leaves(w, h, v, dt, hue, hit, glow) {
      fade(g, w, h, v.trail, dt);
      const n = Math.round(220 * v.amount ** 1.2),
        r = many(220);
      for (let i = 0; i < n; i++) {
        const near = 0.4 + 0.6 * r[i * 5 + 2],
          run = r[i * 5 + 1] + clock * v.pace * (0.06 + 0.08 * near),
          k = part(run),
          swing = Math.sin(k * 14 + r[i * 5 + 4] * 9),
          x = part(r[i * 5] + Math.floor(run) * 0.618 + v.wind * k * 0.8 + swing * 0.035 + v.wind * loud * 0.02) * 1.2 - 0.1,
          size = h * 0.032 * near * v.size;
        g.setTransform(1, 0, 0, 1, x * w, h * (k * 1.16 - 0.08));
        g.rotate(swing * 0.9 + r[i * 5 + 3] * 6 + k * 3);
        // It turns over as it falls.
        g.scale(1, Math.cos(k * 17 + r[i * 5 + 3] * 6) * 0.9 + 0.12);
        g.globalAlpha = glow;
        g.fillStyle = css(r[i * 5 + 4], hue);
        g.beginPath();
        g.moveTo(-size, 0);
        g.quadraticCurveTo(-size * 0.1, -size * 0.75, size, 0);
        g.quadraticCurveTo(-size * 0.1, size * 0.75, -size, 0);
        g.fill();
        g.strokeStyle = 'rgba(0,0,0,.25)';
        g.lineWidth = size * 0.06;
        g.beginPath();
        g.moveTo(-size * 1.35, 0);
        g.lineTo(size * 0.8, 0);
        g.stroke();
      }
    },
    trails(w, h, v, dt, hue, hit, glow) {
      g.clearRect(0, 0, w, h);
      const n = Math.round(900 * v.amount ** 1.2),
        r = many(900),
        far = Math.hypot(w, h),
        turn = clock * v.pace * 0.06,
        long = Math.min(2 * Math.PI, 0.004 + v.trail ** 2 * 3);
      g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const d = Math.sqrt(r[i * 5]) * far * 0.95,
          a = r[i * 5 + 1] * 2 * Math.PI - turn,
          bright = r[i * 5 + 2] ** 3;
        g.globalAlpha = glow * clamp(0.18 + 0.8 * bright + 0.3 * bump * v.response, 0, 1);
        g.strokeStyle = css(r[i * 5 + 3], hue);
        g.lineWidth = Math.max(0.6, h * (0.0012 + 0.0035 * bright) * v.size);
        g.beginPath();
        g.arc(w / 2 + v.wind * w * 0.4, h * (1 - v.level), d, a, a + long * (0.7 + 0.3 * r[i * 5 + 4]));
        g.stroke();
      }
    },
  };
  function field(kind, w, h, v, hue, light, glow) {
    const key = JSON.stringify([s.palette, hue]);
    if (key !== inksKey) (inks = inksOf(colorAt, s.palette, hue, turnHue)), (inksKey = key);
    // Soft pictures need no more than this many points.
    const k = Math.min(1, Math.sqrt(520_000 / (w * h))),
      [a, b] = [Math.round(w * k), Math.round(h * k)];
    g.globalAlpha = glow;
    paintField(g, SHADERS[kind], { time: clock * v.pace + 3, amount: v.amount, wind: v.wind, big: v.size, level: v.level, sky: v.sky, loud: light, seed: (s.seed % 977) * 0.731, inks }, a, b, { width: w, height: h });
  }
  return {
    setSettings(next) {
      if (next.kind !== s.kind || next.seed !== s.seed) this.clearHistory(), (random = chance(next.seed));
      s = next;
    },
    clearHistory() {
      last = null;
      clock = nextAt = bump = loud = 0;
      sparks = [];
      rockets = [];
      bolt = null;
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
      const now = heard.hit || 0,
        hit = now > 0.6 && heardHit <= 0.6;
      heardHit = now;
      bump = Math.max(now, bump * Math.exp(-dt * 6));
      loud += ((heard.level || 0) * v.response - loud) * (1 - Math.exp(-dt * 5));
      v.size *= 0.5 + controls.scale;
      const glow = Math.min(1, 0.61 + 0.6 * controls.intensity);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      if (kinds[s.kind]) kinds[s.kind](w, h, v, dt, controls.hue, hit, glow);
      else {
        g.clearRect(0, 0, w, h);
        field(s.kind, w, h, v, controls.hue, Math.min(1, loud + 0.4 * bump * v.response), glow);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
    },
    dispose() {
      dots.dispose();
    },
  };
}

export const weatherLab = {
  id: 'weather',
  title: 'Weather and sky',
  defaults: () => weatherDefaults(),
  validate: validateWeather,
  motionTargets: targets(Object.fromEntries(['amount', 'pace', 'wind', 'size', 'level', 'trail', 'sky', 'response'].map((k) => [k, NAMES[k]])), limits, weatherDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
