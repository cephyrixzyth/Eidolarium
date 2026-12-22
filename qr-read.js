// Reads a QR code (versions 1 to 10, every correction level) out of a camera
// picture: finds the three corner marks, straightens the perspective, corrects
// damage and decodes the text. Used where the browser has no reader of its own.
import { ALIGN, EXP, LOG, MASKS, bch, functionMask, mul } from './qr.js';

// Correction codewords per block and blocks, for the levels L, M, Q, H.
const LEVELS = [
  null,
  [7, 1, 10, 1, 13, 1, 17, 1], [10, 1, 16, 1, 22, 1, 28, 1], [15, 1, 26, 1, 18, 2, 22, 2], [20, 1, 18, 2, 26, 2, 16, 4], [26, 1, 24, 2, 18, 4, 22, 4],
  [18, 2, 16, 4, 24, 4, 28, 4], [20, 2, 18, 4, 18, 6, 26, 5], [24, 2, 22, 4, 22, 6, 26, 6], [30, 2, 22, 5, 20, 8, 24, 8], [18, 4, 26, 5, 24, 8, 28, 8],
];
const WORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
// The two level bits of the format, as an index into LEVELS.
const LEVEL_OF = [1, 0, 3, 2];

/** Corrects a block of Reed-Solomon codewords in place. False when it is beyond repair. */
export function correct(block, checks) {
  const n = block.length,
    syndromes = [];
  for (let i = 0; i < checks; i++) syndromes.push(block.reduce((s, b) => mul(s, EXP[i]) ^ b, 0));
  if (syndromes.every((s) => !s)) return true;
  // Berlekamp-Massey: the polynomial whose roots are the places of the errors.
  let locator = [1],
    before = [1],
    size = 0,
    gap = 1,
    was = 1;
  for (let i = 0; i < checks; i++) {
    let d = syndromes[i];
    for (let k = 1; k <= size; k++) d ^= mul(locator[k] || 0, syndromes[i - k]);
    if (!d) {
      gap++;
      continue;
    }
    const kept = [...locator],
      f = EXP[(LOG[d] + 255 - LOG[was]) % 255];
    before.forEach((c, k) => (locator[k + gap] = (locator[k + gap] || 0) ^ mul(c, f)));
    for (let k = 0; k < locator.length; k++) locator[k] ||= 0;
    if (2 * size <= i) {
      size = i + 1 - size;
      before = kept;
      was = d;
      gap = 1;
    } else gap++;
  }
  if (size * 2 > checks) return false;
  const value = (poly, x) => poly.reduceRight((s, c) => mul(s, x) ^ c, 0);
  const wrong = [];
  for (let i = 0; i < 255; i++) if (value(locator, EXP[i]) === 0) wrong.push((255 - i) % 255);
  if (wrong.length !== size) return false;
  const evaluator = Array.from({ length: checks }, (_, i) => locator.reduce((s, c, k) => (k <= i ? s ^ mul(c, syndromes[i - k]) : s), 0));
  const slope = locator.map((c, k) => (k % 2 ? c : 0)).slice(1);
  for (const power of wrong) {
    const at = n - 1 - power;
    if (at < 0) return false;
    const inverse = EXP[(255 - power) % 255],
      below = value(slope, inverse);
    if (!below) return false;
    block[at] ^= mul(EXP[power], mul(value(evaluator, inverse), EXP[255 - LOG[below]]));
  }
  return Array.from({ length: checks }, (_, i) => block.reduce((s, b) => mul(s, EXP[i]) ^ b, 0)).every((s) => !s);
}

function readText(data, version) {
  let at = 0;
  const take = (n) => {
    let v = 0;
    for (; n > 0; n--, at++) v = v * 2 + ((data[at >> 3] >> (7 - (at & 7))) & 1);
    return v;
  };
  const room = data.length * 8,
    LETTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  const bytes = [];
  const say = (s) => bytes.push(...new TextEncoder().encode(s));
  const long = version >= 10;
  while (room - at >= 4) {
    const mode = take(4);
    if (!mode) break;
    if (mode === 1) {
      let n = take(long ? 12 : 10);
      for (; n >= 3; n -= 3) say(String(take(10)).padStart(3, '0'));
      if (n) say(String(take(n === 2 ? 7 : 4)).padStart(n, '0'));
    } else if (mode === 2) {
      let n = take(long ? 11 : 9);
      for (; n >= 2; n -= 2) {
        const v = take(11);
        say((LETTERS[Math.floor(v / 45)] || '') + (LETTERS[v % 45] || ''));
      }
      if (n) say(LETTERS[take(6)] || '');
    } else if (mode === 4) {
      const n = take(long ? 16 : 8);
      if (n * 8 > room - at) return null;
      for (let i = 0; i < n; i++) bytes.push(take(8));
    } else if (mode === 7) {
      take(8); // which alphabet; nearly always UTF-8
    } else return null;
    if (at > room) return null;
  }
  const all = Uint8Array.from(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(all);
  } catch {
    return new TextDecoder('latin1').decode(all);
  }
}

