// Playing the visuals by hand: what an instrument is, and the voices it sounds.
// A voice starts where a finger, key or note comes down, follows the hand, and
// goes on for its release. Every look is a function that draws short strokes, so
// this file needs no screen and can be tested in Node. play-render.js puts the
// strokes on the program; play-loops.js repeats what was played.
import { cleanLoops } from './play-loops.js';

export const LOOKS = [
  ['ribbon', 'Ribbon: a band of light that follows your hand'],
  ['bristles', 'Brush: many hairs, each with its own colour'],
  ['rings', 'Rings: circles that run outwards'],
  ['petals', 'Petals: a turning flower'],
  ['spiral', 'Spiral: arms that wind in'],
  ['beams', 'Beams: rays in every direction'],
  ['sparks', 'Sparks: a shower that flies off'],
  ['fountain', 'Fountain: drops that rise and fall'],
  ['bubbles', 'Bubbles: circles that float up'],
  ['comets', 'Comets: lights that circle your hand'],
  ['threads', 'Threads: a woven figure'],
  ['lightning', 'Lightning: jagged bolts'],
  ['shapes', 'Shapes: triangles to octagons, one inside the other'],
  ['lattice', 'Lattice: a field of crosses with a wave in it'],
  ['branches', 'Branches: a tree that grows while you hold'],
  ['string', 'Strings: pull one down and let it swing'],
  ['push', 'Picture: push it along'],
  ['rake', 'Picture: comb it'],
  ['swirl', 'Picture: stir it round'],
  ['bulge', 'Picture: blow it up'],
  ['pinch', 'Picture: draw it together'],
];
export const PICTURE_TOOLS = ['push', 'rake', 'swirl', 'bulge', 'pinch'];
export const PATHS = [
  ['still', 'Stay under your hand'],
  ['orbit', 'Circle round it'],
  ['eight', 'Figure of eight'],
  ['wander', 'Wander off'],
  ['bounce', 'Cross the picture and bounce'],
  ['centre', 'Circle the middle of the picture'],
];
export const COLOURS = [
  ['wheel', 'All colours'],
  ['ember', 'Ember'],
  ['ice', 'Ice'],
  ['acid', 'Acid'],
  ['mono', 'Mono'],
  ['sunset', 'Sunset'],
  ['ultraviolet', 'Ultraviolet'],
  ['teal', 'Teal'],
];
export const EDGES = [
  ['out', 'Is gone'],
  ['round', 'Comes in on the other side'],
  ['mirror', 'Is mirrored'],
];
export const RELEASES = [
  ['back', 'Go back'],
  ['swing', 'Swing back'],
  ['stay', 'Stay there'],
];

const unit = (key, label, value, help) => ({ key: 'play.' + key, label, type: 'range', min: 0, max: 1, step: 0.01, default: value, unit: '%', ...(help && { help }) });
const both = (key, label, help) => ({ key: 'play.' + key, label, type: 'range', min: -1, max: 1, step: 0.01, default: 0, unit: '', ...(help && { help }) });
const pick = (key, label, options, value) => ({ key: 'play.' + key, label, type: 'select', default: value, options });

// The controls of an instrument, as settings. An instrument is a set of these.
const VOICE_ITEMS = [
  pick('look', 'What you play', LOOKS, 'ribbon'),
  unit('size', 'Size', 0.5),
  unit('count', 'How many', 0.4),
  unit('spread', 'Reach', 0.4),
  unit('speed', 'Speed', 0.4),
  unit('wobble', 'Wobble', 0.25),
  pick('path', 'Where it goes', PATHS, 'still'),
  unit('roam', 'How far it goes', 0.35),
  { key: 'play.attack', label: 'Comes in over', type: 'range', min: 0, max: 5, step: 0.05, default: 0.05, unit: ' s' },
  { key: 'play.release', label: 'Rings on for', type: 'range', min: 0, max: 10, step: 0.05, default: 0.8, unit: ' s' },
  unit('weight', 'Weight', 0.15, 'A light one stays under your hand; a heavy one swings behind it.'),
  unit('throw', 'Throw', 0.25, 'How far it flies on when you let go while moving.'),
  unit('hue', 'Colour', 0.08),
  unit('hueSpread', 'Colour range', 0.3),
];
const STAGE_ITEMS = [
  unit('length', 'Length', 0.5, 'How long what you play stays: a blink at 0, for good at 100%.'),
  { key: 'play.copies', label: 'Copies round the middle', type: 'range', min: 1, max: 12, step: 1, default: 1, unit: '' },
  { key: 'play.mirror', label: 'Mirror every copy', type: 'bool', default: false },
  both('driftX', 'Scroll sideways'),
  both('driftY', 'Scroll up and down'),
  both('zoom', 'Pull in, push out'),
  both('twist', 'Twist'),
  unit('turn', 'Colours change as it ages', 0),
  pick('edge', 'What leaves the picture', EDGES, 'out'),
  pick('colours', 'Colours', COLOURS, 'wheel'),
  pick('ink', 'Made of', [['light', 'Light'], ['paint', 'Paint']], 'light'),
  pick('blend', 'Lies on the picture', [['source-over', 'Over it'], ['screen', 'Screen'], ['lighter', 'Add'], ['multiply', 'Multiply'], ['difference', 'Difference']], 'source-over'),
  unit('opacity', 'Opacity', 1),
  { key: 'play.settle', label: 'Picture springs back in', type: 'range', min: 0, max: 20, step: 0.1, default: 2, unit: ' s', help: 'For the picture tools. 0 leaves the picture as you pulled it.' },
  unit('jelly', 'Picture wobbles', 0.4),
  unit('music', 'Moved by the music', 0),
];
export const INSTRUMENT_KEYS = [...VOICE_ITEMS, ...STAGE_ITEMS].map((i) => i.key.slice(5));
const VOICE_KEYS = VOICE_ITEMS.map((i) => i.key.slice(5));
const VOICE_NUMBERS = VOICE_ITEMS.filter((i) => i.type === 'range').map((i) => i.key.slice(5));
const BY_KEY = new Map([...VOICE_ITEMS, ...STAGE_ITEMS].map((i) => [i.key.slice(5), i]));

