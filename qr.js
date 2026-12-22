// QR codes (ISO/IEC 18004) for links on screen: byte mode, versions 1 to 10,
// error correction level M, which survives a hand or a lamp in the way.

// For each version: error correction codewords per block, then [blocks, data codewords] groups.
const BLOCKS = [
  null,
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
  [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]],
];
export const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

export const EXP = new Uint8Array(512),
  LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
export const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** Reed-Solomon check bytes for a block. */
export function checkBytes(data, count) {
  let poly = [1];
  for (let i = 0; i < count; i++) {
    const next = [...poly, 0];
    poly.forEach((c, k) => (next[k + 1] ^= mul(c, EXP[i])));
    poly = next;
  }
  const rest = [...data, ...Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    if (lead) poly.forEach((c, k) => (rest[i + k] ^= mul(c, lead)));
  }
  return rest.slice(data.length);
}

const capacity = (version) => BLOCKS[version].slice(1).reduce((n, [blocks, size]) => n + blocks * size, 0);

function codewords(bytes, version) {
  const bits = [];
  const put = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  const room = capacity(version) * 8;
  put(0, Math.min(4, room - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((v, b) => v * 2 + b, 0));
  for (let pad = 0xec; data.length < room / 8; pad ^= 0xec ^ 0x11) data.push(pad);
  // Blocks are sent interleaved, so damage in one place is spread over all of them.
  const [check, ...groups] = BLOCKS[version];
  const blocks = [];
  let at = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) blocks.push(data.slice(at, (at += size)));
  const checks = blocks.map((b) => checkBytes(b, check));
  const out = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < check; i++) for (const c of checks) out.push(c[i]);
  return out;
}

export const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];
export function bch(value, poly, bits) {
  const top = 31 - Math.clz32(poly);
  let rest = value << top;
  for (let i = bits + top - 1; i >= top; i--) if ((rest >> i) & 1) rest ^= poly << (i - top);
  return (value << top) | rest;
}

function penalty(m) {
  const n = m.length;
  let score = 0,
    dark = 0;
  for (const get of [(a, b) => m[a][b], (a, b) => m[b][a]])
    for (let a = 0; a < n; a++) {
      let run = 1;
      let line = '';
      for (let b = 0; b < n; b++) {
        line += get(a, b) ? 1 : 0;
        if (b && get(a, b) === get(a, b - 1)) run++;
        else run = 1;
        if (run === 5) score += 3;
        else if (run > 5) score++;
      }
      for (const finder of ['10111010000', '00001011101']) for (let i = line.indexOf(finder); i >= 0; i = line.indexOf(finder, i + 1)) score += 40;
    }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (m[r][c]) dark++;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
    }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

// The fixed parts of a code: marks, timing lines and version. null is room for data.
function frame(version) {
  const n = 17 + version * 4;
  const m = Array.from({ length: n }, () => Array(n).fill(null));
  const finder = (r0, c0) => {
    for (let r = -1; r < 8; r++)
      for (let c = -1; c < 8; c++) {
        if (m[r0 + r]?.[c0 + c] === undefined) continue;
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        m[r0 + r][c0 + c] = ring !== 2 && ring < 4;
      }
  };
  finder(0, 0);
  finder(0, n - 7);
  finder(n - 7, 0);
  for (const r of ALIGN[version])
    for (const c of ALIGN[version]) {
      if (m[r][c] !== null) continue;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) m[r + y][c + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1;
    }
  for (let i = 8; i < n - 8; i++) m[6][i] = m[i][6] = i % 2 === 0;
  m[n - 8][8] = true;
  // Room for the format bits, written once the mask is known.
  const format = [];
  for (let i = 0; i < 15; i++)
    format.push([
      i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i],
      i < 8 ? [8, n - 1 - i] : [n - 15 + i, 8],
    ]);
  for (const pair of format) for (const [r, c] of pair) m[r][c] = false;
  if (version >= 7) {
    const bits = bch(version, 0x1f25, 6);
    for (let i = 0; i < 18; i++) {
      const on = ((bits >> i) & 1) === 1,
        a = Math.floor(i / 3),
        b = n - 11 + (i % 3);
      m[a][b] = m[b][a] = on;
    }
  }
  return { m, format };
}
/** Which modules of a version carry no data. */
export const functionMask = (version) => frame(version).m.map((row) => row.map((v) => v !== null));

/** Rows of true (dark) and false for a text, without the quiet border. Throws when it is too long. */
export function qrCode(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let version = 1;
  while (version <= 10 && bytes.length + (version < 10 ? 2 : 3) > capacity(version)) version++;
  if (version > 10) throw new Error('This is too long for a QR code: ' + bytes.length + ' of 213 characters. Use a shorter link.');
  const { m, format } = frame(version),
    n = m.length;
  const free = m.map((row) => row.map((v) => v === null));
  const words = codewords(bytes, version);
  let at = 0;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    const up = ((n - 1 - right) >> 1) % 2 === 0;
    for (let k = 0; k < n; k++) {
      const r = up ? n - 1 - k : k;
      for (const c of [right, right - 1])
        if (free[r][c]) {
          m[r][c] = (((words[at >> 3] ?? 0) >> (7 - (at & 7))) & 1) === 1;
          at++;
        }
    }
  }
  let best = null;
  MASKS.forEach((mask, k) => {
    const out = m.map((row, r) => row.map((v, c) => (free[r][c] ? v !== mask(r, c) : v)));
    const bits = bch(k, 0x537, 5) ^ 0x5412; // Level M is 00.
    format.forEach((pair, i) => pair.forEach(([r, c]) => (out[r][c] = ((bits >> i) & 1) === 1)));
    const score = penalty(out);
    if (!best || score < best.score) best = { score, out };
  });
  return best.out;
}
