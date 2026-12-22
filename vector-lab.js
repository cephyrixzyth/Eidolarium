// Line art: an SVG drawing, a traced picture, text, or the outlines of the layers
// below, drawn as glowing lines that can draw themselves.
import { buildForm, clamp, element, targets, validateOptions, withMotion } from './lab-form.js';
import { packShapes, readSvg, unpackShapes } from './outline.js';
import { FONTS, brightness, textShapes, traceField, tracePicture } from './outline-canvas.js';

const defaults = {
  source: 'text', text: 'EIDOLARIUM', font: 'system-ui, sans-serif', bold: true, art: null,
  look: 'lines', drawing: 'loop', speed: 0.25, drawn: 1, ownColors: false, colorA: '#5fe3d0', colorB: '#ffb066',
  width: 3, glow: 0.6, wobble: 0, echoes: 0, echoStep: 0.12, size: 0.8, levels: 3, detail: 160, response: 0.4,
};
export const limits = {
  speed: [0.02, 4, 0.01], drawn: [0, 1, 0.01], width: [0.5, 30, 0.5], glow: [0, 1, 0.01], wobble: [0, 1, 0.01], echoes: [0, 12, 1],
  echoStep: [-0.3, 0.3, 0.01], size: [0.05, 3, 0.01], levels: [1, 6, 1], detail: [60, 320, 10], response: [0, 1, 0.01],
};
const choices = { source: ['text', 'art', 'below'], look: ['lines', 'filled', 'both'], drawing: ['whole', 'loop', 'beat', 'manual', 'chase'], font: Object.keys(FONTS) };
const motion = targets({ drawn: 'Drawn part', width: 'Line width', glow: 'Glow', wobble: 'Wobble', size: 'Size', echoStep: 'Echo spacing' }, limits, defaults);
const COLOR = /^#[0-9a-f]{6}$/i;
const drawings = new WeakMap();
const drawingOf = (art) => {
  if (!drawings.has(art)) drawings.set(art, unpackShapes(art));
  return drawings.get(art);
};

export function validateVector(value) {
  const s = validateOptions(value, defaults, limits, choices, ['bold', 'ownColors']);
  if (typeof (s.text = value.text ?? defaults.text) !== 'string' || s.text.length > 200) throw new Error('Use up to 200 characters.');
  for (const k of ['colorA', 'colorB']) if (!COLOR.test((s[k] = value[k] ?? defaults[k]))) throw new Error('Choose a colour.');
  s.art = value.art ?? null;
  if (s.art) unpackShapes(s.art);
  if (s.source === 'art' && !s.art) throw new Error('Choose an SVG or picture file first.');
  return s;
}
/** How much of the drawing shows: [start, end] from 0 to 1, by the way it is drawn. */
export function drawnRange(s, time, beat) {
  if (s.drawing === 'whole') return [0, 1];
  if (s.drawing === 'manual') return [0, s.drawn];
  const p = (s.drawing === 'beat' ? beat * s.speed : time * s.speed) % 1;
  if (s.drawing === 'chase') return [p, p + 0.25];
  // Draws in, holds, then draws out from its start.
  return p < 0.45 ? [0, p / 0.45] : p < 0.65 ? [0, 1] : [(p - 0.65) / 0.35, 1];
}
const mixHex = (a, b, t) => 'rgb(' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)).join(',') + ')';

