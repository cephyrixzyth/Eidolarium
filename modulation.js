// Universal modulation: any source drives any control. A binding links a
// source (a MIDI knob or pad, a key, an audio band, an LFO or the beat) to a
// control in the studio, with its own range, invert, response curve and
// pickup (soft takeover). Pure logic, so it can be unit tested in Node.
import { canFollow } from './controller-pages.js';
import { cleanCurve, compileCurve } from './macro-curve.js';
import { STRUCTURE_LABELS } from './music-structure.js';
import { TONE_LABELS } from './music-tones.js';
import { LFO_LIMIT, PLAY_SOURCES } from './mod-names.js';
import { lfoHz, lfoValue, isAudioShape, followName } from './performance-model.js';

// Continuous sources, read every frame rather than sent as messages.
export const MOD_SOURCES = [
  ['audio:level', 'Audio level'],
  ['audio:bass', 'Bass'],
  ['audio:mid', 'Mids'],
  ['audio:treble', 'Treble'],
  ['audio:sub', 'Sub bass (20-60 Hz)'],
  ['audio:lowMid', 'Low mids (250-500 Hz)'],
  ['audio:highMid', 'High mids (2-4 kHz)'],
  ['audio:air', 'Air (8-16 kHz)'],
  ['audio:hit', 'Beat hits'],
  ['audio:kick', 'Kick drum'],
  ['audio:snare', 'Snare'],
  ['audio:hat', 'Hi-hat'],
  ...Object.entries({ ...STRUCTURE_LABELS, ...TONE_LABELS }).map(([k, label]) => ['audio:' + k, label]),
  ...Array.from({ length: LFO_LIMIT }, (_, i) => ['lfo:' + (i + 1), 'LFO ' + (i + 1)]),
  ['beat:beat', 'Beat ramp (0 to 1 each beat)'],
  ['beat:bar', 'Bar ramp (0 to 1 each bar)'],
  ['audio:picture', 'Picture brightness'],
  ['audio:motion', 'Picture motion'],
  ['audio:tiltX', 'Phone tilt left-right'],
  ['audio:tiltY', 'Phone tilt forward-back'],
  ['audio:compass', 'Phone compass'],
  ['audio:padX', 'Phone pad X'],
  ['audio:padY', 'Phone pad Y'],
  ...PLAY_SOURCES.map(([k, label]) => ['audio:' + k, label]),
];
const CONTINUOUS = new Map(MOD_SOURCES);
// Live data sources (live-data.js) are named by the show: data:<name>.
const DATA = /^data:[a-z][a-z0-9_]{0,23}$/;
export const isContinuous = (source) => CONTINUOUS.has(source) || DATA.test(source);
export const continuousLabel = (source) => CONTINUOUS.get(source) || (DATA.test(source) ? 'Live data: ' + source.slice(5) : source);

export const TAKEOVERS = [
  ['jump', 'Jump'],
  ['pickup', 'Pick up'],
];

// What a MIDI knob sends. Endless knobs send how far they turned, in one of three ways.
export const KNOBS = [
  ['', 'Normal, 0 to 127'],
  ['fine', 'Fine, 14-bit (CC pair)'],
  ['twos', 'Endless: 1 up, 127 down'],
  ['sign', 'Endless: 1 up, 65 down'],
  ['offset', 'Endless: 65 up, 63 down'],
];
const CC = /^cc:\d+:(\d+)$/;
export const isEndless = (b) => ['twos', 'sign', 'offset'].includes(b.knob);
// Steps an endless knob turned: up is positive.
export function knobSteps(knob, value) {
  if (knob === 'offset') return value - 64;
  if (value === 0 || value === 64) return knob === 'twos' && value ? -64 : 0;
  if (value < 64) return value;
  return knob === 'sign' ? 64 - value : value - 128;
}
// The controller that carries the fine half of a 14-bit knob: 32 above the first.
export const finePair = (source) => {
  const [kind, channel, address] = source.split(':');
  return kind === 'cc' && address >= 32 && address < 64 ? 'cc:' + channel + ':' + (address - 32) : '';
};
// Turns endless-knob steps into control positions. Remembers the exact place between
// moves, so slow turns still move a control that has coarse steps.
export function createEndless() {
  const places = new Map();
  return {
    turn(key, b, steps, current) {
      const known = places.get(key);
      const from = known && Math.abs(known.shown - current) < 1e-6 ? known.exact : current;
      const lo = Math.min(b.lo ?? 0, b.hi ?? 1),
        hi = Math.max(b.lo ?? 0, b.hi ?? 1);
      const exact = clamp(from + ((b.invert ? -steps : steps) * (b.turn ?? 1)) / 100, lo, hi);
      places.set(key, { exact, shown: current });
      return exact;
    },
    // Where the control really landed, after its own rounding.
    landed(key, shown) {
      const place = places.get(key);
      if (place) place.shown = shown;
    },
  };
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const unit = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, 0, 1) : d);

