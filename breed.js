// Breeding looks: children of a composition that differ from it a little or a lot,
// and children of two. Works with the settings of every engine: what each number may
// be is learned from the engine's own check. No page needed.
import { describeOptions } from './lab-form.js';
import { randomFrom } from './particle-life.js';
import { turnHue } from './dot-painter.js';

export const PARTS = { shape: 'Shape and movement', colour: 'Colours', kinds: 'Kinds and styles', layers: 'Layers' };
// Settings that say what is shown rather than how, or that belong to a room and its people.
const FIXED = /^(image|picture|clip|file|name|text|shapes|source|sees|mode|url|address|font|points|own|preset|version|id|mediaRevision|decks|shaderTextures|hand[XY]?|x[1-4]|y[1-4]|mirror|marks|score|visitors|least|count|width|height|resolution|quality|steps|opacity|trimIn|trimOut|freeze|look(Pan|Tilt|Roll|Angle)|key\w+|chroma|step|clock)$/;
const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const copy = (v) => structuredClone(v);

function dice(seed) {
  const random = randomFrom(seed);
  return {
    random,
    chance: (p) => random() < p,
    pick: (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))],
    // About −1 to 1, mostly near 0.
    bell: () => (random() + random() + random()) / 1.5 - 1,
  };
}
const toHex = (rgb) => '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
function recolour(hex, turn, light, own) {
  const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
  return toHex(turnHue(rgb, turn + own).map((v) => v * light));
}

// One number moved within its range. Whole numbers stay whole.
function moved(n, limit, amount, d) {
  const [lo, hi, step] = limit;
  if (step === 1 && hi - lo > 200) return n; // seeds: see below
  let v = n + d.bell() * (hi - lo) * amount * 0.45;
  // Big ranges are usually used at their low end.
  if (hi > 0 && lo >= 0 && n > 0 && n < (hi - lo) * 0.15 + lo) v = n * 2 ** (d.bell() * 3 * amount);
  v = clamp(v, lo, hi);
  return step === 1 ? Math.round(v) : Number((Math.round(v / step) * step).toFixed(6));
}

function changeSettings(engine, settings, amount, parts, d) {
  let now = copy(settings);
  const attempt = (next) => {
    try {
      now = engine.validate(next);
      return true;
    } catch {
      return false;
    }
  };
  const hue = d.bell() * amount * 0.7,
    light = 2 ** (d.bell() * amount * 0.6);
  const { limits, choices, booleans } = describeOptions(engine.validate, now);
  if (parts.kinds) {
    for (const [key, options] of Object.entries(choices)) if (!FIXED.test(key) && d.chance(amount * 0.45)) attempt({ ...now, [key]: d.pick(options) });
    for (const key of booleans) if (!FIXED.test(key) && d.chance(amount * 0.25)) attempt({ ...now, [key]: !now[key] });
  }
  if (parts.shape)
    for (const [key, limit] of Object.entries(limits)) {
      if (FIXED.test(key) || typeof now[key] !== 'number') continue;
      if (key === 'seed') {
        if (d.chance(amount)) attempt({ ...now, seed: limit[0] + Math.floor(d.random() * (limit[1] - limit[0])) });
      } else if (d.chance(0.35 + amount * 0.5)) attempt({ ...now, [key]: moved(now[key], limit, amount, d) });
    }
  // Everything the check did not describe: nested numbers and colours, one by one.
  const places = [];
  const walk = (value, path) => {
    if (typeof value === 'string' && HEX.test(value)) places.push({ path, colour: true });
    else if (typeof value === 'number' && !(path.length === 1 && Object.hasOwn(limits, path[0]))) places.push({ path });
    else if (value && typeof value === 'object') for (const key of Object.keys(value)) if (!FIXED.test(key)) walk(value[key], [...path, key]);
  };
  walk(now, []);
  const put = (path, change) => {
    const next = copy(now);
    let at = next;
    for (const key of path.slice(0, -1)) at = at?.[key];
    const last = path.at(-1);
    if (at == null || !Object.hasOwn(at, last)) return null;
    at[last] = change(at[last]);
    return next;
  };
  if (parts.colour) {
    // All colours turn together, each a little on its own, so they still belong together.
    let next = copy(now);
    for (const { path } of places.filter((p) => p.colour)) {
      let at = next;
      for (const key of path.slice(0, -1)) at = at[key];
      at[path.at(-1)] = recolour(at[path.at(-1)], hue, light, d.bell() * amount * 0.15);
    }
    attempt(next);
  }
  if (parts.shape) {
    const numbers = places.filter((p) => !p.colour && !p.path.includes('palette') && !p.path.includes('gradient'));
    // With hundreds of numbers, a different handful changes in each child.
    for (const { path } of numbers.sort(() => d.random() - 0.5).slice(0, 40)) {
      if (!d.chance(0.3 + amount * 0.4)) continue;
      const next = put(path, (n) => (Number.isInteger(n) && Math.abs(n) > 1 ? Math.round(n + d.bell() * amount * Math.max(1, Math.abs(n))) : n + d.bell() * amount * 0.6 * (Math.abs(n) || 0.2)));
      if (next) attempt(next);
    }
  }
  return now;
}

