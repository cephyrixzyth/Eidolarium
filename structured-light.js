// Camera calibration with Gray-code structured light. The projector shows
// stripe patterns (each with its inverse); a camera watching the wall records
// them, and every camera pixel learns which projector position lit it. Picking
// where the picture should sit in the camera's view then gives the mesh warp
// directly: each mesh node goes to the projector position the camera saw there.
//
// Everything is in unit coordinates (0..1) so camera and projector sizes do not
// matter. Pure functions; the capture loop lives in auto-calibrate.js.

export const CODE_BITS = 9; // 512 stripes across, 512 down

export const gray = (i) => i ^ (i >> 1);
export function grayDecode(g) {
  let i = g;
  for (let shift = 1; shift < 32; shift <<= 1) i ^= i >> shift;
  return i;
}

// White and black first (the per-pixel thresholds), then each bit of x and of y,
// most significant first, each followed by its inverse.
export function patternList(bits = CODE_BITS) {
  const list = [{ kind: 'white' }, { kind: 'black' }];
  for (const axis of ['x', 'y'])
    for (let bit = bits - 1; bit >= 0; bit--) list.push({ axis, bit, inv: false }, { axis, bit, inv: true });
  return list;
}

// Draws one pattern onto a 2D context of size w x h.
export function drawPattern(ctx, w, h, p, bits = CODE_BITS) {
  ctx.fillStyle = p.kind === 'white' ? '#fff' : '#000';
  ctx.fillRect(0, 0, w, h);
  if (p.kind) return;
  const levels = 1 << bits,
    size = p.axis === 'x' ? w : h;
  ctx.fillStyle = '#fff';
  // Runs of equal bits become one rectangle each.
  let start = -1;
  for (let i = 0; i <= levels; i++) {
    const on = i < levels && (((gray(i) >> p.bit) & 1) === 1) !== p.inv;
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      const a = Math.floor((start * size) / levels),
        b = Math.ceil((i * size) / levels);
      if (p.axis === 'x') ctx.fillRect(a, 0, b - a, h);
      else ctx.fillRect(0, a, w, b - a);
      start = -1;
    }
  }
}

// Luminance (0..255) of an RGBA image.
export function luminance(rgba) {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++)
    out[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return out;
}

// frames: one luminance array per patternList() entry, all camera-sized.
// Returns per camera pixel the projector position (x, y in 0..1), NaN where
// the projector was not seen clearly.
export function decode(frames, { bits = CODE_BITS, minContrast = 24 } = {}) {
  const [white, black] = frames,
    n = white.length,
    levels = 1 << bits;
  const x = new Float32Array(n).fill(NaN),
    y = new Float32Array(n).fill(NaN);
  let seen = 0;
  for (let i = 0; i < n; i++) {
    if (white[i] - black[i] < minContrast) continue;
    let gx = 0,
      gy = 0,
      clear = true;
    for (let k = 0; k < bits; k++) {
      const bit = bits - 1 - k;
      const px = frames[2 + 2 * k][i],
        nx = frames[3 + 2 * k][i],
        py = frames[2 + 2 * bits + 2 * k][i],
        ny = frames[3 + 2 * bits + 2 * k][i];
      // The coarse bits must be clear; fine bits blurred by the camera are
      // still read, they only add noise the solver averages out.
      if (k < 3 && (Math.abs(px - nx) < minContrast / 3 || Math.abs(py - ny) < minContrast / 3)) {
        clear = false;
        break;
      }
      if (px > nx) gx |= 1 << bit;
      if (py > ny) gy |= 1 << bit;
    }
    if (!clear) continue;
    x[i] = (grayDecode(gx) + 0.5) / levels;
    y[i] = (grayDecode(gy) + 0.5) / levels;
    seen++;
  }
  return { x, y, seen, coverage: seen / n };
}

// Projector position seen at camera point (cu, cv) in unit camera coordinates:
// the median of the clear pixels within `radius` camera pixels.
export function sampleDecoded(dec, width, height, cu, cv, radius = 3) {
  const cx = Math.round(cu * (width - 1)),
    cy = Math.round(cv * (height - 1)),
    xs = [],
    ys = [];
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const px = cx + dx,
        py = cy + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = py * width + px;
      if (Number.isNaN(dec.x[i])) continue;
      xs.push(dec.x[i]);
      ys.push(dec.y[i]);
    }
  if (xs.length < Math.max(3, (radius * radius) / 2)) return null;
  const median = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  return [median(xs), median(ys)];
}

const bilinear = ([a, b, c, d], u, v) =>
  [0, 1].map((k) => (1 - v) * ((1 - u) * a[k] + u * b[k]) + v * ((1 - u) * d[k] + u * c[k]));

// The camera quad (top left, top right, bottom right, bottom left) that shows
// the whole projected picture: the camera points that saw the projector's corners.
export function projectorQuad(dec, width, height, inset = 0.03) {
  const targets = [
    [inset, inset],
    [1 - inset, inset],
    [1 - inset, 1 - inset],
    [inset, 1 - inset],
  ];
  const best = targets.map(() => ({ d: Infinity, at: null }));
  // A coarse scan is plenty to find the corners.
  const step = Math.max(1, Math.round(Math.min(width, height) / 160));
  for (let py = 0; py < height; py += step)
    for (let px = 0; px < width; px += step) {
      const i = py * width + px;
      if (Number.isNaN(dec.x[i])) continue;
      targets.forEach(([tx, ty], k) => {
        const d = (dec.x[i] - tx) ** 2 + (dec.y[i] - ty) ** 2;
        if (d < best[k].d) best[k] = { d, at: [px / (width - 1), py / (height - 1)] };
      });
    }
  return best.every((b) => b.at) ? best.map((b) => b.at) : null;
}

// The mesh: node (u, v) of the picture goes to the projector position the camera
// saw at the matching point of the chosen camera quad.
export function solveMesh(dec, width, height, quad, columns, rows, radius = 3) {
  const mesh = [],
    missing = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      const [cu, cv] = bilinear(quad, c / (columns - 1), r / (rows - 1));
      const p = sampleDecoded(dec, width, height, cu, cv, radius);
      if (!p) missing.push([c, r]);
      mesh.push(p ? p.map((v) => Math.min(1, Math.max(0, v))) : [NaN, NaN]);
    }
  return { mesh, missing };
}