function player(canvas, initial) {
  let s = initial;
  const out = canvas.getContext('2d'),
    work = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  // The part [a, b] of a line, by length.
  function part(line, a, b, place) {
    const { points, along, total } = line;
    if (b <= a) return;
    let started = false;
    const from = a * total,
      to = b * total;
    for (let i = 1; i < points.length; i++) {
      if (along[i] < from) continue;
      if (along[i - 1] > to) break;
      const at = (d) => {
        const k = clamp((d - along[i - 1]) / Math.max(1e-9, along[i] - along[i - 1]), 0, 1);
        return place(points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k);
      };
      if (!started) out.moveTo(...at(from));
      started = true;
      out.lineTo(...at(to));
    }
  }
  const measured = new WeakMap();
  function measure(shape) {
    if (measured.has(shape)) return measured.get(shape);
    const points = shape.closed ? [...shape.points, shape.points[0]] : shape.points,
      along = [0];
    for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    const m = { points, along, total: along.at(-1) };
    measured.set(shape, m);
    return m;
  }
  return {
    setSettings(next) {
      s = next;
    },
    render(t, controls, audio, animated = {}, environment = {}) {
      const v = withMotion(s, motion, animated),
        w = canvas.width,
        h = canvas.height;
      out.setTransform(1, 0, 0, 1, 0, 0);
      out.clearRect(0, 0, w, h);
      let shapes,
        unit = Math.min(w, h * 1.6);
      if (s.source === 'below') {
        if (!environment.inputCanvas) return;
        const gw = s.detail,
          gh = Math.max(2, Math.round((gw * h) / w));
        shapes = traceField(brightness(environment.inputCanvas, gw, gh, work), gw, gh, s.levels, 0.12).map((l) => ({
          points: l.points.map(([x, y]) => [((x + 0.5) / gw - 0.5) * 1, (((y + 0.5) / gh - 0.5) * h) / w]), closed: true, fill: null, line: null, level: l.level,
        }));
        unit = w;
      } else shapes = s.source === 'art' ? drawingOf(s.art) : textShapes(s.text, s.font, s.bold);
      if (!shapes.length) return;
      const pulse = 1 + (audio?.bass || 0) * v.response * 0.4;
      const base = unit * (s.source === 'below' ? 1 : v.size * pulse) * (0.65 + 0.7 * controls.scale);
      const beat = Number.isFinite(audio?.beat) ? audio.beat : t * 2,
        time = t * (0.4 + 1.2 * controls.motion),
        [a, b] = drawnRange(v, time, beat);
      const wobble = v.wobble * 0.03;
      const place = (x, y) => (wobble ? [x + wobble * Math.sin(y * 17 + time * 2.1), y + wobble * Math.sin(x * 13 - time * 1.7)] : [x, y]);
      const px = Math.max(0.5, (v.width * h) / 1080) * (1 + (audio?.hit || 0) * v.response);
      out.lineJoin = out.lineCap = 'round';
      const own = s.ownColors && s.source === 'art';
      const bright = 0.4 + 1.2 * controls.intensity;
      for (let e = s.echoes; e >= 0; e--) {
        const scale = base * Math.max(0.01, 1 + e * v.echoStep);
        out.setTransform(scale, 0, 0, scale, w / 2, h / 2);
        const fade = Math.min(1, bright) * (1 - e / (s.echoes + 1));
        if (s.look !== 'lines') {
          // One path for each colour, so holes stay open.
          const fills = new Map();
          for (const shape of shapes) {
            if (!shape.closed || (own && !shape.fill)) continue;
            const c = own ? shape.fill : s.colorB;
            fills.set(c, [...(fills.get(c) || []), shape]);
          }
          for (const [c, list] of fills) {
            out.beginPath();
            for (const shape of list) {
              shape.points.forEach((p, i) => (i ? out.lineTo(...place(...p)) : out.moveTo(...place(...p))));
              out.closePath();
            }
            out.globalAlpha = fade * (s.look === 'both' ? 0.55 : 1) * clamp(b - a, 0, 1);
            out.fillStyle = c;
            out.fill('evenodd');
          }
        }
        if (s.look !== 'filled')
          shapes.forEach((shape, i) => {
            const line = measure(shape),
              tone = shape.level ?? (shapes.length > 1 ? i / (shapes.length - 1) : 0);
            out.beginPath();
            part(line, a, Math.min(1, b), place);
            if (b > 1) part(line, 0, b - 1, place);
            out.strokeStyle = (own && (shape.line || shape.fill)) || mixHex(s.colorA, s.colorB, tone);
            // Wide faint strokes under a sharp one: a glow without a blur.
            if (v.glow)
              for (const [k, f] of [[7, 0.06], [3.6, 0.13]]) {
                out.globalAlpha = Math.min(1, fade * v.glow * f * 2.2);
                out.lineWidth = (px * k) / scale;
                out.stroke();
              }
            out.globalAlpha = fade;
            out.lineWidth = px / scale;
            out.stroke();
          });
      }
      out.globalAlpha = 1;
      out.setTransform(1, 0, 0, 1, 0, 0);
      if (controls.hue) {
        out.globalCompositeOperation = 'copy';
        out.filter = 'hue-rotate(' + controls.hue * 360 + 'deg)';
        out.drawImage(canvas, 0, 0);
        out.filter = 'none';
        out.globalCompositeOperation = 'source-over';
      }
    },
    dispose() {},
  };
}
export const color = (form, box, key, name) => {
  const input = element('input');
  input.type = 'color';
  input.dataset.param = key;
  form.row(box, name, input);
  input.oninput = () => form.change({ [key]: input.value });
  form.bindings.push((s) => (input.value = s[key]));
};
/** Text, typeface and weight rows, for this and the 3D layer. */
export function textRows(form, box) {
  const text = element('textarea');
  text.rows = 2;
  text.maxLength = 200;
  text.dataset.param = 'text';
  const rows = [form.row(box, 'Text', text)];
  text.oninput = () => form.change({ text: text.value });
  form.bindings.push((s) => text.value !== s.text && (text.value = s.text));
  rows.push(form.select(box, 'font', 'Typeface', FONTS).closest('label'));
  form.check(box, 'bold', 'Bold');
  rows.push(box.lastElementChild);
  form.bindings.push((s) => rows.forEach((r) => (r.hidden = s.source !== 'text')));
}
/** A row with a file button. load(file) resolves to the settings to change. */
export function fileRow(form, box, name, accept, load) {
  const input = element('input'),
    status = element('span');
  input.type = 'file';
  input.accept = accept;
  status.setAttribute('role', 'status');
  form.row(box, name, input);
  box.append(status);
  input.onchange = async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    status.textContent = 'Reading…';
    try {
      const change = await load(file);
      form.change(change);
      status.textContent = file.name;
    } catch (e) {
      status.textContent = e.message;
    }
  };
  return input;
}
export const isSvg = (file) => /\.svg$/i.test(file.name) || file.type === 'image/svg+xml';
function editor(host, initial, onEdit) {
  const form = buildForm(host, initial, validateVector, onEdit);
  const what = form.group('Drawing');
  form.select(what, 'source', 'Draw', { text: 'Text', art: 'An SVG or picture', below: 'Outlines of the layers below' });
  textRows(form, what);
  fileRow(form, what, 'Open SVG or picture', '.svg,image/*', async (file) => ({ source: 'art', art: isSvg(file) ? packShapes(readSvg(await file.text())) : await tracePicture(file, form.get().levels), ownColors: true }));
  form.range(what, 'levels', 'Contour steps', limits.levels);
  form.range(what, 'detail', 'Outline detail', limits.detail);
  const detail = what.lastElementChild;
  form.bindings.push((s) => (detail.hidden = s.source !== 'below'));
  form.range(what, 'size', 'Size', limits.size);
  const look = form.group('Look');
  form.select(look, 'look', 'Show', { lines: 'Lines', filled: 'Filled', both: 'Filled with lines' });
  form.check(look, 'ownColors', "The drawing's own colours");
  color(form, look, 'colorA', 'First colour');
  color(form, look, 'colorB', 'Second colour');
  for (const [k, n] of [['width', 'Line width'], ['glow', 'Glow'], ['wobble', 'Wobble'], ['echoes', 'Echoes'], ['echoStep', 'Echo spacing'], ['response', 'Moves with the music']]) form.range(look, k, n, limits[k]);
  const draw = form.group('Drawing itself');
  form.select(draw, 'drawing', 'Lines appear', { whole: 'All at once', loop: 'Drawn in and out, over and over', beat: 'Drawn in and out with the beat', chase: 'As a run of light', manual: 'By the Drawn part control' });
  form.range(draw, 'speed', 'Rounds a second or beat', limits.speed);
  form.range(draw, 'drawn', 'Drawn part', limits.drawn);
  form.sync();
  return () => form.dispose();
}
export const vectorLab = { id: 'vector', title: 'Line art', defaults: () => validateVector(defaults), validate: validateVector, motionTargets: motion, mountEditor: editor, createPlayer: player };
