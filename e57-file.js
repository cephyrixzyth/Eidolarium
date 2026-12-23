// Reads E57 laser scans (ASTM E2807): the points and colours of every scan in the
// file, each put in its place. Pictures inside the file are left out. Used for
// splat layers (splat-file.js) and for mapping onto a scan (point-scan.js).
const damaged = () => new Error('That E57 file is damaged.');

/** Bytes from a place in the file, without the checksum that ends every page. */
function reader(bytes, page) {
  const body = page - 4;
  return {
    logical: (at) => Math.floor(at / page) * body + Math.min(at % page, body),
    get(from, length) {
      if (!(length <= bytes.length)) throw new Error('That E57 file is cut off.');
      const out = new Uint8Array(length);
      for (let done = 0; done < length; ) {
        const inPage = (from + done) % body,
          at = Math.floor((from + done) / body) * page + inPage,
          n = Math.min(body - inPage, length - done);
        if (at + n > bytes.length) throw new Error('That E57 file is cut off.');
        out.set(bytes.subarray(at, at + n), done);
        done += n;
      }
      return out;
    },
  };
}

// ---- The description, a small XML text ----

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
/** Enough XML for E57: { name, attributes, children, text }. */
export function parseXml(source) {
  const root = { name: '', attributes: {}, children: [], text: '' },
    open = [root];
  const plain = (t) => t.replace(/&(lt|gt|amp|quot|apos);/g, (_, n) => ENTITIES[n]);
  const parts = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/[^>]*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const [all, raw, name, inside, closed, text] of source.matchAll(parts)) {
    const top = open[open.length - 1];
    if (raw !== undefined) top.text += raw;
    else if (text !== undefined) top.text += plain(text);
    else if (name) {
      const attributes = {};
      for (const [, k, a, b] of inside.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes[k] = plain(a ?? b);
      const node = { name, attributes, children: [], text: '' };
      top.children.push(node);
      if (!closed) open.push(node);
      if (open.length > 64) throw damaged();
    } else if (all.startsWith('</') && open.length > 1) open.pop();
  }
  return root;
}
const child = (node, ...path) => path.reduce((n, name) => n?.children.find((c) => c.name === name), node);
const number = (node, otherwise = 0) => (node && node.text.trim() ? Number(node.text) : otherwise);

// ---- The points ----

const whole = (text) => {
  try {
    return BigInt(text);
  } catch {
    return BigInt(Math.trunc(Number(text)) || 0);
  }
};
// How one field of a point is stored, as a function from its bytes to its values.
function fieldOf({ attributes: a }) {
  if (a.type === 'Float') {
    const size = a.precision === 'single' ? 4 : 8;
    return { low: Number(a.minimum ?? 0), high: Number(a.maximum ?? 0), read: (view) => (i) => (size === 4 ? view.getFloat32(i * 4, true) : view.getFloat64(i * 8, true)) };
  }
  const first = whole(a.minimum ?? '-9223372036854775808'),
    last = whole(a.maximum ?? '9223372036854775807'),
    low = Number(first),
    high = Number(last);
  const scale = a.type === 'ScaledInteger' ? Number(a.scale ?? 1) : 1,
    shift = a.type === 'ScaledInteger' ? Number(a.offset ?? 0) : 0,
    bits = last > first ? (last - first).toString(2).length : 0;
  return {
    low: low * scale + shift,
    high: high * scale + shift,
    read(view) {
      if (!bits) return () => low * scale + shift;
      const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      return (i) => {
        // Numbers lie bit after bit, the lowest bit first. Up to 53 bits stay exact.
        const from = i * bits;
        let value = 0;
        for (let got = 0; got < bits; ) {
          const at = from + got,
            in8 = at & 7,
            n = Math.min(8 - in8, bits - got);
          value += ((bytes[Math.floor(at / 8)] >> in8) & ((1 << n) - 1)) * 2 ** got;
          got += n;
        }
        return (value + low) * scale + shift;
      };
    },
  };
}
// The bytes of the fields that `wanted` picks, gathered from all packets of a scan.
function streams({ logical, get }, offset, count, wanted) {
  const start = logical(offset),
    head = new DataView(get(start, 32).buffer);
  if (head.getUint8(0) !== 1) throw damaged();
  const end = start + Number(head.getBigUint64(8, true)),
    parts = Array.from({ length: count }, () => []);
  for (let at = logical(Number(head.getBigUint64(16, true))); at < end; ) {
    const top = new DataView(get(at, 4).buffer),
      kind = top.getUint8(0),
      length = top.getUint16(2, true) + 1;
    if (kind > 2 || length < 4) throw damaged();
    if (kind === 1) {
      const packet = get(at, length),
        sizes = new DataView(packet.buffer);
      let from = 6 + count * 2;
      if (length < from || sizes.getUint16(4, true) !== count) throw damaged();
      for (let k = 0; k < count; k++) {
        const n = sizes.getUint16(6 + k * 2, true);
        if (wanted(k)) parts[k].push(packet.subarray(from, from + n));
        from += n;
      }
    }
    at += length;
  }
  return parts.map((list) => {
    const out = new Uint8Array(list.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of list) {
      out.set(p, at);
      at += p.length;
    }
    return new DataView(out.buffer);
  });
}
// Where a scan stands: a turn (w, x, y, z) and a step.
function placing(scan) {
  const turn = child(scan, 'pose', 'rotation'),
    step = child(scan, 'pose', 'translation');
  const [w, x, y, z] = ['w', 'x', 'y', 'z'].map((k) => number(child(turn, k), k === 'w' ? 1 : 0)),
    [tx, ty, tz] = ['x', 'y', 'z'].map((k) => number(child(step, k)));
  return (a, b, c) => [
    (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - w * z) * b + 2 * (x * z + w * y) * c + tx,
    2 * (x * y + w * z) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - w * x) * c + ty,
    2 * (x * z - w * y) * a + 2 * (y * z + w * x) * b + (1 - 2 * (x * x + y * y)) * c + tz,
  ];
}

