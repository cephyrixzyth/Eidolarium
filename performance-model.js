// Pure logic for macros, LFOs, the A/B crossfader, strobe timing, the flash
// limiter and Learn bindings. No DOM here so it can be unit tested in Node.
import { cleanCurve, compileCurve } from './macro-curve.js';
import { cleanBinding, continuousLabel, isContinuous, sourceValue } from './modulation.js';
import { cleanLoops } from './data-looper.js';
import { cleanPage, cleanPages } from './controller-pages.js';
import { MOOD_COUNT, cleanMoods } from './moods.js';
import { STRUCTURE_LABELS } from './music-structure.js';
import { LFO_LIMIT, PLAY_SOURCES } from './mod-names.js';

export const PERFORMANCE_KEY = 'eidolarium.performance.v1';

// [id, label, min, max]. control.* are the live scene controls, perf.* live in
// the performance store, everything else is a Settings key.
export const TARGETS = [
  ['control.intensity', 'Intensity', 0, 1],
  ['control.scale', 'Scale', 0, 1],
  ['control.motion', 'Motion', 0, 1],
  ['control.hue', 'Hue shift', 0, 1],
  ['playback.speed', 'Speed', 0.1, 4],
  ['look.dimmer', 'Master dimmer', 0, 1],
  ['look.brightness', 'Brightness', 0, 2],
  ['look.contrast', 'Contrast', 0, 2],
  ['look.saturation', 'Saturation', 0, 3],
  ['look.hue', 'Hue rotate', -180, 180],
  ['look.blur', 'Soften', 0, 12],
  ['audio.gain', 'Audio sensitivity', 0, 4],
  ['perf.crossfader', 'A/B crossfader', 0, 1],
  ['strobe.rate', 'Strobe rate', 0.5, 20],
  ['strobe.duty', 'Strobe length', 0.05, 0.9],
  ['fx.zoom', 'Zoom', 0.5, 3],
  ['fx.kaleido', 'Kaleidoscope segments', 0, 16],
  ['fx.kaleidoSpin', 'Kaleidoscope spin', -2, 2],
  ['fx.split', 'RGB split', 0, 1],
  ['fx.pixel', 'Pixelate', 1, 64],
  ['fx.trails', 'Trails', 0, 0.97],
  ['fx.slice', 'Glitch slices', 0, 1],
  ['fx.blocks', 'Glitch blocks', 0, 1],
  ['fx.vhs', 'VHS tape', 0, 1],
  ['fx.crt', 'CRT screen', 0, 1],
  ['fx.themeMix', 'Colour theme amount', 0, 1],
  ['play.length', 'Play: length', 0, 1],
  ['play.size', 'Play: size', 0, 1],
  ['play.count', 'Play: how many', 0, 1],
  ['play.spread', 'Play: reach', 0, 1],
  ['play.speed', 'Play: speed', 0, 1],
  ['play.wobble', 'Play: wobble', 0, 1],
  ['play.roam', 'Play: how far it goes', 0, 1],
  ['play.hue', 'Play: colour', 0, 1],
  ['play.hueSpread', 'Play: colour range', 0, 1],
  ['play.copies', 'Play: copies', 1, 12],
  ['play.driftX', 'Play: scroll sideways', -1, 1],
  ['play.driftY', 'Play: scroll up and down', -1, 1],
  ['play.zoom', 'Play: pull in, push out', -1, 1],
  ['play.twist', 'Play: twist', -1, 1],
  ['play.turn', 'Play: colours change', 0, 1],
  ['play.opacity', 'Play: opacity', 0, 1],
];
export const TARGET = new Map(TARGETS.map(([id, label, min, max]) => [id, { id, label, min, max }]));
export const SHAPES = [
  ['sine', 'Sine'],
  ['triangle', 'Triangle'],
  ['saw', 'Ramp up'],
  ['ramp', 'Ramp down'],
  ['square', 'Square'],
  ['random', 'Random steps'],
  ['smooth', 'Smooth random'],
  ['envelope', 'Envelope (hit, then fade)'],
  ['swell', 'Swell (build, then drop)'],
  ['bounce', 'Bounce'],
  ['pulse', 'Short pulse'],
  ['stairs', 'Four steps up'],
  ['heart', 'Heartbeat'],
  ['spring', 'Spring (jump, then settle)'],
  ['tides', 'Tides (three slow waves that never line up)'],
  ['flicker', 'Flicker, like a candle'],
  ['audio-level', 'Follow audio level'],
  ['audio-bass', 'Follow bass'],
  ['audio-mid', 'Follow mids'],
  ['audio-treble', 'Follow treble'],
  ['audio-sub', 'Follow sub bass (20-60 Hz)'],
  ['audio-lowMid', 'Follow low mids (250-500 Hz)'],
  ['audio-highMid', 'Follow high mids (2-4 kHz)'],
  ['audio-air', 'Follow air (8-16 kHz)'],
  ['audio-hit', 'Follow beat hits'],
  ['audio-kick', 'Follow kick drum'],
  ['audio-snare', 'Follow snare'],
  ['audio-hat', 'Follow hi-hat'],
  ...Object.entries(STRUCTURE_LABELS).map(([k, label]) => ['audio-' + k, 'Follow ' + label[0].toLowerCase() + label.slice(1)]),
  ['follow-picture', 'Follow picture brightness'],
  ['follow-motion', 'Follow picture motion'],
  ['follow-tiltX', 'Follow phone tilt (left-right)'],
  ['follow-tiltY', 'Follow phone tilt (forward-back)'],
  ['follow-compass', 'Follow phone compass'],
  ['follow-padX', 'Follow phone pad X'],
  ['follow-padY', 'Follow phone pad Y'],
  ...PLAY_SOURCES.map(([k, label]) => ['follow-' + k, 'Follow ' + label[0].toLowerCase() + label.slice(1)]),
];
// Follow shapes push the target up from its set value as their input gets
// stronger, and leave it alone at rest. Rate and tempo sync do not apply to them.
// audio-* follow the music; follow-* follow the program picture (its brightness,
// or how much it changes), measured into the same frame as the audio bands.
export const isAudioShape = (shape) => typeof shape === 'string' && (shape.startsWith('audio-') || shape.startsWith('follow-'));
export const followName = (shape) => shape.slice(shape.indexOf('-') + 1);
const band = (audio, shape) => {
  const v = audio ? audio[followName(shape)] : 0;
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : 0;
};
// Beat-synced LFO cycle lengths in beats; '0' means free-running in hertz.
export const SYNCS = [
  ['0', 'Free (Hz)'],
  ['16', '4 bars'],
  ['8', '2 bars'],
  ['4', '1 bar'],
  ['2', '1/2 bar'],
  ['1', '1 beat'],
  ['0.5', '1/8 note'],
  ['0.25', '1/16 note'],
  ['1.5', 'Dotted 1/4'],
  ['0.75', 'Dotted 1/8'],
  ['0.6667', '1/4 triplet'],
  ['0.3333', '1/8 triplet'],
  ['0.1667', '1/16 triplet'],
];

