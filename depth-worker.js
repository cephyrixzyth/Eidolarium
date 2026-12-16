// Runs the depth model (Depth Anything V2 Small) off the main thread with ONNX
// Runtime Web: WebGPU where the browser has it, WebAssembly otherwise. Started
// by depth.js through camera-ai.js, and answers in the same messages as the
// person worker: 'ready', then one 'mask' per frame whose values are nearness,
// 1 for the nearest point in the frame and 0 for the farthest.
//
// Release builds ship the runtime and the model (tools/fetch-depth.py), so
// nothing is downloaded while the studio runs and frames never leave this computer.

import { inputSize } from './depth.js';

const RUNTIME = new URL('./vendor/onnxruntime/', import.meta.url).href;
const MODEL = new URL('./vendor/depth-anything/model.onnx', import.meta.url).href;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
const MISSING = 'Depth effects are not installed in this copy. Release builds include them; from a Git checkout run tools/fetch-depth.py.';

let ort = null,
  session = null,
  canvas = null,
  ctx = null,
  provider = '';

async function load(model) {
  try {
    ort = await import('./vendor/onnxruntime/ort.webgpu.bundle.min.mjs');
  } catch {
    throw new Error(MISSING);
  }
  ort.env.wasm.wasmPaths = RUNTIME;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  let bytes = model instanceof ArrayBuffer || ArrayBuffer.isView(model) ? model : null;
  if (!bytes) {
    const response = await fetch(model || MODEL);
    if (!response.ok) throw new Error(response.status === 404 ? MISSING : 'The depth model could not be read (' + response.status + ').');
    bytes = await response.arrayBuffer();
  }
  const data = new Uint8Array(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength);
  const providers = self.navigator?.gpu ? ['webgpu', 'wasm'] : ['wasm'];
  for (const name of providers) {
    try {
      session = await ort.InferenceSession.create(data, { executionProviders: [name], graphOptimizationLevel: 'all' });
      provider = name;
      return;
    } catch (error) {
      if (name === providers.at(-1)) throw error;
    }
  }
}

async function depthOf(bitmap) {
  const [w, h] = inputSize(bitmap.width, bitmap.height);
  if (!canvas) {
    canvas = new OffscreenCanvas(w, h);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  ctx.drawImage(bitmap, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const plane = w * h;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++)
    for (let c = 0; c < 3; c++) input[c * plane + i] = (px[i * 4 + c] / 255 - MEAN[c]) / STD[c];
  const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) };
  const results = await session.run(feeds);
  const output = results[session.outputNames[0]];
  const dims = output.dims;
  const oh = dims.at(-2), ow = dims.at(-1);
  const raw = await output.getData();
  // Relative inverse depth: larger is nearer. Spread each frame over 0 to 1.
  let lo = Infinity, hi = -Infinity;
  for (const v of raw) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  const data = new Float32Array(ow * oh);
  for (let i = 0; i < data.length; i++) data[i] = (raw[i] - lo) / span;
  output.dispose?.();
  return { width: ow, height: oh, data };
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === 'load') {
    try {
      await load(msg.model);
      self.postMessage({ type: 'ready', provider });
    } catch (err) {
      self.postMessage({ type: 'error', message: String(err?.message || err) });
    }
    return;
  }
  if (msg.type !== 'frame' || !session) {
    msg.bitmap?.close?.();
    return;
  }
  const started = performance.now();
  try {
    const out = await depthOf(msg.bitmap);
    self.postMessage({ type: 'mask', id: msg.id, ms: performance.now() - started, ...out }, [out.data.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err?.message || err), id: msg.id });
  } finally {
    msg.bitmap.close?.();
  }
};
