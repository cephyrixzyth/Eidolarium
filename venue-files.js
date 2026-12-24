// Files the Plan page reads and writes: floor plans from DXF and PDF drawings,
// equipment lists as CSV, and the study document as PDF. No page elements here,
// so all of it is tested in Node.
import { csvRows } from './cue-csv.js';
import { packRuns, runsOf, textWidth, utf16Hex, winText } from './pdf-text.js';
import { THINGS, newThing, projectorFigures, ledSize, toWorld, frameOf, meshOf } from './venue-model.js';

const fail = (text) => {
  throw new Error(text);
};
const MAX_LINES = 400000;

// ---- DXF ----
const DXF_UNITS = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 8: 0.0254e-6, 10: 0.9144, 14: 0.1 };
// Reads the flat drawing: { lines: [[x, y, x, y, …]], box, unit } with places in
// the drawing's own units and unit in metres (null when the file does not say).
export function readDxf(text) {
  if (/^AutoCAD Binary DXF/.test(text)) fail('That is a binary DXF. Save it as an ASCII DXF.');
  const rows = String(text).split(/\r\n|\r|\n/), pairs = [];
  for (let i = 0; i + 1 < rows.length; i += 2) pairs.push([parseInt(rows[i], 10), rows[i + 1].trim()]);
  if (!pairs.some(([c, v]) => c === 0 && v === 'SECTION')) fail('That is not a DXF drawing.');
  const header = pairs.findIndex(([c, v]) => c === 9 && v === '$INSUNITS'), unit = header >= 0 ? DXF_UNITS[+pairs[header + 1]?.[1]] || null : null;
  const blocks = new Map(), main = [], hidden = new Set();
  let into = null, part = null, section = '', last = null, block = null;
  const close = () => {
    if (part && section === 'TABLES' && part.type === 'LAYER' && (part.n(62, 1) < 0 || part.n(70, 0) & 1)) hidden.add(part.s(2));
    else if (part && into && ['LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE', 'INSERT', 'SOLID', '3DFACE'].includes(part.type)) {
      into.push(part);
      last = part.type === 'POLYLINE' ? part : null;
    } else if (part?.type === 'VERTEX' && last) last.corners.push([part.n(10), part.n(20), part.n(42, 0)]);
    else if (part?.type === 'SEQEND') last = null;
    if (part?.type === 'BLOCK') {
      block = { base: [part.n(10), part.n(20)], parts: [] };
      blocks.set(part.s(2), block);
      into = block.parts;
    } else if (part?.type === 'ENDBLK') into = null;
    part = null;
  };
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i];
    if (code === 0) {
      close();
      if (value === 'SECTION') {
        section = pairs[i + 1]?.[1];
        into = section === 'ENTITIES' ? main : null;
      } else if (value !== 'ENDSEC' && value !== 'EOF') {
        const codes = [];
        part = { type: value, codes, corners: [], n: (c, other = 0) => +(codes.find(([k]) => k === c)?.[1] ?? other), s: (c) => codes.find(([k]) => k === c)?.[1] || '' };
      } else into = null;
    } else part?.codes.push([code, value]);
  }
  close();
  const lines = [];
  let total = 0;
  const arc = (cx, cy, r, a, b) => {
    const n = Math.max(4, Math.ceil(Math.abs(b - a) / (Math.PI / 24)));
    return Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos(a + ((b - a) * i) / n), cy + r * Math.sin(a + ((b - a) * i) / n)]);
  };
  const bulged = (corners, closed) => {
    const out = [], n = corners.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const [x, y, b] = corners[i], [u, v] = corners[(i + 1) % n];
      if (!b) {
        out.push([x, y], [u, v]);
        continue;
      }
      // A bulge is the tangent of a quarter of the arc's angle.
      const angle = 4 * Math.atan(b), chord = Math.hypot(u - x, v - y), r = chord / 2 / Math.sin(angle / 2), mid = [(x + u) / 2, (y + v) / 2], h = r * Math.cos(angle / 2);
      const [cx, cy] = [mid[0] - (h * (v - y)) / (chord || 1), mid[1] + (h * (u - x)) / (chord || 1)], from = Math.atan2(y - cy, x - cx);
      out.push(...arc(cx, cy, Math.abs(r), from, from + angle));
    }
    return out;
  };
  const draw = (parts, place, depth) => {
    for (const e of parts) {
      if (hidden.has(e.s(8))) continue;
      const all = (c) => e.codes.filter(([k]) => k === c).map(([, v]) => +v);
      let pts = null;
      if (e.type === 'LINE') pts = [[e.n(10), e.n(20)], [e.n(11), e.n(21)]];
      else if (e.type === 'CIRCLE') pts = arc(e.n(10), e.n(20), e.n(40), 0, 2 * Math.PI);
      else if (e.type === 'ARC') {
        const a = (e.n(50) * Math.PI) / 180;
        let b = (e.n(51) * Math.PI) / 180;
        if (b <= a) b += 2 * Math.PI;
        pts = arc(e.n(10), e.n(20), e.n(40), a, b);
      } else if (e.type === 'ELLIPSE') {
        const [mx, my, k, a] = [e.n(11), e.n(21), e.n(40, 1), e.n(41, 0)];
        let b = e.n(42, 2 * Math.PI);
        if (b <= a) b += 2 * Math.PI;
        pts = arc(0, 0, 1, a, b).map(([c, s]) => [e.n(10) + mx * c - my * k * s, e.n(20) + my * c + mx * k * s]);
      } else if (e.type === 'POLYLINE') pts = bulged(e.corners, e.n(70, 0) & 1);
      else if (e.type === 'LWPOLYLINE') {
        const corners = [];
        for (const [c, v] of e.codes) {
          if (c === 10) corners.push([+v, 0, 0]);
          else if (c === 20 && corners.length) corners.at(-1)[1] = +v;
          else if (c === 42 && corners.length) corners.at(-1)[2] = +v;
        }
        pts = bulged(corners, e.n(70, 0) & 1);
      } else if (e.type === 'SPLINE') {
        // Through its fit points when it has them, else along its control points.
        const [xs, ys] = all(11).length ? [all(11), all(21)] : [all(10), all(20)];
        pts = xs.map((x, i) => [x, ys[i]]);
      } else if (e.type === 'SOLID' || e.type === '3DFACE') pts = [[10, 20], [11, 21], [13, 23], [12, 22], [10, 20]].map(([x, y]) => [e.n(x), e.n(y)]);
      else if (e.type === 'INSERT') {
        const b = blocks.get(e.s(2));
        if (!b || depth > 8) continue;
        const [sx, sy, a] = [e.n(41, 1), e.n(42, 1), (e.n(50) * Math.PI) / 180];
        draw(b.parts, ([x, y]) => {
          const [u, v] = [(x - b.base[0]) * sx, (y - b.base[1]) * sy];
          return place([e.n(10) + u * Math.cos(a) - v * Math.sin(a), e.n(20) + u * Math.sin(a) + v * Math.cos(a)]);
        }, depth + 1);
        continue;
      }
      pts = pts?.map(place).filter((p) => p.every(Number.isFinite));
      if (!pts || pts.length < 2) continue;
      if ((total += pts.length) > MAX_LINES) fail('That drawing is too detailed. Save only the floor plan layers.');
      lines.push(pts.flat());
    }
  };
  draw(main, (p) => p, 0);
  if (!lines.length) fail('No lines were found in that drawing.');
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const l of lines) for (let i = 0; i < l.length; i += 2) {
    box[0] = Math.min(box[0], l[i]);
    box[1] = Math.min(box[1], l[i + 1]);
    box[2] = Math.max(box[2], l[i]);
    box[3] = Math.max(box[3], l[i + 1]);
  }
  return { lines, box, unit };
}