// targets: [[id, label], …] a hand can move while it plays.
export const playItems = (targets) => [
  ...VOICE_ITEMS,
  ...STAGE_ITEMS,
  pick('across', 'Left and right also move', [['', 'Nothing'], ...targets], ''),
  pick('up', 'Up and down also move', [['', 'Nothing'], ...targets], ''),
  unit('reach', 'By how much', 0.5),
  pick('letGo', 'When you let go, they', RELEASES, 'back'),
  { key: 'play.back', label: 'They take', type: 'range', min: 0.1, max: 20, step: 0.1, default: 0.6, unit: ' s', help: 'How long the way back is, once you let go.' },
  { key: 'play.loopSpeed', label: 'Speed of the loops', type: 'range', min: 0.1, max: 4, step: 0.05, default: 1, unit: '×' },
  pick('midi', 'Play from MIDI notes', [['off', 'Off'], ['any', 'Every channel'], ...Array.from({ length: 16 }, (_, i) => [String(i + 1), 'Channel ' + (i + 1)])], 'off'),
];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : d);

/** An instrument's values, cleaned. keys: which ones it has. */
export function cleanValues(raw, keys = INSTRUMENT_KEYS) {
  return Object.fromEntries(
    keys.map((k) => {
      const i = BY_KEY.get(k),
        v = raw?.[k];
      if (i.type === 'range') return [k, num(v, i.min, i.max, i.default)];
      if (i.type === 'bool') return [k, typeof v === 'boolean' ? v : i.default];
      return [k, i.options.some(([o]) => o === v) ? v : i.default];
    }),
  );
}
export const cleanVoice = (raw) => cleanValues(raw, VOICE_KEYS);
/** The instrument in a set of settings. */
export const instrumentOf = (settings, keys = INSTRUMENT_KEYS) => cleanValues(Object.fromEntries(keys.map((k) => [k, settings['play.' + k]])), keys);
export const voiceOf = (settings) => instrumentOf(settings, VOICE_KEYS);

export const INSTRUMENTS = [
  ['Light ribbon', {}],
  ['Endless scroll', { look: 'bristles', size: 0.6, count: 0.8, wobble: 0.35, length: 1, driftX: -0.25, edge: 'round', ink: 'paint', hueSpread: 0.45, weight: 0.35 }],
  ['Flower wheel', { look: 'petals', copies: 6, spread: 0.3, size: 0.2, length: 0.45, hueSpread: 0.6, turn: 0.3, attack: 0.3, release: 2 }],
  ['Ring tunnel', { look: 'rings', length: 0.65, zoom: 0.45, twist: 0.12, size: 0.25, turn: 0.4, hue: 0.55 }],
  ['Storm', { look: 'lightning', copies: 2, mirror: true, hue: 0.6, hueSpread: 0.12, length: 0.35, spread: 0.7, size: 0.45, release: 0.3 }],
  ['Harp', { look: 'string', size: 0.18, count: 0.5, length: 0.2, release: 3.5, hueSpread: 0.5, colours: 'sunset' }],
  ['Sparkler', { look: 'sparks', count: 0.7, size: 0.3, length: 0.35, driftY: -0.08, colours: 'ember', throw: 0.7 }],
  ['Weaving loom', { look: 'threads', copies: 6, mirror: true, spread: 0.25, size: 0.08, twist: 0.25, length: 0.42, hueSpread: 0.8, weight: 0.5 }],
  ['Comet swarm', { look: 'comets', count: 0.7, path: 'centre', size: 0.3, length: 0.55, hue: 0.6, hueSpread: 0.5, release: 4 }],
  ['Coral garden', { look: 'branches', ink: 'paint', length: 0.9, size: 0.35, count: 0.7, colours: 'sunset', copies: 3, release: 0.2, hueSpread: 0.9 }],
  ['Liquid picture', { look: 'push', size: 0.6, settle: 4, jelly: 0.7 }],
  ['Whirlpools', { look: 'swirl', size: 0.7, path: 'wander', roam: 0.5, settle: 3, release: 1.5 }],
].map(([name, values]) => ({ name, values: cleanValues(values) }));

export const MAX_OWN = 48;
export const MAX_EMITTERS = 24;
export const MAX_VOICES = 40;
const place = (v) => num(v, 0, 1, 0.5);

export const cleanEmitters = (raw) =>
  (Array.isArray(raw) ? raw : []).slice(0, MAX_EMITTERS).flatMap((e) => (e && typeof e === 'object' ? [{ x: place(e.x), y: place(e.y), force: num(e.force, 0, 1, 0.5), voice: cleanVoice(e.voice) }] : []));

export function cleanInstruments(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : [])
    .filter((i) => i && typeof i.name === 'string' && i.name.trim() && i.values && typeof i.values === 'object')
    .map((i) => ({ name: i.name.trim().slice(0, 40), values: cleanValues(i.values) }))
    .filter((i) => !seen.has(i.name) && seen.add(i.name))
    .slice(0, MAX_OWN);
}

