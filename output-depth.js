// Per-output settings beyond the warp: rotation, blend curve and black-level
// lift, frame rate cap, frame delay, a colour LUT, a painted mask picture and a
// smooth mesh. Pure functions; projection.js draws with them.

export const ROTATIONS = [0, 90, 180, 270];
export const MAX_DELAY_FRAMES = 12;
export const MAX_FPS_CAP = 120;
export const MAX_LUT_SIZE = 33;
export const MAX_MASK_PICTURE = 400000; // characters of data URL
export const EDGE_NAMES = ['left', 'right', 'top', 'bottom'];
export const neutralBlend = () => ({ gamma: 2.2, curve: 1, lift: 0 });

const num = (v, low, high) => Number.isFinite(v) && v >= low && v <= high;

// The share of the light this projector gives at t (0 at its outer edge, 1 at
// the inner end of the overlap). share(t) + share(1 - t) is always 1.
export function blendShare(t, curve = 1) {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 0.5 * (2 * x) ** curve : 1 - 0.5 * (2 - 2 * x) ** curve;
}
// How much black covers the picture at t: the share, in the signal's gamma.
export const blendAlpha = (t, { gamma = 2.2, curve = 1 } = {}) => 1 - blendShare(t, curve) ** (1 / gamma);

// Where projectors overlap, their black glow adds up. Lifting the black of the
// single-coverage areas to match hides the brighter bands in dark scenes.
// lift is the signal level of one projector's black; returns the unit
// rectangles to add light to, with the signal level for each.
export function blackLift(feather, { lift = 0, gamma = 2.2 } = {}) {
  if (!lift) return [];
  const { left, right, top, bottom } = feather;
  const most = (left || right ? 2 : 1) * (top || bottom ? 2 : 1);
  if (most === 1) return [];
  const spans = (a, b) =>
    [
      [0, a, 2],
      [a, 1 - b, 1],
      [1 - b, 1, 2],
    ].filter(([from, to]) => to - from > 1e-9);
  const out = [];
  for (const [x0, x1, nx] of spans(left, right))
    for (const [y0, y1, ny] of spans(top, bottom)) {
      const extra = most / (nx * ny) - 1;
      if (extra > 0) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, level: Math.min(1, lift * extra ** (1 / gamma)) });
    }
  return out;
}

// Turning the picture moves its corners round the output's four corner pins.
export function placedCorners(corners, rotate = 0) {
  const k = Math.round(rotate / 90) % 4;
  return corners.map((_, i) => corners[(i + k) % 4]);
}
export const quarterTurn = (rotate = 0) => rotate % 180 !== 0;

// ---- Perspective ----

