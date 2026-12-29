// The object a projector points at, as a 3D model: reading model files, simple
// shapes, how pictures lie on it, and finding the projector's position from a
// few matched points. Pure functions; model-gl.js draws, model-ui.js edits.
// Axes: y up, z towards the audience, metres unless the file says otherwise.
import { uiLocale } from './languages.js';

const num = (v, low, high) => Number.isFinite(v) && v >= low && v <= high;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const n = Math.hypot(...a);
  return n > 1e-12 ? a.map((v) => v / n) : [0, 0, 0];
};
const fail = (text) => {
  throw new Error(text);
};

export const KINDS = [
  ['box', 'Box'],
  ['cylinder', 'Column'],
  ['sphere', 'Ball'],
  ['steps', 'Steps'],
  ['dome', 'Dome, seen from inside'],
  ['file', 'Model file'],
];
export const MAPS = [
  ['front', 'From the front'],
  ['faces', 'One picture on each face'],
  ['around', 'Wrapped round'],
  ['uv', 'The model’s own texture layout'],
  ['viewer', 'Right for one viewer'],
  ['dome', 'Domemaster (round picture)'],
  ['flat', 'As a mask only'],
];
export const LOOKS = [
  ['none', 'Picture only'],
  ['edges', 'Picture with glowing edges'],
  ['wire', 'Glowing edges only'],
  ['frost', 'Picture near the edges'],
  ['tops', 'Picture on the tops'],
  ['sides', 'Picture on the sides'],
  ['sweep', 'A band that climbs on the beat'],
];
export const UNITS = [
  ['1', 'Meters'],
  ['0.01', 'Centimeters'],
  ['0.001', 'Millimeters'],
  ['0.0254', 'Inches'],
  ['0.3048', 'Feet'],
];
export const MAX_TRIANGLES = 40000;
export const MAX_CLOUD = 40000;
export const MAX_MODEL_TEXT = 640000; // characters of stored geometry
export const MAX_PAIRS = 24;

// ---- Reading files: each returns { points: [[x,y,z]], faces: [[a,b,c]], uvs?: per corner [[[u,v]x3]] } ----