const fract = (x) => x - Math.floor(x);
const TAU = Math.PI * 2;
// The same number every time for the same pair.
const hash = (a, b) => fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
const noise = (x, seed) => {
  const i = Math.floor(x),
    f = x - i;
  return hash(i, seed) + (hash(i + 1, seed) - hash(i, seed)) * f * f * (3 - 2 * f);
};

// ── The looks ──
// c: x, y, lastX, lastY in picture heights from the middle, y up; ph runs with the
// speed; e is the envelope; s, n, r, wob are size, how many, reach and wobble from 0 to 1.
// line(x0, y0, x1, y1, half width, colour from 0 to 1 within the range, opacity)
function curve(line, count, at, w, hue, alpha) {
  let [x, y] = at(0);
  for (let i = 1; i <= count; i++) {
    const [u, v] = at(i / count);
    line(x, y, u, v, w, typeof hue === 'function' ? hue(i / count) : hue, alpha);
    x = u;
    y = v;
  }
}
const DRAW = {
  ribbon(c, line) {
    const off = c.wob * 0.05 * Math.sin(c.ph * 5),
      w = c.s * c.s * 0.09 + 0.003;
    line(c.lastX + c.lastNx * c.lastOff, c.lastY + c.lastNy * c.lastOff, c.x + c.nx * off, c.y + c.ny * off, w, fract(c.ph * 0.15), 1);
    c.keep.off = off;
  },
  bristles(c, line) {
    const n = 4 + Math.round(c.n * 36),
      wide = 0.01 + c.s * 0.22,
      w = Math.max(0.0012, (wide / n) * 0.75);
    for (let i = 0; i < n; i++) {
      // A dry brush leaves gaps.
      const dry = noise(c.ph * 2 + i * 7, c.seed) < c.wob * 0.7,
        o = ((i + 0.5) / n - 0.5) * wide;
      line(c.lastX + c.lastNx * o, c.lastY + c.lastNy * o, c.x + c.nx * o, c.y + c.ny * o, w * (0.5 + hash(i, c.seed)), hash(i, c.seed + 1), dry ? 0 : 1);
    }
  },
  rings(c, line) {
    const n = 1 + Math.round(c.n * 7),
      R = 0.06 + c.r * 0.75;
    for (let k = 0; k < n; k++) {
      const f = fract(c.ph * 0.3 + k / n);
      const at = (u) => {
        const a = u * TAU,
          r = f * R * (1 + c.wob * 0.35 * Math.sin(a * 5 + c.ph * 2 + c.seed));
        return [c.x + r * Math.cos(a), c.y + r * Math.sin(a)];
      };
      curve(line, 44, at, 0.0015 + c.s * 0.016, f, (1 - f) * Math.min(1, f * 8));
    }
  },
  petals(c, line) {
    const m = 2 + Math.round(c.n * 9),
      R = (0.04 + c.r * 0.45) * c.e;
    const at = (u) => {
      const a = u * TAU,
        r = R * (0.12 + 0.88 * Math.abs(Math.cos((m * a) / 2))) * (1 + c.wob * 0.3 * Math.sin(3 * a + c.ph * 1.7));
      return [c.x + r * Math.cos(a + c.ph * 0.4), c.y + r * Math.sin(a + c.ph * 0.4)];
    };
    curve(line, 40 + m * 10, at, 0.0015 + c.s * 0.014, (u) => fract(u * 2), 1);
  },
  spiral(c, line) {
    const arms = 1 + Math.round(c.n * 6),
      R = (0.05 + c.r * 0.6) * c.e;
    for (let k = 0; k < arms; k++) {
      const at = (u) => {
        const a = (k / arms) * TAU + u * (3 + c.wob * 9) + c.ph;
        return [c.x + u * R * Math.cos(a), c.y + u * R * Math.sin(a)];
      };
      curve(line, 32, at, 0.0015 + c.s * 0.016, (u) => u, 0.9);
    }
  },
  beams(c, line) {
    const n = 2 + Math.round(c.n * 26),
      R = 0.08 + c.r * 1.3;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + c.ph * 0.25 + c.wob * 0.8 * Math.sin(c.ph * 1.3 + i * 2.1),
        far = R * (0.5 + 0.5 * noise(c.ph + i * 9, c.seed)) * c.e;
      line(c.x + 0.015 * Math.cos(a), c.y + 0.015 * Math.sin(a), c.x + far * Math.cos(a), c.y + far * Math.sin(a), 0.001 + c.s * 0.014, i / n, 0.55);
    }
  },
  sparks(c, line) {
    const n = 10 + Math.round(c.n * 170),
      R = 0.06 + c.r * 0.8;
    for (let i = 0; i < n; i++) {
      const raw = c.ph * 0.35 * (0.6 + 0.8 * hash(i, c.seed)) - hash(i, c.seed + 2);
      if (raw < 0) continue; // not yet lit
      const life = Math.floor(raw),
        f = raw - life,
        a = hash(i, c.seed + 3 + life) * TAU + c.wob * 1.8 * Math.sin(f * 5 + i),
        r = R * (1 - (1 - f) ** 2),
        l = 0.004 + 0.03 * (1 - f),
        x = c.x - c.vx * f * 0.2 + r * Math.cos(a),
        y = c.y - c.vy * f * 0.2 + r * Math.sin(a) - 0.12 * f * f;
      line(x, y, x + l * Math.cos(a), y + l * Math.sin(a), (0.001 + c.s * 0.011) * (1 - f * 0.7), hash(i, c.seed + 5), 1 - f);
    }
  },
  fountain(c, line) {
    const n = 10 + Math.round(c.n * 150),
      at = (vx, vy, f) => [c.x + vx * f + c.wob * 0.05 * Math.sin(f * 9 + vx * 40), c.y + (vy * f - 1.5 * f * f) * (0.4 + c.r)];
    for (let i = 0; i < n; i++) {
      const raw = c.ph * 0.4 - hash(i, c.seed + 2);
      if (raw < 0) continue;
      const life = Math.floor(raw),
        f = raw - life,
        vx = (hash(i, c.seed + 3 + life) - 0.5) * (0.15 + c.r * 0.8),
        vy = 0.9 + 0.6 * hash(i, c.seed + 4 + life);
      line(...at(vx, vy, f), ...at(vx, vy, f + 0.025), (0.001 + c.s * 0.012) * (1 - f * 0.5), hash(i, c.seed + 5), Math.min(1, 3 * (1 - f)));
    }
  },
  bubbles(c, line) {
    const n = 3 + Math.round(c.n * 32);
    for (let i = 0; i < n; i++) {
      const raw = c.ph * 0.18 * (0.5 + hash(i, c.seed)) - hash(i, c.seed + 2) * 0.8;
      if (raw < 0) continue;
      const life = Math.floor(raw),
        f = raw - life,
        q = (0.006 + c.s * 0.07) * (0.3 + 0.7 * hash(i, c.seed + 6)) * (0.5 + 0.5 * f),
        x = c.x + (hash(i, c.seed + 3 + life) - 0.5) * (0.05 + c.r * 0.7) + c.wob * 0.07 * Math.sin(f * 12 + i),
        y = c.y + f * (0.2 + c.r);
      curve(line, 14, (u) => [x + q * Math.cos(u * TAU), y + q * Math.sin(u * TAU)], 0.0012 + c.s * 0.003, hash(i, c.seed + 5), Math.min(1, 4 * (1 - f)) * 0.9);
    }
  },
  comets(c, line) {
    const n = 1 + Math.round(c.n * 15),
      at = (i, ph) => {
        const h = hash(i, c.seed),
          a = (i / n) * TAU + ph * (0.7 + 0.8 * h) * (h > 0.75 ? -1 : 1),
          r = (0.03 + c.r * 0.5) * (0.35 + 0.65 * hash(i, c.seed + 1)) * (1 + c.wob * 0.6 * Math.sin(ph * 1.3 + i));
        return [r * Math.cos(a), r * Math.sin(a) * (0.6 + 0.4 * h)];
      };
    for (let i = 0; i < n; i++) {
      const [x0, y0] = at(i, c.ph - c.dph),
        [x1, y1] = at(i, c.ph);
      line(c.lastX + x0, c.lastY + y0, c.x + x1, c.y + y1, 0.002 + c.s * 0.022, i / n, 1);
    }
  },
  threads(c, line) {
    const p = 1 + Math.floor(c.n * 5),
      R = (0.05 + c.r * 0.6) * c.e;
    const at = (u) => [c.x + R * Math.cos(p * u * TAU + c.ph * 0.6), c.y + R * Math.sin((p + 1) * u * TAU + c.ph * 0.35 + c.wob * Math.sin(u * TAU * 3 + c.ph))];
    curve(line, 60 + p * 24, at, 0.001 + c.s * 0.012, (u) => Math.abs(2 * u - 1), 0.9);
  },
  lightning(c, line) {
    const n = 1 + Math.round(c.n * 7),
      R = 0.1 + c.r * 1.1,
      tick = Math.floor(c.ph * 2.2),
      left = 1 - fract(c.ph * 2.2);
    for (let i = 0; i < n; i++) {
      const a = hash(i + tick * 13, c.seed) * TAU,
        far = R * (0.4 + 0.6 * hash(i + tick * 7, c.seed + 1));
      const at = (u) => {
        const j = (hash(Math.round(u * 14) + i * 31, c.seed + tick) - 0.5) * far * (0.08 + 0.4 * c.wob) * Math.sin(Math.min(1, u * 4) * 1.57);
        return [c.x + u * far * Math.cos(a) - j * Math.sin(a), c.y + u * far * Math.sin(a) + j * Math.cos(a)];
      };
      curve(line, 14, at, 0.001 + c.s * 0.012, hash(i, tick), 0.45 + 0.55 * left);
    }
  },
  shapes(c, line) {
    const sides = 3 + Math.round(c.n * 5),
      R = 0.05 + c.r * 0.8;
    for (let k = 0; k < 5; k++) {
      const f = fract(c.ph * 0.2 + k / 5),
        turn = c.ph * 0.3 + f * c.wob * 4;
      curve(line, sides, (u) => [c.x + f * R * Math.cos(u * TAU + turn), c.y + f * R * Math.sin(u * TAU + turn)], 0.0015 + c.s * 0.018, f, (1 - f) * Math.min(1, f * 8));
    }
  },
  lattice(c, line) {
    const m = 2 + Math.round(c.n * 7),
      R = (0.05 + c.r * 0.6) * c.e;
    for (let i = -m; i <= m; i++)
      for (let j = -m; j <= m; j++) {
        const d = Math.hypot(i, j) / m;
        if (d > 1.05) continue;
        const wave = Math.sin(d * 7 - c.ph * 2.5),
          k = 1 + c.wob * 0.25 * wave,
          x = c.x + (i / m) * R * k,
          y = c.y + (j / m) * R * k,
          l = (R / m) * (0.12 + 0.3 * (0.5 + 0.5 * wave)),
          a = c.ph * 0.3 + d * c.wob * 3,
          w = 0.001 + c.s * 0.009;
        line(x - l * Math.cos(a), y - l * Math.sin(a), x + l * Math.cos(a), y + l * Math.sin(a), w, d, 1 - d * 0.6);
        line(x + l * Math.sin(a), y - l * Math.cos(a), x - l * Math.sin(a), y + l * Math.cos(a), w, d, 1 - d * 0.6);
      }
  },
  branches(c, line) {
    const deep = 4 + Math.round(c.n * 4),
      grown = Math.min(deep, c.ph * 1.6);
    const grow = (x, y, a, l, d, id) => {
      const part = clamp(grown - d, 0, 1);
      if (d >= deep || !part) return;
      const turn = a + c.wob * 0.12 * Math.sin(c.ph * 1.2 + d + id),
        u = x + l * part * Math.cos(turn),
        v = y + l * part * Math.sin(turn);
      line(x, y, u, v, (0.0015 + c.s * 0.022) * 0.72 ** d, d / deep, 1);
      const open = 0.3 + 0.35 * hash(id, c.seed);
      grow(u, v, turn + open, l * (0.68 + 0.18 * hash(id, c.seed + 1)), d + 1, id * 2);
      grow(u, v, turn - open * 0.9, l * (0.68 + 0.18 * hash(id, c.seed + 2)), d + 1, id * 2 + 1);
    };
    // It grows the way the hand moved, or up.
    grow(c.x, c.y, c.heading, 0.03 + c.r * 0.26, 0, 1);
  },
  string(c, line) {
    const n = 1 + Math.round(c.n * 7),
      half = c.box / 2;
    for (let k = 0; k < n; k++) {
      const home = c.homeY + (k - (n - 1) / 2) * (0.02 + c.r * 0.12),
        t = Math.max(0, c.since - k * 0.03),
        // Pulled while held; swinging, less and less, once let go.
        pull = c.since > 0 ? c.pull * Math.cos(t * (9 + 22 * c.speed) * (1 + k * 0.06)) * c.e ** 2 : c.y - c.homeY;
      const at = (u) => {
        const x = (u - 0.5) * c.box,
          d = x < c.x ? (x + half) / Math.max(0.02, c.x + half) : (half - x) / Math.max(0.02, half - c.x),
          shape = c.since > 0 ? Math.sin(clamp(d, 0, 1) * Math.PI * 0.5) : clamp(d, 0, 1);
        return [x, home + pull * shape + (0.004 + c.wob * 0.02) * c.e * Math.sin(u * TAU * (3 + k) + c.ph * 14) * Math.sin(u * Math.PI)];
      };
      curve(line, 64, at, 0.0012 + c.s * 0.014, n > 1 ? k / (n - 1) : 0.5, 1);
    }
  },
};

