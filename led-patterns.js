// Light patterns that do not come from the picture: chases, waves, sparkles and
// level meters on strips and across groups of lights, stacked in layers over the
// colours sampled from the program. Pure logic; the panel is lights-extras-ui.js.
export const EFFECTS_KEY = 'eidolarium.light-patterns.v1';
export const PATTERNS = [
  ['chase', 'Chase'],
  ['comet', 'Comet (chase with a tail)'],
  ['bounce', 'Bounce'],
  ['wave', 'Wave'],
  ['rainbow', 'Rainbow'],
  ['breathe', 'Breathe'],
  ['strobe', 'Strobe'],
  ['sparkle', 'Sparkle'],
  ['fire', 'Fire'],
  ['meter', 'Level meter'],
  ['solid', 'One colour'],
];
export const BLENDS = [
  ['cover', 'Cover the picture'],
  ['add', 'Add light'],
  ['max', 'Brightest wins'],
  ['multiply', 'Darken by'],
];
export const SPREADS = [
  ['strip', 'Along each strip'],
  ['x', 'Across the lights, left to right'],
  ['y', 'Across the lights, top to bottom'],
  ['order', 'Across the lights, in list order'],
  ['middle', 'From the middle out'],
];
export const MAX_LAYERS = 8;
const has = (list, v) => list.some(([id]) => id === v);
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);

export const defaultLayer = () => ({ name: '', pattern: 'chase', target: '', spread: 'strip', blend: 'cover', color: '#ff9a3c', color2: '#000000', beats: 4, width: 0.2, level: 1, reverse: false, on: false });
export function sanitizeLayers(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_LAYERS).flatMap((l) => {
    if (!l || typeof l !== 'object') return [];
    const d = defaultLayer();
    return [
      {
        name: typeof l.name === 'string' ? l.name.slice(0, 40) : '',
        pattern: has(PATTERNS, l.pattern) ? l.pattern : d.pattern,
        // '' is every light, 'strips' every strip, 'lights' everything else, or a group name.
        target: typeof l.target === 'string' ? l.target.slice(0, 40) : '',
        spread: has(SPREADS, l.spread) ? l.spread : d.spread,
        blend: has(BLENDS, l.blend) ? l.blend : d.blend,
        color: hex(l.color, d.color),
        color2: hex(l.color2, d.color2),
        beats: num(l.beats, 0.25, 64, d.beats),
        width: num(l.width, 0.01, 1, d.width),
        level: num(l.level, 0, 1, 1),
        reverse: l.reverse === true,
        on: l.on === true,
      },
    ];
  });
}

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const frac = (x) => x - Math.floor(x);
// A fixed pseudo-random number for a whole number.
const hash = (n) => frac(Math.sin(n * 127.1 + 311.7) * 43758.5453);
function hue(h) {
  const f = (n) => {
    const k = (n + h * 6) % 6;
    return 255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return [f(5), f(3), f(1)];
}

/** How much of the first colour a pixel shows, 0 to 1, or a colour of its own. */
export function patternAt(layer, pos, index, t, level = 0) {
  const phase = frac(t);
  const w = layer.width;
  switch (layer.pattern) {
    case 'chase':
      return frac(phase - pos) < w ? 1 : 0;
    case 'comet':
      return Math.max(0, 1 - frac(phase - pos) / Math.max(w, 0.02)) ** 1.6;
    case 'bounce': {
      const at = 1 - Math.abs(phase * 2 - 1);
      return Math.max(0, 1 - Math.abs(at * (1 - w) + w / 2 - pos) / (w / 2)) > 0 ? 1 : 0;
    }
    case 'wave':
      return 0.5 + 0.5 * Math.cos(2 * Math.PI * (phase - pos / Math.max(0.05, w * 2)));
    case 'rainbow':
      return hue(frac(phase - pos * w * 2 + 1));
    case 'breathe':
      return 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
    case 'strobe':
      return phase < Math.min(0.5, w) ? 1 : 0;
    case 'sparkle': {
      // Every pixel has its own moment in each cycle, a new one every time.
      const cycle = Math.floor(t + hash(index)),
        age = frac(t + hash(index));
      return hash(index * 7.3 + cycle * 13.7) < w ? Math.max(0, 1 - age * 2) : 0;
    }
    case 'fire': {
      const a = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t * 3 + hash(index) * 5)),
        b = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t * 5.3 + hash(index + 99) * 7));
      return Math.max(0, Math.min(1, (0.35 + 0.65 * a * b) * (1.25 - pos)));
    }
    case 'meter':
      return pos <= level ? 1 : 0;
    default:
      return 1;
  }
}

