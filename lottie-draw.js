// Draws a Lottie animation on a canvas of its own, one moment at a time
// (lottie-model.js reads the files). Used by the Workshop engine and the overlay.
import { checkLottie, dressLottie } from './lottie-model.js';
import { storedBlob } from './media-assets.js';

let library = null;
const lottie = () => (library ||= import('./vendor/lottie-light-canvas-5.13.0.min.js').then((m) => m.default));
const read = new Map(); // hash -> promise of the checked file
export function lottieFile(file) {
  let p = read.get(file.hash);
  if (!p) {
    p = storedBlob(file).then(async (blob) => {
      if (!blob) throw new Error(file.name + ' is missing on this computer. Open the file again.');
      const [{ doc }] = await Promise.all([blob.text().then((t) => checkLottie(JSON.parse(t))), lottie()]);
      return { doc, library: await lottie() };
    });
    p.catch(() => read.delete(file.hash));
    read.set(file.hash, p);
    if (read.size > 12) read.delete(read.keys().next().value);
  }
  return p;
}

// The player draws words only from outlines inside the file. Where those are missing,
// or the words were changed, a picture of the words with a font of this computer
// takes their place. Letters that move one by one then move together.
const WEIGHTS = [[/thin|hairline/i, 100], [/extra.?light|ultra.?light/i, 200], [/light/i, 300], [/medium/i, 500], [/semi.?bold|demi/i, 600], [/extra.?bold|heavy/i, 800], [/black/i, 900], [/bold/i, 700]];
const css = (c) => (Array.isArray(c) ? 'rgb(' + c.slice(0, 3).map((v) => Math.round(v * 255)).join(' ') + ')' : typeof c === 'string' ? c : null);
function wordPicture(s, font) {
  const g = document.createElement('canvas').getContext('2d'),
    size = Math.max(1, s.s || 20),
    k = Math.max(1, Math.min(8, 240 / size)),
    style = font?.fStyle || '',
    name = (font?.fFamily || s.f || 'sans-serif').replace(/["\\]/g, ''),
    face = (/italic|oblique/i.test(style) ? 'italic ' : '') + (WEIGHTS.find(([r]) => r.test(style))?.[1] || 400) + ' ' + size * k + 'px "' + name + '", system-ui, sans-serif',
    spacing = ((s.tr || 0) / 1000) * size * k,
    wide = (t) => g.measureText(t).width;
  g.font = face;
  g.letterSpacing = spacing + 'px';
  let lines = (s.ca ? s.t.toUpperCase() : s.t).split(/[\r\n\u0003]/);
  const room = Array.isArray(s.sz) ? s.sz[0] * k : 0;
  if (room)
    lines = lines.flatMap((line) => {
      const out = [''];
      for (const word of line.split(' ')) {
        const longer = out.at(-1) ? out.at(-1) + ' ' + word : word;
        if (out.at(-1) && wide(longer) > room) out.push(word);
        else out[out.length - 1] = longer;
      }
      return out;
    });
  const step = (s.lh || size * 1.2) * k,
    pad = size * k * 0.35,
    w = Math.max(room, ...lines.map(wide), 1),
    line = (s.sw || 0) * k,
    side = s.j === 1 ? w : s.j === 2 ? w / 2 : 0,
    up = size * k;
  g.canvas.width = Math.min(8192, Math.ceil(w + pad * 2));
  g.canvas.height = Math.min(8192, Math.ceil(up + step * (lines.length - 1) + size * k * 0.35 + pad * 2));
  Object.assign(g, { font: face, letterSpacing: spacing + 'px', textAlign: ['left', 'right', 'center'][s.j] || 'left', lineJoin: 'round', lineWidth: line });
  lines.forEach((t, i) => {
    const y = pad + up + i * step;
    const draw = [() => s.fc && ((g.fillStyle = css(s.fc)), g.fillText(t, pad + side, y)), () => s.sc && line && ((g.strokeStyle = css(s.sc)), g.strokeText(t, pad + side, y))];
    if (s.of) draw.reverse();
    // The line lies over the letters unless the file says otherwise.
    for (const d of draw) d();
  });
  // Where the words begin inside the picture; a text box begins at its corner.
  const from = Array.isArray(s.ps) && room ? [s.ps[0] + (side / k), s.ps[1] + size * 0.8] : [0, 0];
  return { data: g.canvas.toDataURL(), w: g.canvas.width, h: g.canvas.height, k, x: pad + side - from[0] * k, y: pad + up - from[1] * k };
}
const each = (p, change) => {
  if (!p) return;
  if (p.a && Array.isArray(p.k)) for (const key of p.k) for (const part of ['s', 'e']) if (Array.isArray(key[part])) key[part] = change(key[part]);
  if (!p.a && Array.isArray(p.k)) p.k = change(p.k);
};
function paintWords(doc) {
  const fonts = new Map((doc.fonts?.list || []).map((f) => [f.fName, f])),
    drawn = new Set((doc.chars || []).map((c) => c.ch + '|' + c.fFamily + '|' + c.style));
  let n = 0;
  const swap = (layers) =>
    layers.flatMap((l) => {
      const keys = l.ty === 5 ? (l.t?.d?.k || []).filter((k) => typeof k.s?.t === 'string') : [];
      if (l.ty !== 5) return [l];
      if (keys.length && keys.every((k) => [...k.s.t].every((ch) => /\s|\u0003/.test(ch) || drawn.has(ch + '|' + fonts.get(k.s.f)?.fFamily + '|' + fonts.get(k.s.f)?.fStyle)))) return [l];
      return keys.map((key, i) => {
        const p = wordPicture(key.s, fonts.get(key.s.f)),
          id = 'eidolarium-words-' + n++,
          { t: _, ...rest } = structuredClone(l);
        doc.assets.push({ id, w: p.w, h: p.h, u: '', p: p.data, e: 1 });
        const ks = (rest.ks ||= {});
        ks.a ||= { a: 0, k: [0, 0, 0] };
        ks.s ||= { a: 0, k: [100, 100, 100] };
        each(ks.a, (a) => [a[0] * p.k + p.x, a[1] * p.k + p.y, ...a.slice(2)]);
        each(ks.s, (s) => s.map((v, j) => (j < 2 ? v / p.k : v)));
        const from = keys.length > 1 && i ? Math.max(l.ip, key.t) : l.ip,
          to = keys[i + 1] ? Math.min(l.op, keys[i + 1].t) : l.op;
        if (i) delete rest.ind;
        return { ...rest, ty: 2, refId: id, ip: from, op: to };
      });
    });
  doc.assets ||= [];
  for (const a of [...doc.assets]) if (Array.isArray(a.layers)) a.layers = swap(a.layers);
  doc.layers = swap(doc.layers);
  return doc;
}

/** Plays a file from lottieFile(). at(place 0 to 1, width, height) returns a canvas with that moment, or null while it loads. */
export function createLottie({ doc, library }, { colours, words } = {}) {
  const canvas = document.createElement('canvas'),
    frames = doc.op - (doc.ip || 0);
  let animation = null,
    ready = false,
    shown = '';
  [canvas.width, canvas.height] = [2, 2];
  function build(options) {
    animation?.destroy();
    ready = false;
    shown = '';
    animation = library.loadAnimation({
      renderer: 'canvas', loop: false, autoplay: false, animationData: paintWords(dressLottie(doc, options.colours, options.words)),
      rendererSettings: { context: canvas.getContext('2d'), clearCanvas: true, preserveAspectRatio: 'xMidYMid meet', dpr: 1 },
    });
    animation.setSubframe(true);
    if (animation.isLoaded) ready = true;
    else animation.addEventListener('DOMLoaded', () => (ready = true));
  }
  build({ colours, words });
  return {
    canvas,
    dress: build,
    get ready() {
      return ready;
    },
    at(place, w, h) {
      if (!ready) return null;
      [w, h] = [Math.max(2, Math.round(w)), Math.max(2, Math.round(h))];
      const frame = Math.min(frames - 0.01, Math.max(0, place * frames)),
        key = [frame.toFixed(2), w, h].join();
      if (key === shown) return canvas;
      if (canvas.width !== w || canvas.height !== h) {
        [canvas.width, canvas.height] = [w, h];
        animation.resize(w, h);
      }
      animation.goToAndStop(frame, true);
      shown = key;
      return canvas;
    },
    dispose() {
      animation?.destroy();
      animation = null;
      ready = false;
      [canvas.width, canvas.height] = [1, 1];
    },
  };
}

// Overlays ask for a moment while they draw; the file loads behind them.
export function createLottieShelf(onReady = () => {}) {
  const kept = new Map();
  return {
    get(file, colours, words) {
      const key = file.hash + JSON.stringify([colours, words]);
      let k = kept.get(key);
      if (!k) {
        k = { art: null };
        kept.set(key, k);
        lottieFile(file)
          .then((file) => createLottie(file, { colours, words }))
          .then((art) => {
            if (!kept.has(key)) return art.dispose();
            k.art = art;
            onReady();
          })
          .catch(() => {});
        if (kept.size > 16) {
          const [old, was] = kept.entries().next().value;
          was.art?.dispose();
          kept.delete(old);
        }
      }
      return k.art;
    },
  };
}