/** The text of a grid of dark (true) and light modules, or null. */
export function decodeGrid(m) {
  const n = m.length,
    version = (n - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 10) return null;
  let format = null;
  for (let copy = 0; copy < 2; copy++) {
    let bits = 0;
    for (let i = 0; i < 15; i++) {
      const [r, c] = copy ? (i < 8 ? [8, n - 1 - i] : [n - 15 + i, 8]) : i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i];
      if (m[r][c]) bits |= 1 << i;
    }
    for (let v = 0; v < 32; v++) {
      let x = bits ^ (bch(v, 0x537, 5) ^ 0x5412),
        off = 0;
      for (; x; x &= x - 1) off++;
      if (off <= 3 && (!format || off < format.off)) format = { v, off };
    }
  }
  if (!format) return null;
  const level = LEVEL_OF[format.v >> 3],
    mask = MASKS[format.v & 7],
    fixed = functionMask(version);
  const words = new Uint8Array(WORDS[version]);
  let at = 0;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    const up = ((n - 1 - right) >> 1) % 2 === 0;
    for (let k = 0; k < n; k++) {
      const r = up ? n - 1 - k : k;
      for (const c of [right, right - 1])
        if (!fixed[r][c]) {
          if (at < words.length * 8 && m[r][c] !== mask(r, c)) words[at >> 3] |= 128 >> (at & 7);
          at++;
        }
    }
  }
  const checks = LEVELS[version][level * 2],
    count = LEVELS[version][level * 2 + 1],
    room = words.length - checks * count,
    short = Math.floor(room / count),
    longer = room % count;
  const blocks = Array.from({ length: count }, () => []);
  let i = 0;
  for (let k = 0; k <= short; k++) blocks.forEach((b, j) => (k < short || j >= count - longer) && b.push(words[i++]));
  for (let k = 0; k < checks; k++) for (const b of blocks) b.push(words[i++]);
  if (!blocks.every((b) => correct(b, checks))) return null;
  return readText(blocks.flatMap((b) => b.slice(0, b.length - checks)), version);
}

// Dark where a point is darker than its surroundings, so shadows do not matter.
function darkness(gray, w, h) {
  const sums = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + (row += gray[y * w + x]);
  const dark = new Uint8Array(w * h),
    r = Math.max(8, Math.round(Math.min(w, h) / 10));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      const mean = (sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      dark[y * w + x] = gray[y * w + x] < mean * 0.94 - 3 ? 1 : 0;
    }
  return dark;
}

// Corner marks: dark, light, three dark, light, dark, in a row and in a column.
function findMarks(dark, w, h) {
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? dark[y * w + x] : -1);
  const fits = (runs) => {
    const unit = (runs[0] + runs[1] + runs[2] + runs[3] + runs[4]) / 7;
    return unit >= 1 && Math.abs(runs[2] - 3 * unit) < 1.5 * unit && [0, 1, 3, 4].every((k) => Math.abs(runs[k] - unit) < 0.75 * unit + 0.4) ? unit : 0;
  };
  // The middle and module size of a mark along one direction through (x, y).
  const across = (x, y, dx, dy) => {
    const half = (sign) => {
      const runs = [0, 0, 0];
      let k = sign > 0 ? 1 : 0,
        part = 0;
      for (;; k++) {
        const v = at(x + sign * k * dx, y + sign * k * dy);
        if (v < 0) return part === 2 ? { runs } : null;
        if (v !== (part === 1 ? 0 : 1)) {
          if (++part > 2) return { runs };
        }
        runs[part]++;
      }
    };
    const a = half(-1),
      b = half(1);
    if (!a || !b) return null;
    const unit = fits([a.runs[2], a.runs[1], a.runs[0] + b.runs[0], b.runs[1], b.runs[2]]);
    return unit ? { unit, shift: (b.runs[0] - a.runs[0] + 1) / 2 } : null;
  };
  const marks = [];
  for (let y = 1; y < h; y += 2) {
    let runs = [0, 0, 0, 0, 0],
      last = 0;
    for (let x = 0; x <= w; x++) {
      const v = x < w ? dark[y * w + x] : 1 - last;
      if (v === last) {
        runs[4]++;
        continue;
      }
      if (last === 1 && fits(runs)) {
        const cx = Math.floor(x - runs[4] - runs[3] - runs[2] / 2);
        const down = across(cx, y, 0, 1);
        const side = down && across(cx, Math.round(y + down.shift), 1, 0);
        if (side && Math.max(down.unit, side.unit) < 1.8 * Math.min(down.unit, side.unit)) {
          const mark = { x: cx + side.shift, y: y + down.shift, unit: (down.unit + side.unit) / 2, seen: 1 };
          const same = marks.find((m) => Math.hypot(m.x - mark.x, m.y - mark.y) < 2.5 * m.unit);
          if (same) {
            const k = same.seen++;
            for (const f of ['x', 'y', 'unit']) same[f] = (same[f] * k + mark[f]) / (k + 1);
          } else marks.push(mark);
        }
      }
      runs = [runs[1], runs[2], runs[3], runs[4], 1];
      last = v;
    }
  }
  return marks.sort((a, b) => b.seen - a.seen).slice(0, 8);
}

