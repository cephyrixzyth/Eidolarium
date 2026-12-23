// Laser scans of a room or a building: reads E57, LAS and text point clouds,
// and shrink-wraps a sheet onto a scan so that a picture can lie on it. Pure
// functions; model-ui.js offers them. Large scans are thinned while reading.
import { extent } from './model3d.js';

export const SCAN_FILES = ['e57', 'las', 'pts', 'xyz', 'asc', 'txt'];
export const MAX_SCAN_POINTS = 400000;
const fail = (text) => {
  throw new Error(text);
};

// ---- E57 (ASTM E2807) ----

/** The XML of an E57 file as { name, at: attributes, kids, text }. */
export function readXml(text) {
  const root = { name: '', at: {}, kids: [], text: '' },
    stack = [root];
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of text.matchAll(token)) {
    const top = stack.at(-1);
    if (m[1] !== undefined || m[6] !== undefined) top.text += m[1] ?? m[6];
    else if (m[2]) {
      if (stack.length > 1) stack.pop();
    } else if (m[3]) {
      const node = { name: m[3], at: {}, kids: [], text: '' };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.at[a[1]] = a[2] ?? a[3];
      top.kids.push(node);
      if (!m[5]) stack.push(node);
      if (stack.length > 64) fail('That E57 file is not readable.');
    }
  }
  return root;
}
const kid = (node, ...path) => path.reduce((n, name) => n?.kids.find((k) => k.name === name), node);
const value = (node, missing = 0) => (node ? Number(node.text.trim() || 0) : missing);

/** How a value of the prototype is stored: { bits, read(buffer, bit) }. */
function codec(node) {
  const { type } = node.at;
  if (type === 'Float') {
    const single = node.at.precision === 'single',
      bits = single ? 32 : 64;
    return { bits, read: (view, bit) => (single ? view.getFloat32(bit / 8, true) : view.getFloat64(bit / 8, true)) };
  }
  const min = Number(node.at.minimum ?? -(2 ** 63)),
    max = Number(node.at.maximum ?? 2 ** 63),
    scale = type === 'ScaledInteger' ? Number(node.at.scale ?? 1) : 1,
    offset = type === 'ScaledInteger' ? Number(node.at.offset ?? 0) : 0;
  const bits = max > min ? Math.min(64, Math.floor(Math.log2(max - min)) + 1) : 0;
  return {
    bits,
    read(view, bit) {
      let raw = 0,
        got = 0;
      while (got < bits) {
        const at = bit + got,
          low = at & 7,
          take = Math.min(8 - low, bits - got);
        raw += ((view.getUint8(at >> 3) >> low) & ((1 << take) - 1)) * 2 ** got;
        got += take;
      }
      return (raw + min) * scale + offset;
    },
  };
}

