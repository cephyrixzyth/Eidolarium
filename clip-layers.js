// Clip layers: a grid of video loops beside the cue list that play over the
// running scene. A new grid has three layers of eight slots; layers and columns
// can be added (an imported Resolume composition brings its own). Each layer
// plays one clip at a time, drawn over the program with its own opacity and
// blend mode. A clip can start at once or on the next beat or bar. The grid is
// part of the show; which clips are playing is not.

import { validLabelColor } from './labels.js';
import { cleanKit, pieceOf } from './video-kit.js';
import { activeFx, cleanClipFx, createClipFx } from './clip-fx.js';

export const CLIP_LAYERS = 3; // a new grid's layers
export const CLIP_SLOTS = 8; // a new grid's columns
export const MAX_CLIP_LAYERS = 32;
export const MAX_CLIP_SLOTS = 32;
// Canvas blend modes, with the names the panel shows.
export const CLIP_BLENDS = [
  ['screen', 'Screen'],
  ['lighter', 'Add'],
  ['source-over', 'Normal'],
  ['multiply', 'Multiply'],
  ['overlay', 'Overlay'],
  ['difference', 'Difference'],
  ['lighten', 'Lighten'],
  ['darken', 'Darken'],
  ['exclusion', 'Exclusion'],
  ['color-dodge', 'Colour dodge'],
  ['color-burn', 'Colour burn'],
  ['hard-light', 'Hard light'],
  ['soft-light', 'Soft light'],
  ['hue', 'Hue'],
  ['saturation', 'Saturation'],
  ['color', 'Colour'],
  ['luminosity', 'Luminosity'],
];
// A layer can be a mask instead of a picture: its brightness decides how much shows below it.
export const CLIP_MASKS = [
  ['mask-one', 'Mask for the layer below'],
  ['mask-all', 'Mask for everything below'],
];
export const isMaskBlend = (blend) => CLIP_MASKS.some(([id]) => id === blend);
// Or it holds only effects, which change the picture below it. Its clips are not shown.
export const FX_LAYER = 'effects';
// Layers next to each other can be a group with its own opacity, effects and column launch.
// 'through': its layers blend with the picture below one by one. Any other blend puts the
// group together first and blends the result.
export const GROUP_BLENDS = [['through', 'Each layer by itself'], ...CLIP_BLENDS];
export const CLIP_LAUNCH = [
  ['now', 'At once'],
  ['beat', 'Next beat'],
  ['bar', 'Next bar'],
];
const HASH = /^[0-9a-f]{64}$/;

// Per-clip settings, edited in the clip inspector. Missing fields mean the default.
export const CLIP_TRIGGERS = [
  ['toggle', 'Toggle: tap again to stop'],
  ['normal', 'Normal: tap again to restart'],
  ['piano', 'Piano: plays while held'],
];
export const CLIP_FITS = [
  ['fill', 'Fill (crop to cover)'],
  ['fit', 'Fit (show all)'],
  ['stretch', 'Stretch'],
  ['original', 'Original size'],
];
export const CLIP_ENDS = [
  ['loop', 'Loop'],
  ['pingpong', 'Ping-pong'],
  ['hold', 'Play once, hold last frame'],
  ['stop', 'Play once, then stop'],
  ['next', 'Play once, then the next clip'],
];
export const CLIP_FROM = [
  ['in', 'Its in point'],
  ['resume', 'Where it stopped'],
  ['random', 'Anywhere'],
];
export const MAX_CLIP_BEATS = 256;
// Browsers play video between these speeds.
const MIN_RATE = 0.0625;
const MAX_RATE = 16;
// Picture-in-picture: a clip smaller than the frame sits at one of nine places.
export const CLIP_PLACES = [
  ['center', 'Centre'],
  ['tl', 'Top left'],
  ['t', 'Top'],
  ['tr', 'Top right'],
  ['l', 'Left'],
  ['r', 'Right'],
  ['bl', 'Bottom left'],
  ['b', 'Bottom'],
  ['br', 'Bottom right'],
];
export const CLIP_DEFAULTS = {
  trigger: 'toggle',
  launch: 'grid',
  speed: 1,
  beats: 0, // stretched to this many beats; 0 = plays at its own speed
  from: 'in',
  fit: 'fill',
  end: 'loop',
  opacity: 1,
  blend: 'layer',
  in: 0,
  out: 0, // 0 = the clip's end
  column: true, // false: a column launch leaves this clip alone
  size: 1, // picture-in-picture: share of the frame (1 = full frame)
  place: 'center',
};
const one = (list, v, fallback) => (list.some(([id]) => id === v) ? v : fallback);
export function cleanClipOptions(o = {}) {
  const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const out = {
    trigger: one(CLIP_TRIGGERS, o.trigger, CLIP_DEFAULTS.trigger),
    launch: o.launch === 'grid' ? 'grid' : one(CLIP_LAUNCH, o.launch, 'grid'),
    speed: num(o.speed, 0.1, 4, 1),
    beats: num(o.beats, 0, MAX_CLIP_BEATS, 0),
    from: one(CLIP_FROM, o.from, CLIP_DEFAULTS.from),
    fit: one(CLIP_FITS, o.fit, CLIP_DEFAULTS.fit),
    end: one(CLIP_ENDS, o.end, CLIP_DEFAULTS.end),
    opacity: num(o.opacity, 0, 1, 1),
    blend: o.blend === 'layer' ? 'layer' : one(CLIP_BLENDS, o.blend, 'layer'),
    in: num(o.in, 0, 86400, 0),
    out: num(o.out, 0, 86400, 0),
    column: o.column !== false,
    size: num(o.size, 0.1, 1, 1),
    place: one(CLIP_PLACES, o.place, 'center'),
  };
  if (out.out && out.out <= out.in) out.out = 0;
  const fx = cleanClipFx(o.fx);
  if (fx.length) out.fx = fx;
  const kit = cleanKit(o.kit);
  if (kit) out.kit = kit;
  return out;
}
// Only what differs from the defaults is saved with the show.
export function compactClipOptions(o) {
  const clean = cleanClipOptions(o),
    kept = {};
  for (const [k, v] of Object.entries(clean)) if (v !== CLIP_DEFAULTS[k]) kept[k] = v;
  return Object.keys(kept).length ? kept : undefined;
}