/** One finger's grip on an axis of the picture, that a control follows. Values from -0.5 to 0.5. */
export function createGrip() {
  let at = 0,
    speed = 0;
  return {
    get value() {
      return at;
    },
    // back: seconds until it is home again.
    step(dt, target, letGo, back = 0.6) {
      const loose = target === null;
      if (loose && letGo === 'stay') {
        speed = 0;
        return at;
      }
      // Home without overshoot in about `back`, or swinging past it a few times.
      const swing = letGo === 'swing',
        rate = (swing ? 3 : 5.8) / Math.max(0.1, back),
        pull = !loose ? 900 : swing ? rate * rate + (18 / Math.max(0.1, back)) ** 2 : rate * rate,
        damp = loose ? 2 * rate : 60;
      for (let left = Math.min(dt, 0.25); left > 0; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        speed += (((target ?? 0) - at) * pull - speed * damp) * h;
        at += speed * h;
      }
      if (loose && Math.abs(at) < 1e-4 && Math.abs(speed) < 1e-3) at = speed = 0;
      return at;
    },
    reset() {
      at = speed = 0;
    },
  };
}

// These leave a line behind them, so they are drawn at every small step of the way
// and stay smooth when the hand is quicker than the pictures.
const TRAILS = new Set(['ribbon', 'bristles', 'comets']);
// These pull the picture along the hand's way.
const DRAGS = new Set(['push', 'rake']);
const MAX_STEPS = 32; // in one frame
const MAX_PATH = 64; // places of the hand kept between two frames
function strokes(v, box, line) {
  const p = v.p,
    grow = (0.5 + v.force) * v.swell;
  const c = {
    x: v.at[0], y: v.at[1], lastX: v.last[0], lastY: v.last[1], vx: v.speed[0], vy: v.speed[1], nx: v.normal[0], ny: v.normal[1], lastNx: v.lastNormal[0], lastNy: v.lastNormal[1], heading: v.heading,
    lastOff: v.keep.off, keep: v.keep, homeY: v.homeY, pull: v.pull, since: v.since, speed: p.speed,
    ph: v.ph, dph: v.dph, seed: v.seed, box, e: v.e, s: Math.min(1.5, p.size * grow), n: p.count, r: p.spread * (0.6 + 0.4 * grow), wob: p.wobble,
  };
  DRAW[p.look](c, (x0, y0, x1, y1, w, hue, alpha) => line(x0, y0, x1, y1, w * (0.4 + 0.6 * v.e), p.hue + (hue - 0.5) * p.hueSpread, alpha * v.e));
}
// A place between two of the hand's, on a curve that begins the way it last went.
const between = (from, to, was, t) => {
  const now = to - from,
    began = clamp(was, -2 * Math.abs(now), 2 * Math.abs(now));
  return from + now * (3 * t * t - 2 * t ** 3) + began * (t ** 3 - 2 * t * t + t) + now * (t ** 3 - t * t);
};

