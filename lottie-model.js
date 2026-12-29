// Vector animations made for the web and phones (Lottie: .json and .lottie). Reads and
// checks a file, finds its colours, words and parts, and says which moment is on.
import { targets, validateOptions } from './lab-form.js';

export const MAX_LOTTIE = 20 * 1024 * 1024;
const COLOR = /^#[0-9a-f]{6}$/;
const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const hex = (k) => {
  // Very old files count to 255 instead of 1.
  const f = k.slice(0, 3).some((v) => v > 1) ? 1 : 255;
  return '#' + k.slice(0, 3).map((v) => Math.round(clamp(v * f, 0, 255)).toString(16).padStart(2, '0')).join('');
};
const layersOf = (doc) => [doc.layers, ...(doc.assets || []).map((a) => a.layers)].flat().filter((l) => l && typeof l === 'object');
// Every fill and line with one fixed colour, also inside groups.
function eachPaint(doc, act) {
  const go = (items) => {
    for (const it of Array.isArray(items) ? items : []) {
      if (Array.isArray(it?.it)) go(it.it);
      if (['fl', 'st'].includes(it?.ty) && Array.isArray(it.c?.k) && Number.isFinite(it.c.k[0])) act(it);
    }
  };
  for (const l of layersOf(doc)) {
    go(l.shapes);
    if (l.ty === 1 && typeof l.sc === 'string') act(l, true);
  }
}
/** Checks an animation and takes out what would be fetched from elsewhere. Throws with what to do about it. */
export function checkLottie(doc) {
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.layers) || !(doc.w > 0) || !(doc.h > 0) || !(doc.fr > 0) || !(doc.op > (doc.ip || 0))) throw new Error('That file is no Lottie animation.');
  if (doc.layers.length > 2000) throw new Error('That animation has more than 2,000 layers.');
  let missing = 0;
  for (const a of Array.isArray(doc.assets) ? doc.assets : []) {
    if (typeof a.p !== 'string' || a.layers) continue;
    if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);/i.test(a.p)) a.u = '';
    else {
      missing++;
      Object.assign(a, { p: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', u: '', e: 1 });
    }
  }
  for (const f of doc.fonts?.list || []) {
    f.fPath = '';
    f.origin = 0;
  }
  return { doc, missing };
}
/** What the editor offers: { seconds, w, h, colours, words, parts, expressions }. */
export function describeLottie(doc) {
  const colours = new Map();
  eachPaint(doc, (it, solid) => {
    const c = solid ? it.sc.toLowerCase() : hex(it.c.k);
    if (COLOR.test(c)) colours.set(c, (colours.get(c) || 0) + 1);
  });
  const words = [];
  for (const l of layersOf(doc)) {
    const t = l.ty === 5 && l.t?.d?.k?.[0]?.s?.t;
    if (typeof t === 'string' && !words.includes(t)) words.push(t);
  }
  const from = doc.ip || 0,
    parts = (doc.markers || [])
      .filter((m) => Number.isFinite(m?.tm))
      .map((m, i, all) => {
        let name = m.cm;
        try {
          name = JSON.parse(m.cm).name || m.cm;
        } catch {
          /* a plain name */
        }
        const end = m.dr > 0 ? m.tm + m.dr : (all[i + 1]?.tm ?? doc.op);
        return { name: String(name || 'Part ' + (i + 1)).slice(0, 60), from: clamp((m.tm - from) / (doc.op - from)), to: clamp((end - from) / (doc.op - from)) };
      })
      .filter((p) => p.to > p.from);
  return {
    seconds: (doc.op - from) / doc.fr, w: Math.round(doc.w), h: Math.round(doc.h),
    colours: [...colours].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([c]) => c),
    words: words.slice(0, 12).map((t) => t.slice(0, 200)),
    parts: parts.slice(0, 40),
    expressions: /"x"\s*:\s*"var /.test(JSON.stringify(doc).slice(0, 5e6)),
  };
}
/** A copy with other colours and words. `colours` and `words`: { from: to }. */
export function dressLottie(doc, colours = {}, words = {}) {
  const out = structuredClone(doc);
  eachPaint(out, (it, solid) => {
    const to = colours[solid ? it.sc.toLowerCase() : hex(it.c.k)];
    if (!to) return;
    if (solid) it.sc = to;
    else it.c.k = [1, 3, 5].map((i) => parseInt(to.slice(i, i + 2), 16) / 255).concat(it.c.k.slice(3, 4));
  });
  for (const l of layersOf(out)) if (l.ty === 5) for (const k of l.t?.d?.k || []) if (typeof words[k.s?.t] === 'string') k.s.t = words[k.s.t].replace(/\n/g, '\r');
  return out;
}
/** Reads a .json or .lottie file (a zip). Returns the checked animation. */
export async function readLottie(blob, readZip) {
  if (blob.size > MAX_LOTTIE) throw new Error('Choose an animation under 20 MB.');
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  let doc;
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const entries = await readZip(blob, { inflate: true }),
      main = entries.find((e) => /^(animations|a)\/[^/]+\.json$/i.test(e.name));
    if (!main) throw new Error('There is no animation in that .lottie file.');
    doc = JSON.parse(await main.blob.text());
    // Its pictures lie beside the animation in the zip.
    for (const a of doc.assets || []) {
      if (typeof a.p !== 'string' || a.p.startsWith('data:')) continue;
      const name = a.p.split('/').pop(),
        file = entries.find((e) => /^(images|i)\//i.test(e.name) && e.name.endsWith('/' + name));
      if (file) a.p = await dataUrl(file.blob, name);
    }
  } else {
    try {
      doc = JSON.parse(await blob.text());
    } catch {
      throw new Error('That file is no Lottie animation.');
    }
  }
  return checkLottie(doc);
}
async function dataUrl(blob, name) {
  const type = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp', gif: 'gif', svg: 'svg+xml' }[name.split('.').pop().toLowerCase()] || 'png',
    bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return 'data:image/' + type + ';base64,' + btoa(text);
}

