// Automation lanes, timeline markers and sounds that belong to cues. Pure logic.
//
// Points and markers are stored with the cue they fall in, at seconds into its
// hold, so moving, copying or undoing a cue takes them along. For playing and
// drawing they are laid out on the show's own time (cueStarts).
import { TAKE_ID } from './control-moves.js';
import { TARGET, TARGETS } from './performance-model.js';
import { cueSpan } from './show-flow.js';
import { cleanGlide } from './overlay-glide.js';

export const LANE_TARGETS = TARGETS;
export const LANE_EASES = [
  ['linear', 'Straight'],
  ['smooth', 'Smooth'],
  ['in', 'Slow start'],
  ['out', 'Slow end'],
  ['hold', 'Step'],
];
export const MARK_ACTIONS = [
  ['', 'Just a marker'],
  ['hold', 'Wait for Go'],
  ['jump', 'Jump to a marker'],
  ['stop', 'Stop the list'],
];
export const MAX_POINTS = 200; // per target and cue
export const MAX_MARKS = 200; // per cue
const EASE = new Set(LANE_EASES.map(([id]) => id));
const ACTION = new Set(MARK_ACTIONS.map(([id]) => id));
const round = (x) => Math.round(x * 1000) / 1000;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// The `auto`, `marks` and `sound` fields of a cue, checked.
export function readCueLanes(c) {
  const out = {};
  if (c.auto !== undefined) {
    if (!c.auto || typeof c.auto !== 'object' || Array.isArray(c.auto)) throw new Error('Invalid cue automation.');
    const auto = {};
    for (const [target, points] of Object.entries(c.auto)) {
      const t = TARGET.get(target);
      if (!t || !Array.isArray(points) || points.length > MAX_POINTS) throw new Error('Invalid cue automation.');
      const list = points.map((p) => {
        if (!p || !(p.t >= 0 && p.t <= 3600) || !Number.isFinite(p.v) || (p.ease !== undefined && !EASE.has(p.ease)))
          throw new Error('Invalid automation point.');
        return point(p.t, clamp(p.v, t.min, t.max), p.ease);
      });
      if (list.length) auto[target] = list.sort((a, b) => a.t - b.t);
    }
    if (Object.keys(auto).length) out.auto = auto;
  }
  if (c.marks !== undefined) {
    if (!Array.isArray(c.marks) || c.marks.length > MAX_MARKS) throw new Error('Invalid timeline markers.');
    const marks = c.marks.map(cleanMark).sort((a, b) => a.t - b.t);
    if (marks.length) out.marks = marks;
  }
  if (c.sound !== undefined) out.sound = cleanSound(c.sound);
  // A take of the control recorder that starts with this cue.
  if (c.moves !== undefined) {
    if (typeof c.moves !== 'string' || !TAKE_ID.test(c.moves)) throw new Error('Invalid control take.');
    out.moves = c.moves;
  }
  // Where the overlays stand in this cue.
  const glide = cleanGlide(c.glide);
  if (glide) out.glide = glide;
  return out;
}
function point(t, v, ease) {
  const p = { t: round(t), v: round(v) };
  if (ease && ease !== 'linear') p.ease = ease;
  return p;
}
function cleanMark(m) {
  const name = typeof m?.name === 'string' ? m.name.trim().slice(0, 72) : '';
  if (!m || !(m.t >= 0 && m.t <= 3600) || (m.action !== undefined && !ACTION.has(m.action))) throw new Error('Invalid timeline marker.');
  const out = { t: round(m.t), name };
  if (m.action) out.action = m.action;
  if (m.action === 'jump') {
    out.to = typeof m.to === 'string' ? m.to.trim().slice(0, 72) : '';
    if (m.times !== undefined) {
      if (!Number.isInteger(m.times) || m.times < 1 || m.times > 999) throw new Error('Invalid marker jump.');
      out.times = m.times;
    }
  }
  return out;
}
export function cleanSound(s) {
  if (!s || typeof s !== 'object' || !/^[0-9a-f]{64}$/.test(s.hash) || !(s.duration > 0)) throw new Error('Invalid cue sound.');
  const num = (v, lo, hi, d) => {
    if (v === undefined) return d;
    if (!(v >= lo && v <= hi)) throw new Error('Invalid cue sound.');
    return round(v);
  };
  const out = { hash: s.hash, name: String(s.name || 'Sound').slice(0, 128), duration: round(s.duration) };
  const level = num(s.level, 0, 2, 1),
    from = num(s.from, 0, 36000, 0),
    fadeIn = num(s.fadeIn, 0, 60, 0),
    fadeOut = num(s.fadeOut, 0, 60, 0.5);
  if (level !== 1) out.level = level;
  if (from) out.from = from;
  if (fadeIn) out.fadeIn = fadeIn;
  if (fadeOut !== 0.5) out.fadeOut = fadeOut;
  if (s.loop === true) out.loop = true;
  // Carries on under the cues that follow until it ends or another sound starts.
  if (s.carry === true) out.carry = true;
  return out;
}