// A/B crossfader response: the fader position becomes deck B's level through
// a curve, with a dead zone at each end so a fader that doesn't quite reach
// 0 or 1 still lands there (VDMX-style lookup curves).
export const XFADE_CURVES = [
  ['linear', 'Linear'],
  ['smooth', 'Smooth (S-curve)'],
  ['fast', 'Fast start'],
  ['slow', 'Slow start'],
  ['cut', 'Cut at the middle'],
];
export const XFADE_BLENDS = [
  ['source-over', 'Fade'],
  ['lighter', 'Add'],
  ['screen', 'Screen'],
  ['multiply', 'Multiply'],
  ['difference', 'Difference'],
  ['overlay', 'Overlay'],
  ['lighten', 'Lighten'],
  ['darken', 'Darken'],
  ['exclusion', 'Exclusion'],
  ['color-dodge', 'Colour dodge'],
  ['hard-light', 'Hard light'],
  ['soft-light', 'Soft light'],
  ['luminosity', 'Luminosity'],
];
export function crossfadeLevel(x, curve = 'linear', deadZone = 0) {
  const dz = Math.min(0.24, Math.max(0, Number(deadZone) || 0));
  let t = Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0;
  t = t <= dz ? 0 : t >= 1 - dz ? 1 : (t - dz) / (1 - 2 * dz);
  switch (curve) {
    case 'smooth':
      return t * t * (3 - 2 * t);
    case 'fast':
      return Math.sqrt(t);
    case 'slow':
      return t * t;
    case 'cut':
      return t < 0.5 ? 0 : 1;
    default:
      return t;
  }
}
export const MACRO_COUNT = 8;
export const LFO_COUNT = 4; // to begin with
// When a wave runs: all the time, again from its start on each note played, or once for each.
export const RUNS = [
  ['free', 'Always runs'],
  ['note', 'Starts again on each note'],
  ['once', 'Runs once for each note'],
];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (x, a, b, d) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, a, b) : d);
const pick = (x, list, d) => (list.some(([v]) => v === x) ? x : d);
const text = (x, max, d) => (typeof x === 'string' ? x.slice(0, max) : d);