const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// The 3x3 perspective matrix that sends the unit square to four corners.
export function squareToQuad(corners) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners;
  const dx1 = x1 - x2,
    dx2 = x3 - x2,
    dy1 = y1 - y2,
    dy2 = y3 - y2,
    dx = x0 - x1 + x2 - x3,
    dy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (!det) return identity;
  const g = (dx * dy2 - dx2 * dy) / det,
    h = (dx1 * dy - dx * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
export function project(m, [x, y]) {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

// ---- Colour LUTs (.cube) ----

const toBase64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
export function lutBytes(lut) {
  const s = atob(lut.data),
    out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Reads a 1D or 3D .cube file into { name, size, data }: an RGB byte cube with
// red changing fastest, at most MAX_LUT_SIZE points per axis.
export function parseCube(text, fileName = 'LUT') {
  let size1 = 0,
    size3 = 0,
    name = fileName.replace(/\.cube$/i, '');
  const low = [0, 0, 0],
    high = [1, 1, 1],
    rows = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const [key, ...rest] = line.split(/\s+/);
    if (key === 'TITLE') name = line.slice(5).trim().replace(/^"|"$/g, '') || name;
    else if (key === 'LUT_3D_SIZE') size3 = Number(rest[0]);
    else if (key === 'LUT_1D_SIZE') size1 = Number(rest[0]);
    else if (key === 'DOMAIN_MIN' || key === 'DOMAIN_MAX')
      rest.slice(0, 3).forEach((v, i) => ((key === 'DOMAIN_MIN' ? low : high)[i] = Number(v)));
    else if (key === 'LUT_1D_INPUT_RANGE' || key === 'LUT_3D_INPUT_RANGE') {
      low.fill(Number(rest[0]));
      high.fill(Number(rest[1]));
    } else if (/^[-+.\d]/.test(key)) {
      const v = [key, ...rest].slice(0, 3).map(Number);
      if (v.length !== 3 || !v.every(Number.isFinite)) throw new Error('That LUT has a line that is not three numbers.');
      rows.push(v);
    }
  }
  const size = size3 || size1;
  if (!Number.isInteger(size) || size < 2 || (size3 ? size > 129 : size > 65536))
    throw new Error('That file has no usable LUT size.');
  if (rows.length !== (size3 ? size ** 3 : size)) throw new Error('That LUT has the wrong number of colours for its size.');
  if (!low.every((v, i) => Number.isFinite(v) && high[i] > v)) throw new Error('That LUT has an invalid input range.');
  const n = Math.min(MAX_LUT_SIZE, size3 || MAX_LUT_SIZE),
    data = new Uint8Array(n ** 3 * 3);
  const place = (step, axis) => {
    const v = Math.min(1, Math.max(0, (step / (n - 1) - low[axis]) / (high[axis] - low[axis]))) * (size - 1);
    const i = Math.min(size - 2, Math.floor(v));
    return [i, v - i];
  };
  let at = 0;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const p = [place(r, 0), place(g, 1), place(b, 2)];
        for (let c = 0; c < 3; c++) {
          let v = 0;
          if (size3) {
            for (let k = 0; k < 8; k++) {
              const bits = [k & 1, (k >> 1) & 1, k >> 2];
              const w = bits.reduce((m, on, a) => m * (on ? p[a][1] : 1 - p[a][1]), 1);
              if (w) v += w * rows[p[0][0] + bits[0] + (p[1][0] + bits[1] + (p[2][0] + bits[2]) * size) * size][c];
            }
          } else v = rows[p[c][0]][c] * (1 - p[c][1]) + rows[p[c][0] + 1][c] * p[c][1];
          data[at++] = Math.round(Math.min(1, Math.max(0, v)) * 255);
        }
      }
  return { name: name.slice(0, 80), size: n, data: toBase64(data) };
}

function cleanLut(lut) {
  if (
    !lut ||
    typeof lut.name !== 'string' ||
    !Number.isInteger(lut.size) ||
    !num(lut.size, 2, MAX_LUT_SIZE) ||
    typeof lut.data !== 'string' ||
    lut.data.length !== Math.ceil(lut.size ** 3) * 4 ||
    !/^[A-Za-z0-9+/]+$/.test(lut.data) ||
    (lut.amount !== undefined && !num(lut.amount, 0, 1))
  )
    throw new Error('Invalid output LUT.');
  return {
    name: lut.name.slice(0, 80),
    size: lut.size,
    data: lut.data,
    ...(lut.amount === undefined || lut.amount === 1 ? {} : { amount: lut.amount }),
  };
}

// Only settings that differ from the defaults are kept, so older shows and
// their fixtures stay byte-for-byte the same.
export function normalizeDepth(o) {
  const out = {};
  if (o.rotate) {
    if (!ROTATIONS.includes(o.rotate)) throw new Error('Invalid output rotation.');
    out.rotate = o.rotate;
  }
  if (o.fps) {
    if (!num(o.fps, 1, MAX_FPS_CAP)) throw new Error('Invalid output frame rate.');
    out.fps = o.fps;
  }
  if (o.delay) {
    if (!Number.isInteger(o.delay) || !num(o.delay, 0, MAX_DELAY_FRAMES)) throw new Error('Invalid output frame delay.');
    out.delay = o.delay;
  }
  if (o.smooth) {
    if (o.smooth !== true) throw new Error('Invalid mesh smoothing.');
    out.smooth = true;
  }
  if (o.blend) {
    const b = { ...neutralBlend(), ...o.blend };
    if (!num(b.gamma, 1, 4) || !num(b.curve, 1, 6) || !num(b.lift, 0, 0.5)) throw new Error('Invalid edge blend curve.');
    if (b.gamma !== 2.2 || b.curve !== 1 || b.lift) out.blend = { gamma: b.gamma, curve: b.curve, lift: b.lift };
  }
  if (o.lut) out.lut = cleanLut(o.lut);
  if (o.cameraDots) {
    // Where the camera saw the four lining-up dots (surface-tracking.js).
    if (!Array.isArray(o.cameraDots) || o.cameraDots.length !== 4 || !o.cameraDots.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => num(v, 0, 1))))
      throw new Error('Invalid camera alignment.');
    out.cameraDots = o.cameraDots.map((p) => [...p]);
  }
  if (o.maskPicture) {
    if (
      typeof o.maskPicture !== 'string' ||
      o.maskPicture.length > MAX_MASK_PICTURE ||
      !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(o.maskPicture)
    )
      throw new Error('Invalid mask picture.');
    out.maskPicture = o.maskPicture;
    if (o.maskFollows) out.maskFollows = true;
  }
  return out;
}

