// Nested timelines: a list of cues that plays inside one cue of the show. The
// cue that holds it keeps its own place, hold time and transition; while it runs,
// the looks, sends, sounds and automation of the inner cues follow its clock.
// Timelines are kept in the show beside the cue list, so one timeline can be
// played from several cues, and a timeline can hold others.
// Pure logic, unit tested in Node; app.js plays them, nested-ui.js edits them.
import { cueSpan, followMoves, isGrouped } from './show-flow.js';
import { layoutLanes } from './show-lanes.js';

export const MAX_TIMELINES = 64;
export const MAX_DEPTH = 4; // a timeline in a timeline in a timeline in a timeline
export const MAX_CUES = 256;
export const MAX_SECONDS = 3600; // the longest hold of a cue
export const NEST_ENDS = [
  ['loop', 'Starts again from its top'],
  ['hold', 'Stays on its last look'],
];
const ID = /^tl-[a-z0-9]{1,16}$/;
const SONG_KEYS = ['song', 'songEnd', 'songNote', 'songClock'];

/** The `nested` field of a stored cue, checked (used by readCueOptions). */
export function readNested(c) {
  if (c.nested === undefined) return {};
  const n = c.nested;
  if (!n || typeof n !== 'object' || !ID.test(n.id) || (n.end !== undefined && !NEST_ENDS.some(([id]) => id === n.end)))
    throw new Error('Invalid nested timeline.');
  return { nested: { id: n.id, ...(n.end === 'hold' && { end: 'hold' }) } };
}

/** The show's timelines, checked. readCue(raw) checks one cue. */
export function readTimelines(raw, readCue) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_TIMELINES) throw new Error('Invalid nested timelines.');
  const seen = new Set();
  return raw.map((t) => {
    if (!t || !ID.test(t.id) || seen.has(t.id) || typeof t.name !== 'string' || t.name.length > 72 || !Array.isArray(t.cues) || t.cues.length > MAX_CUES)
      throw new Error('Invalid nested timeline.');
    seen.add(t.id);
    return { id: t.id, name: t.name.trim() || 'Timeline', cues: t.cues.map(readCue) };
  });
}
const tidy = (s) => Math.round(s * 100) / 100;
const byId = (timelines, id) => timelines.find((t) => t.id === id);
const inside = (t) => [...new Set(t.cues.flatMap((c) => (c.nested ? [c.nested.id] : [])))];

/** Takes out nesting that cannot play: a timeline that is gone, one that holds itself,
 * or one too deep. Two people can make those together without either doing it alone. */
export function untangle(cues, timelines) {
  for (const list of [cues, ...timelines.map((t) => t.cues)]) for (const c of list) if (c.nested && !byId(timelines, c.nested.id)) delete c.nested;
  const cut = (t, id) => t.cues.forEach((c) => c.nested?.id === id && delete c.nested);
  const walk = (t, path) => {
    for (const id of inside(t)) {
      if (path.includes(id) || path.length >= MAX_DEPTH) cut(t, id);
      else walk(byId(timelines, id), [...path, id]);
    }
  };
  for (const t of timelines) walk(t, [t.id]);
}

/** Whether untangle() would have to take something out. */
export function tangled(cues, timelines) {
  const trial = structuredClone({ cues, timelines });
  const count = () => everyCue(trial.cues, trial.timelines).filter((c) => c.nested).length;
  const before = count();
  untangle(trial.cues, trial.timelines);
  return count() < before;
}

const depth = (timelines, id) => 1 + Math.max(0, ...inside(byId(timelines, id)).map((k) => depth(timelines, k)));
const above = (timelines, id) => 1 + Math.max(0, ...timelines.filter((t) => inside(t).includes(id)).map((t) => above(timelines, t.id)));
const holds = (timelines, id, other) => id === other || inside(byId(timelines, id)).some((k) => holds(timelines, k, other));
/** Whether timeline `id` may be played by a cue of timeline `into` (null: the cue list). */
export function canNest(timelines, id, into = null) {
  if (!byId(timelines, id)) return false;
  if (into === null) return true;
  return !holds(timelines, id, into) && above(timelines, into) + depth(timelines, id) <= MAX_DEPTH;
}
/** Every look a cue shows: itself, or all the cues inside it. */
export function looksIn(cue, timelines, deep = 0) {
  const t = cue.nested && deep < MAX_DEPTH && byId(timelines, cue.nested.id);
  return t ? t.cues.flatMap((c) => looksIn(c, timelines, deep + 1)) : [cue];
}
/** How many cues play timeline `id`. */
export const usesOf = (id, cues, timelines) => [cues, ...timelines.map((t) => t.cues)].flat().filter((c) => c.nested?.id === id).length;
export const everyCue = (cues, timelines) => [...cues, ...timelines.flatMap((t) => t.cues)];
export const lengthOf = (t) => tidy(t.cues.reduce((sum, _, i) => sum + cueSpan(t.cues, i), 0));

/** What plays `elapsed` seconds into a cue: the innermost cue, with
 * { cue, elapsed, left, index, timeline, key, path }; `key` changes with every inner cue
 * and every round, `left` is how long this one goes on. Null for a cue without a timeline. */