export const defaultLfo = () => ({ on: false, target: 'control.hue', shape: 'sine', sync: '0', rate: 0.25, depth: 0.25 });
export function defaultPerformance() {
  return {
    macros: Array.from({ length: MACRO_COUNT }, (_, i) => ({
      name: 'Macro ' + (i + 1),
      value: 0,
      targets: [],
    })),
    lfos: Array.from({ length: LFO_COUNT }, defaultLfo),
    crossfader: 0,
    sceneB: '',
    previewB: false,
    controlsB: { ...DECK_DEFAULTS },
    snapshots: Array.from({ length: SNAPSHOT_COUNT }, () => null),
    moods: Array.from({ length: MOOD_COUNT }, () => null),
    bindings: [],
    pages: [],
    page: 1,
    loops: [],
    presets: { lfo: [], macro: [] },
  };
}

const lfoCount = (list) => Math.min(LFO_LIMIT, Math.max(LFO_COUNT, Array.isArray(list) ? list.length : 0));
export const SNAPSHOT_COUNT = 8;
// Deck B's own scene controls (the same four as the live stage).
export const DECK_DEFAULTS = Object.freeze({ intensity: 0.65, scale: 0.5, motion: 0.4, hue: 0 });
function deckControls(raw) {
  const out = { ...DECK_DEFAULTS };
  if (raw && typeof raw === 'object') for (const k of Object.keys(out)) out[k] = num(raw[k], 0, 1, out[k]);
  return out;
}
// A snapshot recalls the performance surface: macro positions, LFO switches and
// depths, the crossfader and deck B. Mappings and macro assignments are not part of it.
export function takeSnapshot(store, name) {
  return {
    name: text(name, 24, 'Snapshot'),
    macros: store.macros.map((m) => m.value),
    lfos: store.lfos.map((l) => ({ on: l.on, rate: l.rate, depth: l.depth })),
    crossfader: store.crossfader,
    sceneB: store.sceneB,
    controlsB: { ...store.controlsB },
  };
}
function sanitizeSnapshot(raw, i) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    name: text(raw.name, 24, 'Snapshot ' + (i + 1)).trim() || 'Snapshot ' + (i + 1),
    macros: Array.from({ length: MACRO_COUNT }, (_, k) => num(raw.macros?.[k], 0, 1, 0)),
    lfos: Array.from({ length: lfoCount(raw.lfos) }, (_, k) => {
      const l = raw.lfos?.[k] || {};
      return { on: l.on === true, rate: num(l.rate, 0.01, 10, 0.25), depth: num(l.depth, 0, 1, 0.25) };
    }),
    crossfader: num(raw.crossfader, 0, 1, 0),
    sceneB: text(raw.sceneB, 200, ''),
    controlsB: deckControls(raw.controlsB),
  };
}

