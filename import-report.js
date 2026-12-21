// What came through when a preset from another tool was imported. The
// importers refuse anything they would get wrong, so the report lists what was
// kept, what the studio does its own way, and settings in the file that the
// studio does not use. It reads the original file text, so it works the same
// whether the preset became a classic scene or a layered composition.
// Plain string parsing keeps it free of DOM APIs, so it is unit tested in Node.
import { namedTextureRefs } from './milk-texture-source.js';
import { shadertoyJson } from './shadertoy-import.js';

const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

function startTag(text, names) {
  const re = new RegExp('<(' + names.join('|') + ')(\\s[^>]*)?>', 'i');
  const m = re.exec(text);
  if (!m) return null;
  const attrs = new Map();
  for (const a of (m[2] || '').matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g))
    attrs.set(a[1], a[3] ?? a[4] ?? '');
  return { tag: m[1].toLowerCase(), attrs };
}
const count = (text, re) => (text.match(re) || []).length;

// Root attributes the flame reader uses (flame-import.js, flame-lab-model.js).
const FLAME_USED = new Set([
  'name', 'size', 'center', 'scale', 'cam_zoom', 'rotate', 'gamma', 'brightness', 'background',
  'preserve_z', 'cam_perspective', 'cam_yaw', 'cam_pitch', 'cam_roll', 'cam_persp', 'cam_pos_x',
  'cam_pos_y', 'cam_pos_z', 'cam_dof', 'cam_bank', 'solid_rendering_enabled', 'cam_zdimish',
  'stereo3d_mode', 'layer_name', 'eidolarium_seed', 'eidolarium_morph',
]);
// Sampling settings: the live renderer has its own.
const FLAME_SAMPLING = new Set([
  'filter', 'filter_shape', 'filter_type', 'quality', 'oversample', 'supersample', 'spatial_oversample',
  'temporal_samples', 'temporal_filter_type', 'temporal_filter_width', 'estimator_radius', 'estimator_minimum',
  'estimator_curve', 'passes', 'antialias_amount', 'antialias_radius', 'spatial_filter_radius',
]);
// Bookkeeping that does not change the picture.
const FLAME_METADATA = new Set([
  'version', 'url', 'nick', 'notes', 'plugins', 'new_linear', 'interpolation', 'interpolation_type',
  'palette_interpolation', 'palette_mode', 'time', 'created', 'fps', 'frame', 'frame_count',
]);

function flameReport(text) {
  const root = startTag(text, ['jwf-flame', 'flame']);
  const kept = [],
    changed = [],
    dropped = [];
  if (!root) return { format: 'Flame XML', kept, changed, dropped };
  const layers = count(text, /<layer[\s>]/gi);
  const transforms = count(text, /<xform[\s>/]/gi);
  const finals = count(text, /<finalxform[\s>/]/gi);
  if (layers > 1) kept.push(plural(layers, 'layer'));
  kept.push(plural(transforms, 'transform') + (finals ? ' and ' + plural(finals, 'final transform') : ''));
  const palette = /<palette[\s>]/i.exec(text);
  const colours = count(text, /<color[\s>/]/gi);
  if (palette) {
    const declared = /<palette[^>]*\bcount\s*=\s*"(\d+)"/i.exec(text);
    kept.push('Palette' + (declared ? ' of ' + declared[1] + ' colours' : ''));
  } else if (colours) kept.push('Palette of ' + plural(colours, 'colour stop'));
  else changed.push('The file has no palette, so the studio fallback palette is used.');
  const camera = ['cam_yaw', 'cam_pitch', 'cam_roll', 'cam_persp', 'cam_perspective', 'cam_pos_x', 'cam_pos_y', 'cam_pos_z']
    .filter((k) => root.attrs.has(k) && Number(root.attrs.get(k)) !== 0);
  kept.push(camera.length ? '3D camera (' + camera.join(', ') + ')' : 'Camera position, zoom and rotation');
  kept.push('Gamma, brightness and background');
  const sampling = [...root.attrs.keys()].filter((k) => FLAME_SAMPLING.has(k));
  if (sampling.length)
    changed.push('Sampling and filtering (' + sampling.join(', ') + ') use the studio live renderer instead.');
  const unused = [...root.attrs.keys()].filter(
    (k) => !FLAME_USED.has(k) && !FLAME_SAMPLING.has(k) && !FLAME_METADATA.has(k) && !/^(eidolarium|prism)_/.test(k),
  );
  if (unused.length) dropped.push('Render settings not used by the studio: ' + unused.join(', ') + '.');
  return { format: root.tag === 'jwf-flame' ? 'JWildfire flame' : 'Flame XML', kept, changed, dropped };
}