export function locateNested(cue, elapsed, timelines) {
  let found = null,
    key = '',
    left = Infinity;
  const path = [];
  while (cue?.nested && path.length < MAX_DEPTH) {
    const t = byId(timelines, cue.nested.id);
    const total = t ? lengthOf(t) : 0;
    if (!total) break;
    const stays = cue.nested.end === 'hold';
    elapsed += cue.from || 0;
    const round = stays ? 0 : Math.floor(Math.max(0, elapsed) / total);
    let at = Math.max(0, elapsed) - round * total;
    let index = -1;
    for (let i = 0; i < t.cues.length; i++) {
      const span = cueSpan(t.cues, i);
      if (!span) continue;
      if (index >= 0) at -= cueSpan(t.cues, index);
      index = i;
      if (at < span) break;
    }
    const last = stays && at >= t.cues[index].seconds;
    cue = t.cues[index];
    elapsed = at;
    left = Math.min(left, last ? Infinity : cue.seconds - at);
    key += '/' + t.id + ':' + round + ':' + index;
    path.push({ timeline: t, index, elapsed: at });
    found = { cue, elapsed, left, index, timeline: t, key, path };
  }
  return found;
}
/** The look a cue starts with: its own, or that of the first cue inside it. */
export const frontOf = (cue, timelines) => locateNested(cue, 0, timelines)?.cue || cue;

/** The automation inside a running cue: a list of [target, points, seconds], outer first. */
export function nestedLanes(hit, laid = layoutLanes) {
  const out = [];
  for (const { timeline, index, elapsed } of hit?.path || []) {
    const { lanes } = laid(timeline.cues);
    if (!lanes.size) continue;
    let at = elapsed;
    for (let i = 0; i < index; i++) at += cueSpan(timeline.cues, i);
    for (const [target, points] of lanes) out.push([target, points, at]);
  }
  return out;
}

/** The inner cues of one cue on its own time, for drawing: [{ t, seconds, index }]. */
export function innerBlocks(cue, timelines, most = 400) {
  const t = cue.nested && byId(timelines, cue.nested.id);
  const total = t ? lengthOf(t) : 0;
  const out = [];
  if (!total) return out;
  for (let start = -(cue.from || 0); start < cue.seconds && out.length < most; start += total) {
    let at = start;
    t.cues.forEach((_, index) => {
      const span = cueSpan(t.cues, index);
      if (span && at < cue.seconds && at + span > 0) out.push({ t: Math.max(0, at), seconds: Math.min(at + span, cue.seconds) - Math.max(0, at), index });
      at += span;
    });
    if (cue.nested.end === 'hold') {
      if (at < cue.seconds && out.length) out.at(-1).seconds = cue.seconds - out.at(-1).t;
      break;
    }
  }
  return out;
}

export const newTimelineId = (random = Math.random) => 'tl-' + (random().toString(36).slice(2, 10) || '0');

/** Puts cues `from` to `to` of a list into a new timeline that one cue plays.
 * Returns { cues, timeline, order }: the new list, and which old cue each of its cues was. */
export function nestCues(cues, from, to, { name = '', id = newTimelineId() } = {}) {
  if (!cues[from] || !cues[to] || from > to) throw new Error('Choose cues that are in the list, the first one first.');
  if (isGrouped(cues, from)) throw new Error('Cue ' + (from + 1) + ' runs with the cue above it. Start from that one.');
  while (cues[to + 1]?.group) to++; // What runs with the last cue comes along.
  const inner = structuredClone(cues.slice(from, to + 1));
  followMoves(inner, null, cues.map((_, i) => i).slice(from, to + 1));
  const total = lengthOf({ cues: inner });
  if (!total) throw new Error('These cues only play when called, so there is nothing to put on a timeline.');
  if (total > MAX_SECONDS) throw new Error('A cue lasts up to an hour, and these cues are longer than that together.');
  const first = inner.find((_, i) => cueSpan(inner, i)),
    last = inner.findLast((_, i) => cueSpan(inner, i));
  const parent = { scene: first.scene, controls: { ...first.controls }, seconds: total, label: name || inner[0].song || inner[0].label || 'Timeline', nested: { id } };
  // How it comes in is up to the first cue, how it moves on to the last one.
  for (const key of ['fade', 'curve', 'transition', 'preWait', 'color']) if (first[key] !== undefined) parent[key] = first[key];
  if (last.advance === 'manual') parent.advance = 'manual';
  for (const key of SONG_KEYS) {
    if (inner[0][key] === undefined) continue;
    parent[key] = inner[0][key];
    delete inner[0][key];
  }
  const order = cues.map((_, i) => i).filter((i) => i <= from || i > to);
  const out = order.map((i) => (i === from ? parent : cues[i]));
  return { cues: out, timeline: { id, name: parent.label, cues: inner }, order };
}

/** Puts the cues of a nested timeline back in the list in place of cue `index`.
 * Returns { cues, order }; the timeline itself is left alone. */
export function unpackCue(cues, index, timelines) {
  const cue = cues[index];
  const t = cue?.nested && byId(timelines, cue.nested.id);
  if (!t?.cues.length) throw new Error('There is nothing on this timeline yet.');
  if (cues.length - 1 + t.cues.length > MAX_CUES) throw new Error('The cue list holds up to ' + MAX_CUES + ' cues.');
  const inner = structuredClone(t.cues);
  for (const c of inner) if (c.jump !== undefined) c.jump += index;
  const start = inner[0];
  delete start.group;
  // What the cue did on single outputs goes on for each of its cues, unless they do something else there.
  for (const o of cue.outputs || [])
    for (const c of inner) if (!c.outputs?.some((own) => own.n === o.n)) c.outputs = [...(c.outputs || []), { ...o }];
  for (const key of SONG_KEYS) if (cue[key] !== undefined) start[key] = cue[key];
  // Jumps of the cues around it follow their cue; a jump to this one goes to its first.
  const grow = inner.length - 1;
  const move = (i) => (i > index ? i + grow : i);
  const others = cues.map((c) => (c.jump === undefined ? c : { ...c, jump: move(c.jump) }));
  return { cues: [...others.slice(0, index), ...inner, ...others.slice(index + 1)], move };
}