export function parseObj(text) {
  const points = [], coords = [], faces = [], uvs = [];
  let textured = false;
  for (const line of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const [word, ...rest] = line.trim().split(/\s+/);
    if (word === 'v') points.push(rest.slice(0, 3).map(Number));
    else if (word === 'vt') coords.push([Number(rest[0]), 1 - Number(rest[1] ?? 0)]);
    else if (word === 'f') {
      const at = rest.map((part) => {
        const [v, t] = part.split('/').map(Number);
        return [v < 0 ? points.length + v : v - 1, t ? (t < 0 ? coords.length + t : t - 1) : -1];
      });
      for (let i = 1; i < at.length - 1; i++) {
        const corner = [at[0], at[i], at[i + 1]];
        faces.push(corner.map((c) => c[0]));
        if (corner.every((c) => coords[c[1]])) textured = true;
        uvs.push(corner.map((c) => coords[c[1]] || [0, 0]));
      }
    }
  }
  return { points, faces, ...(textured ? { uvs } : {}) };
}
export function parseStl(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = bytes.length >= 84 ? view.getUint32(80, true) : -1;
  const soup = [];
  if (bytes.length === 84 + count * 50) {
    if (count > MAX_TRIANGLES * 25) fail('That model has too many triangles.');
    for (let i = 0; i < count; i++)
      for (let k = 0; k < 3; k++) soup.push([0, 4, 8].map((o) => view.getFloat32(84 + i * 50 + 12 + k * 12 + o, true)));
  } else {
    const text = new TextDecoder().decode(bytes);
    for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) soup.push([Number(m[1]), Number(m[2]), Number(m[3])]);
  }
  return { points: soup, faces: Array.from({ length: Math.floor(soup.length / 3) }, (_, i) => [i * 3, i * 3 + 1, i * 3 + 2]) };
}
const PLY = { char: 'Int8', int8: 'Int8', uchar: 'Uint8', uint8: 'Uint8', short: 'Int16', int16: 'Int16', ushort: 'Uint16', uint16: 'Uint16', int: 'Int32', int32: 'Int32', uint: 'Uint32', uint32: 'Uint32', float: 'Float32', float32: 'Float32', double: 'Float64', float64: 'Float64' };
const PLY_SIZE = { Int8: 1, Uint8: 1, Int16: 2, Uint16: 2, Int32: 4, Uint32: 4, Float32: 4, Float64: 8 };
export function parsePly(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65536));
  const mark = /end_header\r?\n/.exec(head);
  if (!mark) fail('That PLY file has no header.');
  const elements = [];
  let format = '';
  for (const line of head.slice(0, mark.index).split(/\r?\n/)) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'format') format = w[1];
    if (w[0] === 'element') elements.push({ name: w[1], count: Number(w[2]), fields: [] });
    if (w[0] === 'property') elements.at(-1)?.fields.push(w[1] === 'list' ? { list: PLY[w[2]], type: PLY[w[3]], name: w[4] } : { type: PLY[w[1]], name: w[2] });
  }
  if (elements.some((e) => !Number.isInteger(e.count) || e.count < 0 || e.fields.some((f) => !f.type || ('list' in f && !f.list)))) fail('That PLY file is not readable.');
  const start = mark.index + mark[0].length;
  let next;
  if (format === 'ascii') {
    const words = new TextDecoder().decode(bytes.subarray(start)).split(/\s+/).filter(Boolean);
    let at = 0;
    next = () => (at < words.length ? Number(words[at++]) : fail('That PLY file ends too early.'));
  } else {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      little = format !== 'binary_big_endian';
    let at = start;
    next = (type) => {
      if (at + PLY_SIZE[type] > bytes.length) fail('That PLY file ends too early.');
      const v = view['get' + type](at, little);
      at += PLY_SIZE[type];
      return v;
    };
  }
  const points = [], faces = [];
  for (const e of elements) {
    const [x, y, z] = ['x', 'y', 'z'].map((n) => e.fields.findIndex((f) => f.name === n));
    for (let i = 0; i < e.count; i++) {
      const row = e.fields.map((f) => (f.list ? Array.from({ length: next(f.list) }, () => next(f.type)) : next(f.type)));
      if (e.name === 'vertex') points.push([row[x], row[y], row[z]]);
      if (e.name === 'face') {
        const f = row[e.fields.findIndex((q) => /vertex_ind/.test(q.name))] || [];
        for (let k = 1; k < f.length - 1; k++) faces.push([f[0], f[k], f[k + 1]]);
      }
    }
  }
  return { points, faces };
}
const GL_TYPES = { 5120: 'Int8', 5121: 'Uint8', 5122: 'Int16', 5123: 'Uint16', 5125: 'Uint32', 5126: 'Float32' };
const multiply4 = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((n, k) => n + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0));
function nodeMatrix(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1],
    s = n.scale || [1, 1, 1],
    t = n.translation || [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    ...t, 1,
  ];
}
// .glb, or .gltf with its data inside. Files that point at other files, or use
// Draco or meshopt compression, are refused with a hint.
export function parseGltf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let doc, bin = null;
  if (bytes.length > 20 && view.getUint32(0, true) === 0x46546c67) {
    for (let at = 12; at + 8 <= bytes.length; ) {
      const size = view.getUint32(at, true),
        type = view.getUint32(at + 4, true),
        part = bytes.subarray(at + 8, at + 8 + size);
      if (type === 0x4e4f534a) doc = JSON.parse(new TextDecoder().decode(part));
      if (type === 0x004e4942) bin = part;
      at += 8 + size;
    }
  } else doc = JSON.parse(new TextDecoder().decode(bytes));
  if (!doc) fail('That file has no model in it.');
  if (doc.extensionsRequired?.some((e) => /draco|meshopt/i.test(e))) fail('That model is compressed. Export it again without Draco or meshopt compression.');
  const buffers = (doc.buffers || []).map((b, i) => {
    if (!b.uri) return i === 0 && bin ? bin : fail('That model needs another file. Export it as one .glb file.');
    const m = /^data:[^,]*;base64,/.exec(b.uri);
    if (!m) fail('That model needs another file. Export it as one .glb file.');
    return Uint8Array.from(atob(b.uri.slice(m[0].length)), (c) => c.charCodeAt(0));
  });
  const read = (index) => {
    const a = doc.accessors[index],
      v = doc.bufferViews[a.bufferView],
      type = GL_TYPES[a.componentType],
      wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type],
      size = PLY_SIZE[type],
      stride = v.byteStride || size * wide,
      data = buffers[v.buffer],
      dv = new DataView(data.buffer, data.byteOffset, data.byteLength),
      base = (v.byteOffset || 0) + (a.byteOffset || 0);
    const full = a.normalized ? { Int8: 127, Uint8: 255, Int16: 32767, Uint16: 65535 }[type] : 1;
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: wide }, (_, k) => dv['get' + type](base + i * stride + k * size, true) / full));
  };
  const out = { points: [], faces: [], uvs: [] };
  let textured = false;
  const visit = (index, parent, depth) => {
    if (depth > 64) return;
    const n = doc.nodes[index],
      m = multiply4(parent, nodeMatrix(n));
    for (const p of doc.meshes?.[n.mesh]?.primitives || []) {
      if ((p.mode ?? 4) !== 4 || p.attributes?.POSITION === undefined) continue;
      const base = out.points.length,
        uv = p.attributes.TEXCOORD_0 === undefined ? null : read(p.attributes.TEXCOORD_0);
      for (const [x, y, z] of read(p.attributes.POSITION)) out.points.push([0, 1, 2].map((k) => m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]));
      const index = p.indices === undefined ? Array.from({ length: out.points.length - base }, (_, i) => i) : read(p.indices).map((v) => v[0]);
      for (let i = 0; i + 2 < index.length; i += 3) {
        const f = [index[i], index[i + 1], index[i + 2]];
        out.faces.push(f.map((v) => v + base));
        out.uvs.push(f.map((v) => uv?.[v] || [0, 0]));
      }
      if (uv) textured = true;
    }
    for (const child of n.children || []) visit(child, m, depth + 1);
  };
  const roots = doc.scenes?.[doc.scene ?? 0]?.nodes || (doc.nodes || []).map((_, i) => i).filter((i) => !doc.nodes.some((n) => n.children?.includes(i)));
  for (const r of roots) visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  if (!textured) delete out.uvs;
  return out;
}
export function parseModel(name, bytes) {
  const kind = name.toLowerCase().split('.').pop();
  const raw =
    kind === 'obj' ? parseObj(new TextDecoder().decode(bytes))
    : kind === 'stl' ? parseStl(bytes)
    : kind === 'ply' ? parsePly(bytes)
    : kind === 'glb' || kind === 'gltf' ? parseGltf(bytes)
    : fail('Use a GLB, OBJ, STL or PLY file, or an E57 or LAS scan. Blender can turn FBX and DAE files into one of these.');
  if (!raw.points.length || !raw.points.every((p) => p.length === 3 && p.every(Number.isFinite))) fail('No usable shape was found in that file.');
  if (raw.faces.some((f) => f.some((v) => !raw.points[v]))) fail('That model has faces without points.');
  return raw;
}