/** The voices that sound now. Times are in seconds, places from 0 to 1 with y downwards. */
export function createVoices() {
  let voices = [],
    count = 0,
    sustain = false,
    notes = 0;
  const seen = { playX: 0.5, playY: 0.5, playSpeed: 0, playPress: 0, playNotes: 0, playLevel: 0, playBend: 0.5, playWheel: 0 };
  const bend = new Map(); // MIDI channel -> { x, y }
  const find = (key) => voices.find((v) => v.key === key && !v.released);
  const release = (v) => {
    v.released = true;
    v.waiting = false;
  };
  const api = {
    /** voice: values of its own; without them it follows the sliders. pinned: goes on by itself. */
    down(key, x, y, force = 0.5, { voice = null, pinned = false, channel = 0, quiet = false } = {}) {
      const was = find(key);
      if (was) release(was);
      if (voices.length >= MAX_VOICES) {
        const old = voices.find((v) => v.released) || voices.find((v) => !v.pinned);
        if (!old) return null;
        voices = voices.filter((v) => v !== old);
      }
      const v = {
        id: ++count, key, x: place(x), y: place(y), force: num(force, 0, 1, 0.5), voice, pinned, channel, quiet,
        seed: (count * 7.31) % 97, age: 0, e: 0, ph: 0, way: 0, turned: 0, at: null, speed: [0, 0], hand: [0, 0], normal: [0, 1], lastNormal: [0, 1], heading: Math.PI / 2, marks: [], dragged: [], path: [], came: { to: [place(x), place(y)], by: null }, keep: { off: 0 }, since: 0, pull: 0, homeY: 0, released: false, waiting: false,
      };
      voices.push(v);
      if (!quiet) notes++;
      return v.id;
    },
    move(key, x, y, force) {
      const v = find(key);
      if (!v) return false;
      v.x = place(x);
      v.y = place(y);
      // A hand is heard more often than a frame is drawn: every place on its way counts.
      if (v.path.length >= MAX_PATH) v.path = v.path.filter((_, i) => i % 2);
      v.path.push([v.x, v.y]);
      if (force !== undefined) v.force = num(force, 0, 1, v.force);
      return true;
    },
    press(channel, key, force) {
      for (const v of voices) if (v.channel === channel && (!key || v.key === key)) v.force = num(force, 0, 1, v.force);
    },
    up(key) {
      const v = find(key);
      if (!v) return;
      if (sustain && !v.quiet) v.waiting = true;
      else release(v);
    },
    /** With the pedal down, notes go on until it comes up. */
    sustain(on) {
      sustain = on;
      if (!on) voices.filter((v) => v.waiting).forEach(release);
    },
    get sustained() {
      return sustain;
    },
    bend(channel, x, y) {
      const b = bend.get(channel) || { x: 0, y: 0 };
      bend.set(channel, { x: x ?? b.x, y: y ?? b.y });
      if (x !== undefined) seen.playBend = 0.5 + x / 2;
    },
    wheel(v) {
      seen.playWheel = num(v, 0, 1, 0);
    },
    /** Lets go of everything, or only of the keys that begin with this. */
    allUp(prefix = '') {
      for (const v of voices) if (!v.released && !v.pinned && String(v.key).startsWith(prefix)) release(v);
    },
    clear() {
      voices = [];
      sustain = false;
    },
    drop(key) {
      const v = find(key);
      if (v) release(v);
    },
    /** How many times something was struck since the start: LFOs can begin again on each. */
    get notes() {
      return notes;
    },
    get busy() {
      return voices.length > 0;
    },
    get list() {
      return voices.map((v) => ({ key: v.key, x: v.x, y: v.y, now: v.at, pinned: v.pinned, released: v.released, level: v.e }));
    },
    /** What the hands are doing, 0 to 1, for LFOs and links. */
    get values() {
      return seen;
    },
    /** The place of the newest hand that is down, or null. */
    get hand() {
      const v = voices.findLast((o) => !o.released && !o.pinned && !o.quiet);
      return v ? { x: v.x, y: v.y } : null;
    },
    // live: the sliders with everything that moves them; base: the sliders as set.
    step(dt, box, live, base = live, audio = null) {
      const music = live.music * ((audio?.hit || 0) + 0.5 * (audio?.bass || 0));
      const goals = new Map(),
        trail = (v) => TRAILS.has(v.voice?.look ?? live.look),
        drag = (v) => DRAGS.has(v.voice?.look ?? live.look);
      let steps = dt * 60;
      for (const v of voices) {
        v.marks = [];
        v.dragged = v.at ? [[...v.at]] : [];
        // A flick that began and ended between two frames is still drawn.
        if (v.released && !v.path.length) continue;
        const points = [v.came.to, ...(v.path.length ? v.path : [[v.x, v.y]])],
          by = points.slice(1).map(([x, y], i) => [x - points[i][0], y - points[i][1]]);
        goals.set(v, { points, by, was: v.came.by ?? by[0] });
        v.came = { to: points.at(-1), by: by.at(-1) };
        v.path = [];
        if (trail(v) || drag(v)) steps = Math.max(steps, by.length, by.reduce((far, [x, y]) => far + Math.hypot(x * box, y), 0) / 0.02, (dt * (0.15 + 6 * (v.voice?.speed ?? live.speed) ** 2)) / 0.12);
      }
      steps = clamp(Math.ceil(steps - 0.01), 1, MAX_STEPS);
      for (let i = 1; i <= steps; i++) {
        for (const [v, { points, by, was }] of goals) {
          const at = (i / steps) * by.length,
            n = Math.min(by.length - 1, Math.floor(at)),
            before = n ? by[n - 1] : was;
          [v.x, v.y] = i === steps ? points.at(-1) : [0, 1].map((k) => place(between(points[n][k], points[n + 1][k], before[k], at - n)));
        }
        api.advance(dt / steps, box, live, base, music);
        for (const v of voices) {
          if (trail(v)) {
            // Hair by hair, so that no hair's joints lie over its neighbour. The last two
            // say how long before the end of this frame the stroke began and ended.
            let hair = 0;
            strokes(v, box, (...mark) => (v.marks[hair++] ??= []).push([...mark, (dt * (steps - i + 1)) / steps, (dt * (steps - i)) / steps]));
          }
          else if (drag(v)) v.dragged.push([...v.at]);
        }
      }
      voices = voices.filter((v) => !(v.released && v.e <= 0 && v.age >= 0.05));
      const mine = voices.filter((v) => !v.released && !v.quiet && !v.pinned),
        lead = mine.at(-1);
      if (lead) {
        seen.playX = clamp(lead.at[0] / box + 0.5, 0, 1);
        seen.playY = clamp(lead.at[1] + 0.5, 0, 1);
      }
      const ease = (k, to) => (seen[k] += (to - seen[k]) * Math.min(1, dt * 12));
      ease('playSpeed', lead ? Math.min(1, Math.hypot(...lead.speed) / 2) : 0);
      ease('playPress', lead ? lead.force : 0);
      seen.playNotes = Math.min(1, mine.length / 8);
      seen.playLevel = voices.reduce((m, v) => (v.pinned ? m : Math.max(m, v.e)), 0);
    },
    // One small step of all voices.
    advance(dt, box, live, base, music) {
      for (const v of voices) {
        let p = live;
        if (v.voice) {
          // A voice of its own still feels what moves the sliders, on top of its values.
          p = { ...live, ...v.voice };
          for (const k of VOICE_NUMBERS) if (live[k] !== base[k]) p[k] = clamp(v.voice[k] + live[k] - base[k], BY_KEY.get(k).min, BY_KEY.get(k).max);
        }
        v.p = p;
        // The envelope. A quick tap is still seen.
        const rise = Math.max(0.03, p.attack);
        if (!v.released || (v.age < 0.05 && v.e < 1)) v.e = Math.min(1, v.e + dt / Math.max(v.released ? 0.03 : rise, 0.001));
        else v.e = Math.max(0, v.e - dt / Math.max(0.03, p.release));
        const rate = (0.15 + p.speed * p.speed * 6) * (1 + 2 * music);
        v.dph = dt * rate;
        v.ph += v.dph;
        v.age += dt;
        if (v.released) v.since += dt;
        // Where it should be: under the hand, or on its way round it.
        const b = bend.get(v.channel);
        let x = (v.x - 0.5 + (v.channel && b ? b.x * 0.15 : 0)) * box,
          y = 0.5 - v.y + (v.channel && b ? b.y * 0.3 : 0);
        if (v.released && v.throw) {
          const slow = Math.exp(-0.9 * dt);
          v.throw = v.throw.map((s) => s * slow);
          v.x += (v.throw[0] * dt) / box;
          v.y -= v.throw[1] * dt;
          for (const [i, k] of ['x', 'y'].entries())
            if (v[k] < 0 || v[k] > 1) {
              v[k] = clamp(v[k], 0, 1);
              v.throw[i] *= -1;
            }
        }
        const wx = x,
          wy = y;
        v.way += v.dph;
        const g = p.roam * 0.5,
          w = v.way;
        if (p.path === 'orbit') [x, y] = [x + g * Math.cos(w), y + g * Math.sin(w)];
        else if (p.path === 'eight') [x, y] = [x + g * Math.sin(w) * 1.4, y + g * Math.sin(2 * w) * 0.7];
        else if (p.path === 'wander') [x, y] = [x + g * 2.4 * (noise(w * 0.6, v.seed) - noise(0, v.seed)), y + g * 2.4 * (noise(w * 0.6, v.seed + 9) - noise(0, v.seed + 9))];
        else if (p.path === 'bounce') {
          const fold = (q) => 1 - Math.abs(fract(q / 2) * 2 - 1);
          const from = [v.x, v.y];
          x = (fold(from[0] + w * 0.22 * (0.2 + p.roam)) - 0.5) * box;
          y = 0.5 - fold(from[1] + w * 0.31 * (0.2 + p.roam));
        } else if (p.path === 'centre') {
          const c = Math.cos(w * 0.5),
            s = Math.sin(w * 0.5);
          [x, y] = [x * c - y * s, x * s + y * c];
        }
        const first = !v.at;
        if (first) {
          v.at = [x, y];
          v.from = [wx, wy];
          v.homeY = y;
        }
        v.last = [...v.at];
        // The hand's own speed, for throwing.
        if (!v.released && dt > 0) {
          const k = 1 - Math.exp(-dt * 18);
          v.hand = [(wx - v.from[0]) / dt, (wy - v.from[1]) / dt].map((s, i) => v.hand[i] + (clamp(s, -6, 6) - v.hand[i]) * k);
          v.from = [wx, wy];
        } else if (v.released && !v.throw) {
          v.throw = p.throw > 0 ? v.hand.map((s) => s * p.throw * 1.5) : [0, 0];
          v.pull = v.at[1] - v.homeY || 0.02 + 0.1 * v.force;
        }
        if (p.weight < 0.01) {
          v.speed = dt ? [(x - v.at[0]) / dt, (y - v.at[1]) / dt] : [0, 0];
          v.at = [x, y];
        } else {
          const pull = (3 + 45 * (1 - p.weight) ** 2) ** 2,
            damp = 2 * Math.sqrt(pull) * (1 - 0.75 * p.weight);
          for (let left = Math.min(dt, 0.25); left > 0; left -= 1 / 240) {
            const h = Math.min(left, 1 / 240);
            for (const [i, to] of [x, y].entries()) {
              v.speed[i] += ((to - v.at[i]) * pull - v.speed[i] * damp) * h;
              v.at[i] += v.speed[i] * h;
            }
          }
        }
        const dx = v.at[0] - v.last[0],
          dy = v.at[1] - v.last[1],
          far = Math.hypot(dx, dy);
        v.lastNormal = v.normal;
        if (far > 1e-5) {
          v.heading = Math.atan2(dy, dx);
          // A brush turns with the hand, but not at once, and it has no front or back.
          let [nx, ny] = [-dy / far, dx / far];
          if (!v.turning && far > 1e-4) v.lastNormal = [nx, ny];
          else {
            const same = nx * v.normal[0] + ny * v.normal[1] < 0 ? -1 : 1,
              k = Math.min(1, far / 0.03);
            nx = v.normal[0] + (nx * same - v.normal[0]) * k;
            ny = v.normal[1] + (ny * same - v.normal[1]) * k;
          }
          v.turning ||= far > 1e-4;
          const long = Math.hypot(nx, ny) || 1;
          v.normal = [nx / long, ny / long];
        }
        v.swell = 1 + music * 0.6;
      }
    },
    /** Every stroke of this frame: line(x0, y0, x1, y1, half width, hue, opacity, seconds before the frame's end that it began and ended). hue is the colour's place. */
    draw(box, line) {
      for (const v of voices) {
        if (!v.p || !v.at || !DRAW[v.p.look]) continue;
        if (v.marks.length || TRAILS.has(v.p.look)) for (const hair of v.marks) for (const mark of hair || []) line(...mark);
        else strokes(v, box, line);
      }
    },
    /** What the picture tools do this frame: { tool, x, y, dx, dy, r, amount }. */
    pulls() {
      return voices.flatMap((v) => {
        const p = v.p;
        if (!p || !v.at || !PICTURE_TOOLS.includes(p.look)) return [];
        const pull = { tool: p.look, x: v.at[0], y: v.at[1], dx: 0, dy: 0, r: 0.04 + p.size * 0.4 * (0.6 + 0.8 * v.force), amount: v.e * (0.3 + p.speed * 2) * v.swell, nx: v.normal[0], ny: v.normal[1], teeth: 3 + p.count * 14 };
        if (!DRAGS.has(p.look)) return [pull];
        return v.dragged.slice(1).map(([x, y], i) => ({ ...pull, x, y, dx: x - v.dragged[i][0], dy: y - v.dragged[i][1] }));
      });
    },
  };
  return api;
}