// ---- Settings ----

export const RUNS = { clock: 'The clock', beat: 'The beat', hit: 'Once for each hit of the music', level: 'How loud the music is', hand: 'The slider below' };
export const ENDS = { loop: 'Starts again', back: 'Runs back', hold: 'Stays at the end' };
export const LAYOUTS = { one: 'One', row: 'In a row', ring: 'In a ring', tiles: 'As tiles', mirror: 'Mirrored' };
export const FITS = { contain: 'Whole', cover: 'Fills the picture' };
export const lottieLimits = {
  speed: [-4, 4, 0.01],
  beats: [0.25, 64, 0.25],
  from: [0, 1, 0.001],
  to: [0, 1, 0.001],
  at: [0, 1, 0.001],
  size: [0.05, 4, 0.01],
  x: [-1, 1, 0.001],
  y: [-1, 1, 0.001],
  turn: [-360, 360, 1],
  spin: [-120, 120, 1],
  copies: [2, 24, 1],
  delay: [0, 1, 0.01],
  response: [0, 1, 0.01],
};
export const LOTTIE_NAMES = { speed: 'Speed', beats: 'One pass takes, beats', from: 'Begins at', to: 'Ends at', at: 'Place in the animation', size: 'Size', x: 'Left to right', y: 'Up and down', turn: 'Turned', spin: 'Turns, degrees a second', copies: 'Copies', delay: 'Each copy later by', response: 'Grows with the bass' };
export const lottieDefaults = () => ({ file: null, run: 'clock', ends: 'loop', fit: 'contain', layout: 'one', speed: 1, beats: 4, from: 0, to: 1, at: 0, size: 1, x: 0, y: 0, turn: 0, spin: 0, copies: 6, delay: 0, response: 0.2, colours: {}, words: {} });
export const lottieMotion = targets(Object.fromEntries(['speed', 'at', 'size', 'x', 'y', 'turn', 'delay', 'response'].map((k) => [k, LOTTIE_NAMES[k]])), lottieLimits, lottieDefaults());