function milkSection(text) {
  const keys = new Map();
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const m = /^\s*([A-Za-z_][\w]*)\s*=(.*)$/.exec(line);
    if (m && !keys.has(m[1])) keys.set(m[1], m[2].trim());
  }
  const lines = (prefix) => [...keys.keys()].filter((k) => new RegExp('^' + prefix + '_\\d+$', 'i').test(k)).length;
  const kept = [];
  const perFrame = lines('per_frame'),
    perPixel = lines('per_pixel'),
    init = lines('per_frame_init'),
    warp = lines('warp'),
    comp = lines('comp');
  const waves = [...keys].filter(([k, v]) => /^wavecode_\d+_enabled$/i.test(k) && Number(v) !== 0).length;
  const shapes = [...keys].filter(([k, v]) => /^shapecode_\d+_enabled$/i.test(k) && Number(v) !== 0).length;
  if (init) kept.push(plural(init, 'start-up equation line'));
  if (perFrame) kept.push(plural(perFrame, 'per-frame equation line'));
  if (perPixel) kept.push(plural(perPixel, 'per-pixel equation line'));
  if (warp) kept.push('Warp shader (' + plural(warp, 'line') + ')');
  if (comp) kept.push('Composite shader (' + plural(comp, 'line') + ')');
  if (waves) kept.push(plural(waves, 'custom wave'));
  if (shapes) kept.push(plural(shapes, 'custom shape'));
  return { kept };
}

function milkReport(text, kind) {
  const changed = [],
    dropped = [];
  let kept = [];
  if (kind === 'milk2') {
    const decks = [1, 2].map((i) => {
      const re = new RegExp('\\[PRESET' + i + '_BEGIN\\]([\\s\\S]*?)\\[PRESET' + i + '_END\\]', 'i');
      return re.exec(text)?.[1] || '';
    });
    decks.forEach((deck, i) => {
      if (deck) kept.push(...milkSection(deck).kept.map((line) => 'Deck ' + (i + 1) + ': ' + line));
    });
    changed.push('The two presets play as two decks, blended by the studio.');
  } else {
    kept = milkSection(text).kept;
  }
  let textures = [];
  try {
    textures = [...new Set(namedTextureRefs(text).map((ref) => ref.name))];
  } catch {}
  if (textures.length)
    changed.push('Named textures (' + textures.join(', ') + ') must be relinked in the Workshop before the preset can play.');
  return { format: kind === 'milk2' ? 'MilkDrop 2 double preset' : 'MilkDrop preset', kept, changed, dropped };
}

function isfReport(text) {
  const header = /^\s*\/\*([\s\S]*?)\*\//.exec(text);
  let meta = {};
  try {
    meta = header ? JSON.parse(header[1]) : {};
  } catch {}
  const kept = [],
    changed = [],
    dropped = [];
  const inputs = Array.isArray(meta.INPUTS) ? meta.INPUTS : [];
  const passes = Array.isArray(meta.PASSES) ? meta.PASSES : [{}];
  const controls = inputs.filter((i) => ['float', 'long', 'bool', 'point2D', 'color'].includes(i?.TYPE));
  if (controls.length) kept.push(plural(controls.length, 'control') + ': ' + controls.map((i) => i.LABEL || i.NAME).join(', '));
  if (passes.length > 1)
    kept.push(plural(passes.length, 'render pass', 'render passes') +
      (passes.some((p) => p?.PERSISTENT) ? ', with feedback between frames' : ''));
  if (typeof meta.CREDIT === 'string' && meta.CREDIT.trim()) kept.push('Credit: ' + meta.CREDIT.trim().slice(0, 200));
  else changed.push('The file names no author or licence (CREDIT). Check where it came from before sharing it.');
  if (inputs.some((i) => i?.TYPE === 'image'))
    changed.push('The image input shows the layer below, or the camera or media the shader is filtering.');
  if (inputs.some((i) => i?.TYPE === 'audio' || i?.TYPE === 'audioFFT'))
    changed.push('Audio inputs follow the studio audio input.');
  const unused = Object.keys(meta).filter(
    (k) => !['ISFVSN', 'VSN', 'INPUTS', 'PASSES', 'CREDIT', 'DESCRIPTION', 'CATEGORIES'].includes(k),
  );
  if (unused.length) dropped.push('Header fields not used by the studio: ' + unused.join(', ') + '.');
  return { format: 'ISF shader', kept, changed, dropped };
}