/** Copies each stroke round the middle of the picture, and mirrored if asked. */
export function mirrored(copies, mirror, line) {
  const n = clamp(Math.round(copies), 1, 12);
  if (n === 1 && !mirror) return line;
  const turns = Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU), Math.sin((i / n) * TAU)]);
  return (x0, y0, x1, y1, ...rest) => {
    for (const [c, s] of turns) {
      line(x0 * c - y0 * s, x0 * s + y0 * c, x1 * c - y1 * s, x1 * s + y1 * c, ...rest);
      if (mirror) line(-x0 * c - y0 * s, -x0 * s + y0 * c, -x1 * c - y1 * s, -x1 * s + y1 * c, ...rest);
    }
  };
}

/** Seconds until a stroke has faded to a twentieth; Infinity at full length. */
export const lengthSeconds = (length) => (length >= 0.995 ? Infinity : 0.04 * 1500 ** clamp(length, 0, 1));

// Three rows of letter keys lie over the picture as they lie on the keyboard.
const ROWS = [
  ['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP'],
  ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'],
  ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma', 'Period', 'Slash'],
];
const KEY_PLACES = new Map(ROWS.flatMap((row, r) => row.map((code, i) => [code, [0.06 + i * 0.093 + r * 0.02, 0.2 + r * 0.3]])));
export const keyPlace = (code) => KEY_PLACES.get(code) || null;