export function parseE57(bytes, limit = MAX_SCAN_POINTS) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 48 || new TextDecoder('latin1').decode(bytes.subarray(0, 8)) !== 'ASTM-E57') fail('That is not an E57 file.');
  const big = (at) => Number(view.getBigUint64(at, true));
  const page = big(40);
  if (!(page >= 64 && page <= 1 << 24)) fail('That E57 file is not readable.');
  const body = page - 4; // each page ends with a checksum
  const logical = (physical) => Math.floor(physical / page) * body + (physical % page);
  function copy(from, length) {
    if (length < 0 || length > bytes.length) fail('That E57 file is damaged.');
    const out = new Uint8Array(length);
    for (let done = 0; done < length; ) {
      const at = from + done,
        inside = at % body,
        start = Math.floor(at / body) * page + inside,
        part = bytes.subarray(start, start + Math.min(body - inside, length - done));
      if (!part.length) fail('That E57 file ends too early.');
      out.set(part, done);
      done += part.length;
    }
    return out;
  }
  const xml = readXml(new TextDecoder().decode(copy(logical(big(24)), big(32))));
  const scans = (kid(xml, 'e57Root', 'data3D')?.kids || []).filter((s) => kid(s, 'points')?.at.fileOffset);
  const total = scans.reduce((n, s) => n + Number(kid(s, 'points').at.recordCount || 0), 0);
  if (!total) fail('That E57 file holds no scanned points.');
  const step = Math.max(1, Math.ceil(total / limit)),
    points = [];
  for (const scan of scans) {
    const source = kid(scan, 'points'),
      count = Number(source.at.recordCount) || 0,
      fields = (kid(source, 'prototype')?.kids || []).map((f) => ({ name: f.name.split(':').pop(), ...codec(f), carry: new Uint8Array(0), skip: 0, base: 0 }));
    const find = (name) => fields.find((f) => f.name === name);
    const flat = ['cartesianX', 'cartesianY', 'cartesianZ'].map(find),
      round = ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].map(find);
    const three = flat.every(Boolean) ? flat : round.every(Boolean) ? round : null;
    if (!count || !three) continue;
    const bad = find(three === flat ? 'cartesianInvalidState' : 'sphericalInvalidState'),
      wanted = Math.ceil(count / step);
    for (const f of fields) if (three.includes(f) || f === bad) f.out = new Float64Array(wanted).fill(f.bits ? NaN : f.read(null, 0));
    const section = logical(Number(source.at.fileOffset)),
      head = new DataView(copy(section, 32).buffer);
    let at = logical(Number(head.getBigUint64(16, true)));
    const end = section + Number(head.getBigUint64(8, true));
    while (at < end && three.concat(bad || []).some((f) => f.bits && f.base < count)) {
      const top = copy(at, 4),
        length = (top[2] | (top[3] << 8)) + 1;
      if (top[0] > 2 || length < 4) fail('That E57 file is damaged.');
      if (top[0] === 1) {
        const packet = copy(at, length),
          sizes = new DataView(packet.buffer);
        if (sizes.getUint16(4, true) !== fields.length) fail('That E57 file is damaged.');
        let from = 6 + fields.length * 2;
        fields.forEach((f, i) => {
          const size = sizes.getUint16(6 + i * 2, true),
            part = packet.subarray(from, from + size);
          from += size;
          if (!f.out || !f.bits) return;
          // A value can start in one packet and end in the next.
          const all = new Uint8Array(f.carry.length + part.length);
          all.set(f.carry);
          all.set(part, f.carry.length);
          const data = new DataView(all.buffer),
            items = Math.floor((all.length * 8 - f.skip) / f.bits);
          for (let k = Math.ceil(f.base / step) * step; k < Math.min(count, f.base + items); k += step) f.out[k / step] = f.read(data, f.skip + (k - f.base) * f.bits);
          const used = f.skip + items * f.bits;
          f.base += items;
          f.carry = all.slice(used >> 3);
          f.skip = used & 7;
        });
      }
      at += length;
    }
    const turn = kid(scan, 'pose', 'rotation'),
      move = kid(scan, 'pose', 'translation');
    const [w, x, y, z] = ['w', 'x', 'y', 'z'].map((n, i) => value(kid(turn, n), i ? 0 : 1)),
      shift = ['x', 'y', 'z'].map((n) => value(kid(move, n)));
    for (let i = 0; i < wanted; i++) {
      if (bad && bad.out[i]) continue;
      let p = three.map((f) => f.out[i]);
      if (three === round) p = [p[0] * Math.cos(p[2]) * Math.cos(p[1]), p[0] * Math.cos(p[2]) * Math.sin(p[1]), p[0] * Math.sin(p[2])];
      if (!p.every(Number.isFinite)) continue;
      const t = [2 * (y * p[2] - z * p[1]), 2 * (z * p[0] - x * p[2]), 2 * (x * p[1] - y * p[0])];
      points.push([p[0] + w * t[0] + y * t[2] - z * t[1] + shift[0], p[1] + w * t[1] + z * t[0] - x * t[2] + shift[1], p[2] + w * t[2] + x * t[1] - y * t[0] + shift[2]]);
    }
  }
  if (!points.length) fail('That E57 file holds no scanned points.');
  return { points, faces: [] };
}

// ---- LAS and text ----

