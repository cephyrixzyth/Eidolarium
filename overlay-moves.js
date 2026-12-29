// How an overlay comes in and goes out, beyond a plain fade: wipes, zooms,
// a slam, sliding slices, melting. Works on a 2D context with any drawing.

export const MOVES = [
  ['fade', 'Fade'],
  ['cut', 'Cut'],
  ['left', 'Fly from the left'],
  ['right', 'Fly from the right'],
  ['top', 'Drop from above and bounce'],
  ['bottom', 'Rise from below'],
  ['wipe', 'Wipe across'],
  ['iris', 'Open from the middle'],
  ['zoom', 'Grow'],
  ['slam', 'Slam down and shake'],
  ['spin', 'Spin in'],
  ['flip', 'Turn round like a card'],
  ['screen', 'Switch on like an old television'],
  ['flicker', 'Flicker like neon'],
  ['glitch', 'Broken into slices'],
  ['tiles', 'Tile by tile'],
  ['blinds', 'Blinds'],
  ['melt', 'Melt'],
];
const NAMES = new Set(MOVES.map(([id]) => id));
export const isMove = (v) => NAMES.has(v);
const LAYERED = new Set(['glitch', 'tiles', 'blinds', 'melt']);

const out = (t) => 1 - (1 - t) ** 3;
const back = (t) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2; // a little too far, and back
const noise = (n) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
function bounce(t) {
  if (t < 0.5) return (t * 2) ** 2;
  if (t < 0.8) return 1 - 0.22 * (1 - ((t - 0.65) / 0.15) ** 2);
  return 1 - 0.06 * (1 - ((t - 0.9) / 0.1) ** 2);
}

/**
 * Draws with a move `k` of the way in (0 hidden, 1 there). `box` is where the
 * drawing lies ({ x, y, w, h }), `layer()` gives an empty context as large as
 * the picture and `paint(ctx)` draws. The caller's alpha is kept.
 */
export function drawMoving(ctx, move, k, { w, h, box, layer, paint }) {
  if (k <= 0) return;
  if (k >= 1 || move === 'cut') return paint(ctx);
  const cx = box.x + box.w / 2,
    cy = box.y + box.h / 2,
    alpha = ctx.globalAlpha;
  const about = (sx, sy, angle = 0) => {
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.scale(sx, sy);
    ctx.translate(-cx, -cy);
  };
  const clip = (build) => {
    ctx.beginPath();
    build();
    ctx.clip();
  };
  if (LAYERED.has(move)) {
    const l = layer();
    paint(l);
    const from = l.canvas;
    const copy = (x, y, cw, ch, dx = 0, dy = 0) => cw >= 1 && ch >= 1 && ctx.drawImage(from, x, y, cw, ch, x + dx, y + dy, cw, ch);
    if (move === 'glitch') {
      const rows = 18,
        step = Math.ceil(h / rows),
        beat = Math.floor(k * 14);
      for (let i = 0; i < rows; i++) {
        if (noise(i * 3 + beat) > 0.35 + k) continue;
        copy(0, i * step, w, step, Math.round((noise(i + beat * 17) - 0.5) * w * 0.5 * (1 - k)));
      }
    } else if (move === 'tiles') {
      const n = 14,
        size = Math.max(4, Math.ceil(Math.max(box.w, box.h) / n));
      for (let y = 0; y * size < box.h; y++)
        for (let x = 0; x * size < box.w; x++) if (noise(x * 31 + y * 57 + 1) < k) copy(Math.floor(box.x) + x * size, Math.floor(box.y) + y * size, size, size);
    } else if (move === 'blinds') {
      const n = 10,
        step = Math.ceil(box.h / n);
      for (let i = 0; i < n; i++) copy(0, Math.floor(box.y) + i * step, w, Math.ceil(step * out(k)));
    } else {
      // Columns run down one after the other, each a little ahead of or behind its neighbour.
      const n = 48,
        step = Math.max(1, Math.ceil(box.w / n)),
        gone = 1 - k;
      let late = 0.3;
      for (let i = 0; i < n; i++) {
        late = Math.min(0.6, Math.max(0, late + (noise(i + 5) - 0.5) * 0.3));
        const fall = Math.max(0, gone * 1.6 - late) ** 2 * (h - box.y);
        const x = Math.floor(box.x) + i * step;
        ctx.globalAlpha = alpha * Math.min(1, k * 4);
        // Stretched as it goes, like wax.
        ctx.drawImage(from, x, box.y, step, box.h, x, box.y + fall, step, box.h * (1 + gone * 0.8));
      }
    }
    return;
  }
  ctx.save();
  if (move === 'left') ctx.translate(-(box.x + box.w) * (1 - out(k)), 0);
  else if (move === 'right') ctx.translate((w - box.x) * (1 - out(k)), 0);
  else if (move === 'top') ctx.translate(0, -(box.y + box.h) * (1 - bounce(k)));
  else if (move === 'bottom') ctx.translate(0, (h - box.y) * (1 - out(k)));
  else if (move === 'wipe') clip(() => ctx.rect(box.x, 0, box.w * out(k), h));
  else if (move === 'iris') clip(() => ctx.arc(cx, cy, (Math.hypot(box.w, box.h) / 2) * out(k), 0, Math.PI * 2));
  else if (move === 'zoom') about(Math.max(0.001, back(k)), Math.max(0.001, back(k)));
  else if (move === 'spin') about(out(k), out(k), (1 - out(k)) * -Math.PI * 3);
  else if (move === 'flip') about(Math.max(0.001, Math.abs(Math.cos((1 - out(k)) * Math.PI * 2.5))), 1);
  else if (move === 'screen') about(Math.min(1, k * 2.5), k < 0.4 ? 0.02 : 0.02 + 0.98 * out((k - 0.4) / 0.6));
  else if (move === 'flicker') ctx.globalAlpha = alpha * (noise(Math.floor(k * 22)) < k * 1.15 ? 1 : 0.08);
  else if (move === 'slam') {
    // Falls towards the picture for the first third, then the picture shakes.
    const fall = Math.min(1, k / 0.35),
      after = Math.max(0, (k - 0.35) / 0.65),
      shake = k > 0.35 ? (1 - after) ** 2 * box.h * 0.12 : 0;
    ctx.translate((noise(k * 91) - 0.5) * shake, (noise(k * 57) - 0.5) * shake);
    about(1 + 3.5 * (1 - fall ** 3), 1 + 3.5 * (1 - fall ** 3));
    ctx.globalAlpha = alpha * fall;
  } else ctx.globalAlpha = alpha * k;
  paint(ctx);
  ctx.restore();
}

// ── Hits: an overlay thrown on for a moment ──

/** Remembers which overlays were thrown, by id. Nothing of this is saved with the show. */
export function createHits() {
  const until = new Map();
  let serial = 0;
  return {
    throw(id, now, seconds) {
      until.set(id, { until: now + seconds * 1000, serial: ++serial });
    },
    /** The number of the throw that is on now, or 0. */
    on(id, now) {
      const hit = until.get(id);
      if (!hit) return 0;
      if (now < hit.until) return hit.serial;
      until.delete(id);
      return 0;
    },
    get any() {
      return until.size > 0;
    },
  };
}
/** The overlays the Logo hit key throws: the chosen ones, else the first logo. */
export function thrownBy(overlays) {
  const chosen = overlays.filter((o) => o.thrown);
  if (chosen.length) return chosen;
  const logo = overlays.find((o) => o.kind === 'image' && o.images?.length);
  return logo ? [logo] : [];
}
