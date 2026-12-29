// Effects for clip layers: an ordered chain on a clip, then one on its layer,
// drawn with WebGL before the picture is blended over the program. Effects listed
// before a clip's first Position effect see the clip at its own size; the rest see
// the whole frame. A layer can also be a mask for what is below it.
//
// The list is plain data in the show: { type, <settings>, mix, blend, off, anim }.
// Defaults are left out. anim moves a setting: { setting: { from, to, seconds, mode, back } }.

import { GRID, createMarks, drawMarks } from './track-marks.js';
import { GLYPHS, MORE_FX, MORE_GROUPS, SORT_BODIES, glyphStrip, sortSteps } from './clip-fx-more.js';

const slider = (label, value, min, max, step = 0.01) => ({ label, value, min, max, step });
const toggle = (label, value = false) => ({ label, value, toggle: true });
const colour = (label, value) => ({ label, value, colour: true });
export const CLIP_FX = {
  transform: {
    label: 'Position',
    params: {
      x: slider('Across', 0, -2, 2),
      y: slider('Down', 0, -2, 2),
      scaleX: slider('Width ×', 1, -10, 10),
      scaleY: slider('Height ×', 1, -10, 10),
      rotate: slider('Turn °', 0, -360, 360, 1),
    },
  },
  levels: { label: 'Levels', params: { base: slider('Brightness', 0.5, 0, 1), ratio: slider('Contrast', 0.5, 0, 1) } },
  hue: { label: 'Hue', params: { hue: slider('Hue', 0, 0, 1), sat: slider('Saturation ×', 1, 0, 2) } },
  channels: {
    label: 'Colour channels',
    params: { red: toggle('Red', true), green: toggle('Green', true), blue: toggle('Blue', true), alpha: toggle('Transparency', true) },
  },
  colorize: { label: 'Colourise', params: { color: colour('Colour', '#ff0000'), contrast: slider('Contrast', 0.2, 0, 1) } },
  mirror: { label: 'Mirror', params: { x: slider('Line', 0.5, 0, 1), flip: toggle('Use the other side') } },
  slide: { label: 'Slide', params: { x: slider('Across', 0, -1, 1), y: slider('Down', 0, -1, 1) } },
  automask: { label: 'Dark to clear', params: { contrast: slider('Contrast', 0.5, 0, 1) } },
  roundmask: {
    label: 'Round mask',
    params: { size: slider('Size', 0.4, 0, 1), blur: slider('Soft edge', 0.07, 0, 1), invert: toggle('Hide the middle') },
  },
  mask: { label: 'Picture mask', params: { invert: toggle('Invert') }, image: true },
  edges: { label: 'Edges', params: { amount: slider('Strength', 0.2, 0, 1), color: colour('Colour', '#ffffff') } },
  polkadot: { label: 'Dots', params: { size: slider('Dot size', 0.1, 0.002, 0.5, 0.001) } },
  triangles: { label: 'Triangles', params: { size: slider('Size', 0.125, 0.01, 0.5, 0.005) } },
  blur: { label: 'Blur', params: { amount: slider('Amount', 0.2, 0, 1) } },
  trails: { label: 'Trails', params: { feedback: slider('Length', 0.9, 0, 0.99) } },
  frameblend: { label: 'Frame blend', params: { amount: slider('Amount', 0.5, 0, 0.99) } },
  colourkey: {
    label: 'Colour key',
    params: {
      color: colour('Remove', '#00ff00'),
      range: slider('Range', 0.25, 0, 1),
      soft: slider('Soft edge', 0.1, 0, 1),
      spill: toggle('Take its tint off the rest', true),
    },
  },
  lumakey: {
    label: 'Brightness key',
    params: { low: slider('Keep from', 0.2, 0, 1), high: slider('Keep up to', 1, 0, 1), soft: slider('Soft edge', 0.1, 0, 1) },
  },
  invert: { label: 'Invert', params: {} },
  duotone: {
    label: 'Two colours',
    params: { dark: colour('Dark parts', '#1b0b3b'), light: colour('Bright parts', '#ffcf6b'), middle: slider('Balance', 0.5, 0.05, 0.95) },
  },
  posterize: { label: 'Fewer colours', params: { steps: slider('Steps', 4, 2, 16, 1) } },
  dither: {
    label: 'Dither',
    params: { steps: slider('Steps', 2, 2, 8, 1), size: slider('Dot size', 0.004, 0.001, 0.05, 0.001), grey: toggle('Black and white') },
  },
  pixelate: { label: 'Pixelate', params: { size: slider('Size', 0.03, 0.002, 0.5, 0.001) } },
  split: { label: 'Colour split', params: { amount: slider('Amount', 0.02, 0, 0.3, 0.005), angle: slider('Angle °', 0, -180, 180, 1) } },
  wave: {
    label: 'Wave',
    params: {
      amount: slider('Amount', 0.03, 0, 0.5, 0.005),
      waves: slider('Waves', 4, 0.5, 40, 0.5),
      speed: slider('Speed', 0.5, -4, 4, 0.05),
      upright: toggle('Up and down'),
    },
  },
  displace: { label: 'Push by brightness', params: { amount: slider('Amount', 0.1, -1, 1), angle: slider('Angle °', 90, -180, 180, 1) } },
  polar: { label: 'Wrap round', params: { turn: slider('Turn', 0, 0, 1), back: toggle('Unwrap instead') } },
  kaleido: { label: 'Kaleidoscope', params: { parts: slider('Parts', 6, 2, 24, 1), turn: slider('Turn', 0, 0, 1) } },
  shake: { label: 'Shake', params: { amount: slider('Amount', 0.03, 0, 0.3, 0.005), speed: slider('Per second', 12, 0.5, 30, 0.5) } },
  dirblur: { label: 'Motion blur', params: { amount: slider('Amount', 0.2, 0, 1), angle: slider('Angle °', 0, -180, 180, 1) } },
  zoomblur: { label: 'Zoom blur', params: { amount: slider('Amount', 0.3, 0, 1) } },
  ridges: {
    label: 'Raised lines',
    params: { lines: slider('Lines', 48, 8, 160, 1), height: slider('Height', 0.12, 0, 0.4), width: slider('Line width', 0.25, 0.05, 1) },
  },
  motion: { label: 'Only what moves', params: { amount: slider('Strength', 0.4, 0, 1) } },
  slitscan: {
    label: 'Slit scan',
    params: { seconds: slider('Seconds', 1, 0.1, 6, 0.1), across: toggle('Left to right'), reverse: toggle('From the other side') },
  },
  timetiles: { label: 'Time tiles', params: { seconds: slider('Seconds', 1, 0.1, 6, 0.1), tiles: slider('Tiles each way', 3, 2, 8, 1) } },
  // The picture stays itself while its surface moves, as in psychedelic film.
  breathe: { label: 'Breathing', params: { amount: slider('Amount', 0.4, 0, 1), size: slider('Size of the swells', 0.4, 0.1, 1), speed: slider('Speed', 0.5, 0, 3, 0.05) } },
  flow: { label: 'Flowing', params: { amount: slider('Amount', 0.4, 0, 1), size: slider('Size of the currents', 0.35, 0.05, 1), speed: slider('Speed', 0.4, 0, 3, 0.05) } },
  melt: { label: 'Melting', params: { amount: slider('Amount', 0.4, 0, 1), drips: slider('Drips across', 24, 4, 80, 1), speed: slider('Speed', 0.3, 0, 3, 0.05) } },
  bloomfold: {
    label: 'Growing pattern',
    params: { amount: slider('Amount', 0.6, 0, 1), size: slider('Tile size', 0.25, 0.05, 1), folds: slider('Folds', 6, 3, 12, 1), speed: slider('Speed', 0.3, 0, 3, 0.05) },
  },
  brush: { label: 'Brush strokes', params: { size: slider('Brush size', 0.03, 0.008, 0.12, 0.001), length: slider('Stroke length', 0.6, 0, 1), swirl: slider('Swirl', 0.4, 0, 1), speed: slider('Speed', 0.4, 0, 3, 0.05) } },
  journey: {
    label: 'Trip journey',
    params: { depth: slider('How deep', 0.6, 0, 1), minutes: slider('Goes there and back in (minutes, 0 = by hand)', 0, 0, 30, 0.5), folds: slider('Folds', 6, 3, 12, 1), speed: slider('Speed', 0.4, 0, 3, 0.05) },
  },
  colourcycle: { label: 'Colour cycling', params: { amount: slider('Amount', 0.7, 0, 1), bands: slider('Bands', 2, 0.5, 8, 0.5), speed: slider('Speed', 0.15, -1, 1, 0.01) } },
  ...MORE_FX,
};
// The effects menu, in groups.
export const FX_GROUPS = [
  ['Place and shape', ['transform', 'mirror', 'slide', 'kaleido', 'polar', 'shake']],
  ['Colour', ['levels', 'hue', 'channels', 'colorize', 'duotone', 'invert', 'posterize', 'dither', 'split']],
  ['Cut out', ['colourkey', 'lumakey', 'automask', 'roundmask', 'mask']],
  ['Pattern and distortion', ['edges', 'ridges', 'polkadot', 'triangles', 'pixelate', 'wave', 'displace']],
  ['Trip', ['breathe', 'flow', 'melt', 'bloomfold', 'brush', 'colourcycle', 'journey']],
  ['Blur and time', ['blur', 'dirblur', 'zoomblur', 'trails', 'frameblend', 'motion', 'slitscan', 'timetiles']],
  ...MORE_GROUPS,
];
export const FX_BLENDS = [
  ['normal', 'Normal'],
  ['add', 'Add'],
  ['screen', 'Screen'],
  ['lighten', 'Lighten'],
];
export const FX_MOVES = [
  ['loop', 'Loop'],
  ['pingpong', 'Ping-pong'],
  ['random', 'Random'],
];
export const MAX_CLIP_FX = 12;
const MASK_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const MAX_MASK_IMAGE = 300000; // characters of data URL

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// Reads a saved chain: unknown effects and bad values are dropped, defaults left out.
export function cleanClipFx(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const saved of list) {
    const kind = saved && typeof saved === 'object' && Object.hasOwn(CLIP_FX, saved.type) ? CLIP_FX[saved.type] : null;
    if (!kind || out.length >= MAX_CLIP_FX) continue;
    const fx = { type: saved.type };
    const anim = {};
    for (const [name, p] of Object.entries(kind.params)) {
      const v = saved[name];
      const ok = p.toggle ? typeof v === 'boolean' : p.colour ? /^#[0-9a-f]{6}$/i.test(v) : p.choices ? p.choices.some(([id]) => id === v) : Number.isFinite(v);
      if (ok) {
        const value = p.toggle || p.colour || p.choices ? v : clamp(v, p.min, p.max);
        if (value !== p.value) fx[name] = value;
      }
      const a = saved.anim?.[name];
      if (a && !p.toggle && !p.colour && !p.choices && Number.isFinite(a.from) && Number.isFinite(a.to) && a.seconds > 0) {
        anim[name] = {
          from: clamp(a.from, p.min, p.max),
          to: clamp(a.to, p.min, p.max),
          seconds: clamp(Number(a.seconds) || 4, 0.05, 3600),
          mode: FX_MOVES.some(([id]) => id === a.mode) ? a.mode : 'loop',
        };
        if (a.back === true) anim[name].back = true;
      }
    }
    if (Object.keys(anim).length) fx.anim = anim;
    if (Number.isFinite(saved.mix) && clamp(saved.mix, 0, 1) !== 1) fx.mix = clamp(saved.mix, 0, 1);
    if (saved.blend !== 'normal' && FX_BLENDS.some(([id]) => id === saved.blend)) fx.blend = saved.blend;
    if (saved.off === true) fx.off = true;
    if ((kind.image || kind.lut) && typeof saved.image === 'string' && saved.image.length <= MAX_MASK_IMAGE && MASK_IMAGE.test(saved.image)) fx.image = saved.image;
    out.push(fx);
  }
  return out;
}
export const activeFx = (list) => (list || []).filter((f) => !f.off && f.mix !== 0);