// Ready-made LFO and macro settings, in the spirit of the parameter animation
// presets in flagship VJ tools. Applying one overwrites the slot's settings;
// "Save as preset" keeps the operator's own (store.presets, up to PRESET_LIMIT).
export const LFO_PRESETS = [
  ['hue-drift', 'Slow colour drift', { target: 'look.hue', shape: 'saw', sync: '16', rate: 0.25, depth: 1 }],
  ['breathe', 'Breathing intensity', { target: 'control.intensity', shape: 'sine', sync: '4', rate: 0.25, depth: 0.35 }],
  ['bass-pump', 'Bass pump', { target: 'control.scale', shape: 'audio-bass', sync: '0', rate: 0.25, depth: 0.4 }],
  ['hit-flash', 'Flash on beat hits', { target: 'look.brightness', shape: 'audio-hit', sync: '0', rate: 0.25, depth: 0.25 }],
  ['treble-shimmer', 'Treble shimmer', { target: 'look.saturation', shape: 'audio-treble', sync: '0', rate: 0.25, depth: 0.3 }],
  ['wander', 'Wandering motion', { target: 'control.motion', shape: 'smooth', sync: '0', rate: 0.15, depth: 0.5 }],
  ['beat-zoom', 'Zoom on every beat', { target: 'control.scale', shape: 'ramp', sync: '1', rate: 0.25, depth: 0.3 }],
  ['bar-steps', 'Hue steps each bar', { target: 'look.hue', shape: 'random', sync: '4', rate: 0.25, depth: 0.5 }],
  ['soft-pulse', 'Soft focus each bar', { target: 'look.blur', shape: 'triangle', sync: '4', rate: 0.25, depth: 0.15 }],
  ['tides-size', 'Scale on slow tides', { target: 'control.scale', shape: 'tides', sync: '0', rate: 0.04, depth: 0.6 }],
  ['heart-zoom', 'Heartbeat zoom', { target: 'fx.zoom', shape: 'heart', sync: '2', rate: 0.25, depth: 0.12 }],
  ['candle', 'Candlelight', { target: 'look.brightness', shape: 'flicker', sync: '0', rate: 0.5, depth: 0.2 }],
  ['note-bloom', 'Zoom springs on each note you play', { target: 'fx.zoom', shape: 'spring', sync: '0', rate: 0.6, depth: 0.3, run: 'once' }],
  ['note-colour', 'New colour on each note you play', { target: 'look.hue', shape: 'envelope', sync: '0', rate: 0.5, depth: 0.7, run: 'once' }],
  ['hand-kaleido', 'Kaleidoscope turns with your hand', { target: 'fx.kaleidoSpin', shape: 'follow-playX', sync: '0', rate: 0.25, depth: 0.4 }],
  ['play-breathe', 'What you play breathes', { target: 'play.size', shape: 'tides', sync: '0', rate: 0.2, depth: 0.5 }],
  ['speed-gate', 'Half-bar speed gate', { target: 'playback.speed', shape: 'square', sync: '2', rate: 0.25, depth: 0.2 }],
];
export const MACRO_PRESETS = [
  ['energy', 'Energy', { name: 'Energy', targets: [{ target: 'control.intensity', lo: 0.3, hi: 1 }, { target: 'control.motion', lo: 0.2, hi: 0.9 }] }],
  ['wash-out', 'Wash out', { name: 'Wash out', targets: [{ target: 'look.saturation', lo: 0.33, hi: 0 }, { target: 'look.brightness', lo: 0.5, hi: 0.8 }] }],
  ['fade-black', 'Fade to black', { name: 'Fade', targets: [{ target: 'look.dimmer', lo: 1, hi: 0 }] }],
  ['colour-wheel', 'Colour wheel', { name: 'Colour', targets: [{ target: 'control.hue', lo: 0, hi: 1 }] }],
  ['dream', 'Dreamy blur', { name: 'Dream', targets: [{ target: 'look.blur', lo: 0, hi: 0.5 }, { target: 'look.contrast', lo: 0.5, hi: 0.4 }] }],
  ['tempo-push', 'Tempo push', { name: 'Push', targets: [{ target: 'playback.speed', lo: 0.23, hi: 0.49 }, { target: 'control.scale', lo: 0.5, hi: 0.8 }] }],
  ['punch', 'Punchy contrast', { name: 'Punch', targets: [{ target: 'look.contrast', lo: 0.5, hi: 0.85 }, { target: 'look.saturation', lo: 0.33, hi: 0.6 }] }],
  ['journey', 'Journey: from calm to deep', { name: 'Journey', targets: [{ target: 'control.motion', lo: 0.15, hi: 0.8 }, { target: 'look.saturation', lo: 0.33, hi: 0.6 }, { target: 'fx.trails', lo: 0, hi: 0.9, curve: 'x * x' }, { target: 'fx.kaleido', lo: 0, hi: 0.5, curve: 'step(x, 0.6) * x' }] }],
  ['deck-blend', 'Blend to deck B', { name: 'Deck B', targets: [{ target: 'perf.crossfader', lo: 0, hi: 1 }] }],
];
export const PRESET_LIMIT = 24;

function sanitizeLfoSettings(r, d = defaultPerformance().lfos[0]) {
  return {
    target: TARGET.has(r?.target) ? r.target : d.target,
    shape: pick(r?.shape, SHAPES, d.shape),
    sync: pick(r?.sync, SYNCS, d.sync),
    rate: num(r?.rate, 0.01, 10, d.rate),
    depth: num(r?.depth, 0, 1, d.depth),
    ...(num(r?.phase, 0, 1, 0) && { phase: num(r.phase, 0, 1, 0) }),
    ...((r?.run === 'note' || r?.run === 'once') && { run: r.run }),
    // Another source that sets how much of the depth is used.
    ...(typeof r?.by === 'string' && isContinuous(r.by) && { by: r.by }),
  };
}
function sanitizeMacroTargets(list) {
  return (Array.isArray(list) ? list : [])
    .filter((t) => t && TARGET.has(t.target))
    .slice(0, 4)
    .map((t) => {
      const out = { target: t.target, lo: num(t.lo, 0, 1, 0), hi: num(t.hi, 0, 1, 1) };
      // A response curve is kept only when it parses, so old shows read unchanged.
      const curve = cleanCurve(t.curve);
      if (curve) out.curve = curve;
      return out;
    });
}
function sanitizePresetList(raw, settings) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : [])
    .filter((p) => p && typeof p.name === 'string' && p.name.trim() && p.settings && typeof p.settings === 'object')
    .map((p) => ({ name: p.name.trim().slice(0, 40), settings: settings(p.settings) }))
    .filter((p) => !seen.has(p.name) && seen.add(p.name))
    .slice(0, PRESET_LIMIT);
}
const sanitizeMacroPreset = (r) => ({
  name: text(r?.name, 24, 'Macro').trim() || 'Macro',
  targets: sanitizeMacroTargets(r?.targets),
});

