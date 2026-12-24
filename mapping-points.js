// The draggable points of one projector output, as positions on the output (0 to
// 1, y down): its four corners, then every surface. The XR workspace and the
// phone remote move them by number. Pure functions; projection.js applies them.
import { placedCorners, project, squareToQuad } from './output-depth.js';
import { cleanSurface, followArrays, isPath, MAX_PATH, MAX_SURFACES, newSurface } from './surfaces.js';

const CORNERS = 'Output corners';
const matrixOf = (output) => squareToQuad(placedCorners(output.corners, output.rotate));
const nodesOf = (s) => (isPath(s) ? s.path.map((n) => n.p) : s.corners);

export function mappingTargets(output) {
  const m = matrixOf(output);
  return [
    { name: CORNERS, points: output.corners.map((p) => [...p]), closed: true },
    ...(output.model ? [] : (output.surfaces ?? [])).map((s, i) => ({
      name: s.name || 'Surface ' + (i + 1),
      points: nodesOf(s).map((p) => project(m, p)),
      closed: s.shape !== 'line',
      ...(s.locked || s.hidden ? { locked: true } : {}),
    })),
  ];
}

const inverse = ([a, b, c, d, e, f, g, h, i]) => {
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
};

// A new surface through points on the output, as traced by hand: { surfaces }, or
// null when it cannot be one. Four corners that bulge outwards are a rectangle
// with its picture straightened into it, from the top left; the rest is a drawn shape.
export function tracedSurface(output, points) {
  const all = output.surfaces ?? [];
  if (output.model || all.length >= MAX_SURFACES || !Array.isArray(points) || points.length < 3 || points.length > MAX_PATH || !points.flat().every(Number.isFinite)) return null;
  const back = inverse(matrixOf(output)), fresh = (more) => {
    try {
      return cleanSurface({ ...newSurface(more.path ? 'path' : 'quad', all.length), ...more });
    } catch {
      return null;
    }
  };
  let on = points.map((p) => project(back, p));
  const turn = on.reduce((sum, [x, y], i) => sum + x * on[(i + 1) % on.length][1] - on[(i + 1) % on.length][0] * y, 0);
  if (Math.abs(turn) < 1e-5) return null;
  if (turn < 0) on = on.reverse();
  const first = on.reduce((best, [x, y], i) => (x + y < on[best][0] + on[best][1] ? i : best), 0);
  on = [...on.slice(first), ...on.slice(0, first)];
  const made = (on.length === 4 && fresh({ corners: on })) || fresh({ path: on.map((p) => ({ p })) });
  return made && { surfaces: [...all, made] };
}

// One point moved: { corners } or { surfaces } to put on the output, or null
// when that point does not exist, is locked, or would fold the shape.
export function movedPoint(output, target, index, [x, y], validQuad) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (target === 0) {
    if (!output.corners[index]) return null;
    const corners = output.corners.map((p, i) => (i === index ? [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))] : [...p]));
    return validQuad(corners) ? { corners } : null;
  }
  const s = output.model ? null : output.surfaces?.[target - 1];
  if (!s || s.locked || s.hidden || !nodesOf(s)[index]) return null;
  const p = project(inverse(matrixOf(output)), [x, y]);
  let next;
  if (isPath(s)) {
    const from = s.path[index].p, shift = (v) => [v[0] + p[0] - from[0], v[1] + p[1] - from[1]];
    next = { ...s, path: s.path.map((n, i) => (i !== index ? n : { p, ...(n.in ? { in: shift(n.in) } : {}), ...(n.out ? { out: shift(n.out) } : {}) })) };
  } else next = { ...s, corners: s.corners.map((q, i) => (i === index ? p : q)) };
  try {
    const clean = cleanSurface(next);
    return { surfaces: followArrays(output.surfaces, output.surfaces.map((q, i) => (i === target - 1 ? clean : q))).map((q) => (q === clean || output.surfaces.includes(q) ? q : cleanSurface(q))) };
  } catch {
    return null;
  }
}