export const emptyClipLayer = (columns = CLIP_SLOTS) => ({ opacity: 1, blend: 'screen', slots: Array(columns).fill(null) });
export function defaultClipGrid(layers = CLIP_LAYERS, columns = CLIP_SLOTS) {
  return {
    launch: 'now',
    columns,
    layers: Array.from({ length: layers }, () => emptyClipLayer(columns)),
  };
}
export const gridColumns = (grid) => grid.layers[0]?.slots.length || CLIP_SLOTS;
// A copy of the grid with one more layer on top or one more column on the
// right, or null at the limit.
export function addClipLayer(grid) {
  if (grid.layers.length >= MAX_CLIP_LAYERS) return null;
  const next = structuredClone(grid);
  next.layers.push(emptyClipLayer(gridColumns(grid)));
  return next;
}
// Keeps the groups in the order of their layers. A group is one run of layers: layers
// further away leave it, and a group with no layers goes.
function tidyGroups(grid) {
  const found = new Map((grid.groups || []).map((g) => [g.id, g]));
  const kept = [];
  let last = '';
  for (const layer of grid.layers) {
    const group = found.get(layer.group);
    if (!group || (layer.group !== last && kept.includes(group))) delete layer.group;
    else if (!kept.includes(group)) kept.push(group);
    last = layer.group || '';
  }
  if (kept.length) grid.groups = kept;
  else delete grid.groups;
  return grid;
}
export const groupOf = (grid, layer) => {
  const id = grid.layers[layer]?.group;
  return id ? grid.groups?.find((g) => g.id === id) || null : null;
};
// The groups a layer can be in: its own and those of the layers beside it.
export function groupsNear(grid, layer) {
  return [...new Set([layer - 1, layer, layer + 1].map((i) => groupOf(grid, i)).filter(Boolean))];
}
// A copy of the grid with a layer put in a group, in a group of its own ('new') or in none ('').
export function setLayerGroup(grid, layer, id) {
  const next = structuredClone(grid);
  if (id === 'new') {
    let n = 1;
    while (next.groups?.some((g) => g.id === 'g' + n)) n++;
    id = 'g' + n;
    next.groups = [...(next.groups || []), { id, name: 'Group ' + n, opacity: 1, blend: 'through' }];
  }
  if (id) next.layers[layer].group = id;
  else delete next.layers[layer].group;
  return tidyGroups(next);
}
export function addClipColumn(grid) {
  if (gridColumns(grid) >= MAX_CLIP_SLOTS) return null;
  const next = structuredClone(grid);
  for (const layer of next.layers) layer.slots.push(null);
  next.columns = gridColumns(next);
  return next;
}
// Removes an empty layer (never the last one), or returns null.
export function removeClipLayer(grid, index) {
  if (grid.layers.length <= 1 || grid.layers[index]?.slots.some(Boolean)) return null;
  const next = structuredClone(grid);
  next.layers.splice(index, 1);
  return tidyGroups(next);
}
// Removes the rightmost column when every layer has it empty, or returns null.
export function removeClipColumn(grid) {
  const n = gridColumns(grid);
  if (n <= 1 || grid.layers.some((l) => l.slots[n - 1])) return null;
  const next = structuredClone(grid);
  for (const layer of next.layers) layer.slots.pop();
  next.columns = n - 1;
  return next;
}

