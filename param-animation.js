// Per-parameter animation: any slider can run its own small timeline (loop,
// ping-pong, random or once) in seconds or beats, started by itself, by a cue,
// by a clip or by hand. Saved with the show. Pure logic, no DOM.

export const ANIM_MODES = [
  ['loop', 'Loop'],
  ['pingpong', 'Ping-pong'],
  ['random', 'Random'],
  ['once', 'Once'],
];
export const ANIM_EASES = [
  ['linear', 'Even'],
  ['smooth', 'Smooth'],
  ['in', 'Slow start'],
  ['out', 'Slow end'],
  ['steps', 'In 4 steps'],
];
export const ANIM_UNITS = [
  ['beats', 'beats'],
  ['s', 'seconds'],
];
export const ANIM_STARTS = [
  ['free', 'Runs by itself'],
  ['cue', 'On each cue'],
  ['clip', 'On each clip launch'],
  ['manual', 'Only when played'],
];
export const MAX_ANIMATIONS = 64;

// [id, label, settings]
export const ANIM_PRESETS = [
  ['sweep', 'Sweep over 4 bars', { mode: 'loop', ease: 'linear', unit: 'beats', duration: 16, from: 0, to: 1, lock: true, start: 'free' }],
  ['breathe', 'Breathe every 2 bars', { mode: 'pingpong', ease: 'smooth', unit: 'beats', duration: 4, from: 0.25, to: 0.75, lock: true, start: 'free' }],
  ['pump', 'Pump on the beat', { mode: 'loop', ease: 'out', unit: 'beats', duration: 1, from: 1, to: 0.4, lock: true, start: 'free' }],
  ['steps', 'Four steps a bar', { mode: 'loop', ease: 'steps', unit: 'beats', duration: 4, from: 0, to: 1, lock: true, start: 'free' }],
  ['jump', 'Random jump each beat', { mode: 'random', ease: 'steps', unit: 'beats', duration: 1, from: 0, to: 1, lock: true, start: 'free' }],
  ['wander', 'Wander slowly', { mode: 'random', ease: 'smooth', unit: 's', duration: 6, from: 0.2, to: 0.8, lock: false, start: 'free' }],
  ['cue-rise', 'Rise after each cue', { mode: 'once', ease: 'smooth', unit: 's', duration: 8, from: 0, to: 1, lock: false, start: 'cue' }],
  ['clip-drop', 'Drop after each clip launch', { mode: 'once', ease: 'out', unit: 'beats', duration: 4, from: 1, to: 0, lock: false, start: 'clip' }],
];

const one = (list, v, d) => (list.some(([x]) => x === v) ? v : d);
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const SCENE = /^[A-Za-z][\w-]{0,109}$/;
// A scene parameter ("layer-x/engine.y", "/zoom"), or a studio control ("look.hue").
const SCENE_KEY = /^(layer-[\w-]{1,80})?\/[A-Za-z][\w.]{0,95}$/;
const CONTROL_KEY = /^[a-z][A-Za-z0-9]{0,24}\.[A-Za-z][\w]{0,40}$/;

export function animSettings(raw = {}) {
  return {
    mode: one(ANIM_MODES, raw.mode, 'pingpong'),
    ease: one(ANIM_EASES, raw.ease, 'smooth'),
    unit: one(ANIM_UNITS, raw.unit, 'beats'),
    duration: num(raw.duration, 0.1, 3600, 4),
    from: num(raw.from, 0, 1, 0),
    to: num(raw.to, 0, 1, 1),
    lock: raw.lock !== false,
    start: one(ANIM_STARTS, raw.start, 'free'),
  };
}