// ---- Storing: whole numbers inside the model's box, as text ----

const toText = (array) => {
  const bytes = new Uint8Array(array.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
};
const fromText = (text, Type) => {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Type(bytes.buffer, 0, Math.floor(bytes.length / Type.BYTES_PER_ELEMENT));
};
export function extent(points) {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const p of points)
    for (let k = 0; k < 3; k++) {
      if (p[k] < low[k]) low[k] = p[k];
      if (p[k] > high[k]) high[k] = p[k];
    }
  return { low, high, size: sub(high, low) };
}
// The model standing on the floor in the middle of the room, small enough to
// save with the show. Points without faces are a scan and are thinned out.
// still: it keeps its place in the room.
export function packModel(raw, { name = 'Model', scale = 1, up = 'y', still = false } = {}) {
  const cloud = !raw.faces.length;
  let points = raw.points.map((p) => (up === 'z' ? [p[0], p[2], -p[1]] : [...p]).map((v) => v * scale));
  if (cloud && points.length > MAX_CLOUD) {
    const step = points.length / MAX_CLOUD;
    points = Array.from({ length: MAX_CLOUD }, (_, i) => points[Math.floor(i * step)]);
  }
  if (raw.faces.length > MAX_TRIANGLES) fail('That model has ' + raw.faces.length.toLocaleString(uiLocale()) + ' triangles. Simplify it to ' + MAX_TRIANGLES.toLocaleString(uiLocale()) + ' or fewer first (Blender: Decimate).');
  const box = extent(points),
    move = [(box.low[0] + box.high[0]) / 2, box.low[1], (box.low[2] + box.high[2]) / 2];
  const size = box.size.map((v) => Math.max(v, 1e-6));
  if (Math.max(...size) > 5000 || Math.max(...size) < 0.005) fail('That model would be ' + Math.max(...size).toPrecision(3) + ' m across. Check the units.');
  // Equal corners are stored once.
  const seen = new Map(), place = [], uv = [], index = [];
  const add = (p, t) => {
    const q = p.map((v, k) => Math.round(((v - box.low[k]) / size[k]) * 65535)),
      w = t?.map((v) => Math.max(-32768, Math.min(32767, Math.round(v * 8192)))),
      key = q.join() + '/' + (w || '');
    let i = seen.get(key);
    if (i === undefined) {
      i = place.length / 3;
      seen.set(key, i);
      place.push(...q);
      if (w) uv.push(...w);
    }
    return i;
  };
  if (cloud) for (const p of points) add(p);
  else
    raw.faces.forEach((f, i) => {
      const at = f.map((v, k) => add(points[v], raw.uvs?.[i][k]));
      if (new Set(at).size === 3) index.push(...at);
    });
  const file = {
    name: String(name).slice(0, 80),
    low: still ? box.low : sub(box.low, move),
    size,
    points: toText(new Uint16Array(place)),
    ...(index.length ? { faces: toText(place.length / 3 > 65535 ? new Uint32Array(index) : new Uint16Array(index)) } : {}),
    ...(uv.length ? { uvs: toText(new Int16Array(uv)) } : {}),
  };
  if ([file.points, file.faces, file.uvs].reduce((n, t) => n + (t?.length || 0), 0) > MAX_MODEL_TEXT) fail('That model is too detailed to save with the show. Simplify it first (Blender: Decimate).');
  return file;
}
export function unpackModel(file) {
  const q = fromText(file.points, Uint16Array),
    points = [];
  for (let i = 0; i + 2 < q.length; i += 3) points.push([0, 1, 2].map((k) => file.low[k] + (q[i + k] / 65535) * file.size[k]));
  if (!file.faces) return { points, faces: [] };
  const index = fromText(file.faces, points.length > 65535 ? Uint32Array : Uint16Array),
    faces = [];
  for (let i = 0; i + 2 < index.length; i += 3) faces.push([index[i], index[i + 1], index[i + 2]]);
  if (faces.some((f) => f.some((v) => v >= points.length))) fail('Damaged model.');
  if (!file.uvs) return { points, faces };
  const t = fromText(file.uvs, Int16Array);
  return { points, faces, uvs: faces.map((f) => f.map((v) => [t[v * 2] / 8192, t[v * 2 + 1] / 8192])) };
}