// A clip asset as stored by media-assets.storeClip, or null.
function clipAsset(a) {
  if (!a || typeof a !== 'object' || typeof a.hash !== 'string' || !HASH.test(a.hash)) return null;
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  const asset = {
    name: String(a.name || 'Video').slice(0, 128),
    hash: a.hash,
    width: num(a.width),
    height: num(a.height),
    duration: num(a.duration),
    bytes: num(a.bytes),
  };
  if (validLabelColor(a.color)) asset.color = a.color;
  const opts = a.opts && typeof a.opts === 'object' ? compactClipOptions(a.opts) : undefined;
  if (opts) asset.opts = opts;
  return asset;
}

// Reads a saved grid, keeping what is valid and filling the rest with defaults,
// so an old show or a damaged entry never stops a show from opening.
export function validateClipGrid(data) {
  if (!data || typeof data !== 'object') return defaultClipGrid();
  const layers = Array.isArray(data.layers) ? data.layers.slice(0, MAX_CLIP_LAYERS) : [];
  // Shows saved before the grid could grow have no column count: eight.
  const columns = Number.isInteger(data.columns) ? Math.min(MAX_CLIP_SLOTS, Math.max(1, data.columns)) : CLIP_SLOTS;
  const grid = defaultClipGrid(layers.length || CLIP_LAYERS, columns);
  if (CLIP_LAUNCH.some(([id]) => id === data.launch)) grid.launch = data.launch;
  // An imported composition's size: clips are placed in a frame of that shape.
  if (Array.isArray(data.frame) && data.frame.length === 2 && data.frame.every((v) => Number.isInteger(v) && v >= 16 && v <= 16384)) grid.frame = [...data.frame];
  grid.layers.forEach((layer, i) => {
    const saved = layers[i];
    if (!saved || typeof saved !== 'object') return;
    if (Number.isFinite(saved.opacity)) layer.opacity = Math.min(1, Math.max(0, saved.opacity));
    if (CLIP_BLENDS.some(([id]) => id === saved.blend) || isMaskBlend(saved.blend) || saved.blend === FX_LAYER) layer.blend = saved.blend;
    const fx = cleanClipFx(saved.fx);
    if (fx.length) layer.fx = fx;
    if (typeof saved.name === 'string' && saved.name.trim()) layer.name = saved.name.trim().slice(0, 48);
    if (validLabelColor(saved.color)) layer.color = saved.color;
    if (typeof saved.group === 'string') layer.group = saved.group;
    const slots = Array.isArray(saved.slots) ? saved.slots : [];
    for (let k = 0; k < columns; k++) layer.slots[k] = clipAsset(slots[k]);
  });
  if (Array.isArray(data.groups)) grid.groups = data.groups.slice(0, MAX_CLIP_LAYERS).filter((g) => /^g\d{1,4}$/.test(g?.id)).map(cleanGroup);
  return tidyGroups(grid);
}
function cleanGroup(saved) {
  const group = {
    id: saved.id,
    name: (typeof saved.name === 'string' && saved.name.trim().slice(0, 48)) || 'Group ' + saved.id.slice(1),
    opacity: Number.isFinite(saved.opacity) ? Math.min(1, Math.max(0, saved.opacity)) : 1,
    blend: one(GROUP_BLENDS, saved.blend, 'through'),
  };
  if (saved.off === true) group.off = true;
  if (validLabelColor(saved.color)) group.color = saved.color;
  const fx = cleanClipFx(saved.fx);
  if (fx.length) group.fx = fx;
  return group;
}

export const gridIsEmpty = (grid) => grid.layers.every((l) => l.slots.every((s) => !s));

// Where a clip of size (w, h) lands to cover a W x H canvas.
export function coverRect(w, h, W, H) {
  return fitRect('fill', w, h, W, H);
}
// The box a clip fills: the whole frame, or a smaller one at its place with a 4% margin.
export function pipBox(size, place, W, H) {
  if (!(size < 1)) return [0, 0, W, H];
  const bw = W * size,
    bh = H * size,
    m = Math.min(W, H) * 0.04;
  const at = place === 'center' ? '' : String(place);
  const col = at.endsWith('l') ? 0 : at.endsWith('r') ? 2 : 1;
  const row = at.startsWith('t') ? 0 : at.startsWith('b') ? 2 : 1;
  const x = col === 0 ? m : col === 2 ? W - bw - m : (W - bw) / 2;
  const y = row === 0 ? m : row === 2 ? H - bh - m : (H - bh) / 2;
  return [x, y, bw, bh];
}
export function fitRect(fit, w, h, W, H) {
  if (!w || !h || fit === 'stretch') return [0, 0, W, H];
  const scale = fit === 'fit' ? Math.min(W / w, H / h) : fit === 'original' ? 1 : Math.max(W / w, H / h);
  const dw = w * scale,
    dh = h * scale;
  return [(W - dw) / 2, (H - dh) / 2, dw, dh];
}
// The part of a W x H canvas clips are placed in, and canvas pixels per clip pixel:
// the whole canvas, or the largest box of an imported composition's shape.
export function gridFrame(grid, W, H) {
  if (!grid.frame) return { x: 0, y: 0, w: W, h: H, scale: 1 };
  const [x, y, w, h] = fitRect('fit', ...grid.frame, W, H);
  return { x, y, w, h, scale: w / grid.frame[0] };
}
// What a playing clip should do at time t (seconds into the video) given its
// window [start, end) and end action. Returns { time, action } where action is
// 'play', 'hold', 'stop', 'next' or 'reverse'/'forward' for ping-pong turns.
export function clipStep(t, { start, end, mode, backward = false }) {
  if (mode === 'pingpong') {
    if (!backward && t >= end) return { time: end, action: 'reverse' };
    if (backward && t <= start) return { time: start, action: 'forward' };
    return { time: t, action: 'play' };
  }
  if (t < end) return { time: t, action: 'play' };
  if (mode === 'loop') return { time: start, action: 'loop' };
  return { time: end, action: mode };
}

