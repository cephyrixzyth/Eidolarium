// The running scene's own parameters: ISF inputs, artwork layer settings, flame
// and field variables, MilkDrop preset values and q variables. This module
// describes them and keeps the live values set on the stage. No DOM here.
//
// A parameter key is "<layer id>/<target>", for example
// "layer-ab12/engine.density". A plain MilkDrop scene has no layers: "/zoom".
// Live values are saved with the show per scene and never change the scene itself.
import { baseValue } from './artwork.js';
import { milkInputs } from './milk-inputs.js';

const KEY = /^(layer-[\w-]{1,80})?\/[A-Za-z][\w.]{0,95}$/;
const SCENE = /^[A-Za-z][\w-]{0,109}$/;
export const MAX_SCENES = 256;
export const MAX_VALUES = 256;
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const cleanValue = (v) => {
  if (typeof v === 'boolean' || finite(v)) return v;
  if (Array.isArray(v) && v.length >= 2 && v.length <= 4 && v.every(finite)) return [...v];
  return undefined;
};

/** Stored live values, cleaned: { sceneId: { key: number | boolean | number[] } }. */
export function cleanSceneParams(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, values] of Object.entries(raw).slice(0, MAX_SCENES)) {
    if (!SCENE.test(id) || !values || typeof values !== 'object') continue;
    const clean = {};
    for (const [key, v] of Object.entries(values).slice(0, MAX_VALUES)) {
      const value = cleanValue(v);
      if (KEY.test(key) && value !== undefined) clean[key] = value;
    }
    if (Object.keys(clean).length) out[id] = clean;
  }
  return out;
}

/** A value made safe for its parameter, or undefined when it can't be. */
export function coerceParam(param, value) {
  switch (param.type) {
    case 'bool':
      return typeof value === 'boolean' ? value : finite(value) ? value >= 0.5 : undefined;
    case 'choice':
      return param.options.some(([v]) => v === value) ? value : undefined;
    case 'color':
    case 'xy': {
      const n = param.type === 'xy' ? 2 : 4;
      if (!Array.isArray(value) || value.length !== n || !value.every(finite)) return undefined;
      return value.map((v, i) => clamp(v, param.min[i], param.max[i]));
    }
    default: {
      if (!finite(value)) return undefined;
      const v = clamp(value, param.min, param.max);
      return param.integer ? Math.round(v) : v;
    }
  }
}

const numeric = (key, t, value) => ({
  key,
  label: t.label,
  type: 'number',
  integer: !!t.integer,
  min: t.min,
  max: t.max,
  step: t.integer ? 1 : t.step && t.step < (t.max - t.min) / 10 ? t.step : (t.max - t.min) / 200,
  value,
});

/**
 * The scene's parameters, grouped by layer. Placement (opacity, position,
 * scale, rotation) comes after every layer's own parameters.
 * Returns { groups: [{ title, placement, params }], convertible }.
 * convertible: the scene has none of its own, but a layered copy of it would.
 */
export function describeScene(scene) {
  if (scene?.kind === 'milk') {
    const params = milkInputs(scene.source).map((t) => numeric('/' + t.id, t, t.default));
    return { groups: params.length ? [{ title: 'MilkDrop preset', placement: false, params }] : [], convertible: false };
  }
  if (scene?.kind !== 'artwork' || !scene.descriptor?.runtimes) return { groups: [], convertible: !!scene };
  const own = [],
    placement = [];
  const { model, runtimes } = scene.descriptor;
  model.layers.forEach((layer, i) => {
    if (!layer.enabled) return;
    const { engine, supported } = runtimes[i];
    const engineParams = [],
      placed = [];
    const animated = new Set(layer.tracks.map((t) => t.target));
    const bound = new Map((layer.liveBindings || []).map((b) => [b.target, b.macro]));
    for (const target of supported.values()) {
      if (target.id.startsWith('guide.') && !layer.guide?.enabled) continue;
      const p = numeric(layer.id + '/' + target.id, target, baseValue(layer, target));
      if (animated.has(target.id)) p.keyframed = true;
      if (bound.has(target.id)) p.macro = bound.get(target.id);
      (target.id.startsWith('engine.') ? engineParams : placed).push(p);
    }
    for (const input of engine.liveInputs?.(layer.settings) || []) {
      const key = layer.id + '/engine.' + input.id;
      engineParams.push(input.type === 'number' ? numeric(key, input, input.default) : { ...input, id: undefined, key });
    }
    // Shader inputs keep the order the author gave them.
    const order = engine.inputOrder?.(layer.settings);
    if (order) {
      const at = (p) => order.indexOf(p.key.slice(p.key.indexOf('/engine.') + 8));
      engineParams.sort((a, b) => at(a) - at(b));
    }
    if (engineParams.length) own.push({ title: layer.name, placement: false, params: engineParams });
    placement.push({ title: layer.name, placement: true, params: placed });
  });
  return { groups: [...own, ...placement], convertible: false };
}