// The LFO settings a preset sets (the switch turns on), or null for an unknown id.
export function lfoPreset(id, presets = null) {
  const own = typeof id === 'string' && id.startsWith('saved:') && presets?.lfo?.find((p) => p.name === id.slice(6));
  const factory = LFO_PRESETS.find(([pid]) => pid === id);
  const settings = own ? own.settings : factory?.[2];
  return settings ? { on: true, ...sanitizeLfoSettings(settings) } : null;
}
export function macroPreset(id, presets = null) {
  const own = typeof id === 'string' && id.startsWith('saved:') && presets?.macro?.find((p) => p.name === id.slice(6));
  const factory = MACRO_PRESETS.find(([pid]) => pid === id);
  const settings = own ? own.settings : factory?.[2];
  return settings ? sanitizeMacroPreset(structuredClone(settings)) : null;
}
// A readable name for saving the slot's settings, unique among saved presets.
export function presetName(kind, settings, presets) {
  let base;
  if (kind === 'lfo') {
    const label = (list, v) => list.find(([id]) => id === v)?.[1] || v;
    const timing = isAudioShape(settings.shape) ? '' : ' · ' + (settings.sync === '0' ? settings.rate.toFixed(2) + ' Hz' : label(SYNCS, settings.sync));
    base = TARGET.get(settings.target)?.label + ' · ' + label(SHAPES, settings.shape) + timing;
  } else base = settings.name;
  const taken = new Set((presets?.[kind] || []).map((p) => p.name));
  let name = base.slice(0, 40),
    n = 2;
  while (taken.has(name)) {
    const suffix = ' ' + n++;
    name = base.slice(0, 40 - suffix.length) + suffix;
  }
  return name;
}
// Adds a saved preset (newest first) and returns the new preset lists.
export function savePreset(presets, kind, settings) {
  const clean = kind === 'lfo' ? sanitizeLfoSettings(settings) : sanitizeMacroPreset(settings);
  const name = presetName(kind, clean, presets);
  const next = { lfo: [...(presets?.lfo || [])], macro: [...(presets?.macro || [])] };
  next[kind] = [{ name, settings: clean }, ...next[kind]].slice(0, PRESET_LIMIT);
  return { presets: next, name };
}

const SOURCE = /^(cc|note):(1[0-6]|[1-9]):(12[0-7]|1[01][0-9]|[1-9]?[0-9])$|^key:(Shift\+)?[A-Za-z][A-Za-z0-9]{0,24}$/;
const TARGET_ID = /^[A-Za-z][\w-]{0,79}$/;

export function sanitizePerformance(raw) {
  const base = defaultPerformance();
  if (!raw || typeof raw !== 'object') return base;
  if (Array.isArray(raw.macros))
    base.macros = base.macros.map((m, i) => {
      const r = raw.macros[i];
      if (!r || typeof r !== 'object') return m;
      return {
        name: text(r.name, 24, m.name).trim() || m.name,
        value: num(r.value, 0, 1, 0),
        targets: sanitizeMacroTargets(r.targets),
      };
    });
  if (Array.isArray(raw.lfos))
    base.lfos = Array.from({ length: lfoCount(raw.lfos) }, (_, i) => {
      const r = raw.lfos[i],
        l = defaultLfo();
      if (!r || typeof r !== 'object') return l;
      return { on: r.on === true, ...sanitizeLfoSettings(r, l) };
    });
  base.crossfader = num(raw.crossfader, 0, 1, 0);
  base.sceneB = text(raw.sceneB, 200, '');
  base.previewB = raw.previewB === true;
  base.controlsB = deckControls(raw.controlsB);
  if (Array.isArray(raw.snapshots))
    base.snapshots = base.snapshots.map((_, i) => sanitizeSnapshot(raw.snapshots[i], i));
  if (raw.presets && typeof raw.presets === 'object')
    base.presets = {
      lfo: sanitizePresetList(raw.presets.lfo, (r) => sanitizeLfoSettings(r)),
      macro: sanitizePresetList(raw.presets.macro, sanitizeMacroPreset),
    };
  base.moods = cleanMoods(raw.moods, TARGET);
  base.loops = cleanLoops(raw.loops);
  base.pages = cleanPages(raw.pages);
  base.page = cleanPage(raw.page, base.pages.length) || 1;
  if (Array.isArray(raw.bindings)) {
    const seen = new Set();
    base.bindings = raw.bindings
      .filter((b) => b && typeof b.source === 'string' && (SOURCE.test(b.source) || isContinuous(b.source)) && TARGET_ID.test(b.target))
      .map((b) => ({ ...b, page: cleanPage(b.page, base.pages.length) }))
      // A knob or key drives one control on each page; an audio band, LFO or beat can drive many.
      .filter((b) => {
        const key = (isContinuous(b.source) ? b.source + '>' + b.target : b.source) + '@' + b.page;
        return !seen.has(key) && seen.add(key);
      })
      .slice(0, 512)
      .map(cleanBinding);
  }
  return base;
}