// Values of a shader's own controls, as the engine describes them.
function changeValues(engine, settings, amount, parts, d) {
  const next = copy(settings);
  if (parts.shape) for (const t of engine.motionTargets(settings)) if (d.chance(0.4 + amount * 0.5)) next.values[t.id] = moved(t.value(settings) ?? t.default, [t.min, t.max, 0.001], amount, d);
  for (const input of engine.liveInputs?.(settings) || []) {
    if (input.type === 'choice' && parts.kinds && d.chance(amount * 0.5)) next.values[input.id] = d.pick(input.options)[0];
    if (input.type === 'bool' && parts.kinds && d.chance(amount * 0.3)) next.values[input.id] = !input.value;
    if (input.type === 'color' && parts.colour && Array.isArray(input.value)) next.values[input.id] = [...turnHue(input.value.slice(0, 3).map((v) => v * 255), d.bell() * amount * 0.6).map((v) => clamp(v / 255, 0, 1)), input.value[3] ?? 1];
  }
  return engine.validate(next);
}

// MilkDrop: the numbers a preset starts with, and all of its colours turned.
const MILK = /^(fDecay|zoom|rot|cx|cy|dx|dy|warp|sx|sy|fWarpScale|fWarpAnimSpeed|fZoomExponent|fWaveScale|fWaveParam|wave_mystery|fVideoEchoZoom|fVideoEchoAlpha|mv_l|nMotionVectors[XY])=(-?[\d.]+)\s*$/;
async function changeMilk(engine, settings, amount, parts, d) {
  const { turnColours } = await import('./milk-mashup.js'),
    next = copy(settings);
  for (const deck of next.decks) {
    if (parts.shape)
      deck.source = deck.source
        .split('\n')
        .map((line) => {
          const m = MILK.exec(line.trimEnd());
          if (!m || !d.chance(0.3 + amount * 0.5)) return line;
          const n = Number(m[2]);
          // The picture feeds itself, so these can only move a little before it explodes or dies.
          const v = m[1] === 'fDecay' ? clamp(n + d.bell() * 0.03 * amount, 0.88, 1) : /^(zoom|sx|sy)$/.test(m[1]) ? n * (1 + d.bell() * 0.06 * amount) : /^(rot|dx|dy)$/.test(m[1]) ? n + d.bell() * 0.04 * amount : /^c[xy]$/.test(m[1]) ? clamp(n + d.bell() * 0.3 * amount, 0, 1) : n * (1 + d.bell() * amount) + (n === 0 ? d.bell() * amount * 0.2 : 0);
          return m[1] + '=' + v.toFixed(5);
        })
        .join('\n');
    if (parts.colour) deck.source = turnColours(deck.source, (d.bell() * amount * 0.6 + 1) % 1);
  }
  if (parts.kinds) {
    const { choices } = describeOptions(engine.validate, next);
    for (const [key, options] of Object.entries(choices)) if (key === 'mode' && d.chance(amount * 0.4)) next[key] = d.pick(options);
  }
  try {
    return engine.validate(next);
  } catch {
    return settings;
  }
}

const settingsFor = async (engine, id, settings, amount, parts, d) => {
  if (id === 'flame') {
    if (!parts.shape && !parts.colour) return settings;
    const { mutateFlame } = await import('./flame-lab-model.js'),
      child = mutateFlame(settings, Math.floor(d.random() * 2 ** 31), clamp(amount * 0.9, 0.02, 1));
    child.layers.forEach((layer, i) => {
      if (!parts.colour) layer.gradient = copy(settings.layers[i].gradient);
      if (!parts.shape) layer.transforms = copy(settings.layers[i].transforms);
    });
    return engine.validate(child);
  }
  if (id === 'milk') return changeMilk(engine, settings, amount, parts, d);
  if (id === 'shader') return changeValues(engine, settings, amount, parts, d);
  if (id === 'library' || id === 'web' || id === 'patch') return settings;
  return changeSettings(engine, settings, amount, parts, d);
};