// ---- Simple shapes ----

function lattice(columns, rows, at) {
  const points = [], faces = [], uvs = [];
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) points.push(at(c / columns, r / rows));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      const i = r * (columns + 1) + c,
        t = (dc, dr) => [(c + dc) / columns, (r + dr) / rows];
      for (const [f, uv] of [
        [[i, i + columns + 1, i + 1], [t(0, 0), t(0, 1), t(1, 0)]],
        [[i + 1, i + columns + 1, i + columns + 2], [t(1, 0), t(0, 1), t(1, 1)]],
      ]) {
        // At a pole or a centre one side has no length.
        const [p, q, r_] = f.map((v) => points[v]);
        if (Math.hypot(...cross(sub(q, p), sub(r_, p))) < 1e-12) continue;
        faces.push(f);
        uvs.push(uv);
      }
    }
  return { points, faces, uvs };
}
const join = (...parts) =>
  parts.reduce(
    (out, p) => {
      const base = out.points.length;
      out.points.push(...p.points);
      out.faces.push(...p.faces.map((f) => f.map((v) => v + base)));
      out.uvs.push(...p.uvs);
      return out;
    },
    { points: [], faces: [], uvs: [] },
  );
function block(w, h, d, y0 = 0, z0 = 0) {
  const side = (at) => lattice(1, 1, at),
    [x, y, z] = [w / 2, y0 + h, z0 + d / 2],
    back = z0 - d / 2;
  return join(
    side((u, v) => [-x + u * w, y - v * h, z]),
    side((u, v) => [x, y - v * h, z - u * d]),
    side((u, v) => [x - u * w, y - v * h, back]),
    side((u, v) => [-x, y - v * h, back + u * d]),
    side((u, v) => [-x + u * w, y, back + v * d]),
  );
}
export function makeShape(kind, [w, h, d]) {
  if (kind === 'box') return block(w, h, d);
  if (kind === 'cylinder')
    return join(
      // u runs left to right seen from outside, starting at the back.
      lattice(48, 1, (u, v) => [(-Math.sin(u * 2 * Math.PI) * w) / 2, h - v * h, (-Math.cos(u * 2 * Math.PI) * d) / 2]),
      lattice(48, 1, (u, v) => [((-Math.sin(u * 2 * Math.PI) * w) / 2) * v, h, ((-Math.cos(u * 2 * Math.PI) * d) / 2) * v]),
    );
  if (kind === 'sphere')
    return lattice(48, 24, (u, v) => {
      const r = Math.sin(v * Math.PI);
      return [(-Math.sin(u * 2 * Math.PI) * r * w) / 2, h / 2 + (Math.cos(v * Math.PI) * h) / 2, (-Math.cos(u * 2 * Math.PI) * r * d) / 2];
    });
  if (kind === 'steps') return join(...[0, 1, 2, 3].map((i) => block(w, (h * (i + 1)) / 4, d / 4, 0, d / 2 - (d * (i + 0.5)) / 4)));
  // A dome is a half ball on its springline; h is its height.
  return lattice(96, 24, (u, v) => {
    const r = Math.sin((v * Math.PI) / 2);
    return [(Math.sin(u * 2 * Math.PI) * r * w) / 2, Math.cos((v * Math.PI) / 2) * h, (Math.cos(u * 2 * Math.PI) * r * d) / 2];
  });
}

// ---- Faces and edges ----

