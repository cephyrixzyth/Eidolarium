// Opens HAP video, the format many VJ clip packs come in, which browsers can't play.
// Reads the QuickTime file, unpacks each picture's texture, draws it with WebGL and
// makes a WebM clip of it (image-sequence.js), so it then plays like any other clip.
// Formats: https://github.com/Vidvox/hap (open specification) and Snappy's
// https://github.com/google/snappy/blob/main/format_description.txt
import { encode, fitSize, imageSequenceSupported } from './image-sequence.js';

const HAP = new Set(['Hap1', 'Hap5', 'HapY', 'HapM', 'HapA', 'Hap7']);
// Other professional codecs a browser can't play, by name, for a useful message.
const OTHERS = {
  DXD3: 'Resolume DXV', DXDI: 'Resolume DXV', DXDN: 'Resolume DXV',
  apcn: 'Apple ProRes', apch: 'Apple ProRes', apcs: 'Apple ProRes', apco: 'Apple ProRes', ap4h: 'Apple ProRes', ap4x: 'Apple ProRes',
  CFHD: 'GoPro CineForm', AVdn: 'Avid DNxHD', AVdh: 'Avid DNxHR', 'rle ': 'QuickTime Animation', 'png ': 'QuickTime PNG',
  jpeg: 'Photo JPEG', mjpa: 'Motion JPEG', NCLC: 'NotchLC', nclc: 'NotchLC', HapH: 'HAP HDR',
};
const BOXES = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot', 'uuid']);
const MAX_HEADER = 64 * 1024 * 1024; // The index of even an hour-long clip is far smaller.
const MAX_FRAMES = 200000;
const MAX_EDGE = 3840;