const isStrip = (f) => f.type === 'strip';
export const inTarget = (f, target) => !target || (target === 'strips' ? isStrip(f) : target === 'lights' ? !isStrip(f) : f.group === target);

// Where each pixel of the chosen fixtures sits from 0 to 1 along the pattern.
function places(fixtures, layer) {
  const chosen = fixtures.map((f, i) => ({ f, i })).filter(({ f }) => inTarget(f, layer.target));
  const count = (f) => (isStrip(f) ? f.count : 1);
  const out = new Map();
  if (layer.spread === 'strip') {
    // Single lights have no length, so they take turns as one strip.
    const singles = chosen.filter(({ f }) => !isStrip(f));
    for (const { f, i } of chosen) {
      if (isStrip(f)) out.set(i, Array.from({ length: f.count }, (_, k) => k / f.count));
      else out.set(i, [singles.findIndex((s) => s.i === i) / singles.length]);
    }
    return out;
  }
  if (layer.spread === 'order') {
    const total = chosen.reduce((n, { f }) => n + count(f), 0);
    let at = 0;
    for (const { f, i } of chosen) out.set(i, Array.from({ length: count(f) }, () => at++ / total));
    return out;
  }
  const axis = (f, k) => {
    const s = isStrip(f) && f.count > 1 ? k / (f.count - 1) : 0;
    const x = f.x + (isStrip(f) ? (f.x2 - f.x) * s : 0),
      y = f.y + (isStrip(f) ? (f.y2 - f.y) * s : 0);
    return layer.spread === 'y' ? y : layer.spread === 'middle' ? Math.min(1, Math.hypot(x - 0.5, y - 0.5) / 0.71) : x;
  };
  for (const { f, i } of chosen) out.set(i, Array.from({ length: count(f) }, (_, k) => axis(f, k)));
  return out;
}

// Whole-light flashes stay within the flash limiter's rate, by whole beats.
export function safeBeats(layer, bpm, maxFlashes) {
  if (!maxFlashes || !['strobe', 'breathe'].includes(layer.pattern)) return layer.beats;
  let beats = layer.beats;
  while (bpm / 60 / beats > maxFlashes) beats *= 2;
  return beats;
}

/** Lays the running layers over the sampled colours: [fixture][pixel][r, g, b]. */
export function applyPatterns(fixtures, colours, layers, { beats = 0, bpm = 120, level = 0, maxFlashes = 0 } = {}) {
  const live = layers.filter((l) => l.on && l.level > 0);
  if (!live.length) return colours;
  const out = colours.map((list) => list.map((c) => [...c]));
  for (const layer of live) {
    const a = rgb(layer.color),
      b = rgb(layer.color2);
    const t = beats / safeBeats(layer, bpm, maxFlashes);
    for (const [i, positions] of places(fixtures, layer)) {
      positions.forEach((p, k) => {
        const under = out[i]?.[k];
        if (!under) return;
        const v = patternAt(layer, layer.reverse ? 1 - p : p, i * 1031 + k, t, level);
        const c = Array.isArray(v) ? v : mix(b, a, v);
        const over =
          layer.blend === 'add' ? under.map((u, n) => Math.min(255, u + c[n])) : layer.blend === 'max' ? under.map((u, n) => Math.max(u, c[n])) : layer.blend === 'multiply' ? under.map((u, n) => (u * c[n]) / 255) : c;
        out[i][k] = mix(under, over, layer.level);
      });
    }
  }
  return out;
}