const INK = ['colorRed', 'colorGreen', 'colorBlue'];
const PLACES = [['cartesianX', 'cartesianY', 'cartesianZ', 'cartesianInvalidState'], ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation', 'sphericalInvalidState']];

/**
 * { position: Float64Array (metres as in the file, z upwards), color: Uint8Array
 * (RGBA) or null }, thinned evenly to about `most` points.
 */
export function e57Points(bytes, most, { colors = true } = {}) {
  if (bytes.length < 48 || String.fromCharCode(...bytes.subarray(0, 8)) !== 'ASTM-E57') throw new Error('That is not an E57 file.');
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    place = (at) => Number(head.getBigUint64(at, true)),
    page = place(40);
  if (!(page >= 64 && page <= 1 << 24)) throw damaged();
  const file = reader(bytes, page);
  const xml = parseXml(new TextDecoder().decode(file.get(file.logical(place(24)), place(32))));
  const scans = (child(xml, 'e57Root', 'data3D')?.children || []).filter((s) => Number(child(s, 'points')?.attributes.recordCount) > 0);
  const total = scans.reduce((n, s) => n + Number(child(s, 'points').attributes.recordCount), 0);
  if (!total) throw new Error('There are no points in that E57 file.');
  const step = Math.max(1, Math.ceil(total / most));
  // A damaged count must not ask for more memory than the file can stand for.
  if (total > bytes.length * 8) throw damaged();
  const position = new Float64Array(Math.ceil(total / step + scans.length) * 3),
    color = colors ? new Uint8Array((position.length / 3) * 4) : null;
  let n = 0,
    placed = false;
  for (const scan of scans) {
    const points = child(scan, 'points'),
      // Extra fields carry the prefix of their maker.
      fields = (child(points, 'prototype')?.children || []).map((f) => ({ ...f, name: f.name.split(':').pop() })),
      names = fields.map((f) => f.name);
    const where = PLACES.find((list) => list.slice(0, 3).every((name) => names.includes(name)));
    if (!where) continue;
    placed = true;
    const used = [...where, ...(colors ? [...INK, 'intensity'] : [])],
      data = streams(file, Number(points.attributes.fileOffset), fields.length, (k) => used.includes(names[k])),
      put = placing(scan);
    const field = (name) => {
      const k = names.indexOf(name);
      if (k < 0) return null;
      const f = fieldOf(fields[k]);
      return { ...f, at: f.read(data[k]) };
    };
    const [x, y, z, bad] = where.map(field),
      ink = colors ? INK.map(field) : [],
      grey = colors ? field('intensity') : null;
    // The colour range is that of the scan; without one, of the numbers' type.
    const limits = ink.map((f, k) => {
      const l = child(scan, 'colorLimits');
      return f && [number(child(l, INK[k] + 'Minimum'), f.low), number(child(l, INK[k] + 'Maximum'), f.high) || 255];
    });
    const light = grey && [number(child(scan, 'intensityLimits', 'intensityMinimum'), grey.low), number(child(scan, 'intensityLimits', 'intensityMaximum'), grey.high) || 1];
    const byte = (v, [a, b]) => Math.max(0, Math.min(255, Math.round(((v - a) / (b - a || 1)) * 255)));
    const count = Number(points.attributes.recordCount);
    try {
      for (let i = 0; i < count; i += step) {
        if (bad?.at(i)) continue;
        let p = [x.at(i), y.at(i), z.at(i)];
        if (where === PLACES[1]) {
          const [r, a, e] = p;
          p = [r * Math.cos(e) * Math.cos(a), r * Math.cos(e) * Math.sin(a), r * Math.sin(e)];
        }
        p = put(...p);
        if (!Number.isFinite(p[0] + p[1] + p[2])) continue;
        position.set(p, n * 3);
        if (color) {
          for (let k = 0; k < 3; k++) color[n * 4 + k] = ink[k] ? byte(ink[k].at(i), limits[k]) : grey ? byte(grey.at(i), light) : 255;
          color[n * 4 + 3] = 255;
        }
        n++;
      }
    } catch (e) {
      throw e instanceof RangeError ? damaged() : e; // fewer bytes than points
    }
  }
  if (!placed) throw new Error('The points of that E57 file have no places.');
  if (!n) throw new Error('There are no points in that E57 file.');
  return { position: position.subarray(0, n * 3), color: color && color.subarray(0, n * 4) };
}
/** For drawing: { position: Float32Array (y upwards, counted from the first point), color }. */
export function readE57(buffer, most = 2_000_000) {
  const { position: at, color } = e57Points(new Uint8Array(buffer), most),
    position = new Float32Array(at.length);
  // Surveyed places are far from zero: counted from the first point, half the digits are enough.
  for (let i = 0; i < at.length; i += 3) {
    position[i] = at[i] - at[0];
    position[i + 1] = at[i + 2] - at[2];
    position[i + 2] = at[1] - at[i + 1];
  }
  return { position, color };
}