const pairs = (raw, ok) => Object.fromEntries(Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}).filter(([k, v]) => k.length <= 200 && typeof v === 'string' && ok(k, v)).slice(0, 12));
export const cleanColours = (raw) => pairs(raw, (k, v) => COLOR.test(k) && COLOR.test(v));
export const cleanWords = (raw) => pairs(raw, (k, v) => v.length <= 500);
/** The reference to a stored animation, or null. */
export function cleanLottieFile(f) {
  if (!f || typeof f !== 'object' || !/^[0-9a-f]{64}$/.test(f.hash)) return null;
  const list = (v, most, each) => (Array.isArray(v) ? v : []).slice(0, most).map(each).filter((x) => x !== null);
  return {
    name: String(f.name || 'Animation').slice(0, 128), hash: f.hash, bytes: Math.max(0, Math.round(f.bytes) || 0),
    seconds: Number.isFinite(f.seconds) && f.seconds > 0 ? f.seconds : 1, w: Math.max(1, Math.round(f.w) || 1), h: Math.max(1, Math.round(f.h) || 1),
    colours: list(f.colours, 12, (c) => (COLOR.test(c) ? c : null)), words: list(f.words, 12, (t) => (typeof t === 'string' ? t.slice(0, 200) : null)),
    parts: list(f.parts, 40, (p) => (p && Number.isFinite(p.from) && Number.isFinite(p.to) ? { name: String(p.name).slice(0, 60), from: clamp(p.from), to: clamp(p.to) } : null)),
  };
}
export function validateLottie(value) {
  const s = validateOptions(value, lottieDefaults(), lottieLimits, { run: Object.keys(RUNS), ends: Object.keys(ENDS), fit: Object.keys(FITS), layout: Object.keys(LAYOUTS) });
  if (s.to < s.from) [s.from, s.to] = [s.to, s.from];
  return { ...s, file: cleanLottieFile(value.file), colours: cleanColours(value.colours), words: cleanWords(value.words) };
}

/** Where in its run something is after `passes` passes, from 0 to 1. */
export function placeOf(passes, ends) {
  if (ends === 'hold') return clamp(passes);
  const round = ((passes % 2) + 2) % 2;
  if (ends === 'back') return round > 1 ? 2 - round : round;
  return ((passes % 1) + 1) % 1;
}
/** Counts the passes of an animation of `seconds`: next(t, audio) gives a number that grows by one for each. */
export function createRun() {
  let last = null,
    passes = 0,
    since = 1e9,
    was = 0,
    level = 0;
  return {
    next(s, t, audio, seconds, v = s) {
      const dt = last === null || t < last ? 0 : Math.min(1, t - last);
      if (last !== null && t < last) [passes, since] = [0, 1e9];
      last = t;
      if (s.run === 'beat') return (Number.isFinite(audio?.beat) ? audio.beat : t * 2) / s.beats;
      if (s.run === 'hand') return null;
      if (s.run === 'level') {
        const now = Math.min(1, (audio?.level || 0) * 1.4);
        level += (now - level) * (1 - Math.exp(-dt / (now > level ? 0.04 : 0.25)));
        return null;
      }
      const rate = v.speed / Math.max(0.05, seconds * (s.to - s.from || 1));
      if (s.run === 'hit') {
        const hit = audio?.hit || 0;
        if (hit > 0.6 && hit > was + 0.2) since = 0;
        else since += dt;
        was = hit;
        return Math.min(0.9999, since * Math.abs(rate));
      }
      return (passes += dt * rate);
    },
    get level() {
      return level;
    },
  };
}
/** Where copies stand: [{ x, y, turn, size, flip }] in halves of the picture's height. */
export function spotsOf(s, box, wide) {
  const n = s.copies;
  if (s.layout === 'mirror') return [0, 1].map((k) => ({ x: ((k ? 1 : -1) * box) / 2, y: 0, turn: 0, size: 0.5, flip: k === 1 }));
  if (s.layout === 'row') return Array.from({ length: n }, (_, i) => ({ x: ((i + 0.5) / n - 0.5) * 2 * box, y: 0, turn: 0, size: Math.min(1, box / n / wide), flip: false }));
  if (s.layout === 'ring') return Array.from({ length: n }, (_, i) => ({ x: Math.sin((i / n) * Math.PI * 2) * 0.62, y: -Math.cos((i / n) * Math.PI * 2) * 0.62, turn: (i / n) * 360, size: Math.min(0.5, 2 / n), flip: false }));
  if (s.layout === 'tiles') {
    const rows = Math.max(1, Math.round(Math.sqrt((n * wide) / box))),
      columns = Math.ceil(n / rows);
    return Array.from({ length: rows * columns }, (_, i) => ({ x: (((i % columns) + 0.5) / columns - 0.5) * 2 * box, y: ((Math.floor(i / columns) + 0.5) / rows - 0.5) * 2, turn: 0, size: Math.min(1 / rows, box / columns / wide), flip: false }));
  }
  return [{ x: 0, y: 0, turn: 0, size: 1, flip: false }];
}