const EDGE_ANGLE = Math.cos((24 * Math.PI) / 180);
// Triangle normals, which sides are real edges, and which triangles together
// make one face (a wall, a tabletop, the round side of a column).
export function analyse({ points, faces }) {
  const normals = faces.map(([a, b, c]) => unit(cross(sub(points[b], points[a]), sub(points[c], points[a]))));
  const size = Math.max(1e-9, ...extent(points).size);
  const ids = new Map(),
    id = points.map((p) => {
      const key = p.map((v) => Math.round((v / size) * 50000)).join();
      if (!ids.has(key)) ids.set(key, ids.size);
      return ids.get(key);
    });
  const sides = new Map();
  faces.forEach((f, i) => {
    for (let k = 0; k < 3; k++) {
      const a = id[f[(k + 1) % 3]], b = id[f[(k + 2) % 3]];
      if (a === b) continue;
      const key = a < b ? a + '/' + b : b + '/' + a;
      sides.get(key)?.push([i, k]) ?? sides.set(key, [[i, k]]);
    }
  });
  const hard = faces.map(() => [false, false, false]),
    group = faces.map((_, i) => i),
    root = (i) => {
      while (group[i] !== i) i = group[i] = group[group[i]];
      return i;
    };
  for (const list of sides.values()) {
    // Files may wind neighbours differently, so only the angle between the planes counts.
    const smooth = list.length === 2 && Math.abs(dot(normals[list[0][0]], normals[list[1][0]])) > EDGE_ANGLE;
    if (smooth) group[root(list[0][0])] = root(list[1][0]);
    else for (const [i, k] of list) hard[i][k] = true;
  }
  const names = new Map(),
    of = faces.map((_, i) => {
      const r = root(i);
      if (!names.has(r)) names.set(r, names.size);
      return names.get(r);
    });
  return { normals, hard, group: of, groups: names.size };
}
// A picture position for every triangle corner so that each face shows one
// whole picture, upright as seen from outside.
export function faceLayout({ points, faces }, { normals, group, groups }) {
  const centre = extent(points),
    mid = centre.low.map((v, k) => v + centre.size[k] / 2);
  const sets = Array.from({ length: groups }, () => []);
  faces.forEach((_, i) => sets[group[i]].push(i));
  const out = faces.map(() => null);
  for (const set of sets) {
    const area = set.map((i) => {
      const [a, b, c] = faces[i].map((v) => points[v]);
      return Math.hypot(...cross(sub(b, a), sub(c, a)));
    });
    const outward = (i) => (dot(normals[i], sub(points[faces[i][0]], mid)) < 0 ? normals[i].map((v) => -v) : normals[i]);
    const total = area.reduce((a, b) => a + b, 0) || 1;
    const n = set.reduce((sum, i, k) => outward(i).map((v, a) => sum[a] + (v * area[k]) / total), [0, 0, 0]);
    let at;
    if (Math.hypot(...n) < 0.5) {
      // Bent right round, like a column: wrap the picture round it.
      const own = extent(set.flatMap((i) => faces[i].map((v) => points[v]))),
        c = own.low.map((v, k) => v + own.size[k] / 2);
      at = (p, near) => {
        let u = Math.atan2(c[0] - p[0], c[2] - p[2]) / (2 * Math.PI);
        u -= Math.floor(u);
        if (near !== undefined && u - near > 0.5) u -= 1;
        if (near !== undefined && near - u > 0.5) u += 1;
        return [u, 1 - (p[1] - own.low[1]) / (own.size[1] || 1)];
      };
    } else {
      const normal = unit(n),
        level = Math.abs(normal[1]) > 0.9,
        right = unit(cross(level ? [0, 0, normal[1] > 0 ? -1 : 1] : [0, 1, 0], normal)),
        up = cross(normal, right);
      const flat = set.flatMap((i) => faces[i].map((v) => [dot(points[v], right), dot(points[v], up), 0])),
        b = extent(flat);
      at = (p) => [(dot(p, right) - b.low[0]) / (b.size[0] || 1), 1 - (dot(p, up) - b.low[1]) / (b.size[1] || 1)];
    }
    for (const i of set) {
      const [a, b, c] = faces[i].map((v) => points[v]);
      // The triangle's middle decides which side of the seam it is on.
      const m = at([0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3))[0];
      out[i] = [at(a, m), at(b, m), at(c, m)];
    }
  }
  return out;
}

// ---- The projector as a camera ----
// { pos: [x,y,z], turn: [pan, tilt, roll] in degrees, zoom: throw ratio-like
//   focal length in picture heights, shift: [x, y] picture centre, 0.5 is the middle }

