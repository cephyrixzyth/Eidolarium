// Reads E57 laser scans (ASTM E2807): the points and colours of every scan in the
// file, each put in its place. Pictures inside the file are left out.
const PAGE = 1024,
  DATA = 1020; // every page ends with four bytes of checksum
const toLogical = (at) => Math.floor(at / PAGE) * DATA + Math.min(at % PAGE, DATA);

function reader(buffer) {
  const bytes = new Uint8Array(buffer);
  // Bytes from a logical place, without the checksums between them.
  return (from, length) => {
    const out = new Uint8Array(length);
    for (let done = 0; done < length; ) {
      const inPage = (from + done) % DATA,
        at = Math.floor((from + done) / DATA) * PAGE + inPage,
        n = Math.min(DATA - inPage, length - done);
      if (at + n > bytes.length) throw new Error('That E57 file is cut off.');
      out.set(bytes.subarray(at, at + n), done);
      done += n;
    }
    return out;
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
    } else if (all.startsWith('</') && open.length > 1) open.pop();
  }
  return root;
}
const child = (node, ...path) => path.reduce((n, name) => n?.children.find((c) => c.name === name), node);
const number = (node, otherwise = 0) => (node && node.text.trim() ? Number(node.text) : otherwise);

// ---- The points ----

// How one field of a point is stored, as a function from its bytes to its values.
function fieldOf({ attributes: a }) {
  const low = Number(a.minimum ?? 0),
    high = Number(a.maximum ?? 0);
  if (a.type === 'Float') {
    const size = a.precision === 'single' ? 4 : 8;
    return { low, high, read: (view) => (i) => (size === 4 ? view.getFloat32(i * 4, true) : view.getFloat64(i * 8, true)) };
  }
  const scale = a.type === 'ScaledInteger' ? Number(a.scale ?? 1) : 1,
    shift = a.type === 'ScaledInteger' ? Number(a.offset ?? 0) : 0,
    bits = high > low ? Math.ceil(Math.log2(high - low + 1)) : 0;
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
// The bytes of each field, gathered from all packets of a scan.
function streams(get, offset, count) {
  const head = new DataView(get(toLogical(offset), 32).buffer);
  if (head.getUint8(0) !== 1) throw new Error('Damaged E57 file.');
  const end = toLogical(offset) + Number(head.getBigUint64(8, true)),
    parts = Array.from({ length: count }, () => []);
  for (let at = toLogical(Number(head.getBigUint64(16, true))); at < end; ) {
    const view = new DataView(get(at, 6).buffer),
      kind = view.getUint8(0),
      length = view.getUint16(2, true) + 1;
    if (kind === 1) {
      const packet = get(at, length),
        sizes = new DataView(packet.buffer);
      if (view.getUint16(4, true) !== count) throw new Error('Damaged E57 file.');
      let from = 6 + count * 2;
      for (let k = 0; k < count; k++) {
        const n = sizes.getUint16(6 + k * 2, true);
        parts[k].push(packet.subarray(from, from + n));
        from += n;
      }
    } else if (kind > 2) throw new Error('Damaged E57 file.');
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

export const isE57 = (bytes) => String.fromCharCode(...bytes.slice(0, 8)) === 'ASTM-E57';
/** { position: Float32Array (y upwards), color: Uint8Array (RGBA) }, thinned evenly to `most` points. */
export function readE57(buffer, most = 2_000_000) {
  if (buffer.byteLength < 48 || !isE57(new Uint8Array(buffer, 0, 8))) throw new Error('That is not an E57 file.');
  const head = new DataView(buffer),
    get = reader(buffer);
  if (Number(head.getBigUint64(40, true)) !== PAGE) throw new Error('That E57 file has an unusual page size.');
  const xml = parseXml(new TextDecoder().decode(get(toLogical(Number(head.getBigUint64(24, true))), Number(head.getBigUint64(32, true)))));
  const scans = (child(xml, 'e57Root', 'data3D')?.children || []).filter((s) => Number(child(s, 'points')?.attributes.recordCount) > 0);
  const total = scans.reduce((n, s) => n + Number(child(s, 'points').attributes.recordCount), 0);
  if (!total) throw new Error('There are no points in that E57 file.');
  const step = Math.max(1, Math.ceil(total / most)),
    position = new Float32Array(Math.ceil(total / step + scans.length) * 3),
    color = new Uint8Array((position.length / 3) * 4);
  let n = 0,
    middle = null;
  for (const scan of scans) {
    const points = child(scan, 'points'),
      fields = child(points, 'prototype').children,
      data = streams(get, Number(points.attributes.fileOffset), fields.length),
      put = placing(scan);
    const field = (name) => {
      const k = fields.findIndex((f) => f.name === name);
      if (k < 0) return null;
      const f = fieldOf(fields[k]);
      return { ...f, at: f.read(data[k]) };
    };
    const [x, y, z] = ['cartesianX', 'cartesianY', 'cartesianZ'].map(field),
      [range, azimuth, elevation] = ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].map(field),
      bad = field('cartesianInvalidState') || field('sphericalInvalidState'),
      ink = ['colorRed', 'colorGreen', 'colorBlue'].map(field),
      grey = field('intensity');
    if (!(x && y && z) && !(range && azimuth && elevation)) throw new Error('The points of that E57 file have no places.');
    // The colour range is that of the scan; without one, of the numbers' type.
    const limits = ink.map((f, k) => {
      const name = ['colorRed', 'colorGreen', 'colorBlue'][k];
      const l = child(scan, 'colorLimits');
      return f && [number(child(l, name + 'Minimum'), f.low), number(child(l, name + 'Maximum'), f.high) || 255];
    });
    const light = grey && [number(child(scan, 'intensityLimits', 'intensityMinimum'), grey.low), number(child(scan, 'intensityLimits', 'intensityMaximum'), grey.high) || 1];
    const byte = (v, [a, b]) => Math.max(0, Math.min(255, Math.round(((v - a) / (b - a || 1)) * 255)));
    const count = Number(points.attributes.recordCount);
    for (let i = 0; i < count; i += step) {
      if (bad?.at(i)) continue;
      let p;
      if (x) p = [x.at(i), y.at(i), z.at(i)];
      else {
        const r = range.at(i),
          a = azimuth.at(i),
          e = elevation.at(i);
        p = [r * Math.cos(e) * Math.cos(a), r * Math.cos(e) * Math.sin(a), r * Math.sin(e)];
      }
      const [a, b, c] = put(...p);
      if (!Number.isFinite(a + b + c)) continue;
      // Surveyed places are far from zero: counted from the first point, half the digits are enough.
      middle ||= [a, b, c];
      position[n * 3] = a - middle[0];
      position[n * 3 + 1] = c - middle[2]; // scans have z upwards
      position[n * 3 + 2] = middle[1] - b;
      for (let k = 0; k < 3; k++) color[n * 4 + k] = ink[k] ? byte(ink[k].at(i), limits[k]) : grey ? byte(grey.at(i), light) : 255;
      color[n * 4 + 3] = 255;
      n++;
    }
  }
  if (!n) throw new Error('There are no points in that E57 file.');
  return { position: position.subarray(0, n * 3), color: color.subarray(0, n * 4) };
}