// ── On show time ──
// Everything laid out from the start of the list:
// { lanes: Map(target → [{ t, v, ease, cue, index }]), marks: [{ t, name, ..., cue, index }] }
export function layoutLanes(cues) {
  const lanes = new Map(),
    marks = [];
  let start = 0;
  cues.forEach((c, i) => {
    const span = cueSpan(cues, i);
    if (span) {
      for (const [target, points] of Object.entries(c.auto || {}))
        points.forEach((p, index) => {
          if (p.t > span) return; // The hold was shortened; the point waits behind it.
          if (!lanes.has(target)) lanes.set(target, []);
          lanes.get(target).push({ ...p, t: start + p.t, cue: i, index });
        });
      (c.marks || []).forEach((m, index) => {
        if (m.t < span) marks.push({ ...m, t: start + m.t, cue: i, index });
      });
    }
    start += span;
  });
  return { lanes, marks };
}
const EASES = {
  linear: (x) => x,
  smooth: (x) => x * x * (3 - 2 * x),
  in: (x) => x * x,
  out: (x) => 1 - (1 - x) * (1 - x),
  hold: () => 0,
};
/** A lane's value at show time t: held before the first point and after the last. */
export function laneValue(points, t) {
  if (!points?.length) return null;
  if (t <= points[0].t) return points[0].v;
  const last = points.at(-1);
  if (t >= last.t) return last.v;
  let lo = 0,
    hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo],
    b = points[hi];
  if (b.t <= a.t) return b.v;
  return a.v + (b.v - a.v) * EASES[a.ease || 'linear']((t - a.t) / (b.t - a.t));
}

