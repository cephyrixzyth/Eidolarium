// The second picture: an upright (or square) version of the show for phones and
// social media, drawn at the same time as the wide program. It has a framing of
// its own and can lay out the text and overlays again for its own shape.
import { createFlashGuard, frameCells } from './performance-model.js';

export const SHAPES = [
  ['9:16', 'Upright 9:16 (Reels, Shorts, TikTok)'],
  ['4:5', 'Upright 4:5 (feed posts)'],
  ['1:1', 'Square'],
  ['16:9', 'Wide 16:9'],
];
export const FRAMINGS = [
  ['crop', 'Cut a part out of the picture'],
  ['blur', 'Whole picture over a blurred copy'],
  ['stack', 'Left half above the right half'],
];

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** Width and height in pixels for a shape; `long` is the longer side. */
export function shapeSize(shape, long) {
  const [a, b] = (SHAPES.some(([v]) => v === shape) ? shape : '9:16').split(':').map(Number);
  const k = clamp(Number(long) || 1920, 256, 3840) / Math.max(a, b);
  return [Math.round((a * k) / 2) * 2, Math.round((b * k) / 2) * 2];
}

/** The largest part of a w×h picture with the given aspect, made smaller by `zoom` and centred on x, y (0 to 1). */
export function cropFor(w, h, aspect, { x = 0.5, y = 0.5, zoom = 1 } = {}) {
  const k = Math.max(1, zoom),
    cw = Math.min(w, h * aspect) / k,
    ch = Math.min(h, w / aspect) / k;
  return [(w - cw) * clamp(x), (h - ch) * clamp(y), cw, ch];
}

/** What to draw: [source x, y, w, h, target x, y, w, h, blurred] in order. */
export function framing(mode, [w, h], [W, H], place) {
  const cut = (sx, sw, dy, dh) => {
    const c = cropFor(sw, h, W / dh, place);
    return [sx + c[0], c[1], c[2], c[3], 0, dy, W, dh, false];
  };
  if (mode === 'stack') return [cut(0, w / 2, 0, H / 2), cut(w / 2, w / 2, H / 2, H / 2)];
  if (mode === 'blur') {
    const k = Math.min(W / w, H / h);
    return [
      [...cropFor(w, h, W / H), 0, 0, W, H, true],
      [0, 0, w, h, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k, false],
    ];
  }
  return [cut(0, w, 0, H)];
}

/**
 * Where the picture is busiest from left to right, 0 to 1, or null when next to
 * nothing moves. `now` and `before` are grey values, `w` to a row.
 */
export function busiest(now, before, w) {
  if (!before || before.length !== now.length) return null;
  let sum = 0,
    at = 0;
  for (let i = 0; i < now.length; i++) {
    const d = Math.abs(now[i] - before[i]);
    if (d < 10) continue; // grain and compression
    sum += d;
    at += d * (i % w);
  }
  return sum < now.length ? null : at / sum / (w - 1);
}

/** The crop position that puts `centre` (0 to 1 of the whole width) in the middle of a cut `part` wide. */
export const placeFor = (centre, part) => (part >= 1 ? 0.5 : clamp((centre - part / 2) / (1 - part)));

const SMALL = [48, 27];

/** Softens rapid flashes on a picture that does not come from the limited program. */
export function createSoftener(make, guard = createFlashGuard()) {
  const probe = make(32, 18),
    held = make(2, 2);
  let fresh = false,
    looked = -Infinity;
  return {
    dark() {
      guard.dark();
      held.ctx.fillStyle = '#000';
      held.ctx.fillRect(0, 0, held.canvas.width, held.canvas.height);
      fresh = true;
    },
    apply(canvas, ctx, now, v) {
      if (held.canvas.width !== canvas.width || held.canvas.height !== canvas.height) {
        Object.assign(held.canvas, { width: canvas.width, height: canvas.height });
        fresh = false;
        guard.reset();
      }
      const limits = { maxFlashes: v['safety.maxFlashes'], threshold: v['safety.threshold'] },
        armed = guard.armed(now, limits.maxFlashes);
      // Reading back is slow: every other picture will do until something flashes.
      if (!armed && now - looked < 32) return;
      looked = now;
      probe.ctx.drawImage(canvas, 0, 0, 32, 18);
      const k = guard.check(frameCells(probe.ctx.getImageData(0, 0, 32, 18).data), now, limits);
      if (k < 1 && fresh) {
        ctx.save();
        ctx.globalAlpha = 1 - k;
        ctx.drawImage(held.canvas, 0, 0);
        ctx.restore();
      }
      fresh = armed || k < 1;
      if (fresh) held.ctx.drawImage(canvas, 0, 0);
    },
  };
}