// An effect's setting at t seconds into the clip.
export function fxValue(fx, name, t = 0) {
  const p = CLIP_FX[fx.type].params[name];
  const a = fx.anim?.[name];
  if (!a) return fx[name] ?? p.value;
  const turns = Math.max(0, t) / a.seconds;
  let phase = turns % 1;
  if (a.mode === 'pingpong') phase = 1 - Math.abs((turns % 2) - 1);
  else if (a.mode === 'random') phase = Math.abs(Math.sin(Math.floor(Math.max(0, t) * 10) * 12.9898) * 43758.5453) % 1;
  if (a.back) phase = 1 - phase;
  return a.from + (a.to - a.from) * phase;
}

// Pictures kept for the effects that look back in time, and their longest side.
const PAST_FRAMES = 24;
const PAST_SIDE = 960;
const VERTEX = `#version 300 es
in vec2 pos;
out vec2 uv;
void main() { uv = (pos + 1.0) * 0.5; gl_Position = vec4(pos, 0.0, 1.0); }`;
// Pictures are premultiplied, with uv (0, 0) at the top left in every pass.
const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D src;
uniform sampler2D other;
uniform vec2 size;
uniform vec4 a;
uniform vec4 b;
uniform float mixing;
uniform int blending;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec4 straight(vec4 c) { return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 premul(vec3 c, float alpha) { return vec4(clamp(c, 0.0, 1.0) * alpha, alpha); }
`;
const TAIL = `
void main() {
  vec4 c = fx(uv);
  if (blending < 0) { color = c; return; }
  vec4 o = texture(src, uv);
  if (blending == 1) color = min(o + c * mixing, 1.0);
  else if (blending == 2) color = o + c * mixing - o * c * mixing;
  else if (blending == 3) color = max(o, c * mixing);
  else color = mix(o, c, mixing);
}`;
// The kept pictures of a clip, and the picture as it was some seconds ago.
const PAST = `uniform highp sampler2DArray past;
  vec4 kept(vec2 p, float back) { return texture(past, vec3(p, mod(b.x - back + ${PAST_FRAMES}.0, ${PAST_FRAMES}.0))); }
  vec4 before(vec2 p, float age) {
    if (age < a.y) return mix(texture(src, p), kept(p, 0.0), age / a.y);
    float back = clamp((age - a.y) / a.z, 0.0, a.w - 1.0);
    float whole = floor(back);
    return mix(kept(p, whole), kept(p, min(whole + 1.0, a.w - 1.0)), back - whole);
  }`;
// Smooth wandering numbers for the Trip effects.
const DRIFT = `float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.y * 37.0); }
  float soft(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  vec2 inside(vec2 p) { return 1.0 - abs(1.0 - mod(p, 2.0)); }
  float wide() { return size.x / size.y; }`;
const BODIES = {
  breathe: `${DRIFT}
  vec4 fx(vec2 p) {
    vec2 q = p * vec2(wide(), 1.0) / a.y;
    // Places swell and sink at their own pace, each pulling the picture towards itself.
    vec2 push = vec2(0.0);
    for (int i = 0; i < 2; i++) {
      vec2 g = q * (1.0 + float(i)) + float(i) * 7.3, c = floor(g);
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 n = c + vec2(x, y), o = vec2(hash(n), hash(n + 9.1));
        vec2 d = g - n - 0.2 - 0.6 * o;
        push += d * exp(-dot(d, d) * 3.0) * sin(a.z * (0.7 + 0.6 * o.x) + o.y * 6.2832) / (1.0 + float(i));
      }
    }
    return texture(src, inside(p - push * a.x * a.y * 0.55 / vec2(wide(), 1.0)));
  }`,
  flow: `${DRIFT}
  vec4 fx(vec2 p) {
    vec2 q = p * vec2(wide(), 1.0) / a.y;
    float e = 0.05;
    vec2 v = vec2(soft(q + vec2(0, e)) - soft(q - vec2(0, e)), soft(q - vec2(e, 0)) - soft(q + vec2(e, 0))) / (2.0 * e);
    // Two copies run along the currents and fade over each other, so it never drifts away.
    vec4 c = vec4(0.0);
    for (int i = 0; i < 2; i++) {
      float at = fract(a.z + 0.5 * float(i)), w = 1.0 - abs(2.0 * at - 1.0);
      c += w * texture(src, inside(p - v * (at - 0.5) * a.x * a.y * 0.3 / vec2(wide(), 1.0)));
    }
    return c;
  }`,
  melt: `${DRIFT}
  vec4 fx(vec2 p) {
    float x = p.x * a.y;
    float run = pow(soft(vec2(x, 3.0)), 2.0) * 0.7 + 0.5 * pow(soft(vec2(x * 0.31, 8.0)), 2.0);
    // Each drip slides down, slows, and lets go to start again.
    float beat = a.z + soft(vec2(x * 0.5, 1.0)) * 4.0;
    float down = run * (0.55 + 0.45 * sin(beat)) * a.x * (0.15 + 0.85 * p.y);
    float sway = 0.012 * a.x * sin(p.y * 17.0 + a.z + x);
    return texture(src, inside(vec2(p.x + sway, p.y - down * 0.75)));
  }`,
  bloomfold: `${DRIFT}
  vec4 fx(vec2 p) {
    vec4 plain = texture(src, p);
    vec2 q = p * vec2(wide(), 1.0) / a.y;
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 cell = floor(q), f = fract(q) - 0.5;
    float r = length(f), n = 3.14159265 / b.x;
    float ang = atan(f.y, f.x) + a.z * (hash(cell) < 0.5 ? 1.0 : -1.0);
    ang = abs(mod(ang, 2.0 * n) - n);
    // The tile folds the very piece of picture it lies on.
    vec2 at = cell + 0.5; at.x -= 0.5 * mod(cell.y, 2.0);
    vec2 from = (at + r * (1.0 + 0.25 * sin(a.z * 1.7 + r * 9.0)) * vec2(cos(ang), sin(ang))) * a.y / vec2(wide(), 1.0);
    vec4 fold = texture(src, inside(from));
    // It grows out of the scene in slow patches.
    float grown = soft(q * 0.45 + a.z * 0.35) + a.x * 1.1 - 0.75;
    return mix(plain, fold, smoothstep(0.0, 0.22, grown) * smoothstep(0.52, 0.40, r));
  }`,
  brush: `${DRIFT}
  vec4 fx(vec2 p) {
    vec2 aspect = vec2(wide(), 1.0);
    vec4 c = texture(src, p);
    // Broad strokes first, then finer ones over them.
    for (int k = 0; k < 3; k++) {
      float s = a.x * (k == 0 ? 1.7 : k == 1 ? 1.0 : 0.6);
      vec2 g = p * aspect / s + float(k) * 5.7, i = floor(g);
      float best = -1.0; vec4 paint = c;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 n = i + vec2(x, y);
        float h = hash(n + float(k) * 13.0);
        vec2 at = n + 0.5 + 0.35 * vec2(sin(a.w + h * 40.0), cos(a.w * 0.8 + h * 70.0));
        vec2 uvAt = (at - float(k) * 5.7) * s / aspect, e = vec2(s * 0.5, 0.0);
        vec4 here = texture(src, clamp(uvAt, 0.0, 1.0));
        float l = luma(here.rgb);
        vec2 slope = vec2(luma(texture(src, clamp(uvAt + e / aspect, 0.0, 1.0)).rgb) - l, luma(texture(src, clamp(uvAt + e.yx, 0.0, 1.0)).rgb) - l);
        // Strokes follow the edges; where there are none they follow slow swirls.
        float swirl = 6.2832 * soft(uvAt * aspect * 2.2 + a.w * 0.05) * 1.5;
        vec2 dir = vec2(-slope.y, slope.x) + (0.02 + 0.35 * a.z * a.z) * vec2(cos(swirl), sin(swirl));
        dir = normalize(dir + 1e-5);
        vec2 d = g - at;
        d = vec2(dot(d, dir), dot(d, vec2(-dir.y, dir.x)));
        float bristle = soft(vec2(d.x * 1.5 + h * 30.0, d.y * 14.0));
        float body = 1.0 - length(d / vec2(0.55 + 0.75 * a.y, 0.42));
        if (body + 0.35 * (bristle - 0.6) > 0.0 && h > best) {
          best = h;
          float ridge = (bristle - 0.5) * 0.22 - 0.10 * smoothstep(0.25, 0.0, body);
          paint = vec4(clamp(here.rgb * (1.0 + ridge) + ridge * 0.12 * here.a, 0.0, here.a), here.a);
        }
      }
      if (best >= 0.0) c = paint;
    }
    return c;
  }`,
  // One fader through the stages people describe: the picture breathes, its colours turn,
  // patterns grow out of it, they fill it, and in the end it is jewelled gold on black.
  journey: `${DRIFT}
  vec2 path(vec2 p, float d) {
    vec2 q = p * vec2(wide(), 1.0);
    float breath = smoothstep(0.0, 0.3, d) * 0.035;
    q += breath * vec2(sin(q.y * 5.0 + a.z * 1.3) + 0.5 * sin(q.y * 11.0 - a.z), cos(q.x * 4.0 - a.z * 1.1) + 0.5 * sin(q.x * 9.0 + a.z * 0.7));
    // Patterned patches open where the drifting clouds are thickest, until they cover all.
    float grown = soft(q * 2.3 + a.z * 0.12) * 0.6 + d * 1.7 - 1.15;
    float size = mix(0.28, 0.55, smoothstep(0.5, 1.0, d));
    vec2 g = q / size; g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 cell = floor(g), f = fract(g) - 0.5;
    float n = 3.14159265 / a.y, ang = atan(f.y, f.x) + a.z * 0.3 * (hash(cell) < 0.5 ? 1.0 : -1.0);
    ang = abs(mod(ang, 2.0 * n) - n);
    vec2 at = cell + 0.5; at.x -= 0.5 * mod(cell.y, 2.0);
    float r = length(f);
    vec2 fold = (at + r * (1.0 + 0.2 * sin(a.z + r * 9.0)) * vec2(cos(ang), sin(ang))) * size;
    // Past halfway the whole picture turns into one great wheel.
    vec2 w = q - 0.5 * vec2(wide(), 1.0);
    float wr = length(w), wa = abs(mod(atan(w.y, w.x) + 0.1 * a.z + 0.4 * sin(wr * 5.0 - a.z * 0.6), 2.0 * n) - n);
    vec2 wheel = 0.5 * vec2(wide(), 1.0) + wr * vec2(cos(wa), sin(wa));
    q = mix(q, fold, step(0.0, grown) * step(r, 0.5));
    q = mix(q, wheel, step(0.0, soft(q * 1.7 - a.z * 0.1) * 0.5 + d * 2.2 - 1.75));
    return inside(q / vec2(wide(), 1.0));
  }
  vec4 fx(vec2 p) {
    float d = a.x;
    vec2 at = path(p, d);
    vec4 c = straight(texture(src, at));
    float l = luma(c.rgb);
    vec3 turned = 0.5 + 0.5 * cos(6.2832 * (l * 1.5 - a.z * 0.12 + vec3(0.0, 0.33, 0.67)));
    turned *= (l + 0.03) / max(luma(turned), 0.12);
    vec3 col = mix(c.rgb, turned, 0.85 * smoothstep(0.2, 0.55, d));
    // Gold: the brightness of the picture becomes a relief, lit from a turning lamp.
    float gold = smoothstep(0.72, 1.0, d);
    if (gold > 0.0) {
      vec2 e = vec2(0.006, 0.0);
      vec2 slope = vec2(luma(texture(src, inside(at + e / vec2(wide(), 1.0))).rgb), luma(texture(src, inside(at + e.yx)).rgb)) - luma(texture(src, at).rgb);
      vec3 n = normalize(vec3(-slope * 7.0, 1.0)), lamp = normalize(vec3(cos(a.z * 0.5), sin(a.z * 0.5), 0.9));
      float lit = max(dot(n, lamp), 0.0), shine = pow(lit, 24.0), edge = smoothstep(0.02, 0.22, length(slope));
      vec3 metal = vec3(1.0, 0.70, 0.24) * (0.08 + 0.75 * lit * edge) + vec3(1.0, 0.92, 0.7) * shine * edge;
      vec3 jewel = turned * smoothstep(0.50, 0.60, l) * smoothstep(0.80, 0.68, l) * 0.8;
      col = mix(col, metal + jewel, gold);
    }
    return premul(clamp(col, 0.0, 1.0), c.a);
  }`,
  colourcycle: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    float l = luma(c.rgb);
    vec3 turned = 0.5 + 0.5 * cos(6.2832 * (l * a.y - a.z + vec3(0.0, 0.33, 0.67)));
    // Light and dark stay where they were; only the hue travels.
    turned *= (l + 0.03) / max(luma(turned), 0.12);
    return premul(mix(c.rgb, turned, a.x), c.a);
  }`,
  copy: 'vec4 fx(vec2 p) { return texture(src, p); }',
  flip: 'vec4 fx(vec2 p) { return texture(src, vec2(p.x, 1.0 - p.y)); }',
  // a: offset and scale, b: turn (radians) and the picture's size in the frame.
  transform: `vec4 fx(vec2 p) {
    vec2 q = (p - 0.5 - a.xy) * size;
    float s = sin(b.x), c = cos(b.x);
    q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
    if (abs(a.z) < 0.0001 || abs(a.w) < 0.0001) return vec4(0.0);
    q = q / a.zw / b.yz + 0.5;
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec4(0.0);
    return texture(src, q);
  }`,
  levels: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    return premul((c.rgb - 0.5) * a.y + a.x, c.a);
  }`,
  hue: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    float s = sin(a.x), k = cos(a.x);
    vec3 axis = vec3(0.57735);
    vec3 turned = c.rgb * k + cross(axis, c.rgb) * s + axis * dot(axis, c.rgb) * (1.0 - k);
    return premul(mix(vec3(luma(turned)), turned, a.y), c.a);
  }`,
  channels: `vec4 fx(vec2 p) {
    vec4 c = texture(src, p);
    return vec4(c.rgb * a.rgb, a.a > 0.5 ? c.a : 1.0);
  }`,
  colorize: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    return premul(a.rgb * clamp((luma(c.rgb) - 0.5) * a.a + 0.5, 0.0, 1.0), c.a);
  }`,
  mirror: `vec4 fx(vec2 p) {
    if (a.y < 0.5 ? p.x > a.x : p.x < a.x) p.x = 2.0 * a.x - p.x;
    return p.x < 0.0 || p.x > 1.0 ? vec4(0.0) : texture(src, p);
  }`,
  slide: 'vec4 fx(vec2 p) { return texture(src, fract(p - a.xy)); }',
  automask: `vec4 fx(vec2 p) {
    vec4 c = texture(src, p);
    return c * clamp(luma(straight(c).rgb) * a.x, 0.0, 1.0);
  }`,
  roundmask: `vec4 fx(vec2 p) {
    float d = length((p - 0.5) * vec2(size.x / size.y, 1.0));
    float inside = 1.0 - smoothstep(a.x - a.y * 0.5, a.x + a.y * 0.5 + 0.001, d);
    return texture(src, p) * (a.z > 0.5 ? 1.0 - inside : inside);
  }`,
  mask: `vec4 fx(vec2 p) {
    vec4 m = texture(other, p);
    float k = luma(m.rgb);
    return texture(src, p) * (a.x > 0.5 ? 1.0 - k : k);
  }`,
  edges: `vec4 fx(vec2 p) {
    vec2 d = 1.0 / size;
    vec3 tl = texture(src, p - d).rgb, tr = texture(src, p + vec2(d.x, -d.y)).rgb;
    vec3 bl = texture(src, p + vec2(-d.x, d.y)).rgb, br = texture(src, p + d).rgb;
    vec3 l = texture(src, p - vec2(d.x, 0.0)).rgb, r = texture(src, p + vec2(d.x, 0.0)).rgb;
    vec3 t = texture(src, p - vec2(0.0, d.y)).rgb, u = texture(src, p + vec2(0.0, d.y)).rgb;
    vec3 gx = tr + 2.0 * r + br - tl - 2.0 * l - bl;
    vec3 gy = bl + 2.0 * u + br - tl - 2.0 * t - tr;
    vec3 e = clamp(sqrt(gx * gx + gy * gy) * a.a, 0.0, 1.0) * a.rgb;
    return vec4(e, max(e.r, max(e.g, e.b)));
  }`,
  polkadot: `vec4 fx(vec2 p) {
    vec2 cell = vec2(a.x, a.x * size.x / size.y);
    vec2 middle = (floor(p / cell) + 0.5) * cell;
    float d = length((p - middle) / cell);
    float soft = 1.5 / max(2.0, a.x * size.x);
    // Each dot is its cell's average, so a thin line passing through does not blink.
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 25; i++) sum += texture(src, middle + (vec2(i % 5, i / 5) - 2.0) * 0.2 * cell);
    return sum / 25.0 * (1.0 - smoothstep(0.45 - soft, 0.45 + soft, d));
  }`,
  triangles: `vec4 fx(vec2 p) {
    vec2 cell = vec2(a.x, a.x * size.x / size.y);
    vec2 q = p / cell, f = fract(q);
    vec2 third = f.x + f.y < 1.0 ? vec2(1.0 / 3.0) : vec2(2.0 / 3.0);
    return texture(src, clamp((floor(q) + third) * cell, 0.0, 1.0));
  }`,
  blur: `vec4 fx(vec2 p) {
    vec4 sum = texture(src, p);
    float total = 1.0;
    for (int i = 1; i <= 12; i++) {
      float x = float(i) / 12.0, w = exp(-x * x * 4.0);
      sum += (texture(src, p + a.xy * x) + texture(src, p - a.xy * x)) * w;
      total += 2.0 * w;
    }
    return sum / total;
  }`,
  trails: 'vec4 fx(vec2 p) { return max(texture(src, p), texture(other, p) * a.x); }',
  frameblend: 'vec4 fx(vec2 p) { return mix(texture(src, p), texture(other, p), a.x); }',
  // How much of the key's own tint a colour has, less what it has of others, so light and
  // dark parts of a green screen go alike and greys always stay. b: soft edge, tint removal.
  colourkey: `vec2 tint(vec3 c) { return vec2(-0.169 * c.r - 0.331 * c.g + 0.5 * c.b, 0.5 * c.r - 0.419 * c.g - 0.081 * c.b); }
  vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    vec2 key = tint(a.rgb), own = tint(c.rgb);
    float strong = length(key);
    if (strong < 0.02) return premul(c.rgb, c.a);
    vec2 way = key / strong;
    float with = dot(own, way), beside = abs(own.x * way.y - own.y * way.x);
    float cut = 0.2 * strong * (1.0 - a.a) + 0.002;
    float keep = 1.0 - smoothstep(max(0.0, cut - b.x * strong), cut, with - beside / (0.3 + 2.5 * a.a));
    if (b.y > 0.5) {
      own -= way * max(with, 0.0);
      float y = luma(c.rgb);
      c.rgb = vec3(y + 1.402 * own.y, y - 0.344 * own.x - 0.714 * own.y, y + 1.772 * own.x);
    }
    return premul(c.rgb, c.a * keep);
  }`,
  lumakey: `vec4 fx(vec2 p) {
    vec4 c = texture(src, p);
    float y = luma(straight(c).rgb), s = a.z + 0.001;
    return c * smoothstep(a.x - s, a.x, y) * (1.0 - smoothstep(a.y, a.y + s, y));
  }`,
  invert: 'vec4 fx(vec2 p) { vec4 c = texture(src, p); return vec4(c.a - c.rgb, c.a); }',
  duotone: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    return premul(mix(a.rgb, b.rgb, pow(clamp(luma(c.rgb), 0.0, 1.0), a.a)), c.a);
  }`,
  posterize: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    return premul(min(floor(c.rgb * a.x), a.x - 1.0) / (a.x - 1.0), c.a);
  }`,
  dither: `vec4 fx(vec2 p) {
    vec2 cell = vec2(a.y, a.y * size.x / size.y);
    ivec2 at = ivec2(floor(p / cell));
    vec4 c = straight(texture(src, clamp((vec2(at) + 0.5) * cell, 0.0, 1.0)));
    int x = at.x & 3, y = at.y & 3, v = 0;
    for (int bit = 0; bit < 2; bit++) {
      int bx = (x >> bit) & 1, by = (y >> bit) & 1;
      v |= (((bx ^ by) << 1) | by) << (2 * (1 - bit));
    }
    if (a.z > 0.5) c.rgb = vec3(luma(c.rgb));
    return premul(floor(c.rgb * (a.x - 1.0) + (float(v) + 0.5) / 16.0) / (a.x - 1.0), c.a);
  }`,
  pixelate: `vec4 fx(vec2 p) {
    vec2 cell = vec2(a.x, a.x * size.x / size.y);
    vec2 corner = floor(p / cell);
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 16; i++) sum += texture(src, min((corner + (vec2(i % 4, i / 4) + 0.5) * 0.25) * cell, 1.0));
    return sum / 16.0;
  }`,
  split: `vec4 fx(vec2 p) {
    vec4 r = texture(src, p - a.xy), g = texture(src, p), l = texture(src, p + a.xy);
    return vec4(r.r, g.g, l.b, max(g.a, max(r.a, l.a)));
  }`,
  // a: amount, waves, phase, up and down.
  wave: `vec4 fx(vec2 p) {
    float s = a.x * sin(6.28318 * ((a.w > 0.5 ? p.x : p.y) * a.y + a.z));
    p += a.w > 0.5 ? vec2(0.0, s) : vec2(s, 0.0);
    return p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0 ? vec4(0.0) : texture(src, p);
  }`,
  displace: 'vec4 fx(vec2 p) { return texture(src, clamp(p + a.xy * luma(texture(src, p).rgb), 0.0, 1.0)); }',
  polar: `vec4 fx(vec2 p) {
    vec2 square = vec2(size.x / size.y, 1.0);
    if (a.y > 0.5) {
      float turn = (p.x + a.x) * 6.28318;
      return texture(src, 0.5 + vec2(sin(turn), -cos(turn)) * (1.0 - p.y) * 0.5 / square);
    }
    vec2 q = (p - 0.5) * square;
    float r = length(q) * 2.0;
    // The two ends of the picture meet at the top: no mipmaps, so no seam.
    return r > 1.0 ? vec4(0.0) : texture(src, vec2(fract(atan(q.x, -q.y) / 6.28318 + a.x), 1.0 - r));
  }`,
  kaleido: `vec4 fx(vec2 p) {
    vec2 square = vec2(size.x / size.y, 1.0);
    vec2 q = (p - 0.5) * square;
    float part = 6.28318 / a.x, turn = a.y * 6.28318;
    float at = abs(mod(atan(q.y, q.x) + turn, part) - part * 0.5);
    q = vec2(cos(at), sin(at)) * length(q) / square + 0.5;
    return texture(src, 1.0 - abs(1.0 - mod(q, 2.0)));
  }`,
  // a: offset. Drawn a little larger, so its edges stay outside the frame.
  shake: 'vec4 fx(vec2 p) { return texture(src, (p - 0.5) * (1.0 - 2.0 * a.z) + 0.5 + a.xy); }',
  dirblur: `vec4 fx(vec2 p) {
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 32; i++) sum += texture(src, p + a.xy * ((float(i) + 0.5) / 32.0 - 0.5));
    return sum / 32.0;
  }`,
  zoomblur: `vec4 fx(vec2 p) {
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 32; i++) sum += texture(src, 0.5 + (p - 0.5) * (1.0 - a.x * (float(i) + 0.5) / 32.0));
    return sum / 32.0;
  }`,
  // Each line is lifted by the brightness on it; the nearest line in front hides the rest.
  ridges: `vec4 fx(vec2 p) {
    float gap = 1.0 / a.x;
    float first = floor((p.y + a.y) / gap);
    for (int i = 0; i < 68; i++) {
      float y = (first - float(i) + 0.5) * gap;
      if (y < p.y - gap || y < 0.0) break;
      if (y > 1.0) continue;
      vec4 c = texture(src, vec2(p.x, y));
      float top = y - luma(c.rgb) * a.y;
      float away = abs(p.y - top) / (gap * a.z * 0.5);
      if (away < 1.0) return c * smoothstep(1.0, 0.6, away);
      if (p.y > top) return vec4(0.0, 0.0, 0.0, c.a);
    }
    return vec4(0.0);
  }`,
  motion: `vec4 fx(vec2 p) {
    vec4 c = texture(src, p);
    vec3 d = abs(c.rgb - texture(other, p).rgb);
    return c * clamp((max(d.r, max(d.g, d.b)) - 0.04) * a.x, 0.0, 1.0);
  }`,
  // a: seconds, age of the newest kept picture, seconds between pictures, how many there are.
  // b: which one is newest, then the effect's own settings.
  slitscan: `${PAST}
  vec4 fx(vec2 p) {
    float s = b.y > 0.5 ? p.x : p.y;
    return before(p, (b.z > 0.5 ? 1.0 - s : s) * a.x);
  }`,
  timetiles: `${PAST}
  vec4 fx(vec2 p) {
    vec2 at = min(floor(p * b.y), b.y - 1.0);
    return before(fract(p * b.y), (at.y * b.y + at.x) / (b.y * b.y - 1.0) * a.x);
  }`,
  // A layer used as a mask: b places the masked picture's box in the frame, a.x is the strength.
  masklayer: `vec4 fx(vec2 p) {
    return texture(src, p) * mix(1.0, luma(texture(other, b.xy + p * b.zw).rgb), a.x);
  }`,
  // A finished picture, so it can be mixed over the one before it.
  second: 'vec4 fx(vec2 p) { return texture(other, p); }',
  grey: 'vec4 fx(vec2 p) { return vec4(vec3(luma(texture(src, p).rgb)), 1.0); }',
};
for (const [type, { body, pastBody }] of Object.entries(MORE_FX)) if (body || pastBody) BODIES[type] = body || PAST + '\n  ' + pastBody;
Object.assign(BODIES, SORT_BODIES);
const FEEDBACK = { trails: 'feedback', frameblend: 'amount' };
const LOOKS_BACK = new Set(['slitscan', 'timetiles', ...Object.keys(MORE_FX).filter((type) => MORE_FX[type].past)]);
// A distance across the frame in a direction: 0° is right, 90° is down.
const along = (amount, degrees) => [amount * Math.cos((degrees * Math.PI) / 180), amount * Math.sin((degrees * Math.PI) / 180)];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const four = (list = []) => [...list, 0, 0, 0, 0].slice(0, 4);
// The shader's numbers for one effect at time t. dt keeps feedback the same at any frame rate.
export function fxUniforms(fx, t = 0, dt = 1 / 60) {
  const v = (name) => fxValue(fx, name, t);
  const on = (name) => (v(name) ? 1 : 0);
  const perFrame = (x) => Math.pow(x, dt * 60);
  const more = MORE_FX[fx.type];
  if (more) return four(more.a?.(v, on, t, dt));
  switch (fx.type) {
    case 'levels': {
      const r = v('ratio');
      return [v('base'), r <= 0.5 ? r * 2 : 0.5 / Math.max(0.01, 1 - r), 0, 0];
    }
    case 'hue':
      return [v('hue') * Math.PI * 2, v('sat'), 0, 0];
    case 'channels':
      return [on('red'), on('green'), on('blue'), on('alpha')];
    case 'colorize':
      return [...rgb(v('color')), 1 + v('contrast') * 4];
    case 'mirror':
      return [v('x'), on('flip'), 0, 0];
    case 'slide':
      return [v('x'), v('y'), 0, 0];
    case 'automask':
      return [1 / Math.max(0.02, 1 - v('contrast')), 0, 0, 0];
    case 'roundmask':
      return [v('size'), v('blur'), on('invert'), 0];
    case 'mask':
      return [on('invert'), 0, 0, 0];
    case 'edges':
      return [...rgb(v('color')), v('amount') * 5];
    case 'polkadot':
    case 'triangles':
      return [v('size'), 0, 0, 0];
    case 'trails':
    case 'frameblend':
      return [perFrame(v(FEEDBACK[fx.type])), 0, 0, 0];
    case 'colourkey':
      return [...rgb(v('color')), v('range')];
    case 'lumakey':
      return [v('low'), v('high'), v('soft'), 0];
    case 'duotone':
      return [...rgb(v('dark')), Math.log(0.5) / Math.log(1 - v('middle'))];
    case 'posterize':
      return [Math.round(v('steps')), 0, 0, 0];
    case 'dither':
      return [Math.round(v('steps')), v('size'), on('grey'), 0];
    case 'pixelate':
      return [v('size'), 0, 0, 0];
    case 'split':
      return [...along(v('amount'), v('angle')), 0, 0];
    case 'wave':
      return [v('amount'), v('waves'), (t * v('speed')) % 1, on('upright')];
    case 'displace':
      return [...along(v('amount'), v('angle')), 0, 0];
    case 'polar':
      return [v('turn'), on('back'), 0, 0];
    case 'kaleido':
      return [Math.round(v('parts')), v('turn'), 0, 0];
    case 'shake': {
      const size = v('amount');
      const jolt = Math.floor(t * v('speed'));
      const at = (n) => ((Math.abs(Math.sin((jolt + 1) * n) * 43758.5453) % 1) * 2 - 1) * size;
      return [at(12.9898), at(78.233), size, 0];
    }
    case 'dirblur':
      return [...along(v('amount') * 0.5, v('angle')), 0, 0];
    case 'zoomblur':
      return [v('amount') * 0.8, 0, 0, 0];
    case 'ridges':
      return [Math.round(v('lines')), v('height'), v('width'), 0];
    case 'motion':
      return [1 + v('amount') * 24, 0, 0, 0];
    case 'breathe':
      return [v('amount'), v('size'), t * v('speed') * 2, 0];
    case 'flow':
      return [v('amount'), v('size'), (t * v('speed') * 0.5) % 1, 0];
    case 'melt':
      return [v('amount'), v('drips'), t * v('speed') * 2, 0];
    case 'bloomfold':
      return [v('amount'), v('size'), t * v('speed'), 0];
    case 'brush':
      return [v('size'), v('length'), v('swirl'), t * v('speed') * 2];
    case 'journey': {
      const minutes = v('minutes');
      const way = minutes > 0 ? 0.5 - 0.5 * Math.cos((t / (minutes * 60)) * Math.PI * 2) : 1;
      return [v('depth') * way, Math.round(v('folds')), t * v('speed'), 0];
    }
    case 'colourcycle':
      return [v('amount'), v('bands'), (t * v('speed')) % 1, 0];
    default:
      return [0, 0, 0, 0];
  }
}

// The second set of numbers, for the effects that need more than four.
export function fxMore(fx, t = 0, dt = 1 / 60) {
  const v = (name) => fxValue(fx, name, t);
  const on = (name) => (v(name) ? 1 : 0);
  const more = MORE_FX[fx.type];
  if (more) return four(more.b?.(v, on, t, dt));
  if (fx.type === 'colourkey') return [v('soft') * 0.4, on('spill'), 0, 0];
  if (fx.type === 'duotone') return [...rgb(v('light')), 0];
  if (fx.type === 'slitscan') return [0, on('across'), on('reverse'), 0];
  if (fx.type === 'bloomfold') return [Math.round(v('folds')), 0, 0, 0];
  if (fx.type === 'timetiles') return [0, Math.round(v('tiles')), 0, 0];
  return [0, 0, 0, 0];
}

// Draws clips with their effects. picture() makes one layer's picture, masked() applies a
// mask layer to it, and show() returns a canvas holding it. Every picture needs a drop().
export function createClipFx({ onImage = () => {} } = {}) {
  let surface = null,
    gl = null,
    failed = false,
    clock = 0;
  let programs = {},
    pool = [],
    layers = new Map(), // key → { video, history }
    images = new Map(), // data URL → texture, or null while it loads
    glyphs = {}; // set → texture

  function start() {
    if (gl && !gl.isContextLost()) return true;
    if (failed) return false;
    programs = {};
    pool = [];
    layers = new Map();
    images = new Map();
    glyphs = {};
    surface = document.createElement('canvas');
    gl = surface.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) {
      failed = true;
      console.warn('Clip effects need WebGL 2.');
      return false;
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return true;
  }
  function program(name) {
    if (programs[name]) return programs[name];
    const shader = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, HEAD + BODIES[name] + TAIL],
    ]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(name + ': ' + gl.getShaderInfoLog(s));
      gl.attachShader(shader, s);
    }
    gl.bindAttribLocation(shader, 0, 'pos');
    gl.linkProgram(shader);
    gl.useProgram(shader);
    const at = {};
    for (const n of ['src', 'other', 'past', 'size', 'a', 'b', 'mixing', 'blending']) at[n] = gl.getUniformLocation(shader, n);
    gl.uniform1i(at.src, 0);
    gl.uniform1i(at.other, 1);
    gl.uniform1i(at.past, 2);
    return (programs[name] = { shader, at });
  }
  function texture() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  // Render targets are shared by every layer and reused between frames.
  function take(w, h) {
    let t = pool.find((x) => !x.busy && x.w === w && x.h === h);
    if (!t) {
      t = { w, h, tex: texture(), fbo: gl.createFramebuffer() };
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      pool.push(t);
    }
    t.busy = true;
    t.used = clock;
    return t;
  }
  const drop = (t) => {
    if (t) t.busy = false;
  };
  function free(t) {
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fbo);
  }
  function pass(name, src, to, { a = [0, 0, 0, 0], b = [0, 0, 0, 0], other = null, past = null, mix = 1, blend = -1 } = {}) {
    const p = program(name);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo || null);
    const w = to?.w || surface.width,
      h = to?.h || surface.height;
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.shader);
    if (past) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, past);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, other || src);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform2f(p.at.size, w, h);
    gl.uniform4fv(p.at.a, a);
    gl.uniform4fv(p.at.b, b);
    gl.uniform1f(p.at.mixing, mix);
    gl.uniform1i(p.at.blending, blend);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // The last pictures of a clip, spread over the seconds an effect looks back.
  function createPast(w, h) {
    const k = Math.min(1, PAST_SIDE / Math.max(w, h));
    const past = { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), tex: gl.createTexture(), fbo: gl.createFramebuffer(), newest: 0, count: 0, age: 0 };
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, past.tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, past.w, past.h, PAST_FRAMES);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, value);
    return past;
  }
  function keepPast(past, src, dt, every) {
    past.age += dt;
    if (past.count && past.age < every) return;
    past.newest = (past.newest + 1) % PAST_FRAMES;
    past.count = Math.min(PAST_FRAMES, past.count + 1);
    past.age = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, past.fbo);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, past.tex, 0, past.newest);
    pass('copy', src, past);
  }
  // Lets go of what an effect remembered between frames.
  function forget({ target, past, seen, sheet, buffer }) {
    drop(target);
    drop(seen);
    if (sheet) gl.deleteTexture(sheet);
    if (buffer) gl.deleteBuffer(buffer);
    if (past) free(past);
  }
  function upload(tex, source) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
  function maskImage(url) {
    if (!url) return null;
    if (images.has(url)) return images.get(url);
    images.set(url, null);
    const img = new Image();
    const into = images;
    img.onload = () => {
      if (into !== images || !into.has(url) || gl.isContextLost()) return;
      const tex = texture();
      upload(tex, img);
      into.set(url, tex);
      onImage();
    };
    img.src = url;
    return null;
  }

  function glyphTexture(set) {
    if (!Object.hasOwn(GLYPHS, set)) set = 'classic';
    if (!glyphs[set]) upload((glyphs[set] = texture()), glyphStrip(set));
    return glyphs[set];
  }
  // Every line of the picture, its runs of middling brightness sorted. A sort of 256
  // places takes 36 short passes. The caller drops the result.
  function sortPixels(from, f, t) {
    const v = (n) => fxValue(f, n, t);
    const bits = Math.round(v('length')),
      across = v('way') === 'across' ? 1 : 0,
      b = [2 ** bits, 0, 0, 0];
    let now = take(from.w, from.h),
      spare = take(from.w, from.h);
    pass('sortmark', from.tex, now, { a: [v('low'), v('high'), 0, across], b });
    for (const partner of sortSteps(bits)) {
      pass('sortswap', now.tex, spare, { a: [partner, 0, v('reverse') ? 1 : 0, across], b });
      [now, spare] = [spare, now];
    }
    pass('sortdone', now.tex, spare, { other: from.tex });
    drop(now);
    return spare;
  }
  // The last picture pushed along by the movement in the new one, as when a video loses
  // its key frames. Kept: target, the smeared picture, and seen, the picture before.
  function mosh(old, now, f, t, dt) {
    const v = (n) => fxValue(f, n, t);
    const same = old?.type === 'datamosh' && old.target.w === now.w && old.target.h === now.h;
    if (same && !dt) return old;
    const clean = v('clean');
    const age = same ? old.age + dt : 0;
    const seen = take(now.w, now.h),
      target = take(now.w, now.h);
    pass('copy', now.tex, seen);
    if (!same || (clean && age >= clean)) {
      pass('copy', now.tex, target);
      return { type: 'datamosh', target, seen, age: 0 };
    }
    const block = 0.01 + v('block') * 0.09;
    const rows = Math.max(4, Math.round(1 / block)),
      columns = Math.max(4, Math.round(now.w / now.h / block));
    const moves = take(columns, rows),
      pulled = take(now.w, now.h);
    pass('moshmove', now.tex, moves, { other: old.seen.tex });
    pass('moshpull', old.target.tex, pulled, { a: [v('push') / columns, v('push') / rows, 0, 0], other: moves.tex });
    // A little of the new picture seeps in, the same at any frame rate.
    pass('frameblend', now.tex, target, { a: [Math.pow(v('hold') ** 0.12, dt * 60), 0, 0, 0], other: pulled.tex });
    drop(moves);
    drop(pulled);
    return { type: 'datamosh', target, seen, age };
  }

  // Boxes, lines and numbers on what moves. The cells are read one frame late, so the
  // graphics card is never waited for. Kept: the marks and the sheet they are drawn on.
  function markMoves(old, now, f, t, dt) {
    const v = (n) => fxValue(f, n, t);
    const k = GRID / Math.max(now.w, now.h),
      w = Math.max(1, Math.round(now.w * k)),
      h = Math.max(1, Math.round(now.h * k)),
      shape = w + 'x' + h;
    if (old && (old.type !== 'marks' || old.shape !== shape)) forget(old), (old = null);
    if (!old) {
      old = { type: 'marks', shape, marks: createMarks(), found: [], sheet: texture(), buffer: gl.createBuffer(), waiting: 0, canvas: document.createElement('canvas') };
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, old.buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, w * h * 4, gl.STREAM_READ);
    } else gl.bindBuffer(gl.PIXEL_PACK_BUFFER, old.buffer);
    if (old.waiting) {
      const cells = new Uint8Array(w * h * 4);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, cells);
      old.found = old.marks.see(cells, w, h, { what: v('what'), level: v('level'), least: v('least') / 100, most: Math.round(v('most')), dt: old.waiting });
      old.waiting = 0;
    }
    if (dt || !old.started) {
      const small = take(w, h);
      pass('cells', now.tex, small);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      drop(small);
      old.waiting = dt || 1e-6;
      old.started = true;
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const size = Math.min(1, 1920 / Math.max(now.w, now.h)),
      { canvas } = old;
    const [W, H] = [now.w, now.h].map((x) => Math.max(1, Math.round(x * size)));
    if (canvas.width !== W || canvas.height !== H) (canvas.width = W), (canvas.height = H);
    drawMarks(canvas.getContext('2d'), W, H, old.found, Object.fromEntries(['shape', 'lines', 'text', 'width', 'letters', 'color', 'rest'].map((n) => [n, v(n)])));
    upload(old.sheet, canvas);
    return old;
  }

  // source: a video or canvas of w x h. rect: where it lands in a W x H frame, before its
  // own Position effect. Returns the finished picture, or null without WebGL.
  function picture({ key, source, w, h, W, H, rect, fx = [], layerFx = [], t = 0, dt = 1 / 60 }) {
    if (!start()) return null;
    W = Math.max(1, Math.round(W));
    H = Math.max(1, Math.round(H));
    let layer = layers.get(key);
    if (!layer) layers.set(key, (layer = { video: texture(), history: new Map() }));
    upload(layer.video, source);
    const kept = new Set();
    const chain = [...activeFx(fx).map((f, i) => ['c' + i, f]), ...activeFx(layerFx).map((f, i) => ['l' + i, f])];
    // Position comes first unless the clip's own chain puts effects before it.
    let place = chain.findIndex(([id, f]) => id[0] === 'c' && f.type === 'transform');
    if (place < 0) chain.unshift(['place', { type: 'transform' }]), (place = 0);
    const cap = Math.min(1, 4096 / Math.max(w, h));
    let current = take(place ? Math.max(1, Math.round(w * cap)) : W, place ? Math.max(1, Math.round(h * cap)) : H);
    const step = (name, options, tw = current.w, th = current.h) => {
      const next = take(tw, th);
      pass(name, current.tex, next, options);
      drop(current);
      current = next;
    };
    if (place) pass('copy', layer.video, current);
    chain.forEach(([id, f], i) => {
      const mix = f.mix ?? 1,
        blend = Math.max(0, FX_BLENDS.findIndex(([b]) => b === f.blend));
      if (f.type === 'transform') {
        const v = (n) => fxValue(f, n, t);
        const first = i === place;
        const at = {
          a: [v('x'), v('y'), v('scaleX'), v('scaleY')],
          b: [(v('rotate') * Math.PI) / 180, first ? rect[2] : W, first ? rect[3] : H, 0],
        };
        if (!first) return step('transform', { ...at, mix, blend });
        if (!place) return pass('transform', layer.video, current, at);
        return step('transform', at, W, H);
      }
      const a = fxUniforms(f, t, dt),
        b = fxMore(f, t, dt);
      if (f.type === 'blur') {
        const r = fxValue(f, 'amount', t) * 0.12 * current.h;
        const before = current;
        const wide = take(before.w, before.h);
        pass('blur', before.tex, wide, { a: [r / before.w, 0, 0, 0] });
        const soft = take(before.w, before.h);
        pass('blur', wide.tex, soft, { a: [0, r / before.h, 0, 0] });
        drop(wide);
        if (mix === 1 && !blend) drop(before), (current = soft);
        else {
          // The untouched picture is src, the blurred one is the effect.
          const out = take(before.w, before.h);
          pass('second', before.tex, out, { other: soft.tex, mix, blend });
          drop(before), drop(soft), (current = out);
        }
        return;
      }
      if (f.type === 'mask') {
        const other = maskImage(f.image);
        if (other) step('mask', { a, other, mix, blend });
        return;
      }
      if (LOOKS_BACK.has(f.type)) {
        let old = layer.history.get(id);
        const shape = current.w + 'x' + current.h;
        if (old && (old.type !== f.type || old.shape !== shape)) forget(old), (old = null);
        if (!old) layer.history.set(id, (old = { type: f.type, shape, past: createPast(current.w, current.h) }));
        kept.add(id);
        const { past } = old,
          seconds = MORE_FX[f.type] ? MORE_FX[f.type].past((n) => fxValue(f, n, t)) : fxValue(f, 'seconds', t),
          every = seconds / (PAST_FRAMES - 1);
        keepPast(past, current.tex, dt, every);
        return step(f.type, { a: [seconds, past.age, every, past.count], b: [past.newest, ...b.slice(1)], past: past.tex, mix, blend });
      }
      if (f.type === 'motion') {
        const old = layer.history.get(id);
        const same = old && old.type === f.type && old.target.w === current.w && old.target.h === current.h;
        const seen = take(current.w, current.h);
        pass('copy', current.tex, seen);
        step('motion', { a, other: (same ? old.target : seen).tex, mix, blend });
        // Paused, the picture before stays the one before.
        const keep = same && !dt ? old.target : seen;
        if (keep !== seen) drop(seen);
        else if (old) forget(old);
        layer.history.set(id, { type: f.type, target: keep });
        kept.add(id);
        return;
      }
      if (FEEDBACK[f.type] || MORE_FX[f.type]?.keeps) {
        const old = layer.history.get(id);
        const same = old && old.type === f.type && old.target.w === current.w && old.target.h === current.h;
        // The effect's own output is what the next frame fades from.
        const out = take(current.w, current.h);
        pass(f.type, current.tex, out, FEEDBACK[f.type] ? { a: same ? a : [0, 0, 0, 0], other: same ? old.target.tex : null } : { a, b: [b[0], b[1], b[2], same ? 1 : 0], other: same ? old.target.tex : null });
        if (old) forget(old);
        layer.history.set(id, { type: f.type, target: out });
        kept.add(id);
        return step('second', { other: out.tex, mix, blend });
      }
      if (f.type === 'lut') {
        const other = maskImage(f.image);
        if (other) step('lut', { other, mix, blend });
        return;
      }
      if (f.type === 'pixelsort') {
        const sorted = sortPixels(current, f, t);
        step('second', { other: sorted.tex, mix, blend });
        return drop(sorted);
      }
      if (f.type === 'datamosh') {
        const old = layer.history.get(id);
        const next = mosh(old, current, f, t, dt);
        if (old && old !== next) forget(old);
        layer.history.set(id, next);
        kept.add(id);
        return step('second', { other: next.target.tex, mix, blend });
      }
      if (f.type === 'marks') {
        const next = markMoves(layer.history.get(id), current, f, t, dt);
        layer.history.set(id, next);
        kept.add(id);
        return step('over', { other: next.sheet, mix, blend });
      }
      step(f.type, { a, b, mix, blend, other: f.type === 'ascii' ? glyphTexture(fxValue(f, 'set', t)) : null });
    });
    for (const [id, old] of layer.history) if (!kept.has(id)) forget(old), layer.history.delete(id);
    return current;
  }
  // A mask layer's picture darkens another picture. box: that picture's place in the mask's frame, 0 to 1.
  function masked(target, mask, strength, box = [0, 0, 1, 1]) {
    const out = take(target.w, target.h);
    pass('masklayer', target.tex, out, { a: [strength, 0, 0, 0], b: box, other: mask.tex });
    drop(target);
    return out;
  }
  function show(target, { grey = false } = {}) {
    if (surface.width !== target.w || surface.height !== target.h) {
      surface.width = target.w;
      surface.height = target.h;
    }
    let from = target;
    if (grey) pass('grey', target.tex, (from = take(target.w, target.h)));
    pass('flip', from.tex, null);
    if (grey) drop(from);
    return surface;
  }
  // Once per drawn frame: gives back render targets nothing has used for a while.
  function tidy() {
    if (!gl) return;
    clock++;
    pool = pool.filter((t) => t.busy || clock - t.used < 120 || void free(t));
  }
  function release(key) {
    const layer = layers.get(key);
    if (!layer) return;
    gl.deleteTexture(layer.video);
    for (const old of layer.history.values()) forget(old);
    layers.delete(key);
    if (!layers.size) {
      for (const tex of images.values()) if (tex) gl.deleteTexture(tex);
      images = new Map();
    }
  }
  return { picture, masked, show, drop, tidy, release };
}