const RAD = Math.PI / 180;
// Rows: right, up, back. pan 0 looks along -z; positive pan turns right, positive tilt looks up.
export function axes([pan, tilt, roll]) {
  const [sp, cp, st, ct, sr, cr] = [Math.sin(pan * RAD), Math.cos(pan * RAD), Math.sin(tilt * RAD), Math.cos(tilt * RAD), Math.sin(roll * RAD), Math.cos(roll * RAD)];
  const right = [cp, 0, sp],
    back = [-sp * ct, -st, cp * ct],
    up = cross(back, right);
  return [right.map((v, k) => v * cr + up[k] * sr), up.map((v, k) => v * cr - right[k] * sr), back];
}
// Where a point of the room lands in the picture ([0..1, 0..1]), with its distance in front.
export function seePoint(camera, p, aspect) {
  const [r, u, b] = axes(camera.turn),
    d = sub(p, camera.pos),
    z = -dot(d, b);
  return [camera.shift[0] + (camera.zoom * dot(d, r)) / z / aspect, camera.shift[1] - (camera.zoom * dot(d, u)) / z, z];
}
// Column-major matrix to WebGL clip space.
export function cameraMatrix4(camera, aspect, near, far) {
  const [r, u, b] = axes(camera.turn),
    t = [r, u, b].map((a) => -dot(a, camera.pos));
  const fx = (2 * camera.zoom) / aspect,
    fy = 2 * camera.zoom,
    ox = 1 - 2 * camera.shift[0],
    oy = 2 * camera.shift[1] - 1,
    k = (far + near) / (near - far),
    m = (2 * far * near) / (near - far);
  const out = [];
  for (let c = 0; c < 4; c++) {
    const [x, y, z] = c < 3 ? [r[c], u[c], b[c]] : t,
      w = c < 3 ? 0 : 1;
    out.push(fx * x + ox * z, fy * y + oy * z, k * z + m * w, -z);
  }
  return out;
}
export function lookAt(pos, target, extra = {}) {
  const d = sub(target, pos);
  return { pos, turn: [Math.atan2(d[0], -d[2]) / RAD, Math.atan2(d[1], Math.hypot(d[0], d[2])) / RAD, 0], zoom: 1.5, shift: [0.5, 0.5], ...extra };
}
// Solves a small set of equations; returns null when they do not decide it.
function solve(a, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[best][i])) best = r;
    if (Math.abs(a[best][i]) < 1e-14) return null;
    [a[i], a[best]] = [a[best], a[i]];
    [b[i], b[best]] = [b[best], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = a[r][i] / a[i][i];
      for (let c = i; c < n; c++) a[r][c] -= f * a[i][c];
      b[r] -= f * b[i];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= a[i][c] * b[c];
    b[i] /= a[i][i];
  }
  return b;
}
// Finds the projector from points of the model ({ m: [x,y,z] }) and where they
// belong in its picture ({ o: [x,y] }). Four points give position, direction
// and zoom; from six on, lens shift too. Returns { camera, errors } with one
// error per pair in picture heights, or null.
// quick: only improve on `start`, for use while dragging.
export function solveCamera(pairs, aspect, start = null, quick = false) {
  const n = pairs.length;
  if (n < 4) return null;
  const spread = extent(pairs.map((p) => p.m)),
    size = Math.hypot(...spread.size) || 1,
    mid = spread.low.map((v, k) => v + spread.size[k] / 2);
  const shifts = n >= 6;
  // Angles in tens of degrees and lengths in model sizes, so steps are alike.
  const pack = (c) => [...c.pos.map((v) => v / size), ...c.turn.map((v) => v / 10), Math.log(c.zoom), ...(shifts ? c.shift.map((v) => v * 2) : [])];
  const open = (t) => ({ pos: [t[0] * size, t[1] * size, t[2] * size], turn: [t[3] * 10, t[4] * 10, t[5] * 10], zoom: Math.exp(t[6]), shift: shifts ? [t[7] / 2, t[8] / 2] : [0.5, 0.5] });
  const residuals = (t) => {
    const c = open(t), out = [];
    for (const { m, o } of pairs) {
      const [x, y, z] = seePoint(c, m, aspect);
      if (z < size * 0.02) out.push(4 + (size * 0.02 - z) / size, 4);
      else out.push((x - o[0]) * aspect, y - o[1]);
    }
    // Unusual lenses need a reason: a gentle pull towards ordinary ones.
    out.push((t[6] - Math.log(1.8)) * 0.0008);
    if (shifts) out.push((t[7] - 1) * 0.0008, (t[8] - 1) * 0.0008);
    return out;
  };
  const cost = (r) => r.reduce((s, v) => s + v * v, 0);
  const refine = (t, rounds) => {
    let r = residuals(t), e = cost(r), damp = 0.01;
    for (let k = 0; k < rounds; k++) {
      const J = t.map((v, i) => {
        const q = [...t];
        q[i] += 1e-5;
        return residuals(q).map((w, a) => (w - r[a]) / 1e-5);
      });
      const A = t.map((_, i) => t.map((_, j) => J[i].reduce((s, v, a) => s + v * J[j][a], 0))),
        g = t.map((_, i) => -J[i].reduce((s, v, a) => s + v * r[a], 0));
      let better = false;
      for (let tries = 0; tries < 6 && !better; tries++) {
        const step = solve(A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damp) + 1e-12 : v))), [...g]);
        const q = step && t.map((v, i) => v + step[i]),
          rq = q && residuals(q),
          eq = q ? cost(rq) : Infinity;
        if (eq < e) {
          better = true;
          if (e - eq < e * 1e-9) k = rounds;
          [t, r, e] = [q, rq, eq];
          damp = Math.max(1e-9, damp / 5);
        } else damp *= 6;
      }
      if (!better) break;
    }
    return { t, e };
  };
  const starts = start ? [start] : [];
  // Points of a flat wall look the same mirrored, so guesses come from all round.
  const wide = extent(pairs.map((p) => [p.o[0] * aspect, p.o[1], 0])).size,
    span = Math.max(0.1, Math.hypot(...wide));
  for (const zoom of quick && start ? [] : [1, 2.5])
    for (let pan = 0; pan < 360; pan += 45)
      for (const tilt of [-55, -15, 25]) {
        const [, , back] = axes([pan, tilt, 0]),
          far = (zoom * size) / span;
        starts.push({ pos: mid.map((v, k) => v + back[k] * far), turn: [pan, tilt, 0], zoom, shift: [0.5, 0.5] });
      }
  const best = starts
    .map((c) => refine(pack(c), 12))
    .sort((a, b) => a.e - b.e)
    .slice(0, 5)
    .map((v) => refine(v.t, 80))
    .sort((a, b) => a.e - b.e)[0];
  const camera = open(best.t);
  const errors = pairs.map(({ m, o }) => {
    const [x, y, z] = seePoint(camera, m, aspect);
    return z > 0 ? Math.hypot((x - o[0]) * aspect, y - o[1]) : 9;
  });
  if (!errors.every(Number.isFinite)) return null;
  camera.turn = camera.turn.map((v) => ((((v + 180) % 360) + 360) % 360) - 180);
  return { camera, errors };
}