// From Shadertoy code pasted into the shader editor (shadertoy-import.js).
export function shadertoyReport(source) {
  const json = shadertoyJson(source);
  if (json) return shadertoyJsonReport(json);
  const kept = ['The mainImage function and its helper functions'],
    changed = [],
    dropped = [];
  const channels = [0, 1, 2, 3].filter((i) => new RegExp('\\biChannel' + i + '\\b').test(source));
  const roles = ['audio spectrum', 'audio waveform', 'the layer below', 'audio spectrum'];
  if (channels.length)
    changed.push('Channels are connected by the studio: ' +
      channels.map((i) => 'iChannel' + i + ' = ' + roles[i]).join(', ') +
      '. Textures, buffers or videos set on Shadertoy are not brought over.');
  if (/\biMouse\b/.test(source)) dropped.push('iMouse is always zero; the mouse does not drive the shader.');
  if (/\biChannelResolution\b/.test(source)) changed.push('iChannelResolution reports the studio channel sizes.');
  if (/\bmainSound\b/.test(source)) dropped.push('The mainSound function is not used.');
  changed.push('Shadertoy shaders are CC BY-NC-SA 3.0 unless the author says otherwise; keep their credit and licence.');
  return { format: 'Shadertoy shader', kept, changed, dropped };
}

const CHANNEL_ROLES = {
  buffer: 'its buffer',
  music: 'the audio spectrum',
  musicstream: 'the audio spectrum',
  mic: 'the audio spectrum',
  webcam: 'the layer below',
  video: 'the layer below',
  texture: 'the layer below',
  keyboard: 'black (no keyboard)',
};

function shadertoyJsonReport(shader) {
  const passes = shader.renderpass.filter((p) => p && typeof p === 'object');
  const kept = [],
    changed = [],
    dropped = [];
  const names = passes.filter((p) => ['buffer', 'image', 'common'].includes(p.type)).map((p) => p.name || p.type);
  kept.push('Passes: ' + names.join(', '));
  const swaps = new Set(),
    samplers = new Set();
  for (const p of passes)
    for (const input of p.inputs || []) {
      if (CHANNEL_ROLES[input.ctype] && input.ctype !== 'buffer') swaps.add(input.ctype + ' reads ' + CHANNEL_ROLES[input.ctype]);
      const sm = input.sampler || {};
      if ((sm.filter && sm.filter !== 'linear') || (sm.wrap && sm.wrap !== 'clamp') || sm.vflip === 'true')
        samplers.add((p.name || p.type) + ' iChannel' + input.channel);
    }
  if (passes.some((p) => p.type === 'buffer'))
    changed.push('Buffers are kept between frames as half-float textures at the output size.');
  if (swaps.size) changed.push('Channels the studio supplies: ' + [...swaps].join(', ') + '.');
  if (samplers.size)
    changed.push('Filter, wrap and flip settings are not applied (linear, clamp) on ' + [...samplers].join(', ') + '.');
  if (passes.some((p) => /\biMouse\b/.test(p.code || ''))) dropped.push('iMouse is always zero; the mouse does not drive the shader.');
  if (passes.some((p) => p.type === 'sound')) dropped.push('The Sound pass is not used.');
  changed.push('Shadertoy shaders are CC BY-NC-SA 3.0 unless the author says otherwise; keep their credit and licence.');
  return { format: 'Shadertoy multipass shader', kept, changed, dropped };
}

export function importReport(kind, text) {
  if (typeof text !== 'string') return null;
  if (kind === 'flame') return flameReport(text);
  if (kind === 'milk' || kind === 'milk2') return milkReport(text, kind);
  if (kind === 'shader') return isfReport(text);
  return null;
}

// One line for the notice bar.
export function reportSummary(report) {
  if (!report) return '';
  const parts = [];
  if (report.changed.length) parts.push(plural(report.changed.length, 'change'));
  if (report.dropped.length) parts.push(plural(report.dropped.length, 'setting group') + ' not used');
  return parts.length ? parts.join(', ') + '.' : 'Everything in the file came through.';
}
