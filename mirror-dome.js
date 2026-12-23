// A dome lit by one projector through a mirror ball (or a quarter of one): the
// projector shines on the mirror, and the mirror spreads the light over the
// dome. The mirror becomes the output's 3D model, and every spot on it carries
// the part of the domemaster that its light lands on.
import { domeUv, lookAt } from './model3d.js';

const RAD = Math.PI / 180;
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export const MIRROR_DEFAULTS = { dome: 6, mirror: 0.6, at: 180, away: 2.8, height: 0, throwFrom: 1.6, lens: -0.2, throwRatio: 1.8 };

/**
 * Metres, from the middle of the dome's edge: dome and mirror are diameters,
 * `at` the direction of the mirror (0 is the front), `away` its distance and
 * `height` its height; the projector stands `throwFrom` from the mirror
 * towards the middle, with its lens at height `lens`. Returns the mirror as a
 * mesh, the projector and the share of the dome that gets light, or null when
 * the projector cannot see the mirror.
 */
export function mirrorDome({ dome, mirror, at, away, height, throwFrom, lens, throwRatio, aspect = 1.6, cover = 180 }) {
  const out = [Math.sin(at * RAD), 0, Math.cos(at * RAD)],
    centre = add([0, height, 0], out, away),
    from = add([0, lens, 0], out, away - throwFrom),
    radius = mirror / 2,
    far = Math.hypot(...add(from, centre, -1));
  if (!(far > radius * 1.05) || Math.hypot(...centre) + radius > dome) return null;
  const front = unit(add(from, centre, -1)),
    side = unit(cross([0, 1, 0], front)),
    up = cross(front, side),
    limit = Math.acos(radius / far) * 0.995,
    rings = 60,
    spokes = 120;
  const points = [],
    uvs = [],
    lit = new Set();
  for (let r = 0; r <= rings; r++)
    for (let s = 0; s < spokes; s++) {
      const a = (r / rings) * limit,
        b = (s / spokes) * 2 * Math.PI,
        n = front.map((v, i) => v * Math.cos(a) + (side[i] * Math.cos(b) + up[i] * Math.sin(b)) * Math.sin(a)),
        p = add(centre, n, radius),
        d = unit(add(p, from, -1)),
        ray = add(d, n, -2 * dot(d, n));
      // Where the ray leaves the ball that the dome is the top half of.
      const half = dot(p, ray),
        rest = half * half - dot(p, p) + (dome / 2) ** 2,
        hit = rest > 0 ? add(p, ray, -half + Math.sqrt(rest)) : null;
      const uv = hit && hit[1] >= 0 ? domeUv(hit, cover) : null;
      points.push(p);
      uvs.push(uv);
      if (uv) lit.add(Math.floor((Math.atan2(hit[0], hit[2]) / Math.PI + 1) * 18) + '/' + Math.min(8, Math.floor((hit[1] / (dome / 2)) * 9)));
    }
  const faces = [],
    corners = [];
  for (let r = 0; r < rings; r++)
    for (let s = 0; s < spokes; s++) {
      const [i, j] = [r * spokes + s, r * spokes + ((s + 1) % spokes)];
      for (const f of [[i, i + spokes, j], [j, i + spokes, j + spokes]]) {
        if (!f.every((v) => uvs[v])) continue;
        faces.push(f);
        corners.push(f.map((v) => uvs[v]));
      }
    }
  if (!faces.length) return null;
  return { mesh: { points, faces, uvs: corners }, camera: lookAt(from, centre, { zoom: throwRatio * aspect }), lit: Math.min(1, lit.size / (36 * 9)) };
}