// ---- Domes ----

// Where a direction lands on a domemaster: the zenith in the middle and the
// front (towards +z) at the bottom, as in the program's fulldome output.
export function domeUv([x, y, z], cover = 180) {
  const flat = Math.hypot(x, z),
    r = Math.atan2(flat, y) / RAD / cover;
  return flat < 1e-9 ? [0.5, 0.5] : [0.5 - (x / flat) * r, 0.5 + (z / flat) * r];
}
// A ring of projectors, each lighting its own slice of the dome and blending
// into its neighbours. throwRatio is distance / picture width, as in projector
// data sheets.
export function domeRing({ count, diameter, height, ring, low = 0, tilt = null, throwRatio = 0.8, aspect = 1.6, overlap = 20, across = true, turn = 0 }) {
  return Array.from({ length: count }, (_, i) => {
    const at = (turn + (i * 360) / count) % 360,
      s = Math.sin(at * RAD),
      c = Math.cos(at * RAD),
      from = across ? -1 : 1; // on the far side, or below its own slice
    const pos = [(from * s * ring) / 2, low, (from * c * ring) / 2];
    const up = 40 * RAD,
      target = [(s * Math.cos(up) * diameter) / 2, Math.sin(up) * height, (c * Math.cos(up) * diameter) / 2];
    const camera = lookAt(pos, target, { zoom: throwRatio * aspect });
    if (tilt !== null) camera.turn[1] = tilt;
    return { camera, ...(count > 1 ? { slice: { at, half: 180 / count, overlap: Math.min(overlap, 360 / count) } } : {}) };
  });
}
// How much of a projector's slice gets no light, and of the whole dome.
export function domeCoverage(units, { diameter, height, aspect = 1.6 }) {
  let dark = 0, all = 0;
  for (let v = 1; v < 18; v++)
    for (let u = 0; u < 72; u++) {
      const e = v * 5 * RAD, a = u * 5 * RAD,
        p = [(Math.sin(a) * Math.cos(e) * diameter) / 2, Math.sin(e) * height, (Math.cos(a) * Math.cos(e) * diameter) / 2],
        share = Math.cos(e);
      all += share;
      const lit = units.some(({ camera, slice }) => {
        const [x, y, z] = seePoint(camera, p, aspect);
        const away = slice ? Math.abs(((u * 5 - slice.at + 540) % 360) - 180) : 0;
        return z > 0 && x >= 0 && x <= 1 && y >= 0 && y <= 1 && (!slice || away <= slice.half + 1e-6);
      });
      if (!lit) dark += share;
    }
  return 1 - dark / all;
}

// ---- A viewer who moves ----

// The camera stands where the projection is and faces the viewer. `head` is the
// width, in metres, that the camera sees at the viewer's distance.
export function followHead(model, seen, aspect = 16 / 9) {
  if (!model.eye || !model.head || !seen) return model.eye || null;
  // Facing the viewer, the camera sees their left (our +x) on its right.
  return [model.eye[0] + (seen[0] - 0.5) * model.head, model.eye[1] + ((0.5 - seen[1]) * model.head) / aspect, model.eye[2]];
}

// ---- Saved settings ----