export function parseLas(bytes, limit = MAX_SCAN_POINTS) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 227 || new TextDecoder('latin1').decode(bytes.subarray(0, 4)) !== 'LASF') fail('That is not a LAS file.');
  if (view.getUint8(104) & 0x80) fail('That is a compressed LAZ file. Save it as LAS or E57 first.');
  const start = view.getUint32(96, true),
    size = view.getUint16(105, true),
    modern = view.getUint8(25) >= 4 && bytes.length >= 255,
    count = Math.min((modern && Number(view.getBigUint64(247, true))) || view.getUint32(107, true), Math.floor((bytes.length - start) / Math.max(size, 12))),
    step = Math.max(1, Math.ceil(count / limit)),
    points = [];
  if (!(size >= 12)) fail('That LAS file is not readable.');
  for (let i = 0; i < count; i += step) points.push([0, 1, 2].map((k) => view.getInt32(start + i * size + k * 4, true) * view.getFloat64(131 + k * 8, true) + view.getFloat64(155 + k * 8, true)));
  return { points, faces: [] };
}
/** Lines that start with x, y and z; other lines (headings, counts) are left out. */
export function parsePointText(bytes, limit = MAX_SCAN_POINTS) {
  const decoder = new TextDecoder(),
    chunk = 1 << 22;
  let points = [],
    rest = '',
    step = 1,
    seen = 0;
  for (let from = 0; from < bytes.length; from += chunk) {
    const lines = (rest + decoder.decode(bytes.subarray(from, from + chunk), { stream: from + chunk < bytes.length })).split(/\r?\n/);
    rest = from + chunk < bytes.length ? lines.pop() : '';
    for (const line of lines) {
      const p = line.trim().split(/[\s,;]+/, 3).map(Number);
      if (p.length < 3 || line.trim() === '' || !p.every(Number.isFinite)) continue;
      if (seen++ % step === 0) points.push(p);
      if (points.length > limit) {
        points = points.filter((_, i) => i % 2 === 0);
        step *= 2;
      }
    }
  }
  return { points, faces: [] };
}
export function parseScan(name, bytes) {
  const kind = name.toLowerCase().split('.').pop();
  const raw = kind === 'e57' ? parseE57(bytes) : kind === 'las' ? parseLas(bytes) : parsePointText(bytes);
  if (raw.points.length < 3) fail('No usable points were found in that file.');
  return raw;
}

// ---- Shrink wrap ----

/** Points spread evenly over the triangles of a mesh. */
export function scatter({ points, faces }, count = 60000) {
  const area = faces.map(([a, b, c]) => {
    const [p, q, r] = [points[a], points[b], points[c]],
      u = q.map((v, k) => v - p[k]),
      w = r.map((v, k) => v - p[k]);
    return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
  });
  const total = area.reduce((n, a) => n + a, 0) || 1,
    out = [];
  let owed = 0;
  faces.forEach(([a, b, c], i) => {
    owed += (area[i] / total) * count;
    for (; owed >= 1; owed--) {
      // A fixed sequence, so the same model always gives the same sheet.
      const n = out.length;
      let u = (n * 0.7548776662466927) % 1,
        v = (n * 0.5698402909980532) % 1;
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      out.push([0, 1, 2].map((k) => points[a][k] * (1 - u - v) + points[b][k] * u + points[c][k] * v));
    }
  });
  return out;
}

/**
 * Pushes a sheet onto the points and returns it as a mesh whose own texture
 * layout is the sheet. way: 'front' (from the audience, straight on) or
 * 'around' (a sleeve that shrinks inwards). detail: cells along the longer
 * side. holes: gaps up to this many cells are closed. y is up.
 */