/**
 * values(): the settings. finished(): the program as everyone sees it.
 * drawOver(canvas, ctx, now): the text and overlays for this shape. look(canvas, ctx): the master look.
 */
export function createSecondPicture({ values, finished, drawOver, look }) {
  const make = (w, h, read = false) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return { canvas, ctx: canvas.getContext('2d', { alpha: false, willReadFrequently: read }) };
  };
  const out = make(2, 2),
    clean = make(2, 2);
  let tiny = null,
    soft = null,
    before = null,
    centre = 0.5,
    goal = 0.5,
    lookedAt = 0,
    movedAt = 0,
    dark = true,
    kept = false,
    fresh = false;
  const softener = createSoftener(make);
  function follow(source, w, h, W, H, zoom, now) {
    tiny ||= make(...SMALL, true);
    if (now - lookedAt > 120) {
      lookedAt = now;
      tiny.ctx.drawImage(source, 0, 0, ...SMALL);
      const px = tiny.ctx.getImageData(0, 0, ...SMALL).data,
        grey = new Uint8Array(px.length / 4);
      for (let i = 0; i < grey.length; i++) grey[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
      goal = busiest(grey, before, SMALL[0]) ?? goal;
      before = grey;
    }
    // An unhurried camera: about a second and a half to get there.
    const dt = Math.min(0.2, (now - movedAt) / 1000);
    movedAt = now;
    centre += (goal - centre) * (1 - Math.exp(-dt * 1.6));
    return placeFor(centre, cropFor(w, h, W / H, { zoom })[2] / w);
  }
  return {
    canvas: out.canvas,
    clean: clean.canvas,
    /** Keeps the program as it is before text and overlays go on. */
    keep(program) {
      if (clean.canvas.width !== program.width || clean.canvas.height !== program.height) {
        clean.canvas.width = program.width;
        clean.canvas.height = program.height;
      }
      clean.ctx.drawImage(program, 0, 0);
      dark = false;
      kept = fresh = true;
    },
    /** The program went dark. */
    black() {
      dark = kept = fresh = true;
      clean.ctx.fillStyle = '#000';
      clean.ctx.fillRect(0, 0, clean.canvas.width, clean.canvas.height);
    },
    /** Puts the master look on the kept picture, for recording it without text. Call it after draw(). */
    finishClean() {
      if (fresh && !dark) look(clean.canvas, clean.ctx);
      fresh = false;
    },
    draw(now = performance.now()) {
      const v = values(),
        [W, H] = shapeSize(v['tall.shape'], v['tall.size']),
        plain = v['tall.text'] !== 'wide' && kept,
        source = plain ? clean.canvas : finished();
      // Nothing new was drawn, as when the show is paused.
      if (!source?.width || (plain && !fresh)) return;
      if (out.canvas.width !== W || out.canvas.height !== H) {
        out.canvas.width = W;
        out.canvas.height = H;
      }
      const { ctx } = out,
        w = source.width,
        h = source.height,
        mode = v['tall.framing'],
        zoom = v['tall.zoom'] || 1;
      const x = v['tall.follow'] && mode === 'crop' ? follow(source, w, h, W, H, zoom, now) : v['tall.x'];
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      for (const [sx, sy, sw, sh, dx, dy, dw, dh, blurred] of framing(mode, [w, h], [W, H], { x, y: v['tall.y'], zoom })) {
        if (!blurred) {
          ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
          continue;
        }
        // Drawn very small first: cheaper than a wide blur of every pixel.
        soft ||= make(36, 64);
        soft.ctx.filter = 'blur(1.5px) brightness(0.6)';
        soft.ctx.drawImage(source, sx, sy, sw, sh, -2, -2, 40, 68);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(soft.canvas, dx, dy, dw, dh);
      }
      if (!plain) return;
      if (dark) return softener.dark();
      if (v['tall.text'] === 'own') drawOver(out.canvas, ctx, now);
      look(out.canvas, ctx);
      if (v['safety.limiter']) softener.apply(out.canvas, ctx, now, v);
    },
  };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

/** Its place under Program recording: a small live view, where it can be moved by hand, and the buttons. */
export function mountSecondPicture({ host, settings, second, notify }) {
  const on = el('input', { type: 'checkbox', id: 'second-picture-on' }),
    view = el('canvas', { className: 'second-picture-view', width: 90, height: 160, tabIndex: 0 }),
    pop = el('button', { type: 'button', className: 'secondary', id: 'second-picture-window', textContent: 'Open in a window' }),
    live = el('button', { type: 'button', className: 'secondary', id: 'second-picture-live' }),
    line = el('p', { className: 'stream-status', id: 'second-picture-status' }),
    more = el('div', { className: 'second-picture' }, view, el('div', {}, pop, live, line));
  line.setAttribute('role', 'status');
  view.setAttribute('role', 'img');
  view.setAttribute('aria-label', 'Second picture. Drag it, or use the arrow keys, to choose the part that is shown.');
  host.append(el('label', {}, on, ' Second picture for phones'), more);
  const ctx = view.getContext('2d', { alpha: false });
  let painted = 0,
    win = null,
    winView = null;
  const sync = () => {
    on.checked = !!settings.get('tall.on');
    more.hidden = !on.checked;
  };
  on.onchange = () => settings.set('tall.on', on.checked);
  const stop = settings.subscribe((keys) => keys.some((k) => k.startsWith('tall.')) && sync());
  const round = (v) => Math.round(clamp(v) * 100) / 100;
  const move = (dx, dy) => {
    settings.set('tall.x', round(settings.get('tall.x') + dx));
    settings.set('tall.y', round(settings.get('tall.y') + dy));
  };
  // The picture goes along with the finger, so the cut goes the other way.
  view.onpointerdown = (e) => {
    view.setPointerCapture(e.pointerId);
    let { clientX: px, clientY: py } = e,
      x = settings.get('tall.x'),
      y = settings.get('tall.y');
    view.onpointermove = (m) => {
      x = clamp(x - ((m.clientX - px) / view.clientWidth) * 0.5);
      y = clamp(y - ((m.clientY - py) / view.clientHeight) * 0.5);
      [px, py] = [m.clientX, m.clientY];
      settings.set('tall.x', round(x));
      settings.set('tall.y', round(y));
    };
    view.onpointerup = view.onpointercancel = () => (view.onpointermove = null);
  };
  view.onkeydown = (e) => {
    const step = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    move(...step);
  };
  view.onwheel = (e) => {
    e.preventDefault();
    settings.set('tall.zoom', Math.min(4, Math.max(1, Math.round((settings.get('tall.zoom') - Math.sign(e.deltaY) * 0.1) * 20) / 20)));
  };
  pop.onclick = () => {
    if (win && !win.closed) return win.focus();
    win = window.open('', '', 'width=405,height=720');
    if (!win) return notify('The browser blocked the window. Allow pop-ups for this page.');
    win.document.title = 'Eidolarium second picture';
    winView = win.document.createElement('canvas');
    winView.style.cssText = 'display:block;width:100vw;height:100vh;object-fit:contain';
    winView.ondblclick = () => win.document.documentElement.requestFullscreen?.().catch(() => {});
    win.document.body.style.cssText = 'margin:0;background:#000;overflow:hidden';
    win.document.body.append(winView);
  };
  window.addEventListener('pagehide', () => win?.close());
  sync();
  return {
    live,
    line,
    paint(now) {
      if (!settings.get('tall.on')) return;
      const { canvas } = second,
        { width: w, height: h } = canvas;
      if (win && !win.closed) {
        if (winView.width !== w || winView.height !== h) Object.assign(winView, { width: w, height: h });
        winView.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0);
      }
      if (now - painted < 60 || !view.offsetParent) return;
      painted = now;
      const k = 160 / Math.max(w, h),
        size = [Math.round(w * k), Math.round(h * k)];
      if (view.width !== size[0] || view.height !== size[1]) [view.width, view.height] = size;
      ctx.drawImage(canvas, 0, 0, ...size);
    },
    dispose: stop,
  };
}