// The projective map that takes four points of the grid to four of the picture.
function mapping(from, to) {
  const rows = [];
  from.forEach(([x, y], i) => {
    const [u, v] = to[i];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[p][c])) p = r;
    [rows[c], rows[p]] = [rows[p], rows[c]];
    if (Math.abs(rows[c][c]) < 1e-9) return null;
    for (let r = 0; r < 8; r++)
      if (r !== c) {
        const f = rows[r][c] / rows[c][c];
        for (let k = c; k < 9; k++) rows[r][k] -= f * rows[c][k];
      }
  }
  const [a, b, c, d, e, f, g, i] = rows.map((r, k) => r[8] / r[k]);
  return (x, y) => {
    const z = g * x + i * y + 1;
    return [(a * x + b * y + c) / z, (d * x + e * y + f) / z];
  };
}

function tryMarks(dark, w, h, corner, right, down) {
  const unit = (corner.unit + right.unit + down.unit) / 3;
  const wide = (Math.hypot(right.x - corner.x, right.y - corner.y) + Math.hypot(down.x - corner.x, down.y - corner.y)) / 2 / unit + 7;
  const guess = Math.round((wide - 17) / 4);
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? dark[(y | 0) * w + (x | 0)] : 0);
  for (const version of [guess, guess - 1, guess + 1]) {
    if (version < 1 || version > 10) continue;
    const n = 17 + 4 * version;
    const three = [[3.5, 3.5], [n - 3.5, 3.5], [3.5, n - 3.5]],
      seen = [[corner.x, corner.y], [right.x, right.y], [down.x, down.y]];
    const flat = [right.x + down.x - corner.x, right.y + down.y - corner.y];
    const fourths = [[[n - 3.5, n - 3.5], flat]];
    if (version > 1) {
      // The small mark near the fourth corner says how the code leans away.
      const k = ALIGN[version].at(-1) + 0.5,
        part = (k - 3.5) / (n - 7);
      const near = [corner.x + part * (right.x + down.x - 2 * corner.x), corner.y + part * (right.y + down.y - 2 * corner.y)];
      const ux = [(right.x - corner.x) / (n - 7), (right.y - corner.y) / (n - 7)],
        uy = [(down.x - corner.x) / (n - 7), (down.y - corner.y) / (n - 7)];
      let best = null;
      for (let dy = -5; dy <= 5; dy += 0.34)
        for (let dx = -5; dx <= 5; dx += 0.34) {
          const px = near[0] + ux[0] * dx + uy[0] * dy,
            py = near[1] + ux[1] * dx + uy[1] * dy;
          let score = 0;
          for (let r = -2; r <= 2; r++)
            for (let c = -2; c <= 2; c++) if (at(px + ux[0] * c + uy[0] * r, py + ux[1] * c + uy[1] * r) === (Math.max(Math.abs(r), Math.abs(c)) === 1 ? 0 : 1)) score++;
          score -= Math.hypot(dx, dy) * 0.05;
          if (!best || score > best.score) best = { score, spots: [[px, py]] };
          else if (score > best.score - 0.4) best.spots.push([px, py]);
        }
      if (best.score > 20) {
        const mean = [0, 1].map((i) => best.spots.reduce((s, p) => s + p[i], 0) / best.spots.length);
        fourths.unshift([[k, k], mean], [[k, k], best.spots[0]]);
      }
    }
    for (const [grid, spot] of fourths) {
      const map = mapping([...three, grid], [...seen, spot]);
      if (!map) continue;
      const m = Array.from({ length: n }, (_, r) =>
        Array.from({ length: n }, (_, c) => {
          const [x, y] = map(c + 0.5, r + 0.5);
          return at(x, y) === 1;
        }));
      const text = decodeGrid(m);
      if (text !== null) return text;
    }
  }
  return null;
}

/** The text of a QR code in a grey picture (one byte a pixel), or null. */
export function readQr(gray, w, h) {
  const dark = darkness(gray, w, h),
    marks = findMarks(dark, w, h);
  for (let a = 0; a < marks.length; a++)
    for (let b = a + 1; b < marks.length; b++)
      for (let c = b + 1; c < marks.length; c++) {
        const three = [marks[a], marks[b], marks[c]];
        const units = three.map((m) => m.unit);
        if (Math.max(...units) > 1.7 * Math.min(...units)) continue;
        // The corner is the mark opposite the longest side.
        const far = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
        const sides = [far(three[1], three[2]), far(three[0], three[2]), far(three[0], three[1])];
        const k = sides.indexOf(Math.max(...sides));
        const corner = three[k];
        let [right, down] = three.filter((_, i) => i !== k);
        const legs = [far(corner, right), far(corner, down)];
        if (Math.max(...legs) > 2 * Math.min(...legs)) continue;
        if ((right.x - corner.x) * (down.y - corner.y) - (right.y - corner.y) * (down.x - corner.x) < 0) [right, down] = [down, right];
        // The other way round reads a code in a mirrored picture.
        const text = tryMarks(dark, w, h, corner, right, down) ?? tryMarks(dark, w, h, corner, down, right);
        if (text !== null) return text;
      }
  return null;
}