const BLENDS = ['normal', 'screen', 'add', 'overlay', 'lighten', 'difference'];
/** A child of one composition. `engineOf` gives the loaded engine of an engine id; amount is 0 to 1. */
export async function childOf(model, engineOf, seed, amount, parts = { shape: true, colour: true, kinds: true, layers: true }) {
  const d = dice(seed),
    out = copy(model);
  for (const [i, layer] of out.layers.entries()) {
    layer.settings = await settingsFor(engineOf(layer.engine), layer.engine, layer.settings, amount, parts, d);
    if (parts.layers && out.layers.length > 1) {
      if (i && d.chance(amount * 0.35)) layer.blend = d.pick(BLENDS);
      if (i && d.chance(amount * 0.5)) layer.opacity = clamp(layer.opacity + d.bell() * amount * 0.6, 0.15, 1);
      if (d.chance(amount * 0.4)) layer.scale = clamp(layer.scale * 2 ** (d.bell() * amount), 0.3, 4);
      if (d.chance(amount * 0.3)) layer.rotation = clamp(layer.rotation + d.bell() * amount * 90, -360, 360);
    }
    if (parts.shape)
      for (const track of layer.tracks || []) {
        const values = track.keys.map((k) => k.v),
          range = Math.max(...values) - Math.min(...values);
        // The setting may have moved on: its curve moves by the size of its own swing.
        if (range && d.chance(amount * 0.5)) {
          const by = d.bell() * amount * range * 0.5;
          track.keys.forEach((k) => (k.v += by));
        }
      }
  }
  return withinTargets(out, engineOf);
}
// Curves stay inside what their target allows.
function withinTargets(model, engineOf) {
  for (const layer of model.layers) {
    const engine = engineOf(layer.engine),
      list = typeof engine.motionTargets === 'function' ? engine.motionTargets(layer.settings) : engine.motionTargets || [];
    for (const track of layer.tracks || []) {
      const t = list.find((x) => 'engine.' + x.id === track.target);
      if (t) track.keys.forEach((k) => (k.v = clamp(k.v, t.min, t.max)));
    }
  }
  return model;
}

function mixed(a, b, d) {
  if (typeof a === 'number' && typeof b === 'number') return d.chance(0.5) ? (d.chance(0.5) ? a : b) : Number.isInteger(a) && Number.isInteger(b) ? Math.round((a + b) / 2) : a + (b - a) * d.random();
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.some((v) => typeof v === 'object') ? a.map((v, i) => mixed(v, b[i], d)) : copy(d.chance(0.5) ? a : b);
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) return Object.fromEntries(Object.keys(a).map((k) => [k, k in b ? mixed(a[k], b[k], d) : copy(a[k])]));
  return copy(d.chance(0.5) ? a : b);
}
/** A child of two compositions: layers of the same kind are mixed, others are taken from either. */
export async function crossOf(a, b, engineOf, seed, amount = 0.15) {
  const d = dice(seed),
    left = copy(b.layers),
    out = copy(d.chance(0.5) ? a : b);
  out.layers = [];
  for (const layer of a.layers) {
    const k = left.findIndex((x) => x.engine === layer.engine);
    if (k < 0) {
      if (d.chance(0.6)) out.layers.push(copy(layer));
      continue;
    }
    const [other] = left.splice(k, 1),
      child = copy(d.chance(0.5) ? layer : other),
      engine = engineOf(layer.engine);
    if (layer.engine === 'milk') {
      const { mashUp, randomParts } = await import('./milk-mashup.js'),
        from = randomParts(d.random),
        sources = [layer, other].map((x) => x.settings.decks[0].source);
      child.settings.decks[0] = { ...child.settings.decks[0], source: mashUp(Object.fromEntries(Object.entries(from).map(([part, n]) => [part, sources[n]]))) };
    } else if (layer.engine === 'shader' && layer.settings.source !== other.settings.source) {
      // Two different programs can't be mixed: one of them stays.
    } else child.settings = mixed(layer.settings, other.settings, d);
    try {
      child.settings = engine.validate(child.settings);
    } catch {
      child.settings = copy((d.chance(0.5) ? layer : other).settings);
    }
    child.id = layer.id;
    out.layers.push(child);
  }
  for (const layer of left) if (out.layers.length < 12 && d.chance(0.6)) out.layers.push(copy(layer));
  if (!out.layers.length) out.layers.push(copy(d.chance(0.5) ? a.layers[0] : b.layers[0]));
  // Layers of two families can share an id.
  const ids = new Set();
  out.layers.forEach((layer) => {
    for (let n = 2; ids.has(layer.id); n++) if (!ids.has(layer.id.slice(0, 70) + '-' + n)) layer.id = layer.id.slice(0, 70) + '-' + n;
    ids.add(layer.id);
  });
  if (out.layers.length > 1 && out.layers.slice(1).every((l) => l.blend === 'normal')) out.layers.slice(1).forEach((l) => (l.blend = 'screen'));
  return childOf(out, engineOf, seed + 1, amount);
}
