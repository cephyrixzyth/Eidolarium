// Outlines traced from canvases: text in any installed font, pictures, and the
// layers under a line-art layer while they move.
import { contours, fitShapes, packShapes, simplify } from './outline.js';

export const FONTS = {
  'system-ui, sans-serif': 'Sans serif',
  'Georgia, serif': 'Serif',
  'ui-monospace, monospace': 'Monospace',
  'Impact, Haettenschweiler, sans-serif': 'Condensed bold',
};
const texts = new Map();
/** Closed outlines of a text, centred, the longer side 1. Lines are split at line breaks. */
export function textShapes(text, font, bold = true) {
  const key = JSON.stringify([text, font, bold]);
  if (texts.has(key)) return texts.get(key);
  const lines = text.split('\n').slice(0, 6),
    canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  let px = 180;
  const style = () => (ctx.font = (bold ? 700 : 400) + ' ' + px + 'px ' + font);
  style();
  const width = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));
  // Long text is traced smaller, so it takes no longer than short text.
  px = Math.max(24, Math.min(px, (px * 1700) / width));
  canvas.width = Math.min(2000, Math.ceil((width * px) / 180 + px));
  canvas.height = Math.ceil(px * (1.25 * lines.length + 0.5));
  style();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, canvas.width / 2, px * (0.85 + 1.25 * i)));
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height),
    field = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < field.length; i++) field[i] = data[i * 4 + 3];
  const loops = contours(field, canvas.width, canvas.height, 128).map((points) => ({ points: ring(points, px / 400), closed: true, fill: '#ffffff', line: null }));
  const shapes = loops.length ? fitShapes(loops) : [];
  if (texts.size > 40) texts.delete(texts.keys().next().value);
  texts.set(key, shapes);
  return shapes;
}
// A loop has no ends, so it is thinned out in two halves that meet at its far corner.
function ring(points, tolerance) {
  let far = 0,
    at = 0;
  points.forEach((p, i) => {
    const d = Math.hypot(p[0] - points[0][0], p[1] - points[0][1]);
    if (d > far) [far, at] = [d, i];
  });
  return [...simplify(points.slice(0, at + 1), tolerance).slice(0, -1), ...simplify([...points.slice(at), points[0]], tolerance).slice(0, -1)];
}
/** Brightness of a picture, slightly blurred, as a field `w` wide. */
export function brightness(source, w, h, ctx) {
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h),
    raw = new Float32Array(w * h),
    out = new Float32Array(w * h);
  for (let i = 0; i < raw.length; i++) raw[i] = (data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11) / 255;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - 1),
        r = Math.min(w - 1, x + 1),
        t = Math.max(0, y - 1) * w,
        b = Math.min(h - 1, y + 1) * w,
        m = y * w;
      out[m + x] = (raw[m + x] * 4 + (raw[m + l] + raw[m + r] + raw[t + x] + raw[b + x]) * 2 + raw[t + l] + raw[t + r] + raw[b + l] + raw[b + r]) / 16;
    }
  return out;
}
/** Contour lines of a field at `levels` heights between dark and light, in cells. */
export function traceField(field, w, h, levels, tolerance, first = 0) {
  const out = [];
  for (let k = 0; k < levels; k++) {
    const level = levels === 1 ? first || 0.5 : (k + 1) / (levels + 1);
    for (const points of contours(field, w, h, level)) if (points.length > 7) out.push({ points: ring(points, tolerance), level });
  }
  return out;
}
/** A picture file as a saved drawing. */
export async function tracePicture(file, levels = 3) {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('That picture cannot be opened.');
  });
  const k = 320 / Math.max(image.width, image.height),
    w = Math.max(2, Math.round(image.width * k)),
    h = Math.max(2, Math.round(image.height * k));
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const loops = traceField(brightness(image, w, h, ctx), w, h, levels, 0.35);
  const { data } = ctx.getImageData(0, 0, w, h);
  image.close();
  if (!loops.length) throw new Error('No outlines were found. Use a picture with clear light and dark areas.');
  const hex = (x, y) => {
    const i = (Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4;
    return '#' + [0, 1, 2].map((c) => data[i + c].toString(16).padStart(2, '0')).join('');
  };
  return packShapes(fitShapes(loops.map((l) => ({ points: l.points, closed: true, fill: null, line: hex(...l.points[0]) }))));
}