// Deterministic pseudo-random value in [-1, 1] for an integer step.
function hash(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

const ENV_ATTACK = 0.05;
// LFO output in [-1, 1] at a cycle position (cycles, may exceed 1).
export function lfoValue(shape, cycles) {
  const p = cycles - Math.floor(cycles);
  switch (shape) {
    case 'triangle':
      return 1 - 4 * Math.abs(p - 0.5);
    case 'saw':
      return 2 * p - 1;
    case 'ramp':
      return 1 - 2 * p;
    case 'square':
      return p < 0.5 ? 1 : -1;
    case 'random':
      return hash(Math.floor(cycles));
    case 'smooth': {
      const n = Math.floor(cycles),
        f = p * p * (3 - 2 * p);
      return hash(n) + (hash(n + 1) - hash(n)) * f;
    }
    // A quick 5% attack to the top, then an exponential fall, like a pluck.
    case 'envelope':
      return p < ENV_ATTACK ? (2 * p) / ENV_ATTACK - 1 : 2 * Math.exp((-5 * (p - ENV_ATTACK)) / (1 - ENV_ATTACK)) - 1;
    // A slow build over 90% of the cycle, then a quick drop back.
    case 'swell':
      return p < 0.9 ? 2 * (p / 0.9) ** 2 - 1 : 1 - (2 * (p - 0.9)) / 0.1;
    case 'bounce':
      return 2 * Math.abs(Math.sin(p * Math.PI)) - 1;
    case 'pulse':
      return p < 0.12 ? 1 : -1;
    case 'stairs':
      return (Math.floor(p * 4) / 3) * 2 - 1;
    // Two beats close together, then a rest.
    case 'heart':
      return 2 * Math.max(Math.exp(-(((p - 0.1) / 0.045) ** 2)), 0.65 * Math.exp(-(((p - 0.32) / 0.055) ** 2))) - 1;
    case 'spring':
      return Math.exp(-5 * p) * Math.cos(p * Math.PI * 10);
    case 'tides':
      return (Math.sin(cycles * 6.2832) + Math.sin(cycles * 6.2832 * 0.6180) + Math.sin(cycles * 6.2832 * 0.4142 + 2)) / 3;
    case 'flicker': {
      const n = Math.floor(cycles * 8),
        f = cycles * 8 - n,
        step = hash(n) + (hash(n + 1) - hash(n)) * f;
      return 1 - 1.4 * step ** 4 - 0.3 * (1 + Math.sin(cycles * 3.1));
    }
    default:
      return Math.sin(p * 2 * Math.PI);
  }
}

export function lfoHz(lfo, bpm) {
  const beats = Number(lfo.sync);
  return beats > 0 ? bpm / 60 / beats : lfo.rate;
}

// Sum of active LFO offsets per target, in target units. audio is the current
// analysis frame ({ level, bass, mid, treble, hit } in 0..1) for the audio shapes.
// `phases` (an array the caller keeps) lets a wave go on from where it is when its rate changes.
// `played` ({ notes, levels, struck, beats, beatsPerBar, data }, also kept by the caller) counts the notes
// played, and gets the level of every wave, 0 to 1, also of those that are off.
export function modulation(lfos, seconds, bpm, audio = null, phases = null, played = null) {
  const out = new Map();
  const before = played && { ...played, levels: [...played.levels], audio, seconds, bpm, lfos };
  for (const [i, lfo] of lfos.entries()) {
    const wave = !isAudioShape(lfo.shape);
    let value = 0; // -1 to 1 for a wave, 0 to 1 for a follower
    if (wave) {
      const cycles = phases ? (phases[i] ??= createPhase())(seconds, lfoHz(lfo, bpm)) : seconds * lfoHz(lfo, bpm);
      value = runWave(lfo, i, cycles, played);
    } else value = band(audio, lfo.shape);
    // A wave that rests between notes leaves its control alone.
    if (played) played.levels[i] = value === null ? 0 : wave ? (value + 1) / 2 : value;
    if (!lfo.on || !lfo.depth || value === null) continue;
    const t = TARGET.get(lfo.target);
    if (!t) continue;
    const by = lfo.by && before ? sourceValue(lfo.by, before) : 1;
    out.set(t.id, (out.get(t.id) || 0) + (value * by * lfo.depth * (t.max - t.min)) / (wave ? 2 : 1));
  }
  return out;
}
function runWave(lfo, i, cycles, played) {
  const shift = lfo.phase || 0;
  if (!lfo.run || !played) return lfoValue(lfo.shape, cycles + shift);
  let s = played.struck[i];
  if (!s || s.notes !== played.notes) s = played.struck[i] = { notes: played.notes, from: s ? cycles : null };
  if (s.from === null) return null;
  const since = cycles - s.from;
  return lfo.run === 'once' && since >= 1 ? null : lfoValue(lfo.shape, since + shift);
}

// Cycles since the start at a rate that may change on the way. Time times rate alone
// jumps with every change of rate, the further the longer the studio has been running.
export function createPhase() {
  let last = 0,
    rate = null,
    offset = 0;
  return (seconds, hz) => {
    if (rate !== null && hz !== rate) offset += last * (rate - hz);
    last = seconds;
    rate = hz;
    return seconds * hz + offset;
  };
}

export function applyOffset(id, base, offset) {
  const t = TARGET.get(id);
  return t ? clamp(base + offset, t.min, t.max) : base;
}

// Value a macro position sends to one of its targets.
export function macroValue(target, position) {
  const t = TARGET.get(target.target);
  let x = clamp(position, 0, 1);
  if (target.curve) {
    try {
      x = compileCurve(target.curve)(x);
    } catch {}
  }
  const fraction = target.lo + (target.hi - target.lo) * x;
  return t.min + (t.max - t.min) * fraction;
}

// Strobe: returns true while the flash is lit. With the limiter on, the rate is
// capped so the strobe alone never exceeds the allowed flashes per second.
export function strobeRate(values, bpm) {
  const beats = Number(values['strobe.sync']);
  const hz = beats > 0 ? bpm / 60 / beats : values['strobe.rate'];
  return values['safety.limiter'] ? Math.min(hz, values['safety.maxFlashes']) : hz;
}
export function strobeLit(seconds, hz, duty) {
  const p = seconds * hz;
  return p - Math.floor(p) < duty;
}

// Photosensitive flash guard, after the WCAG 2.3.1 / Harding method. A flash is
// a pair of opposing brightness swings larger than the threshold; guidance
// allows at most three per second. Three kinds of swing count:
//  - general: the whole picture's average brightness changes;
//  - area: a quarter or more of the picture changes the same way, even when
//    the average barely moves (a flashing panel beside a steady one);
//  - red: a quarter or more of the picture changes into or out of saturated red.
// The frame arrives as a grid of cells (32 x 18 in the studio). When a swing
// would exceed the budget, check() returns a mix factor below 1 so the caller
// blends toward the previous frame and the swing stays small.
export const FLASH_AREA = 0.25;
export const RED_STEP = 20;

// pixels: RGBA bytes. Returns per-cell luminance (0..1, sRGB-weighted) and the
// WCAG red value (R - G - B) x 320 where the cell is saturated red, else 0.
// Picture follow values from frame cell brightness (frameCells().lum): mean
// brightness, and motion as the mean change since the last sample, scaled so a
// busy cut reads near 1. Both 0..1.
export function pictureStats(lum, prev = null) {
  const n = lum.length;
  if (!n) return { picture: 0, motion: 0 };
  let sum = 0,
    diff = 0;
  for (let i = 0; i < n; i++) {
    sum += lum[i];
    if (prev && prev.length === n) diff += Math.abs(lum[i] - prev[i]);
  }
  return { picture: clamp(sum / n, 0, 1), motion: prev && prev.length === n ? clamp((diff / n) * 4, 0, 1) : 0 };
}

export function frameCells(pixels) {
  const n = pixels.length >> 2;
  const lum = new Float32Array(n),
    red = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = pixels[i * 4] / 255,
      g = pixels[i * 4 + 1] / 255,
      b = pixels[i * 4 + 2] / 255;
    lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const sum = r + g + b;
    red[i] = sum > 0 && r / sum >= 0.8 ? Math.max(0, r - g - b) * 320 : 0;
  }
  return { lum, red };
}

