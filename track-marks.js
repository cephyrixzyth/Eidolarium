// The clip effect "Tracking marks": boxes, lines and numbers on what moves in a picture, or
// on its bright or dark parts. clip-fx.js hands in the picture as a small grid and lays the
// drawing over the full one.
import { createFollower, findShapes } from './moving-shapes.js';

export const GRID = 96; // cells along the longer side
const EVERY = 0.08; // seconds between the two pictures that are compared
const HOLD = 0.2; // a cell counts as moving this long after it changed
const LEARN = 1.5; // seconds until something that stays belongs to the ground

/** Which cells of an RGBA grid count. seen: what the last call returned, or null. */
export function markCells(rgba, seen, { what = 'moves', level = 0.5, dt = 0 } = {}) {
  const n = rgba.length / 4,
    front = new Uint8Array(n);
  if (what !== 'moves') {
    // Half way is middle grey; further up takes in more of the picture.
    const line = (what === 'dark' ? level : 1 - level) * 255;
    for (let i = 0; i < n; i++) {
      const k = i * 4,
        y = rgba[k] * 0.299 + rgba[k + 1] * 0.587 + rgba[k + 2] * 0.114;
      front[i] = rgba[k + 3] > 60 && (what === 'dark' ? y < line : y > line) ? 1 : 0;
    }
    return { front };
  }
  // What stands out from the ground, which is learned in a second or two, and changed
  // just now: so a thing is marked where it is, not where it was.
  const same = seen?.back && seen.back.length === rgba.length;
  const heat = same ? seen.heat : new Float32Array(n),
    back = same ? seen.back : Float32Array.from(rgba);
  let before = same ? seen.before : rgba.slice(),
    age = same ? seen.age + dt : 0;
  const least = 24 + (1 - level) * (1 - level) * 400,
    far = (k, other) => Math.abs(rgba[k] - other[k]) + Math.abs(rgba[k + 1] - other[k + 1]) + Math.abs(rgba[k + 2] - other[k + 2]) > least;
  const compare = age >= EVERY,
    learn = 1 - Math.exp(-dt / LEARN),
    slow = learn / 20; // so a thing passing by leaves no hole in the ground
  for (let i = 0; i < n; i++) {
    const k = i * 4;
    heat[i] = compare && far(k, before) ? HOLD : Math.max(0, heat[i] - dt);
    front[i] = far(k, back) ? 1 : 0;
    for (let c = k; c < k + 3; c++) back[c] += (rgba[c] - back[c]) * (front[i] && heat[i] ? slow : learn);
  }
  if (compare) (before = rgba.slice()), (age = 0);
  return { front, back, before, heat, age };
}

/** Which marks are joined: pairs of places in the list. */
export function markLines(marks, lines, aspect = 16 / 9) {
  const far = (a, b) => Math.hypot((marks[a].x - marks[b].x) * aspect, marks[a].y - marks[b].y);
  const pairs = [];
  if (lines === 'chain') for (let i = 1; i < marks.length; i++) pairs.push([i - 1, i]);
  if (lines === 'all') for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) pairs.push([i, j]);
  if (lines === 'near') {
    const had = new Set();
    for (let i = 0; i < marks.length; i++) {
      const others = marks.map((_, j) => j).filter((j) => j !== i).sort((p, q) => far(i, p) - far(i, q));
      for (const j of others.slice(0, 2)) {
        const id = Math.min(i, j) + '-' + Math.max(i, j);
        if (!had.has(id)) had.add(id), pairs.push([Math.min(i, j), Math.max(i, j)]);
      }
    }
  }
  return pairs;
}

export function markText(mark, text) {
  const three = (x) => x.toFixed(3);
  if (text === 'number') return String(mark.id).padStart(2, '0');
  if (text === 'place') return `${three(mark.x)}  ${three(1 - mark.y)}`;
  if (text === 'size') return `${(mark.size * 100).toFixed(1)} %`;
  if (text === 'all') return `${String(mark.id).padStart(2, '0')}  ${three(mark.x)}  ${three(1 - mark.y)}  ${(mark.size * 100).toFixed(1)} %`;
  return '';
}