/** A MIDI message as something to play, or null. Low notes lie left, and hard ones lie high. */
export function midiMove(bytes, channel) {
  if (channel === 'off' || !bytes || bytes.length < 2) return null;
  const ch = (bytes[0] & 15) + 1,
    kind = bytes[0] & 240,
    [, a, b = 0] = bytes;
  if (channel !== 'any' && Number(channel) !== ch) return null;
  const key = 'n' + ch + ':' + a;
  if (kind === 0x90 && b > 0) return { do: 'down', key, channel: ch, x: clamp(0.05 + ((a - 36) / 60) * 0.9, 0.02, 0.98), y: 0.9 - (b / 127) * 0.8, force: b / 127 };
  if (kind === 0x80 || kind === 0x90) return { do: 'up', key, channel: ch };
  if (kind === 0xa0) return { do: 'press', key, channel: ch, force: b / 127 };
  if (kind === 0xd0) return { do: 'press', key: '', channel: ch, force: a / 127 };
  if (kind === 0xe0) return { do: 'bend', channel: ch, x: clamp(((b << 7) + a - 8192) / 8191, -1, 1) };
  if (kind !== 0xb0) return null;
  if (a === 1) return { do: 'wheel', force: b / 127 };
  if (a === 64) return { do: 'sustain', on: b >= 64 };
  if (a === 74) return { do: 'bend', channel: ch, y: b / 63.5 - 1 };
  if (a === 120 || a === 123) return { do: 'allUp', key: 'n' + ch + ':' };
  return null;
}

/** The `play` part of a show. It is always off when a show opens. */
export function validatePlay(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { armed: r.armed === true, emitters: cleanEmitters(r.emitters), instruments: cleanInstruments(r.instruments), loops: cleanLoops(r.loops) };
}
export const usesPlay = (p) => p.emitters.length + p.instruments.length + p.loops.length > 0;