const has = (list, v) => list.some(([k]) => k === v);
const three = (v, limit) => Array.isArray(v) && v.length === 3 && v.every((n) => num(n, -limit, limit));
export function newModel(kind = 'box') {
  return { kind, size: kind === 'dome' ? [10, 5, 10] : [1, 1, 1], map: kind === 'dome' ? 'dome' : 'front', look: 'none', colour: '#78dcff', width: 0.03, beats: 4, shade: 0, pairs: [], camera: null };
}
export function cleanModel(m) {
  const bad = (what) => fail('Invalid 3D model ' + what + '.');
  if (!m || typeof m !== 'object') bad('settings');
  if (!has(KINDS, m.kind)) bad('kind');
  if (!has(MAPS, m.map)) bad('mapping');
  if (!has(LOOKS, m.look)) bad('look');
  if (!three(m.size, 5000) || m.size.some((v) => v < 0.001)) bad('size');
  if (typeof m.colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(m.colour)) bad('colour');
  if (!num(m.width, 0.0001, 100) || !num(m.beats, 0.25, 64) || !num(m.shade, 0, 1)) bad('look');
  const out = { kind: m.kind, size: [...m.size], map: m.map, look: m.look, colour: m.colour, width: m.width, beats: m.beats, shade: m.shade };
  if (m.kind === 'file') {
    const f = m.file,
      text = (t) => typeof t === 'string' && t.length <= MAX_MODEL_TEXT && /^[A-Za-z0-9+/]*={0,2}$/.test(t) && t.length % 4 === 0;
    if (!f || typeof f.name !== 'string' || f.name.length > 80 || !three(f.low, 5000) || !three(f.size, 5000) || f.size.some((v) => v <= 0) || !text(f.points) || !f.points) bad('file');
    if ((f.faces !== undefined && !text(f.faces)) || (f.uvs !== undefined && !text(f.uvs))) bad('file');
    if ((f.points + (f.faces || '') + (f.uvs || '')).length > MAX_MODEL_TEXT) bad('file');
    out.file = { name: f.name, low: [...f.low], size: [...f.size], points: f.points, ...(f.faces ? { faces: f.faces } : {}), ...(f.uvs ? { uvs: f.uvs } : {}) };
  }
  if (!Array.isArray(m.pairs) || m.pairs.length > MAX_PAIRS) bad('points');
  out.pairs = m.pairs.map((p) => {
    if (!three(p?.m, 20000) || !Array.isArray(p.o) || p.o.length !== 2 || !p.o.every((v) => num(v, -2, 3))) bad('points');
    return { m: [...p.m], o: [...p.o] };
  });
  out.camera = null;
  if (m.camera) {
    const c = m.camera;
    if (!three(c.pos, 50000) || !three(c.turn, 360) || !num(c.zoom, 0.01, 1000) || !Array.isArray(c.shift) || c.shift.length !== 2 || !c.shift.every((v) => num(v, -20, 20))) bad('projector');
    out.camera = { pos: [...c.pos], turn: [...c.turn], zoom: c.zoom, shift: [...c.shift] };
  }
  if (m.slice) {
    const s = m.slice;
    if (!num(s.at, 0, 360) || !num(s.half, 1, 180) || !num(s.overlap, 0, 180)) bad('dome slice');
    out.slice = { at: s.at, half: s.half, overlap: s.overlap };
  }
  if (m.cover !== undefined) {
    if (!num(m.cover, 90, 270)) bad('dome coverage');
    out.cover = m.cover;
  }
  if (m.eye !== undefined) {
    if (!three(m.eye, 5000)) bad('viewer');
    out.eye = [...m.eye];
  }
  if (m.head !== undefined) {
    if (!num(m.head, 0, 100)) bad('viewer');
    if (m.head) out.head = m.head;
  }
  return out;
}
const geometries = new WeakMap(); // stored file -> geometry
const shapes = new Map();
export function geometryOf(model) {
  if (model.kind === 'file') {
    if (!geometries.has(model.file)) geometries.set(model.file, unpackModel(model.file));
    return geometries.get(model.file);
  }
  const key = model.kind + model.size.join('/');
  if (!shapes.has(key)) {
    if (shapes.size > 24) shapes.clear();
    shapes.set(key, makeShape(model.kind, model.size));
  }
  return shapes.get(key);
}
// Corners worth clicking: where real edges meet, or every point of a scan.
export function pickPoints(geometry) {
  if (!geometry.faces.length) return geometry.points;
  const { hard } = analyse(geometry),
    seen = new Map();
  geometry.faces.forEach((f, i) => {
    for (let k = 0; k < 3; k++) if (hard[i][(k + 1) % 3] || hard[i][(k + 2) % 3]) seen.set(geometry.points[f[k]].map((v) => v.toFixed(4)).join(), geometry.points[f[k]]);
  });
  return seen.size >= 4 ? [...seen.values()] : [...new Map(geometry.points.map((p) => [p.map((v) => v.toFixed(4)).join(), p])).values()];
}
