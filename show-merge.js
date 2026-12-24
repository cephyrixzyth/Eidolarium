// Combining two people's changes to one show (live-show.js). Pure logic.
//
// diff(a, b) lists what turns one show into the other, as shared_shows.py takes
// it. merge3(base, mine, theirs) is for when both sides changed something since
// `base`: everything only one side touched is kept, and where both changed the
// very same value, mine stands, because it is the later one to be sent.

import { cueScenes } from './cue-outputs.js';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

// ── Changes ──
function ends(a, b, equal) {
  const top = Math.min(a.length, b.length);
  let head = 0,
    tail = 0;
  while (head < top && equal(a[head], b[head])) head++;
  while (tail < top - head && equal(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
  return [head, tail];
}
const unit = (x, y) => x === y;
export function diff(a, b, path = [], out = []) {
  if (same(a, b)) return out;
  if (isObject(a) && isObject(b)) {
    for (const k of Object.keys(a)) if (!Object.hasOwn(b, k)) out.push({ p: [...path, k], x: 1 });
    for (const k of Object.keys(b)) {
      if (Object.hasOwn(a, k)) diff(a[k], b[k], [...path, k], out);
      else out.push({ p: [...path, k], v: b[k] });
    }
  } else if (Array.isArray(a) && Array.isArray(b)) {
    const [head, tail] = ends(a, b, same);
    if (a.length === b.length) for (let i = head; i < a.length - tail; i++) diff(a[i], b[i], [...path, i], out);
    else out.push({ p: path, at: head, del: a.length - head - tail, add: b.slice(head, b.length - tail) });
  } else if (typeof a === 'string' && typeof b === 'string' && b.length > 64) {
    const [head, tail] = ends(a, b, unit);
    out.push({ p: path, at: head, del: a.length - head - tail, ins: b.slice(head, b.length - tail) });
  } else out.push({ p: path, v: b });
  return out;
}
function applyOp(node, path, op) {
  if (!path.length) {
    if ('v' in op) return op.v;
    if ('ins' in op) return node.slice(0, op.at) + op.ins + node.slice(op.at + op.del);
    return [...node.slice(0, op.at), ...op.add, ...node.slice(op.at + op.del)];
  }
  const [key, ...rest] = path;
  const copy = Array.isArray(node) ? [...node] : { ...node };
  if (!rest.length && op.x) delete copy[key];
  else copy[key] = applyOp(copy[key], rest, op);
  return copy;
}
/** A copy of `doc` with the changes made; what they do not touch is shared with `doc`. */
export const applyOps = (doc, ops) => ops.reduce((d, op) => applyOp(d, op.p, op), doc);

// ── Lists ──
// Which entry of `base` each entry of `side` is, or -1 for a new one. Cues have
// no ids, so they are recognised by what is in them.
function likeness(a, b) {
  if (!isObject(a) || !isObject(b)) return same(a, b) ? 1 : 0;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let equal = 0,
    all = 0;
  for (const k of keys) {
    const weight = k === 'scene' ? 3 : 1;
    all += weight;
    if (same(a[k], b[k])) equal += weight;
  }
  return all ? equal / all : 1;
}
export function align(base, side) {
  const from = new Array(side.length).fill(-1),
    used = new Set();
  const pair = (i, k) => {
    from[i] = k;
    used.add(k);
  };
  const [head, tail] = ends(base, side, same);
  for (let i = 0; i < head; i++) pair(i, i);
  for (let i = 1; i <= tail; i++) pair(side.length - i, base.length - i);
  // Moved without a change.
  const byText = new Map();
  base.forEach((v, k) => {
    if (used.has(k)) return;
    const text = JSON.stringify(v);
    if (!byText.has(text)) byText.set(text, []);
    byText.get(text).push(k);
  });
  side.forEach((v, i) => {
    if (from[i] >= 0) return;
    const k = byText.get(JSON.stringify(v))?.shift();
    if (k !== undefined) pair(i, k);
  });
  // Changed: the most alike first, the nearest among equals.
  const left = side.map((_, i) => i).filter((i) => from[i] < 0),
    free = base.map((_, k) => k).filter((k) => !used.has(k));
  if (left.length === free.length) left.forEach((i, n) => pair(i, free[n]));
  else {
    const pairs = [];
    for (const i of left) for (const k of free) pairs.push([likeness(side[i], base[k]), -Math.abs(i - k), i, k]);
    pairs.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    for (const [score, , i, k] of pairs) if (score >= 0.5 && from[i] < 0 && !used.has(k)) pair(i, k);
  }
  return from;
}
const idsOf = (list) => {
  const ids = list.map((v) => (isObject(v) && (typeof v.id === 'string' || typeof v.id === 'number') ? v.id : null));
  return ids.includes(null) || new Set(ids).size !== ids.length ? null : ids;
};
function keysOf(base, mine, theirs, plain = (v) => v) {
  const ids = [base, mine, theirs].map(idsOf);
  if (ids.every(Boolean)) return ids.map((list) => list.map((id) => 'id:' + id));
  const flat = base.map(plain);
  const name = (side, mark) => align(flat, side.map(plain)).map((k, i) => (k >= 0 ? 'b' + k : mark + i));
  return [base.map((_, k) => 'b' + k), name(mine, 'm'), name(theirs, 't')];
}
function mergeKeyed(base, mine, theirs, [kb, km, kt]) {
  const at = (keys, list) => new Map(keys.map((k, i) => [k, list[i]]));
  const B = at(kb, base),
    M = at(km, mine),
    T = at(kt, theirs);
  const value = new Map();
  for (const k of new Set([...km, ...kt])) {
    const b = B.get(k),
      inM = M.has(k),
      inT = T.has(k);
    if (inM && inT) value.set(k, merge3(b, M.get(k), T.get(k)));
    else if (!B.has(k)) value.set(k, inM ? M.get(k) : T.get(k));
    // One side took it out: it goes, unless the other side was working on it.
    else if (!same(b, inM ? M.get(k) : T.get(k))) value.set(k, inM ? M.get(k) : T.get(k));
  }
  // The order of whoever moved things; what the other side added goes after the same neighbour as there.
  const common = kb.filter((k) => M.has(k) && T.has(k));
  const moved = !same(km.filter((k) => common.includes(k)), common);
  const [lead, other] = moved ? [km, kt] : [kt, km];
  const order = lead.filter((k) => value.has(k));
  let before = -1;
  for (const k of other) {
    if (!value.has(k)) continue;
    const i = order.indexOf(k);
    if (i >= 0) before = i;
    else order.splice(++before, 0, k);
  }
  return { list: order.map((k) => value.get(k)), order };
}
function mergeList(base, mine, theirs) {
  const objects = [...base, ...mine, ...theirs].every(isObject);
  if (!objects) {
    // Corners, points and the like: place by place when nobody added or removed any.
    if (base.length === mine.length && base.length === theirs.length) return mine.map((v, i) => merge3(base[i], v, theirs[i]));
    return mine;
  }
  return mergeKeyed(base, mine, theirs, keysOf(base, mine, theirs)).list;
}

// ── Cue lists ──
// A cue names the cue it jumps to by its place, so places are turned into the
// cues they stand for while the lists are combined.
const withoutJump = ({ jump: _, ...cue }) => cue;
const named = (cues, keys) => cues.map((c) => (c.jump === undefined ? c : { ...c, jump: keys[c.jump] ?? null }));
export function mergeCues(base = [], mine = [], theirs = []) {
  const keys = keysOf(base, mine, theirs, withoutJump);
  // The same list twice: what is new in it is one cue, not one from each side.
  if (same(mine, theirs)) keys[2] = keys[1];
  const { list, order } = mergeKeyed(named(base, keys[0]), named(mine, keys[1]), named(theirs, keys[2]), keys);
  const place = new Map(order.map((k, i) => [k, i]));
  const cues = list.map((c) => {
    if (c.jump === undefined) return c;
    const to = place.get(c.jump);
    if (to !== undefined) return { ...c, jump: to };
    const { jump: _, jumpTimes: __, ...rest } = c;
    return rest;
  });
  const follow = (side) => (i) => place.get(side[i]) ?? -1;
  return { cues, fromBase: follow(keys[0]), fromMine: follow(keys[1]), fromTheirs: follow(keys[2]), keys };
}

// ── Text ──
/** Two edits of one text. Both are kept when they are in different places. */
export function mergeText(base, mine, theirs) {
  if (mine === theirs) return mine;
  const [mh, mt] = ends(base, mine, unit),
    [th, tt] = ends(base, theirs, unit);
  const m = { from: mh, to: base.length - mt, text: mine.slice(mh, mine.length - mt) },
    t = { from: th, to: base.length - tt, text: theirs.slice(th, theirs.length - tt) };
  const [a, b] = m.from < t.from || (m.from === t.from && m.to <= t.to) ? [m, t] : [t, m];
  if (a.to <= b.from) return base.slice(0, a.from) + a.text + base.slice(a.to, b.from) + b.text + base.slice(b.to);
  // Each side changed several places: line by line.
  const lines = (s) => s.split('\n');
  const B = lines(base),
    M = lines(mine),
    T = lines(theirs);
  if (B.length < 2 || B.length > 4000 || M.length > 4000 || T.length > 4000) return mine;
  const inM = kept(B, M),
    inT = kept(B, T);
  const out = [];
  let b0 = 0,
    m0 = 0,
    t0 = 0;
  for (let k = 0; k <= B.length; k++) {
    if (k < B.length && (inM[k] < 0 || inT[k] < 0)) continue;
    const m1 = k < B.length ? inM[k] : M.length,
      t1 = k < B.length ? inT[k] : T.length;
    const was = B.slice(b0, k),
      my = M.slice(m0, m1),
      their = T.slice(t0, t1);
    if (was.length === my.length && was.length === their.length) out.push(...my.map((l, i) => (l === was[i] ? their[i] : l)));
    else out.push(...(same(was, my) ? their : my));
    if (k < B.length) out.push(B[k]);
    b0 = k + 1;
    m0 = m1 + 1;
    t0 = t1 + 1;
  }
  return out.join('\n');
}
// For each line of `a`, where it is in `b`, or -1 (longest common subsequence).
function kept(a, b) {
  const at = new Array(a.length).fill(-1);
  const [head, tail] = ends(a, b, unit);
  for (let i = 0; i < head; i++) at[i] = i;
  for (let i = 1; i <= tail; i++) at[a.length - i] = b.length - i;
  const n = a.length - head - tail,
    m = b.length - head - tail;
  if (!n || !m || n * m > 4e6) return at;
  const w = m + 1,
    len = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      len[i * w + j] = a[head + i] === b[head + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[head + i] === b[head + j]) at[head + i++] = head + j++;
    else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
    else j++;
  }
  return at;
}

// ── Everything ──
export function merge3(base, mine, theirs) {
  if (same(mine, theirs) || same(base, theirs)) return mine;
  if (same(base, mine)) return theirs;
  // Taken out by one side and changed by the other: the work stays.
  if (mine === undefined) return theirs;
  if (theirs === undefined) return mine;
  if (isObject(mine) && isObject(theirs)) {
    const b = isObject(base) ? base : {},
      out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const [x, y, z] = [b, mine, theirs].map((o) => (Object.hasOwn(o, k) ? o[k] : undefined));
      const v = k === 'cues' && Array.isArray(y) && Array.isArray(z) ? mergeCues(x, y, z).cues : merge3(x, y, z);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) return mergeList(Array.isArray(base) ? base : [], mine, theirs);
  if (typeof base === 'string' && typeof mine === 'string' && typeof theirs === 'string' && Math.max(mine.length, theirs.length) > 64)
    return mergeText(base, mine, theirs);
  return mine;
}

const scenesUsed = (show) => [show.scene, ...cueScenes([show.cues || [], ...(show.timelines || []).map((t) => t.cues || [])].flat())];
/**
 * Two versions of a whole show that both came from `base`. Returns the show and
 * `cueNow(i)`: where cue i of mine is now, or -1.
 */
export function mergeShow(base, mine, theirs) {
  const cues = mergeCues(base.cues, mine.cues, theirs.cues);
  // The idle and interlude cues are places in the list too.
  const flowOf = (show, now) => {
    if (!isObject(show.flow)) return undefined;
    const flow = { ...show.flow };
    for (const key of ['idle', 'interlude']) {
      if (!flow[key]) continue;
      const to = now(flow[key].cue);
      if (to >= 0) flow[key] = { ...flow[key], cue: to };
      else delete flow[key];
    }
    return flow;
  };
  const out = merge3({ ...base, cues: [], flow: undefined }, { ...mine, cues: [], flow: undefined }, { ...theirs, cues: [], flow: undefined });
  delete out.flow;
  out.cues = cues.cues;
  const flow = merge3(flowOf(base, cues.fromBase), flowOf(mine, cues.fromMine), flowOf(theirs, cues.fromTheirs));
  if (flow && Object.keys(flow).length) out.flow = flow;
  // A scene one side removed while the other put it in a cue comes back.
  if (Array.isArray(out.assets)) {
    const have = new Set(out.assets.map((a) => a.id));
    for (const id of new Set(scenesUsed(out))) {
      if (typeof id !== 'string' || !id.startsWith('user-') || have.has(id)) continue;
      const asset = [mine, theirs, base].flatMap((s) => s.assets || []).find((a) => a.id === id);
      if (asset) out.assets = [...out.assets, asset];
    }
  }
  return { show: out, cueNow: cues.fromMine };
}