// ---- PDF drawings ----
// Reads the lines, filled shapes and JPEG pictures of a PDF's page. Words are
// left out: their letters need the file's fonts.
const latin = (b) => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};
class Ref {
  constructor(id) {
    this.id = id;
  }
}
class Hex {
  constructor(text) {
    this.text = text;
  }
}
class Name {
  constructor(text) {
    this.text = text;
  }
}
function pdfReader(s, i = 0) {
  const SPACE = /[\s\0]/, END = /[\s\0()<>[\]{}/%]/;
  const skip = () => {
    for (;;) {
      while (i < s.length && SPACE.test(s[i])) i++;
      if (s[i] !== '%') return;
      while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++;
    }
  };
  // Returns a value, { op } for an operator, or undefined at the end.
  function read(refs = true) {
    skip();
    if (i >= s.length) return undefined;
    const c = s[i];
    if (c === '/') {
      let j = ++i;
      while (j < s.length && !END.test(s[j])) j++;
      const text = s.slice(i, j).replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      i = j;
      return new Name(text);
    }
    if (c === '(') {
      let depth = 0, j = i;
      do {
        if (s[j] === '\\') j++;
        else if (s[j] === '(') depth++;
        else if (s[j] === ')') depth--;
        j++;
      } while (depth && j < s.length);
      const text = s.slice(i + 1, j - 1);
      i = j;
      return text;
    }
    if (c === '<' && s[i + 1] === '<') {
      i += 2;
      const out = {};
      for (;;) {
        skip();
        if (i >= s.length) return out;
        if (s[i] === '>') {
          i += 2;
          return out;
        }
        const key = read(false), value = read(refs);
        if (!(key instanceof Name)) return out;
        out[key.text] = value;
      }
    }
    if (c === '<') {
      const j = s.indexOf('>', i), text = s.slice(i + 1, j);
      i = j < 0 ? s.length : j + 1;
      return new Hex(text);
    }
    if (c === '[') {
      i++;
      const out = [];
      for (;;) {
        skip();
        if (i >= s.length) return out;
        if (s[i] === ']') {
          i++;
          return out;
        }
        out.push(read(refs));
      }
    }
    if (END.test(c)) {
      i++;
      return { op: c };
    }
    let j = i;
    while (j < s.length && !END.test(s[j])) j++;
    const word = s.slice(i, j);
    i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)/.test(word)) {
      if (refs && /^\d+$/.test(word)) {
        const m = /^\s+(\d+)\s+R(?![A-Za-z])/.exec(s.slice(i, i + 24));
        if (m) {
          i += m[0].length;
          return new Ref(+word);
        }
      }
      return parseFloat(word);
    }
    return word === 'true' ? true : word === 'false' ? false : word === 'null' ? null : { op: word };
  }
  return { read, get at() { return i; }, set at(v) { i = v; } };
}
// ---- Letters in a PDF ----
// The bytes of a string: ( ) with its escapes, or < > in hexadecimal.
function pdfBytes(v) {
  if (v instanceof Hex) {
    const h = v.text.replace(/[^0-9a-f]/gi, '');
    return Array.from({ length: Math.ceil(h.length / 2) }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2).padEnd(2, '0'), 16));
  }
  const plain = v.replace(/\\(\r\n|[0-7]{1,3}|[\s\S])/g, (_, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8) & 255) : { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\n': '', '\r': '', '\r\n': '' }[c] ?? c));
  return Array.from(plain, (c) => c.charCodeAt(0) & 255);
}
const WINDOWS = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';
const fromWindows = (b) => (b >= 128 && b < 160 ? WINDOWS[b - 128] : String.fromCharCode(b)).replace('\0', '');
const GLYPHS = { space: ' ', period: '.', comma: ',', hyphen: '-', minus: '-', slash: '/', colon: ':', semicolon: ';', parenleft: '(', parenright: ')', plus: '+', equal: '=', quotesingle: "'", quotedbl: '"', quoteright: '’', quoteleft: '‘', ampersand: '&', percent: '%', numbersign: '#', at: '@', asterisk: '*', underscore: '_', degree: '°', bullet: '•', endash: '–', emdash: '—', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', fi: 'fi', fl: 'fl', germandbls: 'ß', adieresis: 'ä', odieresis: 'ö', udieresis: 'ü', Adieresis: 'Ä', Odieresis: 'Ö', Udieresis: 'Ü', eacute: 'é', egrave: 'è' };
const glyph = (name) => GLYPHS[name] ?? (name.length === 1 ? name : /^uni[0-9A-F]{4}/.test(name) ? String.fromCharCode(parseInt(name.slice(3, 7), 16)) : '');
const utf16 = (list) => String.fromCharCode(...Array.from({ length: list.length >> 1 }, (_, i) => list[i * 2] * 256 + list[i * 2 + 1]));
// The table that says which letters the codes of a font stand for.
function readCmap(text) {
  const map = new Map(), r = pdfReader(text), stack = [];
  const code = (h) => pdfBytes(h).reduce((n, b) => n * 256 + b, 0);
  for (let v = r.read(false); v !== undefined; v = r.read(false)) {
    if (!v?.op) {
      stack.push(v);
      continue;
    }
    const a = stack.splice(0);
    if (v.op === 'endbfchar') for (let i = 0; i + 1 < a.length; i += 2) map.set(code(a[i]), utf16(pdfBytes(a[i + 1])));
    if (v.op === 'endbfrange')
      for (let i = 0; i + 2 < a.length; i += 3)
        for (let c = code(a[i]), k = 0; c <= code(a[i + 1]) && k < 65536; c++, k++) {
          const to = Array.isArray(a[i + 2]) ? pdfBytes(a[i + 2][k] ?? '') : pdfBytes(a[i + 2]);
          if (!Array.isArray(a[i + 2]) && to.length) {
            const last = to.length - 2, n = to[last] * 256 + to[last + 1] + k;
            to.splice(last, 2, (n >> 8) & 255, n & 255);
          }
          map.set(c, utf16(to));
        }
  }
  return map;
}
// A font as a function from bytes to [{ text, width (in letter heights), space }].
async function readFont(font, get, textOf) {
  const two = get(font.Subtype)?.text === 'Type0', deep = two ? get((get(font.DescendantFonts) || [])[0]) || {} : font;
  const map = font.ToUnicode ? readCmap(await textOf(font.ToUnicode)) : null, widths = new Map();
  let usual = two ? get(deep.DW) ?? 1000 : 0;
  if (two) {
    const w = (get(deep.W) || []).map(get);
    for (let i = 0; i < w.length; )
      if (Array.isArray(w[i + 1])) {
        w[i + 1].forEach((n, k) => widths.set(w[i] + k, get(n)));
        i += 2;
      } else {
        for (let c = w[i]; c <= w[i + 1] && c - w[i] < 65536; c++) widths.set(c, w[i + 2]);
        i += 3;
      }
  } else (get(font.Widths) || []).forEach((n, k) => widths.set((get(font.FirstChar) || 0) + k, get(n)));
  if (!two && !widths.size) usual = 0; // one of the built-in fonts: as wide as the letters here
  const names = new Map(), coding = get(font.Encoding);
  let at = 0;
  for (const d of get(coding?.Differences) || []) if (typeof d === 'number') at = d;
    else names.set(at++, glyph(d.text || ''));
  return (bytes) => {
    const out = [];
    for (let i = 0; i < bytes.length; i += two ? 2 : 1) {
      const c = two ? bytes[i] * 256 + (bytes[i + 1] || 0) : bytes[i];
      out.push({ text: map?.get(c) ?? (two ? '' : names.get(c) ?? fromWindows(c)), width: (widths.get(c) ?? usual) / 1000, space: !two && c === 32 });
    }
    return out;
  };
}
async function inflate(bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader(), parts = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      if ((size += value.length) > 96e6) fail('That PDF is too large to read.');
    }
  } catch (e) {
    // Some writers leave stray bytes after the data; keep what was read.
    if (!size || /too large/.test(e.message)) throw e;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const times = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
// → { width, height (points), shapes: [{ path, stroke, fill, line } or { text, at, width, fill }], pictures: [{ at, jpeg }], pages, words }
export async function readPdfPage(bytes, page = 1) {
  const s = latin(bytes);
  if (!s.slice(0, 1024).includes('%PDF')) fail('That is not a PDF.');
  if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(s)) fail('That PDF is locked. Print it to a new PDF first.');
  const objects = new Map(), packed = [];
  for (const m of s.matchAll(/(?:^|[\r\n\s])(\d+)\s+\d+\s+obj\b/g)) {
    const r = pdfReader(s, m.index + m[0].length), value = r.read(), item = { value };
    const tail = /^\s*stream(\r\n|\n|\r)/.exec(s.slice(r.at, r.at + 40));
    if (tail && value && typeof value === 'object') {
      item.from = r.at + tail[0].length;
      const said = typeof value.Length === 'number' ? value.Length : -1;
      item.to = said >= 0 && /^\s*endstream/.test(s.slice(item.from + said, item.from + said + 20)) ? item.from + said : s.indexOf('endstream', item.from);
    }
    objects.set(+m[1], item);
    if (value?.Type?.text === 'ObjStm') packed.push(item);
  }
  const get = (v) => (v instanceof Ref ? objects.get(v.id)?.value : v);
  const filters = (d) => [get(d.Filter)].flat().filter(Boolean).map((f) => get(f).text);
  const data = async (item) => {
    let out = bytes.subarray(item.from, item.to);
    for (const f of filters(item.value)) {
      if (f === 'FlateDecode' || f === 'Fl') out = await inflate(out);
      else fail('That PDF packs its drawing in a way this page cannot read (' + f + '). Save it as a picture instead.');
    }
    return out;
  };
  for (const item of packed) {
    const text = latin(await data(item)), r = pdfReader(text), n = get(item.value.N), first = get(item.value.First), places = [];
    for (let i = 0; i < n; i++) places.push([r.read(false), r.read(false)]);
    for (const [id, at] of places) if (!objects.has(id)) objects.set(id, { value: pdfReader(text, first + at).read() });
  }
  // Pages in reading order from the tree, or in file order without one.
  const pages = [], root = [...objects.values()].find((o) => o.value?.Type?.text === 'Catalog')?.value;
  const walk = (node, depth = 0) => {
    const v = get(node);
    if (!v || depth > 40) return;
    if (v.Kids) for (const k of get(v.Kids) || []) walk(k, depth + 1);
    else pages.push(v);
  };
  if (root) walk(root.Pages);
  if (!pages.length) for (const o of objects.values()) if (o.value?.Type?.text === 'Page') pages.push(o.value);
  if (!pages.length) fail('No page was found in that PDF.');
  const chosen = pages[Math.min(pages.length, Math.max(1, page)) - 1];
  const inherited = (key) => {
    for (let v = chosen, i = 0; v && i < 40; v = get(v.Parent), i++) if (v[key] !== undefined) return get(v[key]);
    return undefined;
  };
  const box = (inherited('CropBox') || inherited('MediaBox') || [0, 0, 595, 842]).map(get), turn = (((inherited('Rotate') || 0) % 360) + 360) % 360;
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  const start = { 0: [1, 0, 0, -1, -box[0], box[3]], 90: [0, 1, 1, 0, -box[1], -box[0]], 180: [-1, 0, 0, 1, box[2], -box[1]], 270: [0, -1, -1, 0, box[3], box[2]] }[turn] || [1, 0, 0, -1, -box[0], box[3]];
  const shapes = [], pictures = [], fonts = new Map();
  let words = 0, count = 0;
  const textOf = async (ref) => {
    const item = ref instanceof Ref && objects.get(ref.id);
    return item?.from ? latin(await data(item)) : '';
  };
  async function run(text, resources, matrix, depth) {
    const r = pdfReader(text), stack = [], saved = [];
    let state = { m: matrix, line: 1, ink: 0, fill: 0, size: 1, gap: 0, wordGap: 0, wide: 1, lead: 0, rise: 0, hidden: false, font: null }, text2 = [1, 0, 0, 1, 0, 0], line2 = text2, path = [], here = [0, 0], first = [0, 0];
    const put = (k, ...p) => {
      const out = [k];
      for (let i = 0; i < p.length; i += 2) out.push(p[i] * state.m[0] + p[i + 1] * state.m[2] + state.m[4], p[i] * state.m[1] + p[i + 1] * state.m[3] + state.m[5]);
      path.push(out);
      here = p.slice(-2);
    };
    const nextLine = (x, y) => (text2 = line2 = times([1, 0, 0, 1, x, y], line2));
    const say = (list) => {
      for (const v of list) {
        if (typeof v === 'number') text2 = times([1, 0, 0, 1, (-v / 1000) * state.size * state.wide, 0], text2);
        if (typeof v !== 'string' && !(v instanceof Hex)) continue;
        words++;
        const letters = state.font ? state.font(pdfBytes(v)) : pdfBytes(v).map((b) => ({ text: fromWindows(b), width: 0, space: b === 32 }));
        const known = letters.some((l) => l.width), gaps = letters.reduce((n, l) => n + state.gap + (l.space ? state.wordGap : 0), 0);
        const width = letters.reduce((n, l) => n + l.width, 0) + gaps / (state.size || 1), text = letters.map((l) => l.text).join('');
        if (text.trim() && !state.hidden) {
          if (++count > MAX_LINES) fail('That drawing is too detailed. Save it as a picture instead.');
          shapes.push({ text, at: times([state.size * state.wide, 0, 0, state.size, 0, state.rise], times(text2, state.m)), width: known ? width : 0, fill: state.fill, stroke: null });
        }
        text2 = times([1, 0, 0, 1, (known ? width : letters.length * 0.5) * state.size * state.wide, 0], text2);
      }
    };
    const grey = (v) => (v.length === 1 ? v[0] : v.length === 3 ? v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11 : v.length === 4 ? 1 - Math.min(1, v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11 + v[3]) : 0);
    const paint = (stroke, fill) => {
      if (path.length && (stroke || fill)) {
        if ((count += path.length) > MAX_LINES) fail('That drawing is too detailed. Save it as a picture instead.');
        const scale = Math.sqrt(Math.abs(state.m[0] * state.m[3] - state.m[1] * state.m[2]));
        shapes.push({ path, stroke: stroke ? state.ink : null, fill: fill ? state.fill : null, line: state.line * scale });
      }
      path = [];
    };
    for (let v = r.read(false); v !== undefined; v = r.read(false)) {
      if (v === null || typeof v !== 'object' || Array.isArray(v) || v instanceof Name || v.op === undefined) {
        stack.push(v);
        if (stack.length > 200) stack.shift();
        continue;
      }
      const a = stack.splice(0), numbers = a.filter((x) => typeof x === 'number');
      switch (v.op) {
        case 'q': saved.push(state); state = { ...state }; break;
        case 'Q': state = saved.pop() || state; break;
        case 'cm': if (numbers.length === 6) state = { ...state, m: times(numbers, state.m) }; break;
        case 'w': state.line = numbers[0] || 0; break;
        case 'm': put('M', ...numbers.slice(0, 2)); first = here; break;
        case 'l': put('L', ...numbers.slice(0, 2)); break;
        case 'c': put('C', ...numbers.slice(0, 6)); break;
        case 'v': put('C', ...here, ...numbers.slice(0, 4)); break;
        case 'y': put('C', ...numbers.slice(0, 4), ...numbers.slice(2, 4)); break;
        case 'h': path.push(['Z']); here = first; break;
        case 're': {
          const [x, y, rw, rh] = numbers;
          put('M', x, y); put('L', x + rw, y); put('L', x + rw, y + rh); put('L', x, y + rh); path.push(['Z']);
          break;
        }
        case 'S': paint(true, false); break;
        case 's': path.push(['Z']); paint(true, false); break;
        case 'f': case 'F': case 'f*': paint(false, true); break;
        case 'B': case 'B*': paint(true, true); break;
        case 'b': case 'b*': path.push(['Z']); paint(true, true); break;
        case 'n': path = []; break;
        case 'G': case 'RG': case 'K': case 'SC': case 'SCN': state.ink = grey(numbers); break;
        case 'g': case 'rg': case 'k': case 'sc': case 'scn': state.fill = grey(numbers); break;
        case 'BT': text2 = line2 = [1, 0, 0, 1, 0, 0]; break;
        case 'Tf': {
          const ref = get(resources?.Font)?.[a.find((x) => x instanceof Name)?.text], font = get(ref);
          if (font && !fonts.has(font)) fonts.set(font, await readFont(font, get, textOf).catch(() => null));
          state = { ...state, font: fonts.get(font) || null, size: numbers[0] ?? 1 };
          break;
        }
        case 'Tm': if (numbers.length === 6) text2 = line2 = numbers; break;
        case 'Td': nextLine(numbers[0] || 0, numbers[1] || 0); break;
        case 'TD': state.lead = -(numbers[1] || 0); nextLine(numbers[0] || 0, numbers[1] || 0); break;
        case 'T*': nextLine(0, -state.lead); break;
        case 'TL': state.lead = numbers[0] || 0; break;
        case 'Tc': state.gap = numbers[0] || 0; break;
        case 'Tw': state.wordGap = numbers[0] || 0; break;
        case 'Tz': state.wide = (numbers[0] || 100) / 100; break;
        case 'Ts': state.rise = numbers[0] || 0; break;
        case 'Tr': state.hidden = numbers[0] === 3 || numbers[0] === 7; break;
        case 'Tj': say(a); break;
        case 'TJ': say(a.find(Array.isArray) || []); break;
        case '"': state.wordGap = numbers[0] || 0; state.gap = numbers[1] || 0; // falls through
        case "'": nextLine(0, -state.lead); say(a.filter((x) => typeof x !== 'number')); break;
        case 'BI': {
          // An inline picture: pass over its bytes.
          const end = text.slice(r.at).search(/\sEI\s/);
          if (end >= 0) r.at += end + 4;
          break;
        }
        case 'Do': {
          const ref = get(get(resources?.XObject)?.[a.find((x) => x instanceof Name)?.text]) && get(resources.XObject)[a.find((x) => x instanceof Name).text], item = ref instanceof Ref ? objects.get(ref.id) : null;
          if (!item?.from) break;
          const d = item.value;
          if (get(d.Subtype)?.text === 'Form' && depth < 12) await run(latin(await data(item)), get(d.Resources) || resources, times((get(d.Matrix) || [1, 0, 0, 1, 0, 0]).map(get), state.m), depth + 1);
          else if (get(d.Subtype)?.text === 'Image' && filters(d).join() === 'DCTDecode') pictures.push({ at: state.m, jpeg: bytes.slice(item.from, item.to), before: shapes.length });
          break;
        }
      }
    }
  }
  const contents = [chosen.Contents].flat().flatMap((c) => (Array.isArray(get(c)) ? get(c) : [c])), texts = [];
  for (const c of contents) {
    const item = c instanceof Ref && objects.get(c.id);
    if (item?.from) texts.push(latin(await data(item)));
  }
  await run(texts.join('\n'), inherited('Resources'), start, 0);
  if (!shapes.length && !pictures.length) fail('That page has no lines or JPEG picture this page can read. Save it as a PNG or JPEG instead.');
  const sideways = turn === 90 || turn === 270;
  return { width: sideways ? h : w, height: sideways ? w : h, shapes, pictures, pages: pages.length, words };
}

