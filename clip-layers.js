// Clip layers: a grid of video loops beside the cue list that play over the
// running scene. Each of the three layers holds up to eight clips and plays one
// at a time, drawn over the program with its own opacity and blend mode. A clip
// can start at once or on the next beat or bar. The grid is part of the show;
// which clips are playing is not.

export const CLIP_LAYERS = 3;
export const CLIP_SLOTS = 8;
// Canvas blend modes, with the names the panel shows.
export const CLIP_BLENDS = [
  ['screen', 'Screen'],
  ['lighter', 'Add'],
  ['source-over', 'Normal'],
  ['multiply', 'Multiply'],
  ['overlay', 'Overlay'],
  ['difference', 'Difference'],
  ['lighten', 'Lighten'],
];
export const CLIP_LAUNCH = [
  ['now', 'At once'],
  ['beat', 'Next beat'],
  ['bar', 'Next bar'],
];
const HASH = /^[0-9a-f]{64}$/;

export function defaultClipGrid() {
  return {
    launch: 'now',
    layers: Array.from({ length: CLIP_LAYERS }, () => ({
      opacity: 1,
      blend: 'screen',
      slots: Array(CLIP_SLOTS).fill(null),
    })),
  };
}

// A clip asset as stored by media-assets.storeClip, or null.
function clipAsset(a) {
  if (!a || typeof a !== 'object' || typeof a.hash !== 'string' || !HASH.test(a.hash)) return null;
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    name: String(a.name || 'Video').slice(0, 128),
    hash: a.hash,
    width: num(a.width),
    height: num(a.height),
    duration: num(a.duration),
    bytes: num(a.bytes),
  };
}

// Reads a saved grid, keeping what is valid and filling the rest with defaults,
// so an old show or a damaged entry never stops a show from opening.
export function validateClipGrid(data) {
  const grid = defaultClipGrid();
  if (!data || typeof data !== 'object') return grid;
  if (CLIP_LAUNCH.some(([id]) => id === data.launch)) grid.launch = data.launch;
  const layers = Array.isArray(data.layers) ? data.layers : [];
  grid.layers.forEach((layer, i) => {
    const saved = layers[i];
    if (!saved || typeof saved !== 'object') return;
    if (Number.isFinite(saved.opacity)) layer.opacity = Math.min(1, Math.max(0, saved.opacity));
    if (CLIP_BLENDS.some(([id]) => id === saved.blend)) layer.blend = saved.blend;
    const slots = Array.isArray(saved.slots) ? saved.slots : [];
    for (let k = 0; k < CLIP_SLOTS; k++) layer.slots[k] = clipAsset(slots[k]);
  });
  return grid;
}

export const gridIsEmpty = (grid) => grid.layers.every((l) => l.slots.every((s) => !s));

// Where a clip of size (w, h) lands to cover a W x H canvas.
export function coverRect(w, h, W, H) {
  if (!w || !h) return [0, 0, W, H];
  const scale = Math.max(W / w, H / h);
  const dw = w * scale,
    dh = h * scale;
  return [(W - dw) / 2, (H - dh) / 2, dw, dh];
}

// The playing side. `load(asset)` resolves to { video, ready, dispose } (see
// media-assets.js); `delay(mode)` gives milliseconds to the next beat or bar.
export function createClipPlayer({ load, delay = () => 0, onError = () => {}, onChange = () => {} }) {
  // Per layer: { slot, asset, clip, startAt, started }
  const playing = Array(CLIP_LAYERS).fill(null);
  let frozen = false;

  function release(i) {
    const p = playing[i];
    playing[i] = null;
    p?.clip?.dispose();
  }

  // Starts a clip on a layer, or stops the layer when that clip is already playing.
  async function trigger(grid, layer, slot, now = performance.now()) {
    const asset = grid.layers[layer]?.slots[slot];
    if (!asset) return false;
    const current = playing[layer];
    if (current && current.slot === slot) {
      stop(layer);
      return false;
    }
    const entry = { slot, asset, clip: null, startAt: now + delay(grid.launch), started: false };
    release(layer);
    playing[layer] = entry;
    onChange();
    try {
      const clip = await load(asset);
      if (playing[layer] !== entry) return clip?.dispose(), false;
      if (!clip) throw new Error(asset.name + ' is not stored in this browser.');
      clip.video.loop = true;
      await clip.ready;
      if (playing[layer] !== entry) return clip.dispose(), false;
      entry.clip = clip;
      return true;
    } catch (e) {
      if (playing[layer] === entry) {
        playing[layer] = null;
        onChange();
      }
      onError(e);
      return false;
    }
  }

  function stop(layer) {
    release(layer);
    onChange();
  }
  function stopAll() {
    for (let i = 0; i < CLIP_LAYERS; i++) release(i);
    onChange();
  }

  function setFrozen(on) {
    if (frozen === on) return;
    frozen = on;
    for (const p of playing)
      if (p?.started) on ? p.clip.video.pause() : p.clip.video.play().catch(() => {});
  }

  // Draws every playing layer over the program, bottom layer first.
  function draw(canvas, grid, { black = false, now = performance.now() } = {}) {
    let drew = false;
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < CLIP_LAYERS; i++) {
      const p = playing[i];
      if (!p?.clip) continue;
      const video = p.clip.video;
      if (!p.started) {
        if (now < p.startAt) continue;
        p.started = true;
        video.currentTime = 0;
        if (!frozen) video.play().catch(() => {});
        onChange();
      }
      const layer = grid.layers[i];
      if (black || !layer.opacity || video.readyState < 2) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      ctx.globalCompositeOperation = layer.blend;
      ctx.drawImage(video, ...coverRect(video.videoWidth, video.videoHeight, canvas.width, canvas.height));
      ctx.restore();
      drew = true;
    }
    return drew;
  }

  // When the grid changes (a slot cleared or replaced, a new show), stop any
  // layer whose clip is no longer in its slot.
  function sync(grid) {
    for (let i = 0; i < CLIP_LAYERS; i++) {
      const p = playing[i];
      if (p && grid.layers[i]?.slots[p.slot]?.hash !== p.asset.hash) release(i);
    }
    onChange();
  }

  return {
    trigger,
    stop,
    stopAll,
    draw,
    sync,
    setFrozen,
    // { slot, waiting } per layer, or null when the layer is empty.
    state: () => playing.map((p) => (p ? { slot: p.slot, waiting: !p.started } : null)),
    active: () => playing.some(Boolean),
    dispose: () => {
      for (let i = 0; i < CLIP_LAYERS; i++) release(i);
    },
  };
}
