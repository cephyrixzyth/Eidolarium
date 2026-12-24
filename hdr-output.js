// Highlights brighter than white on an HDR screen. The show itself is an ordinary
// picture; its brightest parts are lifted as they go to the screen. Browsers can
// only do that through WebGPU, so a WebGPU canvas is laid over the ordinary one.
// Where that is not possible the ordinary canvas is simply what is seen.
import { isFine } from './fine-colour.js';
import { toLight, toScreen } from './hdr-image.js';

/** How much light a colour of this brightness (0 to 1, as coded) is given. The shader does the same. */
export function lift(value, from, boost) {
  const t = Math.min(1, Math.max(0, (value - from) / (1 - from)));
  return 1 + (boost - 1) * t * t * (3 - 2 * t);
}
/** A coded value with its lift, coded again; above 1 is brighter than white. */
export const lifted = (value, from, boost) => {
  const light = toLight(value) * lift(value, from, boost);
  return light > 1 ? 1.055 * Math.pow(light, 1 / 2.4) - 0.055 : toScreen(light);
};

const SHADER = `
@group(0) @binding(0) var picture: texture_2d<f32>;
@group(0) @binding(1) var<uniform> how: vec4f; // from, boost
@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i << 1u) & 2u) * 2.0 - 1.0, 1.0 - f32(i & 2u) * 2.0, 0.0, 1.0);
}
@fragment fn colour(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let c = textureLoad(picture, vec2i(at.xy), 0).rgb;
  let t = smoothstep(how.x, 1.0, max(c.r, max(c.g, c.b)));
  let light = select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)) * (1.0 + (how.y - 1.0) * t);
  return vec4f(select(1.055 * pow(light, vec3f(1.0 / 2.4)) - 0.055, light * 12.92, light <= vec3f(0.0031308)), 1.0);
}`;

let options = { on: false, boost: 3, from: 0.7 },
  tell = () => {},
  told = '',
  gpu = null, // null: not asked yet, 'wait', 'none' or { device, pipeline }
  asked = 0,
  losses = 0; // graphics resets since the setting was switched on
const layers = new Map(); // ordinary canvas -> its HDR layer
const say = (text) => {
  if (text === told) return;
  told = text;
  tell(text);
};

/** `next` is { on, boost, from }; `onNote` is told in words what happens. */
export function setHdr(next, onNote) {
  if (onNote) tell = onNote;
  options = { ...options, ...next };
  if (options.on) return;
  told = '';
  losses = 0;
  flat = false;
  if (gpu === 'none') gpu = null;
  for (const canvas of [...layers.keys()]) dropHdr(canvas);
}
export const hdrShown = (canvas) => layers.has(canvas);
export function dropHdr(canvas) {
  const layer = layers.get(canvas);
  if (!layer) return;
  layers.delete(canvas);
  layer.picture?.destroy();
  layer.uniform.destroy();
  layer.canvas.remove();
}

async function start() {
  gpu = 'wait';
  asked = performance.now();
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error();
    const device = await adapter.requestDevice();
    const module = device.createShaderModule({ code: SHADER });
    const pipeline = await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module, entryPoint: 'corner' },
      fragment: { module, entryPoint: 'colour', targets: [{ format: 'rgba16float' }] },
    });
    gpu = { device, pipeline };
    device.lost.then(() => {
      for (const canvas of [...layers.keys()]) dropHdr(canvas);
      losses++;
      gpu = options.on ? 'none' : null;
    });
  } catch {
    gpu = 'none';
  }
}

let flat = false;
function layerFor(canvas) {
  const existing = layers.get(canvas);
  if (existing) return existing;
  if (flat) return null;
  const over = canvas.ownerDocument.createElement('canvas');
  over.className = 'hdr-layer';
  over.setAttribute('aria-hidden', 'true');
  const context = over.getContext('webgpu');
  if (!context) return null;
  context.configure({ device: gpu.device, format: 'rgba16float', alphaMode: 'opaque', toneMapping: { mode: 'extended' } });
  // Older browsers take the setting without a word and show plain white.
  if (context.getConfiguration && context.getConfiguration()?.toneMapping?.mode !== 'extended') {
    flat = true; // Not asked again for every frame.
    return null;
  }
  const uniform = gpu.device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const layer = { canvas: over, context, uniform, picture: null, group: null, how: '' };
  canvas.after(over);
  layers.set(canvas, layer);
  return layer;
}

/** Call after each frame drawn to `canvas`. Does nothing unless the setting is on. */
export function presentHdr(canvas) {
  if (!options.on) return;
  const view = canvas.ownerDocument.defaultView;
  if (!view?.matchMedia('(dynamic-range: high)').matches) {
    dropHdr(canvas);
    say('This screen is not showing HDR, so the picture stays as it is. Switch HDR on in the computer’s display settings.');
    return;
  }
  if (gpu === null || (gpu === 'none' && losses < 3 && performance.now() - asked > 5000)) start();
  if (gpu === 'none') say('This browser cannot show HDR here. Use Chrome or Edge with graphics acceleration on.');
  if (typeof gpu === 'string') return;
  try {
    draw(canvas);
  } catch {
    dropHdr(canvas);
    say('The HDR layer stopped, so the picture is shown without it.');
  }
}
function draw(canvas) {
  const { device, pipeline } = gpu,
    { width, height } = canvas;
  const layer = layerFor(canvas);
  if (!layer) return say('This browser cannot show HDR here. Use a newer Chrome or Edge.');
  const over = layer.canvas;
  over.hidden = canvas.hidden;
  if (canvas.hidden || !width || !height) return;
  const { style } = canvas,
    place = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;transform-origin:0 0;transform:' + (style.transform || 'none');
  if (layer.place !== place) over.style.cssText = layer.place = place;
  if (over.width !== width || over.height !== height || !layer.picture) {
    over.width = width;
    over.height = height;
    layer.picture?.destroy();
    layer.picture = device.createTexture({ size: [width, height], format: isFine(canvas) ? 'rgba16float' : 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    layer.group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: layer.picture.createView() }, { binding: 1, resource: { buffer: layer.uniform } }],
    });
  }
  let source = canvas;
  // The colour correction of an output is a page filter, which the copy would miss.
  if (style.filter && style.filter !== 'none') {
    source = layer.toned ||= canvas.ownerDocument.createElement('canvas');
    if (source.width !== width || source.height !== height) Object.assign(source, { width, height });
    const ctx = source.getContext('2d', { alpha: false });
    ctx.filter = style.filter;
    ctx.drawImage(canvas, 0, 0);
  }
  const how = options.from + '/' + options.boost;
  if (layer.how !== how) {
    device.queue.writeBuffer(layer.uniform, 0, new Float32Array([options.from, options.boost, 0, 0]));
    layer.how = how;
  }
  device.queue.copyExternalImageToTexture({ source }, { texture: layer.picture }, [width, height]);
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{ view: layer.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, layer.group);
  pass.draw(3);
  pass.end();
  device.queue.submit([encoder.finish()]);
  say('HDR highlights are on.');
}
