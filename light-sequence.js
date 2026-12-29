// Light sequence files (.fseq): the finished channel levels of a light show, frame by
// frame, as sequencing programs write them for their players. Versions 1 and 2, plain or
// packed with zstd or zlib. Only the part being played is unpacked.
export const MAX_UNIVERSES = 128;
export const OPTIONS_KEY = 'eidolarium.light-sequences.v1';
const HEADER = 1 << 20; // the longest header that is read
const PIECE = 1 << 20; // bytes of plain frames read at once

/** The header: { channels, frames, step, media, by, packing, blocks, spans, data }. */
export function readSequenceHeader(bytes, size = bytes.length) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
  if (bytes.length < 28 || !/^[PF]SEQ$/.test(text(0, 4))) throw new Error('This is not a light sequence file (.fseq).');
  const data = d.getUint16(4, true),
    major = bytes[7],
    channels = d.getUint32(10, true),
    step = bytes[18] || 50;
  let frames = d.getUint32(14, true);
  if (major !== 1 && major !== 2) throw new Error('This is version ' + major + ' of the format. Versions 1 and 2 can be read.');
  if (!channels || !frames || data > bytes.length || data < 28) throw new Error('This light sequence is empty or damaged.');
  let at = 28,
    packing = 0;
  const blocks = [],
    spans = [];
  if (major === 2) {
    packing = bytes[20] & 15;
    if (packing > 2) throw new Error('This light sequence is packed in a way that cannot be read.');
    at = 32;
    const count = ((bytes[20] & 0xf0) << 4) | bytes[21];
    let from = data;
    for (let i = 0; i < count && at + 8 <= data; i++, at += 8) {
      const first = d.getUint32(at, true),
        length = d.getUint32(at + 4, true);
      // Writers leave unused places in the table empty.
      if (length) blocks.push({ first, from, to: Math.min(size, (from += length)) });
    }
    if (blocks.some((b, i) => b.first < (blocks[i - 1]?.first ?? 0) || b.to <= b.from) || (blocks.length && blocks[0].first)) throw new Error('This light sequence is damaged.');
    const u24 = (k) => bytes[k] | (bytes[k + 1] << 8) | (bytes[k + 2] << 16);
    let index = 0;
    for (let i = 0; i < bytes[22] && at + 6 <= data; i++, at += 6) {
      spans.push({ start: u24(at), length: u24(at + 3), index });
      index += u24(at + 3);
    }
  }
  if (packing && !blocks.length) blocks.push({ first: 0, from: data, to: size });
  if (!packing) {
    frames = Math.min(frames, Math.floor((size - data) / channels));
    if (!frames) throw new Error('This light sequence ends before its first frame.');
    const each = Math.max(1, Math.floor(PIECE / channels));
    blocks.length = 0;
    for (let f = 0; f < frames; f += each) blocks.push({ first: f, from: data + f * channels, to: data + Math.min(frames, f + each) * channels });
  }
  if (!spans.length) spans.push({ start: 0, length: channels, index: 0 });
  const out = { channels, frames, step, packing, blocks, spans, data, media: '', by: '' };
  while (at + 4 < data) {
    const n = d.getUint16(at, true);
    if (n < 5 || at + n > data) break;
    const value = text(at + 4, n - 4).replace(/\0.*$/s, '');
    if (text(at + 2, 2) === 'mf') out.media = value.split(/[\\/]/).pop();
    if (text(at + 2, 2) === 'sp') out.by = value;
    at += n;
  }
  return out;
}

async function unpack(bytes, packing) {
  if (packing === 1) return (await import('./vendor/fzstd-0.1.1.mjs')).decompress(bytes);
  if (packing === 2) return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  return bytes;
}