/** Follows the marks of one clip. see(rgba, w, h, options) returns them, oldest first. */
export function createMarks() {
  let seen = null,
    follow = null,
    clock = 0,
    shown = new Map(); // number → where its box is drawn, which glides
  return {
    see(rgba, w, h, { what, level, least = 0.005, most = 12, dt = 0 }) {
      if (!follow) follow = createFollower({ reach: 0.2, patience: 0.4 });
      clock += dt;
      seen = markCells(rgba, seen, { what, level, dt });
      const shapes = findShapes(seen.front, w, h, Math.max(1, least * w * h), most, { gap: 1, needs: seen.heat });
      const ease = 1 - Math.exp(-dt * 45);
      const next = new Map();
      const marks = follow(shapes, clock).slice(0, most).map((mark) => {
        const was = shown.get(mark.id);
        const box = was ? was.map((x, i) => x + (mark.box[i] - x) * ease) : [...mark.box];
        next.set(mark.id, box);
        return { id: mark.id, size: mark.size, box, x: box[0] + box[2] / 2, y: 1 - box[1] - box[3] / 2 };
      });
      shown = next;
      return marks;
    },
  };
}

/** Draws the marks on a clear canvas. */
export function drawMarks(ctx, W, H, marks, { shape = 'box', lines = 'near', text = 'number', width = 0.003, letters = 0.022, color = '#ffffff', rest = 0 } = {}) {
  ctx.clearRect(0, 0, W, H);
  const pen = Math.max(1, width * H);
  const boxes = marks.map(({ box: [x, y, w, h] }) => [x * W, y * H, w * W, h * H]);
  if (rest > 0) {
    ctx.fillStyle = `rgba(0,0,0,${rest})`;
    ctx.fillRect(0, 0, W, H);
    for (const box of boxes) ctx.clearRect(...box);
  }
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineWidth = pen;
  ctx.beginPath();
  for (const [i, j] of markLines(marks, lines, W / H)) {
    ctx.moveTo(marks[i].x * W, (1 - marks[i].y) * H);
    ctx.lineTo(marks[j].x * W, (1 - marks[j].y) * H);
  }
  ctx.stroke();
  ctx.font = `500 ${Math.max(8, letters * H)}px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace`;
  ctx.textBaseline = 'bottom';
  boxes.forEach(([x, y, w, h], i) => {
    const cx = x + w / 2,
      cy = y + h / 2,
      arm = Math.min(w, h) * 0.25;
    ctx.beginPath();
    if (shape === 'box') ctx.rect(x, y, w, h);
    if (shape === 'corners')
      for (const [px, py, dx, dy] of [[x, y, arm, arm], [x + w, y, -arm, arm], [x + w, y + h, -arm, -arm], [x, y + h, arm, -arm]]) {
        ctx.moveTo(px + dx, py);
        ctx.lineTo(px, py);
        ctx.lineTo(px, py + dy);
      }
    if (shape === 'ring') ctx.ellipse(cx, cy, Math.max(w, h) / 2, Math.max(w, h) / 2, 0, 0, Math.PI * 2);
    if (shape === 'cross') {
      const r = H * 0.02;
      ctx.moveTo(cx - r, cy), ctx.lineTo(cx + r, cy), ctx.moveTo(cx, cy - r), ctx.lineTo(cx, cy + r);
    }
    ctx.stroke();
    if (shape === 'dot') ctx.beginPath(), ctx.arc(cx, cy, pen * 2.5, 0, Math.PI * 2), ctx.fill();
    const words = markText(marks[i], text);
    if (!words) return;
    // Above the box, or inside it at the top edge of the picture.
    const [tx, ty] = shape === 'cross' || shape === 'dot' ? [cx + pen * 4, cy - pen * 2] : [x, y - pen * 1.5];
    const high = letters * H * 1.3;
    ctx.fillText(words, Math.max(0, Math.min(tx, W - ctx.measureText(words).width)), ty < high ? ty + high + pen * 3 : ty);
  });
}