// The speed that makes `length` seconds of video last `beats` beats.
export function beatRate(length, beats, bpm) {
  if (!(length > 0) || !(beats > 0) || !(bpm > 0)) return 1;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, (length * bpm) / (beats * 60)));
}
// How far a looping clip is behind (+) or ahead (-) of the beat, in seconds of video,
// by the shorter way round. at and due are places in the loop, 0 to length.
export function loopLag(at, due, length) {
  const lag = (((due - at) % length) + length) % length;
  return lag > length / 2 ? lag - length : lag;
}

// What a piece does at its end, in the words of clipStep.
const PIECE_ENDS = { once: 'stop', held: 'stop', freeze: 'hold', loop: 'loop', on: 'stop' };

// The playing side. `load(asset)` resolves to { video, ready, dispose } (see
// media-assets.js); `delay(mode)` gives milliseconds to the next beat or bar;
// `tempo()` gives { bpm, beats }, beats counting up from the start of the show.
export function createClipPlayer({ load, delay = () => 0, tempo = () => null, random = Math.random, onError = () => {}, onChange = () => {}, onStart = () => {}, effects = createClipFx({ onImage: onChange }), surface = (w, h) => new OffscreenCanvas(w, h) }) {
  // Per layer: { slot, asset, clip, startAt, started }
  // Grows with the grid; an empty entry means the layer is not playing.
  const playing = [];
  let frozen = false;
  let drawn = null,
    fxClock = 0,
    fxDt = 0,
    groupCanvas = null,
    copyCanvas = null;
  const wholes = new Set(); // groups and layers of effects that hold pictures in the effects
  function copyOf(from) {
    copyCanvas ||= surface(from.width, from.height);
    // Setting the size also clears it.
    Object.assign(copyCanvas, { width: from.width, height: from.height });
    copyCanvas.getContext('2d').drawImage(from, 0, 0);
    return copyCanvas;
  }

  // The clip a layer goes on showing until the one that was chosen after it starts.
  const leaving = [];

  // Where each clip was when it stopped, for clips that go on from there.
  const stopped = new Map();
  const placeKey = (i, p) => i + '/' + p.slot + '/' + p.asset.hash;
  function remember(i, p) {
    if (p?.started && p.clip) stopped.set(placeKey(i, p), p.clip.video.currentTime);
  }
  // The part of the clip that plays, in seconds.
  function span({ opts: o, clip: { video }, piece = null }) {
    if (piece) return { start: piece.start, end: piece.end, length: piece.end - piece.start };
    const end = Math.min(o.out || Infinity, video.duration || Infinity);
    return { start: o.in, end, length: Number.isFinite(end) ? Math.max(0, end - o.in) : 0 };
  }
  // Where a clip is between its ends, how fast it goes and what it does there.
  function runOf(p) {
    if (!p.clip || p.silent) return null;
    const { start, end } = span(p),
      o = p.opts;
    return { start, end, rate: p.clip.video.playbackRate || o.speed, ends: p.piece ? PIECE_ENDS[p.piece.play] : o.end, backward: !!p.backward, held: !!p.held || frozen };
  }
  function firstPlace(i, p) {
    const { start, end, length } = span(p);
    if (p.piece) return start;
    if (p.opts.from === 'random' && length) return start + random() * length * 0.95;
    const last = stopped.get(placeKey(i, p));
    // Tapped again to start over, or stopped at its end: from the top.
    if (p.opts.from !== 'resume' || p.again || !(last > start && last < end - 0.1)) return start;
    return last;
  }
  // Keeps a clip that is stretched to the beat in step with it.
  function pace(p) {
    const video = p.clip.video,
      now = p.opts.beats ? tempo() : null;
    p.rate = p.opts.speed;
    if (now?.bpm > 0) {
      // A piece keeps the speed of the whole clip.
      const { start, length } = span({ ...p, piece: null }),
        beats = p.opts.beats;
      p.rate = beatRate(length, beats, now.bpm);
      if (length && !p.piece && p.opts.end === 'loop' && Number.isFinite(now.beats)) {
        const due = (((now.beats - p.beat0) / beats) % 1) * length;
        // At most a tenth faster or slower, so a correction is not seen.
        const lag = loopLag(video.currentTime - start, due, length);
        if (Math.abs(lag) > 0.03) p.rate = Math.min(MAX_RATE, Math.max(MIN_RATE, p.rate * (1 + Math.min(0.1, Math.max(-0.1, lag)))));
      }
    }
    if (Math.abs(video.playbackRate - p.rate) > p.rate * 0.005) video.playbackRate = p.rate;
  }

  function letGo(i) {
    if (!leaving[i]) return;
    remember(i, leaving[i]);
    effects.release(i);
    leaving[i].clip.dispose();
    leaving[i] = null;
  }
  function release(i) {
    const p = playing[i];
    playing[i] = null;
    remember(i, p);
    if (p) effects.release(i);
    p?.clip?.dispose();
    letGo(i);
  }
  // Takes back a clip that has not started: the one before it stays.
  function giveUp(i) {
    playing[i]?.clip?.dispose();
    playing[i] = leaving[i] || null;
    leaving[i] = null;
  }

  // Starts a clip on a layer. Tapping the playing clip again stops it (Toggle)
  // or starts it over (Normal); a Piano clip stops when released (see release).
  async function trigger(grid, layer, slot, now = performance.now(), { follows = false, hit = null } = {}) {
    const asset = grid.layers[layer]?.slots[slot];
    if (!asset) return false;
    const opts = cleanClipOptions(asset.opts);
    const current = playing[layer];
    if (current && current.slot === slot) {
      if (opts.trigger !== 'normal' || !current.clip) {
        if (current.started) release(layer);
        else giveUp(layer);
        onChange();
        return false;
      }
      setPiece(current, null);
      current.started = false;
      current.again = true;
      current.startAt = now + delay(opts.launch === 'grid' ? grid.launch : opts.launch);
      current.backward = false;
      onChange();
      return true;
    }
    const entry = {
      slot,
      asset,
      opts,
      clip: null,
      startAt: now + delay(hit ? hitLaunch(opts) : opts.launch === 'grid' ? grid.launch : opts.launch),
      started: false,
      backward: false,
      hit,
    };
    if (current?.started) {
      letGo(layer);
      leaving[layer] = current;
    } else current?.clip?.dispose();
    playing[layer] = entry;
    onChange();
    try {
      const clip = await load(asset);
      if (playing[layer] !== entry) return clip?.dispose(), false;
      if (!clip) throw new Error(asset.name + ' is not stored in this browser.');
      // A plain loop of the whole clip uses the browser's own seamless loop;
      // trims and other end actions are handled while drawing.
      clip.video.loop = opts.end === 'loop' && !opts.in && !opts.out;
      clip.video.playbackRate = opts.speed;
      await clip.ready;
      if (playing[layer] !== entry) return clip.dispose(), false;
      entry.clip = clip;
      if (entry.hit) setPiece(entry, entry.hit);
      return true;
    } catch (e) {
      if (playing[layer] === entry) {
        // After a clip that has ended there is nothing to go back to.
        if (follows) release(layer);
        else giveUp(layer);
        onChange();
      }
      onError(e);
      return false;
    }
  }

  // ── Pieces of a clip on pads (video-kit.js) ──
  // A pad answers at once, unless the clip itself waits for a beat.
  const hitLaunch = (opts) => (opts.launch === 'grid' ? 'now' : opts.launch);
  function setPiece(p, hit) {
    p.piece = hit ? pieceOf(p.opts.kit, hit.index, Math.min(p.opts.out || Infinity, p.clip.video.duration || Infinity)) : null;
    p.level = hit && p.opts.kit?.loud ? hit.loud : 1;
    p.silent = p.backward = p.held = false;
    p.clip.video.loop = !p.piece && p.opts.end === 'loop' && !p.opts.in && !p.opts.out;
  }
  /** Plays one piece of a clip that has been cut; `loud` is 0 to 1. */
  function hit(grid, layer, slot, index, loud = 1, now = performance.now()) {
    const asset = grid.layers[layer]?.slots[slot],
      opts = asset && cleanClipOptions(asset.opts);
    if (!opts?.kit || !(index in opts.kit.cuts)) return false;
    const what = { index, loud: Math.min(1, Math.max(0.05, loud)) };
    const p = playing[layer];
    if (p?.slot !== slot) {
      void trigger(grid, layer, slot, now, { hit: what });
      return true;
    }
    p.hit = what;
    if (!p.started && p.clip) setPiece(p, what);
    if (p.started) p.next = { hit: what, at: now + delay(hitLaunch(opts)) };
    return true;
  }
  /** Letting go of a pad ends a piece that plays only while it is held. */
  function letGoOf(layer, slot, index) {
    const p = playing[layer];
    if (p?.slot !== slot || p.opts.kit?.play !== 'held' || p.hit?.index !== index) return;
    p.next = null;
    p.hit = null;
    if (p.piece) hush(p);
    else if (!p.started) giveUp(layer);
  }
  // The clip stays loaded, so the next hit comes at once.
  function hush(p) {
    p.silent = true;
    p.clip?.video.pause();
  }

  function stop(layer) {
    release(layer);
    onChange();
  }
  // Releasing a Piano clip's pad stops it.
  function release_(layer, slot, now = performance.now()) {
    const p = playing[layer];
    if (!p || p.slot !== slot || p.opts.trigger !== 'piano') return;
    // Let go before its beat came: it never took over.
    if (p.started || now >= p.startAt) return stop(layer);
    giveUp(layer);
    onChange();
  }
  function nextSlot(grid, layer, slot) {
    const n = grid.layers[layer].slots.length;
    for (let k = 1; k <= n; k++) {
      const s = (slot + k) % n;
      if (grid.layers[layer].slots[s]) return s;
    }
    return -1;
  }
  function stopAll() {
    for (let i = 0; i < playing.length; i++) release(i);
    onChange();
  }

  function setFrozen(on) {
    if (frozen === on) return;
    frozen = on;
    for (const p of [...playing, ...leaving])
      if (p?.started) on || p.held || p.silent || p.backward ? p.clip.video.pause() : p.clip.video.play().catch(() => {});
  }

  // Moves a started clip on by its trims and its end. Answers 'stop' or 'next' at the end.
  function advance(p, now) {
    const { opts: o, clip } = p,
      video = clip.video;
    const dt = (p.dt = Math.min(0.25, Math.max(0, (now - (p.last ?? now)) / 1000)));
    p.last = now;
    if (!frozen) pace(p);
    if (p.next && now >= p.next.at) {
      setPiece(p, p.next.hit);
      p.next = null;
      if (p.piece) video.currentTime = p.piece.start;
      if (!frozen) video.play().catch(() => {});
    }
    if (video.loop || frozen || p.silent) return '';
    const play = () => video.play().catch(() => {});
    // An end past the file's own would never come.
    const { start, end } = span(p),
      mode = p.piece ? PIECE_ENDS[p.piece.play] : o.end;
    // On into the next pieces: from here the clip plays as it always does.
    if (p.piece?.play === 'on' && video.currentTime >= end) {
      p.piece = null;
      return '';
    }
    // Ping-pong backwards: browsers only play forwards, so step by seeking.
    if (p.backward) video.currentTime = Math.max(o.in, video.currentTime - dt * p.rate);
    const step = clipStep(video.currentTime, { start, end, mode, backward: p.backward });
    p.held = step.action === 'hold';
    if (step.action === 'loop') {
      video.currentTime = step.time;
      // At the end of the file the browser has paused it.
      if (video.paused) play();
    } else if (step.action === 'reverse') {
      p.backward = true;
      video.pause();
    } else if (step.action === 'forward') {
      p.backward = false;
      video.currentTime = o.in;
      play();
    } else if (step.action === 'hold') {
      if (!video.paused) video.pause();
    } else if (step.action === 'stop' && p.piece) hush(p);
    else if (step.action === 'stop' || step.action === 'next') return step.action;
    return '';
  }

  // Draws every playing layer over the program, bottom layer first.
  function draw(canvas, grid, { black = false, now = performance.now() } = {}) {
    const shown = [];
    // The clock of effects that belong to a layer or a group, not to a clip.
    fxDt = frozen ? 0 : Math.min(0.25, Math.max(0, (now - (drawn ?? now)) / 1000));
    fxClock += fxDt;
    drawn = now;
    for (let i = 0; i < playing.length; i++) {
      let p = playing[i];
      if (!p) continue;
      if (p.clip && !p.started && now >= p.startAt) {
        p.started = true;
        p.held = false;
        p.last = now;
        const first = firstPlace(i, p);
        p.again = false;
        p.clip.video.currentTime = first;
        const { start, length } = span(p);
        p.beat0 = (tempo()?.beats || 0) - (length ? ((first - start) / length) * p.opts.beats : 0);
        if (!frozen) p.clip.video.play().catch(() => {});
        onStart(i, p.slot);
        onChange();
      }
      if (p.started && p.clip.video.readyState >= 2) letGo(i);
      else if (leaving[i]) p = leaving[i];
      if (!p.started) continue;
      const end = advance(p, now);
      if (end && p === playing[i]) {
        const next = end === 'next' ? nextSlot(grid, i, p.slot) : -1;
        if (next === p.slot) {
          p.started = false;
          p.again = true;
          p.startAt = now;
        } else if (next >= 0) trigger(grid, i, next, now, { follows: true });
        else {
          release(i);
          onChange();
          continue;
        }
      } else if (end === 'stop') {
        letGo(i);
        continue;
      }
      const layer = grid.layers[i];
      if (!layer) continue;
      const o = p.opts,
        video = p.clip.video,
        dt = frozen ? 0 : p.dt;
      p.fxTime = (p.fxTime || 0) + dt;
      if (black || p.silent || video.readyState < 2) continue;
      if (layer.blend === FX_LAYER) continue;
      shown[i] = { p, layer, video, o, alpha: layer.opacity * o.opacity * (p.level ?? 1), dt };
    }
    // A layer of effects works with no clip on it.
    if (!black)
      grid.layers.forEach((layer, i) => {
        if (layer.blend === FX_LAYER && activeFx(layer.fx).length) shown[i] = { layer, alpha: layer.opacity };
      });
    return compose(canvas, grid, shown);
  }

  // Puts the playing clips on the canvas, bottom layer first. A clip with no effects
  // and no mask is drawn straight from its video.
  // Pictures of single layers, for recording each to a file of its own.
  const taps = new Map();
  function tap(i, on = true) {
    if (!on) return void taps.delete(i);
    if (!taps.has(i)) taps.set(i, surface(2, 2));
    return taps.get(i);
  }
  function compose(canvas, grid, shown) {
    for (const own of taps.values()) {
      if (own.width !== canvas.width || own.height !== canvas.height) Object.assign(own, { width: canvas.width, height: canvas.height });
      else own.getContext('2d').clearRect(0, 0, own.width, own.height);
    }
    let drew = false,
      ctx = canvas.getContext('2d'),
      open = null; // the group being put together
    const used = new Set();
    const whole = (key, source, fx) => {
      used.add(key);
      const { width: w, height: h } = source;
      return effects.picture({ key, source, w, h, W: w, H: h, rect: [0, 0, w, h], layerFx: fx, t: fxClock, dt: fxDt });
    };
    function closeGroup() {
      const group = open;
      if (!group) return;
      open = null;
      const from = ctx.canvas;
      ctx = canvas.getContext('2d');
      const done = activeFx(group.fx).length ? whole('group ' + group.id, from, group.fx) : null;
      ctx.save();
      ctx.globalAlpha = group.opacity;
      ctx.globalCompositeOperation = group.blend === 'through' ? 'source-over' : group.blend;
      ctx.drawImage(done ? effects.show(done) : from, 0, 0, canvas.width, canvas.height);
      ctx.restore();
      if (done) effects.drop(done);
    }
    function openGroup(group) {
      open = group;
      const { width, height } = canvas;
      groupCanvas ||= surface(width, height);
      if (groupCanvas.width !== width || groupCanvas.height !== height) Object.assign(groupCanvas, { width, height });
      ctx = groupCanvas.getContext('2d');
      ctx.clearRect(0, 0, width, height);
    }
    // Changes what is already there: the program so far, or the group so far.
    function drawFxLayer({ layer, alpha }, above) {
      let done = whole('layer ' + grid.layers.indexOf(layer), ctx.canvas, layer.fx);
      if (!done) return;
      const { width: W, height: H } = canvas;
      const mask = above ? pictureOf(above) : null;
      if (mask) {
        const [mx, my, mw, mh] = boxOf(above);
        done = effects.masked(done, mask, above.alpha, [-mx / mw, -my / mh, W / mw, H / mh]);
        effects.drop(mask);
      }
      const picture = effects.show(done);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (!mask) {
        // A true mix of before and after, also where an effect makes the picture clear.
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
      }
      ctx.drawImage(picture, 0, 0, W, H);
      if (!open) {
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
      effects.drop(done);
    }
    const frame = gridFrame(grid, canvas.width, canvas.height);
    const boxOf = ({ o }) => {
      const [x, y, w, h] = pipBox(o.size, o.place, frame.w, frame.h);
      return [frame.x + x, frame.y + y, w, h];
    };
    const rectOf = ({ video, o }, w, h) => {
      const k = o.fit === 'original' ? frame.scale : 1;
      return fitRect(o.fit, video.videoWidth * k, video.videoHeight * k, w, h);
    };
    const pictureOf = (s) => {
      const [, , w, h] = boxOf(s);
      return effects.picture({
        key: shown.indexOf(s),
        source: s.video,
        w: s.video.videoWidth,
        h: s.video.videoHeight,
        W: w,
        H: h,
        rect: rectOf(s, w, h),
        fx: s.o.fx,
        layerFx: s.layer.fx,
        t: s.p.fxTime,
        dt: s.dt,
      });
    };
    for (let i = 0; i < shown.length; i++) {
      const s = shown[i];
      const group = groupOf(grid, i);
      if (open && open !== group) closeGroup();
      if (!s || group?.off || (group && !group.opacity)) continue;
      const { layer, video, o } = s;
      let { alpha } = s;
      const above = shown[i + 1]?.layer.blend === 'mask-one' && shown[i + 1].alpha && !groupOf(grid, i + 1)?.off ? shown[i + 1] : null;
      if (layer.blend !== 'mask-one' && alpha && group) {
        // Effects or a blend of its own need the group's picture first.
        if (group.blend === 'through' && !activeFx(group.fx).length) alpha *= group.opacity;
        else if (!open) openGroup(group);
      }
      if (layer.blend === FX_LAYER) {
        if (!alpha) continue;
        drawFxLayer({ layer, alpha }, above);
        drew = true;
        continue;
      }
      const box = boxOf(s);
      const [bx, by, bw, bh] = box;
      // A mask for the layer below is used while that layer is drawn.
      if (layer.blend === 'mask-one' || !alpha) continue;
      const all = layer.blend === 'mask-all';
      let done = null;
      if (above || all || activeFx(o.fx).length || activeFx(layer.fx).length) {
        done = pictureOf(s);
        const mask = done && above ? pictureOf(above) : null;
        if (mask) {
          const [mx, my, mw, mh] = boxOf(above);
          done = effects.masked(done, mask, above.alpha, [(bx - mx) / mw, (by - my) / mh, bw / mw, bh / mh]);
          effects.drop(mask);
        }
      }
      // Without WebGL a mask layer is left out, not shown as a picture.
      if (all && !done) continue;
      // Where a group is still clear there is nothing to darken.
      const before = all && open ? copyOf(ctx.canvas) : null;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = all ? 'multiply' : o.blend === 'layer' ? layer.blend : o.blend;
      if (done) {
        const picture = effects.show(done, { grey: all });
        ctx.drawImage(picture, bx, by, bw, bh);
        taps.get(i)?.getContext('2d').drawImage(picture, bx, by, bw, bh);
        effects.drop(done);
      } else {
        const [fx, fy, fw, fh] = rectOf(s, bw, bh);
        if (o.size < 1 || grid.frame) {
          ctx.beginPath();
          ctx.rect(bx, by, bw, bh);
          ctx.clip();
        }
        ctx.drawImage(video, bx + fx, by + fy, fw, fh);
        taps.get(i)?.getContext('2d').drawImage(video, bx + fx, by + fy, fw, fh);
      }
      ctx.restore();
      if (before) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-in';
        ctx.drawImage(before, 0, 0);
        ctx.restore();
      }
      drew = true;
    }
    closeGroup();
    for (const key of [...wholes]) if (!used.has(key)) effects.release(key), wholes.delete(key);
    for (const key of used) wholes.add(key);
    effects.tidy();
    return drew;
  }

  // When the grid changes (a slot cleared or replaced, a new show), stop any
  // layer whose clip is no longer in its slot.
  function sync(grid) {
    for (let i = 0; i < playing.length; i++) {
      const p = playing[i];
      const old = leaving[i];
      if (old && grid.layers[i]?.slots[old.slot]?.hash !== old.asset.hash) letGo(i);
      if (p && grid.layers[i]?.slots[p.slot]?.hash !== p.asset.hash) giveUp(i);
    }
    onChange();
  }

  // Launches one column: every layer with a clip in that slot (and not set to
  // ignore column launches) starts it. A clip already playing keeps playing;
  // layers with an empty slot are left as they are. Returns how many started.
  // group: the id of a group, to launch the column on its layers only.
  function triggerColumn(grid, slot, { now = performance.now(), group = null } = {}) {
    let count = 0;
    grid.layers.forEach((l, layer) => {
      if (group && l.group !== group) return;
      const asset = l.slots[slot];
      if (!asset || !cleanClipOptions(asset.opts).column || playing[layer]?.slot === slot) return;
      void trigger(grid, layer, slot, now);
      count++;
    });
    return count;
  }

  return {
    trigger,
    triggerColumn,
    release: release_,
    hit,
    letGoOf,
    stop,
    stopAll,
    draw,
    sync,
    setFrozen,
    /** A canvas that holds only what this layer draws, or stops keeping one. */
    tap,
    // The video element a layer is showing, for monitors (null when idle).
    layerVideo: (layer) => (playing[layer]?.started ? playing[layer].clip.video : leaving[layer]?.clip.video || null),
    // { slot, waiting } per layer, or null when the layer is empty.
    state: () =>
      Array.from(playing, (p) =>
        p
          ? {
              slot: p.slot,
              waiting: !p.started,
              time: p.clip?.video.currentTime || 0,
              duration: p.clip?.video.duration || 0,
              piece: p.piece && !p.silent ? p.piece.index : null,
              ...runOf(p),
            }
          : null,
      ),
    // Settings changed in the inspector apply to the playing clip at once.
    retune(grid) {
      playing.forEach((p, i) => {
        const asset = p && grid.layers[i]?.slots[p.slot];
        if (!asset || !p.clip) return;
        const beats = p.opts.beats;
        p.opts = cleanClipOptions(asset.opts);
        // A new length counts from the place the clip is at now.
        if (p.started && p.opts.beats !== beats) {
          const { start, length } = span(p);
          p.beat0 = (tempo()?.beats || 0) - (length ? ((p.clip.video.currentTime - start) / length) * p.opts.beats : 0);
        }
        p.clip.video.playbackRate = p.opts.speed;
        p.clip.video.loop = !p.piece && p.opts.end === 'loop' && !p.opts.in && !p.opts.out;
      });
    },
    active: () => playing.some(Boolean),
    dispose: () => {
      for (let i = 0; i < playing.length; i++) release(i);
      for (const key of wholes) effects.release(key);
      wholes.clear();
    },
  };
}
