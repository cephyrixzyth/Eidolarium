// Writes OpenEXR stills: half floats of light (1 is white), for compositing and
// grading in Resolve, Nuke, After Effects, Blender or Affinity.
import { toHalf } from './splat-file.js';
import { toLight } from './hdr-image.js';

const text = new TextEncoder();
const BLOCK = 16; // rows packed together, fixed by the format's ZIP packing
const CHANNELS = [3, 2, 1, 0]; // A, B, G, R: the format wants them in alphabetical order

const join = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const numbers = (list, kind = 'Int32') => {
  const view = new DataView(new ArrayBuffer(list.length * 4));
  list.forEach((v, i) => view['set' + kind](i * 4, v, true));
  return new Uint8Array(view.buffer);
};
const attribute = (name, type, data) => join([text.encode(name + '\0' + type + '\0'), numbers([data.length]), data]);

function header(width, height) {
  const box = numbers([0, 0, width - 1, height - 1]);
  const channels = join([...['A', 'B', 'G', 'R'].map((c) => join([text.encode(c + '\0'), numbers([1, 0, 1, 1])])), Uint8Array.of(0)]);
  return join([
    Uint8Array.of(0x76, 0x2f, 0x31, 0x01, 2, 0, 0, 0),
    attribute('channels', 'chlist', channels),
    attribute('compression', 'compression', Uint8Array.of(3)),
    attribute('dataWindow', 'box2i', box),
    attribute('displayWindow', 'box2i', box),
    attribute('lineOrder', 'lineOrder', Uint8Array.of(0)),
    attribute('pixelAspectRatio', 'float', numbers([1], 'Float32')),
    attribute('screenWindowCenter', 'v2f', numbers([0, 0], 'Float32')),
    attribute('screenWindowWidth', 'float', numbers([1], 'Float32')),
    Uint8Array.of(0),
  ]);
}
// Low and high bytes apart, then differences: how the format prepares its ZIP packing.
function prepare(raw) {
  const out = new Uint8Array(raw.length),
    half = (raw.length + 1) >> 1;
  for (let i = 0; i < raw.length; i++) out[(i & 1 ? half : 0) + (i >> 1)] = raw[i];
  for (let i = out.length - 1; i > 0; i--) out[i] = out[i] - out[i - 1] + 128;
  return out;
}
const zip = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

/** `rows` gives RGBA Float32 light from the top, in blocks of any number of rows. */
export async function encodeExr(width, height, rows) {
  const blocks = [],
    line = width * 4;
  let held = new Float32Array(BLOCK * line),
    have = 0,
    y = 0;
  const half = new Uint16Array(BLOCK * line);
  async function flush() {
    if (!have) return;
    let at = 0;
    for (let r = 0; r < have; r++) for (const c of CHANNELS) for (let x = 0; x < width; x++) half[at++] = toHalf(held[r * line + x * 4 + c]);
    const raw = new Uint8Array(half.buffer, 0, at * 2),
      packed = await zip(prepare(raw)),
      data = packed.length < raw.length ? packed : raw.slice();
    blocks.push(join([numbers([y, data.length]), data]));
    y += have;
    have = 0;
  }
  for await (const block of rows)
    for (let r = 0; r < block.length / line; r++) {
      held.set(block.subarray(r * line, (r + 1) * line), have++ * line);
      if (have === BLOCK) await flush();
    }
  await flush();
  held = null;
  if (y !== height) throw new Error('The picture is incomplete.');
  const head = header(width, height),
    offsets = new DataView(new ArrayBuffer(blocks.length * 8));
  let at = head.length + offsets.byteLength;
  blocks.forEach((b, i) => {
    offsets.setBigUint64(i * 8, BigInt(at), true);
    at += b.length;
  });
  return new Blob([head, offsets.buffer, ...blocks], { type: 'image/x-exr' });
}

// 16-bit screen values to light, looked up: a still has tens of millions.
let table = null;
/** Turns averaged 16-bit screen values into light. */
export function lightRows(values) {
  table ||= Float32Array.from({ length: 65536 }, (_, i) => toLight(i / 65535));
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) out[i] = i % 4 === 3 ? values[i] / 65535 : table[values[i]];
  return out;
}