// ---- Equipment lists ----
const guard = (s) => (/^[=+\-@\t]/.test(s) && !Number.isFinite(+s) ? "'" + s : s);
const cell = (v) => {
  const s = typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : guard(String(v ?? ''));
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const table = (rows) => rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
// Columns that come back in: [heading, key, scale].
const COLUMNS = [['x m', 0], ['y m', 1], ['z m', 2]];
const TURNS = [['pan deg', 0], ['tilt deg', 1], ['roll deg', 2]];
const PROJECTOR_KEYS = [
  ['throw ratio', 'throw'], ['lens min', 'throwMin'], ['lens max', 'throwMax'], ['shift V %', 'shiftV', 100], ['shift H %', 'shiftH', 100], ['shift up max %', 'shiftUp', 100], ['shift down max %', 'shiftDown', 100],
  ['shift left max %', 'shiftLeft', 100], ['shift right max %', 'shiftRight', 100], ['offset %', 'offset', 100], ['pixels across', 'pxW'], ['pixels down', 'pxH'], ['lumens', 'lumens'], ['brightness %', 'brightness', 100],
  ['stack', 'stack'], ['weight kg', 'weight'], ['power W', 'power'],
];
const LED_KEYS = [['tiles across', 'cols'], ['tiles up', 'rows'], ['tile width mm', 'tileW', 1000], ['tile height mm', 'tileH', 1000], ['tile pixels across', 'pxW'], ['tile pixels up', 'pxH'], ['tile angle deg', 'angle'], ['nits', 'nits'], ['run at %', 'brightness', 100], ['tile weight kg', 'weight'], ['tile power W', 'power']];
export function venueCsv(room, lit, kind) {
  const keys = kind === 'led' ? LED_KEYS : PROJECTOR_KEYS;
  const extra = kind === 'led' ? ['width m', 'height m', 'total pixels across', 'total pixels down', 'pitch mm', 'total weight kg', 'total power W'] : ['picture width m', 'picture height m', 'lux', 'pixel mm', 'field across deg', 'lens limits'];
  const rows = room.objects.filter((o) => o.kind === kind).map((o) => {
    const figures = kind === 'led' ? ledSize(o) : projectorFigures(o, room, lit);
    return [
      o.name, ...COLUMNS.map(([, k]) => o.pos[k]), ...TURNS.map(([, k]) => o.turn[k]), ...keys.map(([, k, scale = 1]) => o[k] * scale), ...(kind === 'projector' ? [o.hung ? 'yes' : 'no'] : []),
      ...(kind === 'led' ? [figures.width, figures.height, figures.pxW, figures.pxH, figures.pitch * 1000, figures.weight, figures.power] : [figures.width, figures.height, figures.lux, figures.pixel * 1000, figures.fovH, { ok: 'in range', near: 'near a limit', out: 'out of range' }[figures.worst]]),
    ];
  });
  return table([['name', ...COLUMNS.map(([h]) => h), ...TURNS.map(([h]) => h), ...keys.map(([h]) => h), ...(kind === 'projector' ? ['hung'] : []), ...extra], ...rows]);
}
// Projectors or LED walls from a list with the headings above; unknown columns
// are passed over. Returns new objects.
export function thingsFromCsv(text, objects = []) {
  const [head, ...rows] = csvRows(text);
  const names = (head || []).map((h) => h.trim().toLowerCase()), col = (h) => names.indexOf(h.toLowerCase());
  const kind = col('tiles across') >= 0 ? 'led' : col('throw ratio') >= 0 || col('lumens') >= 0 ? 'projector' : null;
  if (!kind) fail('That list has no “throw ratio”, “lumens” or “tiles across” column.');
  const out = [];
  rows.forEach((row, i) => {
    if (!row.some((c) => c.trim())) return;
    const text = (h) => (col(h) >= 0 ? (row[col(h)] || '').trim() : ''), o = newThing(kind, [...objects, ...out]);
    if (text('name')) o.name = text('name').replace(/^'(?=[=+\-@])/, '').slice(0, 60);
    const read = (h, put) => {
      const t = text(h);
      if (t === '') return;
      const v = Number(t.replace(',', '.'));
      if (!Number.isFinite(v)) fail('Row ' + (i + 2) + ': “' + t.slice(0, 30) + '” is not a number (' + h + ').');
      put(v);
    };
    for (const [h, k] of COLUMNS) read(h, (v) => (o.pos[k] = v));
    for (const [h, k] of TURNS) read(h, (v) => (o.turn[k] = v));
    for (const [h, k, scale = 1] of kind === 'led' ? LED_KEYS : PROJECTOR_KEYS)
      read(h, (v) => {
        const [, label, unit, lo, hi] = THINGS[kind].numbers.find(([n]) => n === k), whole = ['cols', 'rows', 'pxW', 'pxH', 'stack'].includes(k);
        if (v < lo || v > hi) fail('Row ' + (i + 2) + ': ' + label.toLowerCase() + ' must be ' + lo + ' to ' + hi + ' ' + unit + '.');
        o[k] = whole ? Math.round(v) : v / scale;
      });
    if (kind === 'projector') {
      o.hung = /^(y|yes|true|1)$/i.test(text('hung'));
      o.lens = 'custom';
      o.throwMin = Math.min(o.throwMin, col('lens min') >= 0 ? o.throwMin : o.throw);
      o.throwMax = Math.max(o.throwMax, col('lens max') >= 0 ? o.throwMax : o.throw);
    }
    out.push(o);
  });
  if (!out.length) fail('That list has no rows.');
  return out;
}

// ---- The study as a PDF ----
// pages: [{ title, big, bare, text: [{ x, y, text, size, bold, shade }], pictures:
// [{ jpeg: Uint8Array, w, h, x, y, width, caption, labels }], foot }] with places in
// millimetres from the top left of an A4 page on its side. labels are the names in a
// picture as [{ x, y, text, colour }], from 0 to 1 across and down it. letters draws
// what Helvetica does not have (pdf-text.js); without it such a letter becomes "?".
const MM = 72 / 25.4;
const PAGE = [297, 210];
export function writePdf(pages, { title = 'Projection study', author = '', letters = null } = {}) {
  const parts = [], places = [];
  let size = 0;
  const put = (v) => {
    const b = typeof v === 'string' ? Uint8Array.from(v, (c) => c.charCodeAt(0)) : v;
    parts.push(b);
    size += b.length;
  };
  const object = (id, body) => {
    places[id] = size;
    put(id + ' 0 obj\n');
    for (const b of [body].flat()) put(b);
    put('\nendobj\n');
  };
  const stream = (id, head, body) => object(id, ['<< ' + head + '/Length ' + body.length + ' >>\nstream\n', body, '\nendstream']);
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  let next = 5;
  const kids = [], f = (v) => (Math.round(v * 100) / 100).toString();
  // Each drawn piece once, 255 to a font.
  const drawn = new Map(), sets = [];
  const codeFor = (text, bold) => {
    const key = (bold ? 'b' : 'p') + text;
    if (!drawn.has(key)) {
      if (!sets.length || sets.at(-1).length === 255) sets.push([]);
      sets.at(-1).push({ text, piece: letters(text, bold) });
      drawn.set(key, { font: 'T' + (sets.length - 1), code: sets.at(-1).length });
    }
    return drawn.get(key);
  };
  const words = (text, points, bold) => (letters ? runsOf(text) : [{ plain: true, text }]).map((r) => {
    if (r.plain) return '/' + (bold ? 'F2' : 'F1') + ' ' + f(points) + ' Tf (' + winText(r.text) + ') Tj';
    const at = codeFor(r.text, bold);
    return '/' + at.font + ' ' + f(points) + ' Tf <' + at.code.toString(16).padStart(2, '0') + '> Tj';
  }).join(' ');
  const say = (x, y, points, text, bold = false, colour = 0.1) => (text ? (Array.isArray(colour) ? colour.map((v) => f(v)).join(' ') + ' rg' : colour + ' g') + ' BT ' + f(x * MM) + ' ' + f((PAGE[1] - y) * MM) + ' Td ' + words(text, points, bold) + ' ET\n' : '');
  const drawings = pages.map((page, number) => {
    const images = page.pictures.map((p) => {
      const id = next++;
      stream(id, '/Type /XObject /Subtype /Image /Width ' + p.w + ' /Height ' + p.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ', p.jpeg);
      return id;
    });
    let draw = say(15, 18, page.big ? 26 : 16, page.title, true);
    page.pictures.forEach((p, i) => {
      const high = (p.width * p.h) / p.w;
      draw += 'q ' + f(p.width * MM) + ' 0 0 ' + f(high * MM) + ' ' + f(p.x * MM) + ' ' + f((PAGE[1] - p.y - high) * MM) + ' cm /P' + i + ' Do Q\n';
      const points = Math.max(4, 0.012 * p.width * MM);
      for (const l of p.labels || []) {
        const wide = textWidth(l.text, points, false, letters) + (points * 0.8) / MM, tall = (points * 1.5) / MM, x = p.x + l.x * p.width - wide / 2, y = p.y + l.y * high;
        draw += 'q /G1 gs 0.05 0.055 0.07 rg ' + [x * MM, (PAGE[1] - y - tall / 2) * MM, wide * MM, tall * MM].map(f).join(' ') + ' re f Q\n';
        draw += say(x + (points * 0.4) / MM, y + (points * 0.35) / MM, points, l.text, false, [1, 3, 5].map((k) => parseInt((l.colour || '#e8eaf0').slice(k, k + 2), 16) / 255));
      }
      if (p.caption) draw += say(p.x, p.y - 1.5, 8, p.caption, false, 0.35);
    });
    for (const t of page.text || []) draw += say(t.x, t.y, t.size || 9, t.text, t.bold, t.shade ?? 0.1);
    if (!page.bare) {
      draw += '0.75 G 0.5 w ' + f(15 * MM) + ' ' + f(13 * MM) + ' m ' + f((PAGE[0] - 15) * MM) + ' ' + f(13 * MM) + ' l S\n';
      draw += say(15, PAGE[1] - 8, 8, page.foot || '', false, 0.35) + say(PAGE[0] - 30, PAGE[1] - 8, 8, 'Page ' + (number + 1) + ' of ' + pages.length, false, 0.35);
    }
    return { draw, images };
  });
  const fonts = sets.map((set) => {
    const glyphs = set.map(({ piece: g }) => {
      const mask = next++, id = next++, k = (v) => f((v / g.px) * 1000);
      stream(mask, '/Type /XObject /Subtype /Image /ImageMask true /Width ' + g.w + ' /Height ' + g.h + ' /BitsPerComponent 1 /Decode [1 0] /Filter /RunLengthDecode ', packRuns(g.bits));
      stream(id, '/Resources << /XObject << /M' + mask + ' ' + mask + ' 0 R >> >> ', [f(g.wide * 1000), 0, f(-g.left * 1000), f(-g.down * 1000), k(g.w - g.left * g.px), k(g.h - g.down * g.px)].join(' ') + ' d1 q ' + k(g.w) + ' 0 0 ' + k(g.h) + ' ' + f(-g.left * 1000) + ' ' + f(-g.down * 1000) + ' cm /M' + mask + ' Do Q');
      return { mask, id };
    });
    const meaning = next++, id = next++, hex = (i) => '<' + (i + 1).toString(16).padStart(2, '0') + '>', rows = set.map((g, i) => hex(i) + ' <' + utf16Hex(g.text) + '>');
    let map = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Drawn def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange\n';
    for (let i = 0; i < rows.length; i += 100) map += rows.slice(i, i + 100).length + ' beginbfchar\n' + rows.slice(i, i + 100).join('\n') + '\nendbfchar\n';
    stream(meaning, '', map + 'endcmap CMapName currentdict /CMap defineresource pop end end');
    const low = Math.min(...set.map((g) => -g.piece.down)), high = Math.max(...set.map((g) => g.piece.h / g.piece.px)), wide = Math.max(...set.map((g) => g.piece.w / g.piece.px));
    object(id, '<< /Type /Font /Subtype /Type3 /FontBBox [-200 ' + f(low * 1000) + ' ' + f(wide * 1000) + ' ' + f(high * 1000) + '] /FontMatrix [0.001 0 0 0.001 0 0] /FirstChar 1 /LastChar ' + set.length + ' /Widths [' + set.map((g) => f(g.piece.wide * 1000)).join(' ') + '] /Encoding << /Type /Encoding /Differences [1 ' + set.map((_, i) => '/g' + (i + 1)).join(' ') + '] >> /CharProcs << ' + glyphs.map((g, i) => '/g' + (i + 1) + ' ' + g.id + ' 0 R').join(' ') + ' >> /Resources << /XObject << ' + glyphs.map((g) => '/M' + g.mask + ' ' + g.mask + ' 0 R').join(' ') + ' >> >> /ToUnicode ' + meaning + ' 0 R >>');
    return id;
  });
  const fontList = '/F1 3 0 R /F2 4 0 R' + fonts.map((id, i) => ' /T' + i + ' ' + id + ' 0 R').join('');
  for (const { draw, images } of drawings) {
    const content = next++, id = next++;
    stream(content, '', draw);
    object(id, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + f(PAGE[0] * MM) + ' ' + f(PAGE[1] * MM) + '] /Contents ' + content + ' 0 R /Resources << /Font << ' + fontList + ' >> /ExtGState << /G1 << /ca 0.78 >> >> /XObject << ' + images.map((n, i) => '/P' + i + ' ' + n + ' 0 R').join(' ') + ' >> >> >>');
    kids.push(id);
  }
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Count ' + kids.length + ' /Kids [' + kids.map((k) => k + ' 0 R').join(' ') + '] >>');
  object(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  object(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const info = next++, fact = (s) => (/^[ -~]*$/.test(s) ? '(' + winText(s) + ')' : '<FEFF' + utf16Hex(s) + '>');
  object(info, '<< /Title ' + fact(title) + ' /Author ' + fact(author) + ' /Producer (Eidolarium) >>');
  const table = size;
  put('xref\n0 ' + next + '\n0000000000 65535 f \n');
  for (let i = 1; i < next; i++) put(String(places[i]).padStart(10, '0') + ' 00000 n \n');
  put('trailer\n<< /Size ' + next + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + table + '\n%%EOF\n');
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
// Rows of a study page beside its picture.
export function studyLines(o, room, lit) {
  const n = (v, d = 2) => (Number.isFinite(v) ? String(Math.round(v * 10 ** d) / 10 ** d) : 'none'), place = 'x ' + n(o.pos[0]) + ', height ' + n(o.pos[1]) + ', z ' + n(o.pos[2]) + ' m';
  if (o.kind === 'projector') {
    const f = projectorFigures(o, room, lit);
    return [
      ['Place', place], ['Direction', 'pan ' + n(o.turn[0], 1) + '°, tilt ' + n(o.turn[1], 1) + '°' + (o.hung ? ', hung upside down' : '')], ['Lens', n(o.throw) + ':1 of ' + n(o.throwMin) + ' to ' + n(o.throwMax) + ':1'],
      ['Lens shift', 'vertical ' + n(o.shiftV * 100, 0) + '%, horizontal ' + n(o.shiftH * 100, 0) + '%'], ['Lens limits', { ok: 'in range', near: 'near a limit', out: 'out of range' }[f.worst]], ['Focus at', n(f.far) + ' m'],
      ['Picture there', n(f.width) + ' × ' + n(f.height) + ' m'], ['Pixels', o.pxW + ' × ' + o.pxH + ', ' + n(f.pixel * 1000, 1) + ' mm each'], ['Light', n(f.lumens, 0) + ' lm' + (o.stack > 1 ? ' from ' + o.stack + ' units' : '') + ', ' + n(f.lux, 0) + ' lux'],
      ['Field', n(f.fovH, 1) + '° × ' + n(f.fovV, 1) + '°'], ['Weight and power', n(f.weight, 1) + ' kg, ' + n(f.power, 0) + ' W'],
    ];
  }
  if (o.kind === 'led') {
    const f = ledSize(o);
    return [
      ['Place', place], ['Tiles', o.cols + ' × ' + o.rows + ' of ' + n(o.tileW * 1000, 0) + ' × ' + n(o.tileH * 1000, 0) + ' mm'], ['Size', n(f.width) + ' × ' + n(f.height) + ' m'], ['Pixels', f.pxW + ' × ' + f.pxH], ['Pitch', n(f.pitch * 1000, 2) + ' mm'],
      ...(o.angle ? [['Curve', (o.angle > 0 ? 'inwards' : 'outwards') + ', radius ' + n(f.radius) + ' m, ' + n(f.chord) + ' m across, ' + n(f.depth) + ' m deep']] : []), ['Brightness', n(f.nits, 0) + ' nits'], ['Weight and power', n(f.weight, 0) + ' kg, ' + n(f.power, 0) + ' W at most'],
    ];
  }
  if (o.kind === 'person') return [['Place', place], ['Eye height', n(o.eye) + ' m'], ...nearest(o, room, [o.pos[0], o.pos[1] + o.eye, o.pos[2]], n)];
  return [['Place', place], ['Lens', n(o.focal, 0) + ' mm full frame'], ['Pixels', o.pxW + ' × ' + o.pxH], ...nearest(o, room, o.pos, n)];
}
function nearest(o, room, eye, n) {
  return room.objects.filter((s) => s.target || s.kind === 'led').slice(0, 6).map((s) => {
    const points = meshOf(s).points, mid = points.reduce((m, p) => m.map((v, k) => v + p[k] / points.length), [0, 0, 0]);
    return ['To ' + s.name, n(Math.hypot(...mid.map((v, k) => v - eye[k]))) + ' m'];
  });
}
export const worldOf = (o, p) => toWorld(frameOf(o), p);