// Fills in the shaping fields of a stored binding. Plain { source, target }
// bindings from before this module behave exactly as they did.
export function cleanBinding(raw) {
  const out = { source: raw.source, target: raw.target };
  const lo = unit(raw.lo, 0),
    hi = unit(raw.hi, 1);
  if (lo !== 0) out.lo = lo;
  if (hi !== 1) out.hi = hi;
  if (raw.invert === true) out.invert = true;
  if (raw.takeover === 'pickup') out.takeover = 'pickup';
  if (raw.page) out.page = raw.page;
  if (raw.follow === true && canFollow(raw.target)) out.follow = true;
  const cc = CC.exec(raw.source);
  if (cc && raw.knob && KNOBS.some(([id]) => id === raw.knob) && (raw.knob !== 'fine' || Number(cc[1]) < 32)) {
    out.knob = raw.knob;
    if (isEndless(out) && Number.isFinite(raw.turn) && clamp(raw.turn, 0.1, 25) !== 1) out.turn = clamp(raw.turn, 0.1, 25);
  }
  if (typeof raw.curve === 'string' && raw.curve.trim()) {
    try {
      const curve = cleanCurve(raw.curve);
      if (curve && curve !== 'x') out.curve = curve;
    } catch {}
  }
  return out;
}

// True when a binding has any shaping beyond a straight full-range line.
export const isShaped = (b) => !!(b.lo || (b.hi ?? 1) !== 1 || b.invert || b.curve || b.takeover || b.knob);

const curves = new Map();
function curveOf(source) {
  if (!curves.has(source)) {
    let fn = null;
    try {
      fn = compileCurve(source);
    } catch {}
    if (curves.size > 256) curves.clear();
    curves.set(source, fn);
  }
  return curves.get(source);
}

// Input x in 0..1 → position on the control in 0..1.
export function shapeInput(b, x) {
  let t = clamp(Number(x) || 0, 0, 1);
  if (b.invert) t = 1 - t;
  if (b.curve) {
    const fn = curveOf(b.curve);
    if (fn) t = clamp(fn(t), 0, 1);
  }
  const lo = b.lo ?? 0,
    hi = b.hi ?? 1;
  return lo + (hi - lo) * t;
}

// The reverse, for controller echo (motor faders, LED rings): the knob
// position that would give this control position. Curves are not inverted,
// so a curved binding echoes the straight-line position.
export function echoInput(b, position) {
  const lo = b.lo ?? 0,
    hi = b.hi ?? 1;
  let t = Math.abs(hi - lo) < 1e-9 ? 0 : (position - lo) / (hi - lo);
  t = clamp(t, 0, 1);
  return b.invert ? 1 - t : t;
}

// Soft takeover: with pickup on, a knob only takes control once it reaches the
// control's current position (or passes it), so a move never makes the
// picture jump. Moving the control on screen drops the catch again.
export function createTakeover(tolerance = 0.04) {
  const state = new Map();
  return {
    // key: binding id, incoming and current are control positions in 0..1.
    accept(key, incoming, current) {
      let s = state.get(key);
      if (s?.caught) {
        if (Math.abs(s.last - current) <= tolerance / 2) {
          s.last = incoming;
          return true;
        }
        s = null; // the control moved on screen: wait for the knob again
      }
      const near = Math.abs(incoming - current) <= tolerance;
      const crossed = s && s.prev !== undefined && (s.prev - current) * (incoming - current) <= 0;
      if (near || crossed) {
        state.set(key, { caught: true, last: incoming, prev: incoming });
        return true;
      }
      state.set(key, { caught: false, prev: incoming });
      return false;
    },
    release(key) {
      state.delete(key);
    },
    caught: (key) => !!state.get(key)?.caught,
  };
}

// Value of a continuous source in 0..1.
// ctx: { audio: { level, bass, ... }, data: { name: 0..1 }, lfos, seconds, bpm, beats, beatsPerBar }
export function sourceValue(source, ctx = {}) {
  const [kind, name] = source.split(':');
  if (kind === 'audio') {
    const v = ctx.audio?.[name];
    return typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : 0;
  }
  if (kind === 'data') {
    const v = ctx.data?.[name];
    return typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : 0;
  }
  if (kind === 'lfo') {
    const lfo = ctx.lfos?.[Number(name) - 1];
    if (!lfo) return 0;
    if (Number.isFinite(ctx.levels?.[Number(name) - 1])) return clamp(ctx.levels[Number(name) - 1], 0, 1);
    if (isAudioShape(lfo.shape)) return sourceValue('audio:' + followName(lfo.shape), ctx);
    return (lfoValue(lfo.shape, (ctx.seconds || 0) * lfoHz(lfo, ctx.bpm || 120)) + 1) / 2;
  }
  if (kind === 'beat') {
    const beats = Number.isFinite(ctx.beats) ? ctx.beats : ((ctx.seconds || 0) * (ctx.bpm || 120)) / 60;
    const span = name === 'bar' ? ctx.beatsPerBar || 4 : 1;
    const p = beats / span;
    return p - Math.floor(p);
  }
  return 0;
}

// Rising edge for continuous sources driving buttons: fires once as the value
// crosses above 0.5, and re-arms when it falls below 0.35.
export function createEdge() {
  const armed = new Map();
  return (key, value) => {
    const up = armed.get(key) !== false;
    if (up && value > 0.5) {
      armed.set(key, false);
      return true;
    }
    if (!up && value < 0.35) armed.set(key, true);
    return false;
  };
}