const name4 = (v, at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

// The boxes in a stretch of a QuickTime file: { type, start, end } of what they hold.
function* boxes(v, from = 0, to = v.byteLength) {
  for (let at = from; at + 8 <= to; ) {
    let size = v.getUint32(at),
      head = 8;
    if (size === 1 && at + 16 <= to) (size = Number(v.getBigUint64(at + 8))), (head = 16);
    else if (!size) size = to - at;
    if (size < head || at + size > to) return;
    yield { type: name4(v, at + 4), start: at + head, end: at + size };
    at += size;
  }
}
const child = (v, parent, ...path) => {
  let at = parent;
  for (const type of path) {
    at = at && [...boxes(v, at.start, at.end)].find((b) => b.type === type);
  }
  return at;
};

// Reads the index of a QuickTime file. Returns the first video track: { codec, width, height,
// frames: [{ at, size, us }] }, or null when there is none. `file` is a Blob.
export async function readMovie(file) {
  let moov = null;
  for (let at = 0, n = 0; at + 8 <= file.size && n < 1000; n++) {
    const v = view(new Uint8Array(await file.slice(at, at + 16).arrayBuffer()));
    let size = v.getUint32(0),
      head = 8;
    const type = name4(v, 4);
    if (!n && !BOXES.has(type)) return null;
    if (size === 1 && v.byteLength >= 16) (size = Number(v.getBigUint64(8))), (head = 16);
    else if (!size) size = file.size - at;
    if (size < head) return null;
    if (type === 'moov') {
      if (size > MAX_HEADER) return null;
      moov = view(new Uint8Array(await file.slice(at + head, at + size).arrayBuffer()));
      break;
    }
    at += size;
  }
  if (!moov) return null;
  for (const trak of boxes(moov)) {
    if (trak.type !== 'trak') continue;
    const table = child(moov, trak, 'mdia', 'minf', 'stbl');
    if (!table || !child(moov, trak, 'mdia', 'minf', 'vmhd')) continue;
    return readTrack(moov, child(moov, trak, 'mdia', 'mdhd'), table);
  }
  return null;
}
function readTrack(v, mdhd, table) {
  const box = (type) => child(v, table, type);
  const stsd = box('stsd');
  if (!mdhd || !stsd || stsd.end - stsd.start < 44) return null;
  const scale = v.getUint32(mdhd.start + (v.getUint8(mdhd.start) === 1 ? 20 : 12));
  const track = { codec: name4(v, stsd.start + 12), width: v.getUint16(stsd.start + 40), height: v.getUint16(stsd.start + 42), frames: [] };
  const stsz = box('stsz'),
    stsc = box('stsc'),
    stts = box('stts'),
    long = box('co64'),
    stco = long || box('stco');
  if (!stsz || !stsc || !stts || !stco || !scale) return track;
  // Every read below stays inside its box: counts come from the file.
  const rows = (b, head, width) => Math.min(v.getUint32(b.start + head - 4), Math.floor((b.end - b.start - head) / width));
  const same = v.getUint32(stsz.start + 4);
  const count = Math.min(MAX_FRAMES, same ? v.getUint32(stsz.start + 8) : rows(stsz, 12, 4));
  const chunks = rows(stco, 8, long ? 8 : 4),
    runs = rows(stsc, 8, 12);
  let run = 0,
    n = 0;
  for (let c = 0; c < chunks && n < count; c++) {
    while (run + 1 < runs && v.getUint32(stsc.start + 8 + (run + 1) * 12) <= c + 1) run++;
    let at = long ? Number(v.getBigUint64(stco.start + 8 + c * 8)) : v.getUint32(stco.start + 8 + c * 4);
    const inChunk = runs ? v.getUint32(stsc.start + 12 + run * 12) : 0;
    for (let k = 0; k < inChunk && n < count; k++, n++) {
      const size = same || v.getUint32(stsz.start + 12 + n * 4);
      track.frames.push({ at, size, us: 0 });
      at += size;
    }
  }
  let i = 0;
  for (let r = 0, m = rows(stts, 8, 8); r < m; r++) {
    const us = (v.getUint32(stts.start + 12 + r * 8) * 1e6) / scale;
    for (let left = v.getUint32(stts.start + 8 + r * 8); left > 0 && i < track.frames.length; left--) track.frames[i++].us = us;
  }
  return track;
}

const broken = () => new Error('A picture in this HAP file is damaged.');

// Unpacks raw Snappy data.
export function unsnap(src, most = 256 * 1024 * 1024) {
  let at = 0,
    size = 0;
  for (let shift = 0; ; shift += 7) {
    if (at >= src.length || shift > 28) throw broken();
    const b = src[at++];
    size += (b & 127) * 2 ** shift;
    if (b < 128) break;
  }
  if (size > most) throw broken();
  const out = new Uint8Array(size);
  let to = 0;
  while (at < src.length) {
    const tag = src[at++],
      kind = tag & 3;
    let length, back;
    if (!kind) {
      length = (tag >> 2) + 1;
      if (length > 60) {
        const bytes = length - 60;
        length = 1;
        for (let i = 0; i < bytes; i++) length += src[at++] * 2 ** (8 * i);
      }
      if (!(at + length <= src.length && to + length <= size)) throw broken();
      out.set(src.subarray(at, at + length), to);
      at += length;
      to += length;
      continue;
    }
    if (kind === 1) {
      length = ((tag >> 2) & 7) + 4;
      back = ((tag >> 5) << 8) | src[at++];
    } else {
      length = (tag >> 2) + 1;
      back = src[at] + src[at + 1] * 256;
      if (kind === 3) back += src[at + 2] * 65536 + src[at + 3] * 16777216;
      at += kind === 3 ? 4 : 2;
    }
    if (!(back > 0 && back <= to && to + length <= size)) throw broken();
    if (back >= length) out.copyWithin(to, to - back, to - back + length);
    else for (let i = 0; i < length; i++) out[to + i] = out[to + i - back];
    to += length;
  }
  if (to !== size) throw broken();
  return out;
}

// One section: its type, its contents, and what comes after it.
function section(b) {
  if (b.length < 4) throw broken();
  let size = b[0] | (b[1] << 8) | (b[2] << 16),
    head = 4;
  if (!size) {
    if (b.length < 8) throw broken();
    size = view(b).getUint32(4, true);
    head = 8;
  }
  if (head + size > b.length) throw broken();
  return { type: b[3], body: b.subarray(head, head + size), rest: b.subarray(head + size) };
}
const TEXTURES = { 0xb: 'dxt1', 0xe: 'dxt5', 0xf: 'ycocg', 0xc: 'bc7', 0x1: 'alpha' };
// The textures of one HAP picture: [{ kind, data }]. Hap Q Alpha has two.
export function hapTextures(bytes) {
  const top = section(bytes);
  if (top.type === 0x0d) {
    const out = [];
    for (let rest = top.body; rest.length && out.length < 2; ) {
      const part = section(rest);
      out.push(texture(part));
      rest = part.rest;
    }
    return out;
  }
  return [texture(top)];
}
function texture({ type, body }) {
  const kind = TEXTURES[type & 15];
  if (!kind) throw new Error('This kind of HAP video is not supported.');
  const packing = type >> 4;
  if (packing === 0xa) return { kind, data: body };
  if (packing === 0xb) return { kind, data: unsnap(body) };
  if (packing !== 0xc) throw broken();
  // Pictures made in pieces, so that players can unpack them side by side.
  const plan = section(body);
  if (plan.type !== 0x01) throw broken();
  const tables = {};
  for (let rest = plan.body; rest.length; ) {
    const part = section(rest);
    tables[part.type] = part.body;
    rest = part.rest;
  }
  const how = tables[0x02],
    sizes = tables[0x03],
    starts = tables[0x04];
  if (!how || !sizes || sizes.length < how.length * 4 || (starts && starts.length < how.length * 4)) throw broken();
  const pieces = [];
  let next = 0;
  for (let i = 0; i < how.length; i++) {
    const size = view(sizes).getUint32(i * 4, true),
      at = starts ? view(starts).getUint32(i * 4, true) : next;
    if (at + size > plan.rest.length) throw broken();
    const piece = plan.rest.subarray(at, at + size);
    pieces.push(how[i] === 0x0b ? unsnap(piece) : piece);
    next = at + size;
  }
  const data = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of pieces) data.set(p, to), (to += p.length);
  return { kind, data };
}