/** Opens a file. frame(n) is its levels, or null while that part is still being read. */
export async function openSequence(file, { onError = () => {} } = {}) {
  const read = async (from, to) => new Uint8Array(await file.slice(from, to).arrayBuffer());
  const info = readSequenceHeader(await read(0, HEADER), file.size);
  const parts = new Map(); // number of the block → its frames, or a promise of them
  const { blocks, channels, frames, packing } = info;
  const load = (k) => {
    if (!blocks[k]) return null;
    let part = parts.get(k);
    if (!part) {
      part = read(blocks[k].from, blocks[k].to)
        .then((b) => unpack(b, packing))
        .then((b) => parts.has(k) && parts.set(k, b))
        .catch((e) => {
          parts.set(k, new Uint8Array(0));
          onError(e);
        });
      parts.set(k, part);
    }
    return part;
  };
  const blockOf = (n) => {
    let lo = 0,
      hi = blocks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (blocks[mid].first <= n) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  return {
    ...info,
    seconds: (frames * info.step) / 1000,
    frame(n) {
      const k = blockOf(n);
      // This part and the next stay unpacked.
      for (const old of parts.keys()) if (old !== k && old !== k + 1) parts.delete(old);
      const part = load(k);
      load(k + 1);
      if (!(part instanceof Uint8Array)) return null;
      const at = (n - blocks[k].first) * channels;
      return at + channels <= part.length ? part.subarray(at, at + channels) : null;
    },
    /** Resolves once frame(n) can be given. */
    ready: async (n) => void (await load(blockOf(n))),
  };
}

export function cleanOptions(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  const whole = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d);
  return {
    universe: whole(o.universe, 0, 63999, 1),
    size: whole(o.size, 3, 512, 510),
    skip: whole(o.skip, 0, 16777215, 0), // channels of the file before the first one sent
    instead: o.instead === true,
    repeat: o.repeat === true,
    offset: whole(o.offset, -10000, 10000, 0), // ms by which the lights run ahead
  };
}

/** Lays the levels of one frame over the universes that go out. Returns how many channels found a place. */
export function mixFrame(universes, levels, spans, { universe, size, skip = 0, instead = false }, master = 1) {
  let placed = 0;
  for (const span of spans)
    for (let i = Math.max(0, skip - span.start); i < span.length; i++) {
      const c = span.start + i - skip,
        u = Math.floor(c / size);
      if (u >= MAX_UNIVERSES) break;
      let data = universes.get(universe + u);
      if (!data) {
        if (universes.size >= MAX_UNIVERSES) break;
        universes.set(universe + u, (data = new Uint8Array(512)));
      }
      const v = Math.round((levels[span.index + i] || 0) * master),
        at = c % size;
      data[at] = instead ? v : Math.max(data[at], v);
      placed++;
    }
  return placed;
}

/** "Jingle bells 1:30" → { name, from: 90 }; "off" → { off: true }. names: what there is. */
export function readOrder(text, names) {
  const t = String(text).trim();
  if (/^(off|stop)$/i.test(t)) return { off: true };
  const find = (n) => names.find((x) => x.toLowerCase() === n.toLowerCase());
  if (find(t)) return { name: find(t), from: 0 };
  const m = /^(.+?)\s+(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(t);
  return m && find(m[1]) ? { name: find(m[1]), from: Number(m[2] || 0) * 60 + Number(m[3]) } : null;
}

/** Plays one sequence at a time against a clock in milliseconds. */
export function createSequencePlayer({ onEnd = () => {} } = {}) {
  let show = null,
    from = 0, // the clock at the first frame
    options = cleanOptions(null),
    last = null; // the frame shown now, kept while the next part is still being read
  return {
    get playing() {
      return !!show;
    },
    get show() {
      return show;
    },
    get last() {
      return last;
    },
    set options(o) {
      options = cleanOptions(o);
    },
    seconds: (now) => (show ? Math.max(0, now - from) / 1000 : 0),
    start(next, now, seconds = 0) {
      show = next;
      from = now - seconds * 1000;
      last = null;
    },
    stop() {
      show = last = null;
    },
    /** Adds the lights of this moment. */
    mix(universes, now, master = 1) {
      if (!show) return false;
      let n = Math.floor((now - from + options.offset) / show.step);
      if (n >= show.frames) {
        if (!options.repeat) {
          this.stop();
          onEnd();
          return false;
        }
        from += show.frames * show.step * Math.floor(n / show.frames);
        n %= show.frames;
      }
      const levels = show.frame(Math.max(0, n));
      if (levels) last = levels;
      if (last) mixFrame(universes, last, show.spans, options, master);
      return true;
    },
  };
}