/** One animation. scene is '' for a studio control; axis is 0 or 1 for an XY parameter, else -1. */
export function cleanAnimation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const scene = typeof raw.scene === 'string' && SCENE.test(raw.scene) ? raw.scene : '';
  if (typeof raw.key !== 'string' || !(scene ? SCENE_KEY : CONTROL_KEY).test(raw.key)) return null;
  return {
    scene,
    key: raw.key,
    axis: raw.axis === 0 || raw.axis === 1 ? raw.axis : -1,
    label: typeof raw.label === 'string' ? raw.label.trim().slice(0, 64) : '',
    on: raw.on !== false,
    ...animSettings(raw),
  };
}
export const animId = (a) => a.scene + '|' + a.key + '|' + (a.axis ?? -1);

export function validateAnimations(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : [])
    .map(cleanAnimation)
    .filter((a) => a && !seen.has(animId(a)) && seen.add(animId(a)))
    .slice(0, MAX_ANIMATIONS);
}

function ease(kind, p) {
  switch (kind) {
    case 'smooth':
      return p * p * (3 - 2 * p);
    case 'in':
      return p * p;
    case 'out':
      return 1 - (1 - p) * (1 - p);
    case 'steps':
      return Math.min(3, Math.floor(p * 4)) / 3;
    default:
      return p;
  }
}
// Repeatable random value 0..1 for step n of one animation.
function pick(seed, n) {
  let h = 2166136261 ^ n;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Position on the parameter (0..1) after `cycles` durations. */
export function animValue(a, cycles) {
  const c = Math.max(0, cycles);
  const frac = c - Math.floor(c);
  let p;
  if (a.mode === 'once') p = ease(a.ease, Math.min(1, c));
  else if (a.mode === 'pingpong') {
    const q = c % 2;
    p = ease(a.ease, q < 1 ? q : 2 - q);
  } else if (a.mode === 'random') {
    const n = Math.floor(c),
      seed = animId(a),
      next = pick(seed, n + 1);
    // Steps jump to each new value; every other easing glides to it.
    p = a.ease === 'steps' ? next : pick(seed, n) + (next - pick(seed, n)) * ease(a.ease, frac);
  } else p = ease(a.ease, frac);
  return a.from + (a.to - a.from) * p;
}

/**
 * Runs the animations. tick(list, seconds, beats) returns the ones with a value
 * now: [{ anim, value, running }]. A finished "once" holds its last value until
 * it is started again, switched off or stopped.
 */
export function createAnimationClock() {
  const started = new Map(); // animId → { s, b, start }
  let pending = [];
  let stopped = new Set();
  const begin = (test) => pending.push(test);
  return {
    cue: () => begin((a) => a.start === 'cue'),
    clip: () => begin((a) => a.start === 'clip'),
    play(id) {
      stopped.delete(id);
      begin((a) => animId(a) === id);
    },
    stop(id) {
      started.delete(id);
      stopped.add(id);
    },
    isStarted: (id) => started.has(id),
    reset() {
      started.clear();
      stopped = new Set();
      pending = [];
    },
    tick(list, seconds, beats) {
      const out = [];
      const tests = pending;
      pending = [];
      const live = new Set();
      for (const a of list) {
        const id = animId(a);
        live.add(id);
        if (!a.on) {
          started.delete(id);
          stopped.delete(id);
          continue;
        }
        // Choosing another way to start waits for that, rather than running on.
        if (started.has(id) && started.get(id).start !== a.start) started.delete(id);
        if (tests.some((t) => t(a)) || (a.start === 'free' && !started.has(id) && !stopped.has(id))) {
          started.set(id, { s: seconds, b: beats, start: a.start });
          stopped.delete(id);
        }
        const at = started.get(id);
        if (!at) continue;
        const inBeats = a.unit === 'beats';
        // Locked to the beat: the phase comes from the beat count itself, so
        // every animation of the same length turns over together.
        const locked = inBeats && a.lock && a.mode !== 'once';
        const from = locked ? 0 : inBeats ? at.b : at.s;
        const cycles = ((inBeats ? beats : seconds) - from) / a.duration;
        out.push({ anim: a, value: animValue(a, cycles), running: a.mode !== 'once' || cycles < 1 });
      }
      for (const id of started.keys()) if (!live.has(id)) started.delete(id);
      return out;
    },
  };
}