// ── Editing ──
/** Which cue holds show time t, and how far into it. */
export function cueAtTime(cues, t) {
  let start = 0,
    last = null;
  for (let i = 0; i < cues.length; i++) {
    const span = cueSpan(cues, i);
    if (!span) continue;
    last = { cue: i, at: span };
    if (t < start + span) return { cue: i, at: Math.max(0, t - start) };
    start += span;
  }
  return last;
}
/** Replaces one lane with points on show time: [{ t, v, ease }]. */
export function writeLane(cues, target, points) {
  const t = TARGET.get(target);
  const kept = cues.map((c, i) => (c.auto?.[target] || []).filter((p) => !cueSpan(cues, i) || p.t > cueSpan(cues, i)));
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    const at = cueAtTime(cues, p.t);
    if (at) kept[at.cue].push(point(at.at, clamp(p.v, t.min, t.max), p.ease));
  }
  if (kept.some((list) => list.length > MAX_POINTS)) throw new Error('A cue holds up to ' + MAX_POINTS + ' points for one control.');
  cues.forEach((c, i) => {
    const auto = { ...c.auto };
    if (kept[i].length) auto[target] = kept[i].sort((a, b) => a.t - b.t);
    else delete auto[target];
    if (Object.keys(auto).length) c.auto = auto;
    else delete c.auto;
  });
}
export function addMark(cues, t, mark = {}) {
  const at = cueAtTime(cues, t);
  if (!at) return null;
  const c = cues[at.cue];
  if ((c.marks?.length || 0) >= MAX_MARKS) throw new Error('A cue holds up to ' + MAX_MARKS + ' markers.');
  const m = cleanMark({ name: '', ...mark, t: Math.min(at.at, Math.max(0, c.seconds - 0.001)) });
  c.marks = [...(c.marks || []), m].sort((a, b) => a.t - b.t);
  return { cue: at.cue, index: c.marks.indexOf(m) };
}
export function removeMark(cues, { cue, index }) {
  const list = (cues[cue]?.marks || []).filter((_, i) => i !== index);
  if (list.length) cues[cue].marks = list;
  else delete cues[cue].marks;
}
// Reshapes the points of a selection. `shape` is louder, softer, flip or reverse.
export function reshape(points, shape, target) {
  if (!points.length) return points;
  const { min, max } = TARGET.get(target);
  const mean = points.reduce((s, p) => s + p.v, 0) / points.length;
  const first = Math.min(...points.map((p) => p.t)),
    last = Math.max(...points.map((p) => p.t));
  const by = {
    louder: (p) => ({ ...p, v: mean + (p.v - mean) * 1.25 }),
    softer: (p) => ({ ...p, v: mean + (p.v - mean) * 0.8 }),
    flip: (p) => ({ ...p, v: 2 * mean - p.v }),
    reverse: (p) => ({ ...p, t: first + last - p.t }),
  }[shape];
  return points.map(by).map((p) => ({ ...p, v: round(clamp(p.v, min, max)) })).sort((a, b) => a.t - b.t);
}

// ── Playing ──
/** Reports the markers that playback runs over: pass(t, marks) → [mark]. A jump or a locate is not a pass. */
export function createMarkWatch() {
  let before = null;
  return {
    pass(t, marks) {
      const from = before;
      before = t;
      if (from === null || t <= from || t - from > 1) return [];
      return marks.filter((m) => m.t > from && m.t <= t);
    },
    /** After a jump or a take: markers at exactly this moment still count. */
    reset(t = null) {
      before = t === null ? null : t - 1e-6;
    },
  };
}
/** The marker a jump goes to, by name, else null. */
export const findMark = (marks, name) => marks.find((m) => m.name && m.name.toLowerCase() === String(name || '').trim().toLowerCase()) || null;

/** What a sound should be doing `elapsed` seconds into its cue: { at, level } or null once it is over. */
export function soundAt(sound, elapsed) {
  const from = sound.from || 0,
    length = Math.max(0.01, sound.duration - from);
  if (elapsed < 0 || (!sound.loop && elapsed >= length)) return null;
  const at = from + (sound.loop ? elapsed % length : elapsed);
  let level = sound.level ?? 1;
  if (sound.fadeIn) level *= Math.min(1, elapsed / sound.fadeIn);
  const out = sound.fadeOut ?? 0.5;
  if (!sound.loop && out) level *= Math.min(1, (length - elapsed) / out);
  return { at, level };
}

/** Moves automation and markers from one cue list to another at the same show times; a sound stays on the first cue. */
export function carryLanes(from, to) {
  const { lanes, marks } = layoutLanes(from);
  const sound = from[0]?.sound;
  for (const c of to) for (const k of ['auto', 'marks', 'sound']) delete c[k];
  for (const [target, points] of lanes) writeLane(to, target, points);
  const end = to.reduce((s, _, i) => s + cueSpan(to, i), 0);
  for (const { t, cue, index, ...mark } of marks) if (t < end) addMark(to, t, mark);
  if (sound && to[0]) to[0].sound = sound;
  return to;
}