const asCells = (x) =>
  typeof x === 'number' ? { lum: Float32Array.of(x), red: Float32Array.of(0) } : { lum: x.lum, red: x.red || new Float32Array(x.lum.length) };

// The strongest swing between what was shown and the new frame, by kind.
// Returns { kind, dir, size } or null; size is in the units of the threshold.
export function frameSwing(shown, cur, threshold, area = FLASH_AREA) {
  const n = cur.lum.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += cur.lum[i] - shown.lum[i];
  const mean = sum / n;
  if (Math.abs(mean) > threshold) return { kind: 'general', dir: Math.sign(mean), size: Math.abs(mean), limit: threshold };
  const share = (values, before, step) => {
    let up = 0,
      down = 0,
      upSum = 0,
      downSum = 0;
    for (let i = 0; i < n; i++) {
      const d = values[i] - before[i];
      if (d > step) (up++, (upSum += d));
      else if (d < -step) (down++, (downSum -= d));
    }
    if (n > 1 && Math.max(up, down) / n < area) return null;
    if (n === 1 && !up && !down) return null;
    return up >= down ? { dir: 1, size: upSum / up } : { dir: -1, size: downSum / down };
  };
  if (n > 1) {
    const a = share(cur.lum, shown.lum, threshold);
    if (a) return { kind: 'area', ...a, limit: threshold };
  }
  const r = share(cur.red, shown.red, RED_STEP);
  if (r) return { kind: 'red', ...r, limit: RED_STEP };
  return null;
}

