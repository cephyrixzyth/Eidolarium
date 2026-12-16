// Depth effects for camera and video layers. Depth Anything V2 Small estimates
// how near each point of the picture is (depth-worker.js), on this computer,
// through the same worker path as person detection (camera-ai.js). The effects
// here turn that nearness map into a key, fog or a coloured depth picture.
// depthKey is pure so it is unit tested in Node.

import { createOfflinePersonMask, createPersonMask } from './camera-ai.js';

// The model's patches are 14 px, so both input sides are multiples of 14.
const PATCH = 14;
const LONG_SIDE = 280;

export function inputSize(width, height) {
  const scale = LONG_SIDE / Math.max(width, height);
  const side = (v) => Math.max(PATCH, Math.round((v * scale) / PATCH) * PATCH);
  return [side(width), side(height)];
}

export const DEPTH_EFFECTS = [
  ['none', 'None'],
  ['near', 'Keep what is near (hide the far part)'],
  ['far', 'Keep what is far (hide the near part)'],
  ['fog', 'Fog the far part in the fill colour'],
  ['map', 'Depth picture from fill (far) to outline (near) colour'],
];

let modelSource = null;
// Tests load a stand-in model (bytes or a URL). null uses the bundled model.
export function setDepthModel(source) {
  modelSource = source;
}
const model = () => ({
  kind: 'depth',
  workerUrl: new URL('./depth-worker.js', import.meta.url),
  size: 400,
  load: modelSource ? { model: modelSource } : {},
});

export const createDepthMap = () => createPersonMask({ maxRate: 20, model: model() });
export const createOfflineDepthMap = () => createOfflinePersonMask(model());

const hex = (color) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(color || '');
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// RGBA for one depth map: alpha is the key for near, far and fog; map is opaque colour.
export function depthKey({ width, height, data }, { depthEffect, depthCut = 0.5, depthSoftness = 0.2, fill, stroke }) {
  const px = new Uint8ClampedArray(width * height * 4);
  const half = 0.01 + depthSoftness * 0.25;
  const far = hex(fill), near = hex(stroke);
  for (let i = 0; i < width * height; i++) {
    const d = data[i];
    const o = i * 4;
    if (depthEffect === 'map') {
      for (let c = 0; c < 3; c++) px[o + c] = far[c] + (near[c] - far[c]) * d;
      px[o + 3] = 255;
      continue;
    }
    const nearness = smoothstep(depthCut - half, depthCut + half, d);
    if (depthEffect === 'fog') {
      px[o] = far[0];
      px[o + 1] = far[1];
      px[o + 2] = far[2];
      px[o + 3] = (1 - nearness) * 255;
    } else {
      px[o] = px[o + 1] = px[o + 2] = 255;
      px[o + 3] = (depthEffect === 'far' ? 1 - nearness : nearness) * 255;
    }
  }
  return px;
}

// Draws `source` with the depth effect into `out` (a 2D canvas at most 640 wide).
export function depthEffect(out, source, values, s, state = {}) {
  const sw = source.videoWidth || source.naturalWidth || source.width,
    sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh || !values) return null;
  const scale = Math.min(1, 640 / sw);
  const w = Math.max(1, Math.round(sw * scale)),
    h = Math.max(1, Math.round(sh * scale));
  if (out.width !== w || out.height !== h) {
    out.width = w;
    out.height = h;
  }
  const key = state.key || (state.key = document.createElement('canvas'));
  if (key.width !== values.width || key.height !== values.height) {
    key.width = values.width;
    key.height = values.height;
  }
  key.getContext('2d').putImageData(new ImageData(depthKey(values, s), values.width, values.height), 0, 0);
  const ctx = out.getContext('2d');
  ctx.save();
  ctx.globalCompositeOperation = 'copy';
  ctx.imageSmoothingEnabled = true;
  if (s.depthEffect === 'map') {
    ctx.drawImage(key, 0, 0, w, h);
  } else {
    ctx.drawImage(source, 0, 0, w, h);
    ctx.globalCompositeOperation = s.depthEffect === 'fog' ? 'source-over' : 'destination-in';
    ctx.drawImage(key, 0, 0, w, h);
  }
  ctx.restore();
  return out;
}