// Draws HAP textures on a canvas. Transparent parts become black, as for every made clip.
function createPainter(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('HAP video needs WebGL 2.');
  const need = (name) => {
    const ext = gl.getExtension(name);
    if (!ext) throw new Error('This graphics card or browser cannot read this kind of HAP video.');
    return ext;
  };
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, `#version 300 es
in vec2 pos; out vec2 uv;
void main() { uv = vec2(pos.x + 1.0, 1.0 - pos.y) * 0.5; gl_Position = vec4(pos, 0.0, 1.0); }`],
    [gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D picture, cover;
uniform vec2 used;
uniform bool ycocg, covered;
void main() {
  vec4 c = texture(picture, uv * used);
  if (ycocg) {
    float scale = c.z * (255.0 / 8.0) + 1.0;
    float co = (c.x - 128.0 / 255.0) / scale, cg = (c.y - 128.0 / 255.0) / scale;
    c = vec4(c.w + co - cg, c.w + cg, c.w - co - cg, 1.0);
  }
  if (covered) c.a = texture(cover, uv * used).r;
  color = vec4(clamp(c.rgb, 0.0, 1.0) * c.a, 1.0);
}`],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'pos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('HAP video could not be drawn. ' + (gl.getProgramInfoLog(program) || ''));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  // Textures come in blocks of 4 x 4, so a picture's last blocks can reach past its edge.
  const wide = (width + 3) & ~3,
    high = (height + 3) & ~3;
  gl.uniform2f(at('used'), width / wide, height / high);
  gl.uniform1i(at('cover'), 1);
  const slots = [0, 1].map((unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    return gl.TEXTURE0 + unit;
  });
  const formats = {
    dxt1: () => need('WEBGL_compressed_texture_s3tc').COMPRESSED_RGB_S3TC_DXT1_EXT,
    dxt5: () => need('WEBGL_compressed_texture_s3tc').COMPRESSED_RGBA_S3TC_DXT5_EXT,
    ycocg: () => need('WEBGL_compressed_texture_s3tc').COMPRESSED_RGBA_S3TC_DXT5_EXT,
    bc7: () => need('EXT_texture_compression_bptc').COMPRESSED_RGBA_BPTC_UNORM_EXT,
    alpha: () => need('EXT_texture_compression_rgtc').COMPRESSED_RED_RGTC1_EXT,
  };
  return {
    canvas,
    draw(textures) {
      const colour = textures.find((t) => t.kind !== 'alpha');
      const alpha = textures.find((t) => t.kind === 'alpha');
      [colour || alpha, colour && alpha].forEach((t, unit) => {
        if (!t) return;
        const size = (wide * high) / (t.kind === 'dxt1' || t.kind === 'alpha' ? 2 : 1);
        if (t.data.length < size) throw broken();
        gl.activeTexture(slots[unit]);
        gl.compressedTexImage2D(gl.TEXTURE_2D, 0, formats[t.kind](), wide, high, 0, t.data.subarray(0, size));
      });
      gl.uniform1i(at('ycocg'), colour?.kind === 'ycocg' ? 1 : 0);
      gl.uniform1i(at('covered'), colour && alpha ? 1 : 0);
      gl.viewport(0, 0, width, height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (gl.isContextLost()) throw new Error('The graphics card stopped while the HAP video was being read. Try again.');
    },
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}

// A WebM copy of a HAP file, or null when it is some other video. Throws, with the format's
// name, for the professional formats that no browser plays. progress(done, all) counts pictures.
export async function hapToClip(file, progress) {
  const movie = await readMovie(file).catch(() => null);
  if (!movie) return null;
  if (!HAP.has(movie.codec)) {
    const known = Object.hasOwn(OTHERS, movie.codec) && OTHERS[movie.codec];
    if (known) throw new Error('This is ' + known + ' video, which browsers cannot play. Export it as HAP or H.264 (MP4) first.');
    return null;
  }
  if (!movie.frames.length || !movie.width || !movie.height) throw new Error('No pictures were found in this HAP file.');
  if (!imageSequenceSupported()) throw new Error('This browser cannot convert HAP video. Use Chrome or Edge.');
  const painter = createPainter(movie.width, movie.height);
  try {
    const [w, h] = fitSize(movie.width, movie.height, MAX_EDGE);
    async function* frames() {
      for (const { at, size, us } of movie.frames) {
        painter.draw(hapTextures(new Uint8Array(await file.slice(at, at + size).arrayBuffer())));
        yield { image: painter.canvas, duration: us || 1e6 / 30 };
      }
    }
    const length = movie.frames.reduce((n, f) => n + (f.us || 1e6 / 30), 0);
    const fps = Math.min(120, Math.max(1, Math.round((movie.frames.length * 1e6) / length)));
    const out = await encode(frames(), w, h, fps, (n) => progress?.(n, movie.frames.length));
    return new File([out.blob], (file.name || 'HAP clip').replace(/\.[^.]+$/, '') + '.webm', { type: 'video/webm' });
  } finally {
    painter.dispose();
  }
}