/** "layer/target" → [layer, target]. */
export function splitKey(key) {
  const at = key.indexOf('/');
  return [key.slice(0, at), key.slice(at + 1)];
}

/**
 * The live values decks read each frame. sceneValues() is the show's stored
 * map; animated(sceneId) gives [[key, axis, fraction]] for this frame.
 * forScene(scene) → { layerId: { target: value } } or null when nothing is set.
 */
export function createLiveParams({ sceneValues, animated = () => [] }) {
  const described = new WeakMap();
  const nothing = { groups: [], convertible: false, byKey: new Map() };
  const settled = new Map(); // scene id → { scene, values, map }
  function paramsOf(scene) {
    if (!scene) return nothing;
    if (!described.has(scene)) {
      const info = describeScene(scene);
      described.set(scene, { ...info, byKey: new Map(info.groups.flatMap((g) => g.params.map((p) => [p.key, p]))) });
    }
    return described.get(scene);
  }
  const put = (map, key, value) => {
    const [layer, target] = splitKey(key);
    (map[layer] ||= {})[target] = value;
  };
  function forScene(scene) {
    if (!scene) return null;
    const values = sceneValues()[scene.id];
    const moving = animated(scene.id);
    if (!values && !moving.length) return null;
    const { byKey } = paramsOf(scene);
    let base = settled.get(scene.id);
    if (!base || base.values !== values || base.scene !== scene) {
      const map = {};
      for (const [key, raw] of Object.entries(values || {})) {
        const p = byKey.get(key);
        const v = p && coerceParam(p, raw);
        if (v !== undefined) put(map, key, v);
      }
      base = { scene, values, map };
      if (settled.size > 32) settled.clear();
      settled.set(scene.id, base);
    }
    if (!moving.length) return base.map;
    const map = Object.fromEntries(Object.entries(base.map).map(([id, v]) => [id, { ...v }]));
    for (const [key, axis, fraction] of moving) {
      const p = byKey.get(key);
      if (!p) continue;
      if (p.type === 'number') put(map, key, coerceParam(p, p.min + (p.max - p.min) * fraction));
      else if (p.type === 'xy' && axis >= 0) {
        const [layer, target] = splitKey(key);
        const now = [...(map[layer]?.[target] || p.value)];
        now[axis] = p.min[axis] + (p.max[axis] - p.min[axis]) * fraction;
        put(map, key, now);
      }
    }
    return map;
  }
  return { forScene, describe: paramsOf };
}

/** Every parameter in panel order, own ones first. A control surface numbers them this way. */
export const flatParams = (info) => info.groups.flatMap((g) => g.params);

const hex2 = (x) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0');
/** A value as a surface shows it: 0..1, [x, y] for a pad, '#rrggbb' for a colour. */
export function unitParam(param, value) {
  const part = (v, lo, hi) => clamp((v - lo) / (hi - lo || 1), 0, 1);
  switch (param.type) {
    case 'bool':
      return value ? 1 : 0;
    case 'choice':
      return param.options.findIndex(([v]) => v === value) / Math.max(1, param.options.length - 1);
    case 'color':
      return '#' + value.slice(0, 3).map(hex2).join('');
    case 'xy':
      return value.map((v, i) => part(v, param.min[i], param.max[i]));
    default:
      return part(value, param.min, param.max);
  }
}
/** The other way: a surface's 0..1 (for one axis of a pad) or '#rrggbb' as a value, or undefined. */
export function fromUnitParam(param, unit, now, axis = null) {
  if (param.type === 'color') {
    if (!/^#[0-9a-f]{6}$/i.test(unit)) return undefined;
    return coerceParam(param, [...[1, 3, 5].map((i) => parseInt(unit.slice(i, i + 2), 16) / 255), now[3]]);
  }
  if (!finite(unit)) return undefined;
  const u = clamp(unit, 0, 1);
  if (param.type === 'bool') return u >= 0.5;
  if (param.type === 'choice') return param.options[Math.round(u * (param.options.length - 1))]?.[0];
  if (param.type === 'xy') {
    const i = axis === 'y' ? 1 : 0;
    return coerceParam(param, now.map((v, k) => (k === i ? param.min[i] + u * (param.max[i] - param.min[i]) : v)));
  }
  return coerceParam(param, param.min + u * (param.max - param.min));
}