export function createFlashGuard() {
  let shown = null;
  const tracks = { light: { swings: [], lastDir: 0 }, red: { swings: [], lastDir: 0 } };
  let lastKind = null;
  const clear = () => {
    for (const t of Object.values(tracks)) {
      t.swings = [];
      t.lastDir = 0;
    }
  };
  const blend = (cur, k) => {
    for (const key of ['lum', 'red'])
      for (let i = 0; i < cur[key].length; i++) shown[key][i] += (cur[key][i] - shown[key][i]) * k;
  };
  return {
    reset() {
      shown = null;
      lastKind = null;
      clear();
    },
    // Going dark (blackout) is always allowed and is not counted as a flash.
    dark() {
      if (shown) {
        shown.lum.fill(0);
        shown.red.fill(0);
      }
      tracks.light.lastDir = -1;
      tracks.red.lastDir = -1;
    },
    // True when one or two more swings within a second could engage the limiter,
    // so the caller should keep a copy of the last frame ready.
    armed(now, maxFlashes = 3) {
      return Object.values(tracks).some((t) => t.swings.filter((s) => now - s < 1000).length >= maxFlashes * 2 - 2);
    },
    // The kind of the last swing that was softened: general, area or red.
    get lastKind() {
      return lastKind;
    },
    // frame: a luminance number in [0, 1], or frameCells() output.
    // Returns k in (0, 1]: 1 shows the frame unchanged.
    check(frame, now, { maxFlashes = 3, threshold = 0.1 } = {}) {
      const cur = asCells(frame);
      if (!shown || shown.lum.length !== cur.lum.length) {
        shown = { lum: Float32Array.from(cur.lum), red: Float32Array.from(cur.red) };
        clear();
        return 1;
      }
      for (const t of Object.values(tracks)) t.swings = t.swings.filter((s) => now - s < 1000);
      const swing = frameSwing(shown, cur, threshold);
      if (!swing) {
        blend(cur, 1);
        return 1;
      }
      const t = swing.kind === 'red' ? tracks.red : tracks.light;
      const opposing = swing.dir !== t.lastDir;
      if (opposing && t.swings.length + 1 > maxFlashes * 2) {
        const k = (swing.limit * 0.9) / swing.size;
        blend(cur, k);
        lastKind = swing.kind;
        return k;
      }
      if (opposing) t.swings.push(now);
      t.lastDir = swing.dir;
      blend(cur, 1);
      return 1;
    },
  };
}

// Counts flashes without changing anything, for checking scenes and clips.
// Returns the most flashes seen in any one-second window, by kind.
export function createFlashMeter({ threshold = 0.1 } = {}) {
  let shown = null;
  const tracks = { general: [], area: [], red: [] };
  const last = { light: 0, red: 0 };
  const peak = { general: 0, area: 0, red: 0 };
  let frames = 0;
  return {
    add(frame, now) {
      const cur = asCells(frame);
      frames++;
      if (!shown) {
        shown = { lum: Float32Array.from(cur.lum), red: Float32Array.from(cur.red) };
        return;
      }
      const swing = frameSwing(shown, cur, threshold);
      shown = { lum: Float32Array.from(cur.lum), red: Float32Array.from(cur.red) };
      if (!swing) return;
      const lane = swing.kind === 'red' ? 'red' : 'light';
      if (swing.dir === last[lane]) return;
      last[lane] = swing.dir;
      const list = tracks[swing.kind];
      list.push(now);
      while (list.length && now - list[0] >= 1000) list.shift();
      // Two opposing swings make one flash.
      peak[swing.kind] = Math.max(peak[swing.kind], list.length / 2);
    },
    result(maxFlashes = 3) {
      const worst = Math.max(peak.general, peak.area, peak.red);
      const kinds = Object.keys(peak).filter((k) => peak[k] > maxFlashes);
      return { frames, peak: { ...peak }, worst, risky: kinds.length > 0, kinds };
    },
  };
}

export function describeSource(source) {
  if (isContinuous(source)) return continuousLabel(source);
  const [kind, a, b] = source.split(':');
  if (kind === 'key') {
    const code = source.slice(4);
    const shift = code.startsWith('Shift+') ? 'Shift ' : '';
    const base = code.replace('Shift+', '');
    return 'Key ' + shift + (base.startsWith('Key') ? base.slice(3) : base.startsWith('Digit') ? base.slice(5) : base);
  }
  return (kind === 'cc' ? 'CC ' : 'Note ') + b + ' · ch ' + a;
}