export function shrinkWrap(points, { way = 'front', detail = 80, holes = 4, smooth = 1 } = {}) {
  const { low, size } = extent(points),
    around = way === 'around';
  const mid = [low[0] + size[0] / 2, low[2] + size[2] / 2],
    width = around ? (size[0] + size[2]) * (Math.PI / 2) : size[0],
    height = size[1];
  if (!(width > 0 && height > 0)) fail('That scan is flat seen from this side, so a sheet cannot lie on it.');
  const cell = Math.max(width, height) / detail,
    columns = Math.max(around ? 8 : 2, Math.min(200, Math.round(width / cell))),
    rows = Math.max(2, Math.min(200, Math.round(height / cell)));
  const buckets = Array.from({ length: columns * rows }, () => []);
  for (const [x, y, z] of points) {
    const u = around ? (Math.atan2(-(x - mid[0]), -(z - mid[1])) / (2 * Math.PI) + 1) % 1 : (x - low[0]) / width,
      c = Math.min(columns - 1, Math.floor(u * columns)),
      r = Math.min(rows - 1, Math.floor((1 - (y - low[1]) / height) * rows));
    buckets[r * columns + c].push(around ? Math.hypot(x - mid[0], z - mid[1]) : z);
  }
  // A little behind the outermost point, so that single stray points do not lift the sheet.
  let depth = buckets.map((b) => (b.length ? b.sort((p, q) => q - p)[Math.floor(b.length * 0.15)] : NaN));
  const near = (list, i) => {
    const c = i % columns,
      r = (i - c) / columns,
      out = [];
    for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
      const cc = around ? (c + dc + columns) % columns : c + dc,
        v = cc < 0 || cc >= columns || r + dr < 0 || r + dr >= rows ? NaN : list[(r + dr) * columns + cc];
      if (!Number.isNaN(v)) out.push(v);
    }
    return out;
  };
  const mean = (list) => list.reduce((n, v) => n + v, 0) / list.length;
  // Gaps close from their edges; the outside of the object stays open.
  const known = depth.map((v) => !Number.isNaN(v));
  for (let n = 0; n < holes; n++) {
    const before = depth;
    depth = before.map((v, i) => (Number.isNaN(v) && near(before, i).length >= 3 ? mean(near(before, i)) : v));
  }
  if (holes) {
    // What grew past the outline is taken away again.
    const outside = new Uint8Array(depth.length),
      queue = [];
    known.forEach((k, i) => {
      const c = i % columns,
        r = (i - c) / columns;
      if (!k && ((!around && (c === 0 || c === columns - 1)) || r === 0 || r === rows - 1)) queue.push(i), (outside[i] = 1);
    });
    while (queue.length) {
      const i = queue.pop(),
        c = i % columns,
        r = (i - c) / columns;
      for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const cc = around ? (c + dc + columns) % columns : c + dc,
          k = (r + dr) * columns + cc;
        if (cc < 0 || cc >= columns || r + dr < 0 || r + dr >= rows || known[k] || outside[k]) continue;
        outside[k] = 1;
        queue.push(k);
      }
    }
    depth = depth.map((v, i) => (outside[i] ? NaN : v));
  }
  for (let n = 0; n < smooth; n++) {
    const before = depth;
    depth = before.map((v, i) => {
      if (Number.isNaN(v)) return v;
      // The middle value keeps edges sharp and drops spikes.
      const list = [v, ...near(before, i)].sort((p, q) => p - q);
      return list[list.length >> 1];
    });
  }
  const mesh = { points: [], faces: [], uvs: [] },
    wide = around ? columns + 1 : columns;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < wide; c++) {
      const d = depth[r * columns + (c % columns)],
        u = around ? c / columns : (c + 0.5) / columns,
        y = low[1] + (1 - (r + 0.5) / rows) * height,
        a = (u + 0.5 / columns) * 2 * Math.PI;
      mesh.points.push(Number.isNaN(d) ? null : around ? [mid[0] - Math.sin(a) * d, y, mid[1] - Math.cos(a) * d] : [low[0] + u * width, y, d]);
    }
  const uv = (c, r) => [c / (wide - 1), r / (rows - 1)];
  for (let r = 0; r + 1 < rows; r++)
    for (let c = 0; c + 1 < wide; c++) {
      const i = r * wide + c;
      for (const [f, t] of [
        [[i, i + wide, i + 1], [uv(c, r), uv(c, r + 1), uv(c + 1, r)]],
        [[i + 1, i + wide, i + wide + 1], [uv(c + 1, r), uv(c, r + 1), uv(c + 1, r + 1)]],
      ])
        if (f.every((v) => mesh.points[v])) {
          mesh.faces.push(f);
          mesh.uvs.push(t);
        }
    }
  if (!mesh.faces.length) fail('The points are too far apart for this detail. Choose a lower one.');
  // Corners that no triangle uses have no place in the file.
  const place = new Map();
  for (const f of mesh.faces) for (const v of f) if (!place.has(v)) place.set(v, place.size);
  return { points: [...place.keys()].map((v) => mesh.points[v]), faces: mesh.faces.map((f) => f.map((v) => place.get(v))), uvs: mesh.uvs };
}