// ---- Smooth mesh ----

// A Catmull-Rom surface through the mesh nodes, `steps` cells per original
// cell. Edge tangents are mirrored so a straight mesh stays exactly straight.
export function smoothMesh(points, columns, rows, steps) {
  const at = (c, r) => {
    const cc = Math.min(columns - 1, Math.max(0, c)),
      rr = Math.min(rows - 1, Math.max(0, r));
    if (cc !== c) {
      const a = at(cc, r),
        b = at(cc + (c < 0 ? 1 : -1), r);
      return [2 * a[0] - b[0], 2 * a[1] - b[1]];
    }
    if (rr !== r) {
      const a = points[rr * columns + c],
        b = points[(rr + (r < 0 ? 1 : -1)) * columns + c];
      return [2 * a[0] - b[0], 2 * a[1] - b[1]];
    }
    return points[r * columns + c];
  };
  const weights = (t) => {
    const t2 = t * t,
      t3 = t2 * t;
    return [(-t + 2 * t2 - t3) / 2, (2 - 5 * t2 + 3 * t3) / 2, (t + 4 * t2 - 3 * t3) / 2, (t3 - t2) / 2];
  };
  const nx = (columns - 1) * steps + 1,
    ny = (rows - 1) * steps + 1,
    out = [];
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const c = Math.min(columns - 2, Math.floor(i / steps)),
        r = Math.min(rows - 2, Math.floor(j / steps));
      const wx = weights(i / steps - c),
        wy = weights(j / steps - r);
      let x = 0,
        y = 0;
      for (let b = 0; b < 4; b++)
        for (let a = 0; a < 4; a++) {
          const w = wx[a] * wy[b];
          if (!w) continue;
          const p = at(c + a - 1, r + b - 1);
          x += w * p[0];
          y += w * p[1];
        }
      out.push([x, y]);
    }
  return { points: out, columns: nx, rows: ny };
}

// ---- Editing many points ----

// How strongly a point moves with the grabbed one: 1 at it, 0 at `radius`,
// eased in between (soft selection).
export function softWeight(distance, radius) {
  if (!(radius > 0)) return distance < 1e-9 ? 1 : 0;
  const t = Math.max(0, 1 - distance / radius);
  return t * t * (3 - 2 * t);
}
// Moves point `index` by [dx, dy]; `chosen` points move with it fully and the
// others by their soft weight.
export function movePoints(points, index, [dx, dy], { chosen = new Set(), radius = 0 } = {}) {
  const group = chosen.has(index) ? chosen : new Set([index]);
  return points.map((p, i) => {
    let w = group.has(i) ? 1 : 0;
    if (!w && radius > 0) for (const g of group) w = Math.max(w, softWeight(Math.hypot(p[0] - points[g][0], p[1] - points[g][1]), radius));
    return w ? [p[0] + dx * w, p[1] + dy * w].map((v) => Math.min(1, Math.max(0, v))) : [...p];
  });
}
