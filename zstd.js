// Unpacks Zstandard data (RFC 8878), as light sequence files hold it. Written from the
// specification. Dictionaries are not supported, and checksums are not compared.
const MOST = 1 << 29; // bytes that one call may unpack to
const bad = () => new Error('The packed data is damaged.');
const topBit = (v) => 31 - Math.clz32(v);

// Extra bits of each length code; the lengths themselves follow from them.
const LL_BITS = [...Array(16).fill(0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const ML_BITS = [...Array(32).fill(0), 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const bases = (bits, from) => bits.map((b) => (from += 2 ** b) - 2 ** b);
const LL_BASE = bases(LL_BITS, 0),
  ML_BASE = bases(ML_BITS, 3);

/** Reads bits from the last one to the first. Bits before the beginning are 0. */
class Backward {
  constructor(bytes, start, end) {
    const last = end > start ? bytes[end - 1] : 0;
    if (!last) throw bad();
    this.bytes = bytes;
    this.start = start;
    this.pos = (end - start - 1) * 8 + topBit(last); // the highest 1 only marks the end
  }
  /** The `n` (24 at most) bits below `pos`, without moving. */
  peek(n) {
    const at = this.pos - n;
    if (at < 0) return this.pos > 0 ? this.get(0, this.pos) << -at : 0;
    return this.get(at, n);
  }
  get(at, n) {
    const b = this.bytes,
      i = this.start + (at >>> 3);
    return ((b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> (at & 7)) & ((1 << n) - 1);
  }
  read(n) {
    if (n > 24) return this.read(n - 24) * 0x1000000 + this.read(24);
    const v = this.peek(n);
    this.pos -= n;
    return v;
  }
}

/** A table of states: the symbol of each, and where the next state is. */
function stateTable(counts, log) {
  const size = 1 << log,
    symbol = new Uint8Array(size),
    bits = new Uint8Array(size),
    base = new Uint16Array(size),
    next = counts.map((c) => Math.abs(c));
  let high = size;
  counts.forEach((c, s) => c < 0 && (symbol[--high] = s));
  const step = (size >> 1) + (size >> 3) + 3;
  let pos = 0;
  counts.forEach((c, s) => {
    for (let i = 0; i < c; i++) {
      symbol[pos] = s;
      do pos = (pos + step) & (size - 1);
      while (pos >= high);
    }
  });
  for (let i = 0; i < size; i++) {
    const n = next[symbol[i]]++;
    bits[i] = log - topBit(n);
    base[i] = (n << bits[i]) - size;
  }
  return { log, symbol, bits, base };
}
const oneState = (s) => ({ log: 0, symbol: [s], bits: [0], base: [0] });

const DEFAULTS = [
  [6, [4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1]],
  [5, [1, 1, 1, 1, 1, 1, 2, 2, 2, ...Array(15).fill(1), -1, -1, -1, -1, -1]],
  [6, [1, 4, 3, 2, 2, 2, 2, 2, 2, ...Array(37).fill(1), -1, -1, -1, -1, -1, -1, -1]],
].map(([log, counts]) => stateTable(counts, log));

/** Reads how often each symbol comes. Returns the table and where the next field begins. */
function readTable(bytes, start, end, mostLog, mostSymbol) {
  let at = start * 8;
  const read = (n) => {
    let v = 0;
    for (let i = 0; i < n; i++, at++) v |= ((bytes[at >> 3] >> (at & 7)) & 1) << i;
    if (at > end * 8) throw bad();
    return v;
  };
  const log = 5 + read(4);
  if (log > mostLog) throw bad();
  const counts = [];
  let left = 1 << log;
  while (left > 0) {
    // Small values take one bit less than large ones.
    const n = topBit(left + 1) + 1,
      half = 1 << (n - 1),
      short = (1 << n) - 2 - left;
    let v = read(n - 1);
    if (v >= short && read(1)) v += half - short;
    counts.push(v - 1);
    left -= Math.abs(v - 1);
    if (v === 1) {
      let more;
      do {
        more = read(2);
        for (let i = 0; i < more; i++) counts.push(0);
      } while (more === 3);
    }
    if (counts.length > mostSymbol + 1) throw bad();
  }
  if (left < 0) throw bad();
  return { table: stateTable(counts, log), at: (at + 7) >> 3 };
}

/** Reads the code lengths of the literals. */
function readTree(bytes, at, end) {
  const head = bytes[at++];
  const weights = [];
  if (head >= 128) {
    const n = head - 127;
    if (at + ((n + 1) >> 1) > end) throw bad();
    for (let i = 0; i < n; i++) weights.push(i & 1 ? bytes[at + (i >> 1)] & 15 : bytes[at + (i >> 1)] >> 4);
    at += (n + 1) >> 1;
  } else {
    const stop = at + head;
    if (stop > end) throw bad();
    const { table: t, at: from } = readTable(bytes, at, stop, 6, 255);
    const r = new Backward(bytes, from, stop);
    // Two states take turns until the bits run out.
    let a = r.read(t.log),
      b = r.read(t.log);
    for (;;) {
      weights.push(t.symbol[a]);
      a = t.base[a] + r.read(t.bits[a]);
      if (r.pos < 0) {
        weights.push(t.symbol[b]);
        break;
      }
      if (weights.length > 255) throw bad();
      [a, b] = [b, a];
    }
    at = stop;
  }
  const sum = weights.reduce((n, w) => n + (w ? 2 ** (w - 1) : 0), 0);
  if (!sum || sum >= 1 << 11) throw bad();
  const log = topBit(sum) + 1,
    rest = (1 << log) - sum;
  // The last weight is not written: it fills the table.
  if (rest & (rest - 1) || weights.length > 255) throw bad();
  weights.push(topBit(rest) + 1);
  const symbol = new Uint8Array(1 << log),
    bits = new Uint8Array(1 << log);
  let to = 0;
  for (let w = 1; w <= log; w++)
    weights.forEach((v, s) => {
      if (v !== w) return;
      symbol.fill(s, to, to + (1 << (w - 1)));
      bits.fill(log + 1 - w, to, (to += 1 << (w - 1)));
    });
  return { tree: { log, symbol, bits }, at };
}

function readLiterals(bytes, start, end, { log, symbol, bits }, out, from, to) {
  const r = new Backward(bytes, start, end);
  for (let i = from; i < to; i++) {
    const v = r.peek(log);
    out[i] = symbol[v];
    r.pos -= bits[v];
  }
  if (r.pos !== 0) throw bad();
}

class Unpacker {
  constructor(size) {
    this.out = new Uint8Array(size);
    this.at = 0;
  }
  room(n) {
    const need = this.at + n;
    if (need > MOST) throw new Error('The packed data is too large.');
    if (need <= this.out.length) return;
    const bigger = new Uint8Array(Math.min(MOST, Math.max(need, this.out.length * 2)));
    bigger.set(this.out.subarray(0, this.at));
    this.out = bigger;
  }
  startFrame() {
    this.first = this.at;
    this.recent = [1, 4, 8];
    this.tables = [null, null, null];
    this.tree = null;
  }
  literals(b, at, end) {
    const kind = b[at] & 3,
      form = (b[at] >> 2) & 3;
    const word = b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24);
    if (kind < 2) {
      const n = form === 1 ? (word >>> 4) & 0xfff : form === 3 ? (word >>> 4) & 0xfffff : b[at] >> 3;
      at += form === 1 ? 2 : form === 3 ? 3 : 1;
      const stop = at + (kind ? 1 : n);
      if (stop > end || n > 1 << 17) throw bad();
      return { list: kind ? new Uint8Array(n).fill(b[at]) : b.subarray(at, stop), at: stop };
    }
    const wide = form === 3 ? 18 : form === 2 ? 14 : 10,
      mask = (1 << wide) - 1;
    const n = (word >>> 4) & mask;
    const packed = form === 3 ? (word >>> 22) | (b[at + 4] << 10) : (word >>> (4 + wide)) & mask;
    at += form === 3 ? 5 : form === 2 ? 4 : 3;
    const stop = at + packed;
    if (stop > end || n > 1 << 17) throw bad();
    if (kind === 2) ({ tree: this.tree, at } = readTree(b, at, stop));
    if (!this.tree) throw bad();
    const list = new Uint8Array(n);
    if (!form) readLiterals(b, at, stop, this.tree, list, 0, n);
    else {
      const sizes = [0, 2, 4].map((k) => b[at + k] | (b[at + k + 1] << 8)),
        part = (n + 3) >> 2;
      at += 6;
      for (let k = 0; k < 4; k++) {
        const to = k < 3 ? at + sizes[k] : stop;
        if (to > stop || part * 3 > n) throw bad();
        readLiterals(b, at, to, this.tree, list, k * part, k < 3 ? (k + 1) * part : n);
        at = to;
      }
    }
    return { list, at: stop };
  }
  block(b, at, end) {
    let list;
    ({ list, at } = this.literals(b, at, end));
    let count = b[at++];
    if (count === 255) {
      count = b[at] + (b[at + 1] << 8) + 0x7f00;
      at += 2;
    } else if (count > 127) count = ((count - 128) << 8) + b[at++];
    if (at > end) throw bad();
    let used = 0;
    if (count) {
      const modes = b[at++];
      [[9, 35], [8, 31], [9, 52]].forEach(([log, most], k) => {
        const mode = (modes >> (6 - 2 * k)) & 3;
        if (mode === 0) this.tables[k] = DEFAULTS[k];
        else if (mode === 1) {
          if (b[at] > most) throw bad();
          this.tables[k] = oneState(b[at++]);
        } else if (mode === 2) ({ table: this.tables[k], at } = readTable(b, at, end, log, most));
        else if (!this.tables[k]) throw bad();
      });
      const [L, O, M] = this.tables,
        r = new Backward(b, at, end),
        recent = this.recent;
      let l = r.read(L.log),
        o = r.read(O.log),
        m = r.read(M.log);
      while (count--) {
        const code = O.symbol[o],
          value = 2 ** code + r.read(code);
        const long = ML_BASE[M.symbol[m]] + r.read(ML_BITS[M.symbol[m]]),
          fresh = LL_BASE[L.symbol[l]] + r.read(LL_BITS[L.symbol[l]]);
        // Values up to 3 stand for one of the last three distances.
        let far;
        const which = value > 3 ? 3 : value - 1 + (fresh ? 0 : 1);
        if (value > 3) far = value - 3;
        else far = which === 3 ? recent[0] - 1 : recent[which];
        if (which > 1) recent[2] = recent[1];
        if (which > 0) recent[1] = recent[0];
        recent[0] = far;
        if (count) {
          l = L.base[l] + r.read(L.bits[l]);
          m = M.base[m] + r.read(M.bits[m]);
          o = O.base[o] + r.read(O.bits[o]);
        }
        if (r.pos < 0 || used + fresh > list.length) throw bad();
        this.room(fresh + long);
        const out = this.out;
        let to = this.at;
        for (const stop = used + fresh; used < stop; ) out[to++] = list[used++];
        if (far < 1 || far > to - this.first) throw bad();
        if (far >= long) out.copyWithin(to, to - far, to - far + long);
        else for (let i = 0; i < long; i++) out[to + i] = out[to + i - far];
        this.at = to + long;
      }
      if (r.pos !== 0) throw bad();
    }
    this.add(used ? list.subarray(used) : list);
  }
  add(part) {
    this.room(part.length);
    this.out.set(part, this.at);
    this.at += part.length;
  }
}

/** The unpacked bytes of one or more frames. Throws when they are damaged. */
export function unzstd(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    end = bytes.length;
  let at = 0,
    un = null;
  while (at < end) {
    if (at + 5 > end) throw bad();
    const magic = d.getUint32(at, true);
    at += 4;
    if (magic >>> 4 === 0x184d2a5) {
      // Room for other programs' notes.
      if (at + 4 > end) throw bad();
      at += 4 + d.getUint32(at, true);
      continue;
    }
    if (magic !== 0xfd2fb528) throw bad();
    const about = bytes[at++],
      single = about & 32;
    if (about & 8) throw bad();
    if (!single) at++; // how far back it looks: everything unpacked is kept anyway
    const idSize = [0, 1, 2, 4][about & 3];
    for (let i = 0; i < idSize; i++) if (bytes[at++]) throw new Error('This data was packed with a dictionary, which cannot be read.');
    const wide = [single ? 1 : 0, 2, 4, 8][about >> 6];
    if (at + wide > end) throw bad();
    const size = wide === 8 ? Number(d.getBigUint64(at, true)) : wide === 4 ? d.getUint32(at, true) : wide === 2 ? d.getUint16(at, true) + 256 : wide ? bytes[at] : 0;
    at += wide;
    // The size is only a hint: damaged data may name any.
    un ||= new Unpacker(Math.min(size || end * 4, 1 << 26));
    un.startFrame();
    for (let last = 0; !last; ) {
      if (at + 3 > end) throw bad();
      const head = bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16),
        kind = (head >> 1) & 3,
        n = head >> 3;
      at += 3;
      last = head & 1;
      const stop = at + (kind === 1 ? 1 : n);
      if (stop > end || kind === 3 || n > 1 << 17) throw bad();
      if (kind === 0) un.add(bytes.subarray(at, stop));
      else if (kind === 1) un.add(new Uint8Array(n).fill(bytes[at]));
      else un.block(bytes, at, stop);
      at = stop;
    }
    if (about & 4) at += 4;
    if (at > end || (wide && un.at - un.first !== size)) throw bad();
  }
  return un ? un.out.subarray(0, un.at) : new Uint8Array(0);
}
