// The outlines of vector animations (lottie-play.js): rectangles, ellipses and stars as
// curves, and the operations on them, such as drawing only a part or rounding corners.
//
// A contour is { v, i, o, c }: its points, the handles before and after each as places of
// their own, and whether it is closed.

const ROUND = 0.5519;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;

/** A path of the file, whose handles count from their points. */
export function fromFile(p, absolute = false) {
  if (!p?.v) return { v: [], i: [], o: [], c: false };
  if (absolute) return { v: p.v, i: p.i, o: p.o, c: true };
  return { v: p.v, i: p.v.map((v, k) => add(v, p.i?.[k] || [0, 0])), o: p.v.map((v, k) => add(v, p.o?.[k] || [0, 0])), c: !!p.c };
}
const reversed = (s) => {
  const from = (list) => [list[0], ...list.slice(1).reverse()];
  return { v: from(s.v), i: from(s.o), o: from(s.i), c: s.c };
};

export function rectangle([x, y], [w, h], round, backwards) {
  const l = x - w / 2,
    r = x + w / 2,
    t = y - h / 2,
    b = y + h / 2,
    q = Math.min(Math.abs(w / 2), Math.abs(h / 2), Math.max(0, round)),
    k = q * (1 - ROUND);
  let s;
  if (!q) {
    const v = [[r, t], [r, b], [l, b], [l, t]];
    s = { v, i: v, o: v, c: true };
  } else
    s = {
      v: [[r, t + q], [r, b - q], [r - q, b], [l + q, b], [l, b - q], [l, t + q], [l + q, t], [r - q, t]],
      i: [[r, t + k], [r, b - q], [r - k, b], [l + q, b], [l, b - k], [l, t + q], [l + k, t], [r - q, t]],
      o: [[r, t + q], [r, b - k], [r - q, b], [l + k, b], [l, b - q], [l, t + k], [l + q, t], [r - k, t]],
      c: true,
    };
  return backwards ? reversed(s) : s;
}

export function ellipse([x, y], [w, h], backwards) {
  const [a, b] = [w / 2, h / 2],
    [p, q] = [a * ROUND, b * ROUND];
  const s = {
    v: [[x, y - b], [x + a, y], [x, y + b], [x - a, y]],
    i: [[x - p, y - b], [x + a, y - q], [x + p, y + b], [x - a, y + q]],
    o: [[x + p, y - b], [x + a, y + q], [x - p, y + b], [x - a, y - q]],
    c: true,
  };
  return backwards ? reversed(s) : s;
}

/** A star, or a polygon without `inner`. Roundness from 0 to 1, turn in radians. */
export function star([x, y], points, turn, outer, outerRound, inner, innerRound, backwards) {
  const isStar = inner !== undefined,
    n = Math.max(0, Math.min(2000, Math.floor(points) * (isStar ? 2 : 1))),
    step = ((Math.PI * 2) / n) * (backwards ? -1 : 1),
    s = { v: [], i: [], o: [], c: true };
  for (let k = 0; k < n; k++) {
    const long = !isStar || k % 2 === 0,
      at = -Math.PI / 2 + turn + k * step,
      rad = long ? outer : inner,
      [px, py] = [rad * Math.cos(at), rad * Math.sin(at)],
      far = Math.hypot(px, py) || 1,
      reach = ((2 * Math.PI * rad) / (n * (isStar ? 2 : 4))) * (long ? outerRound : innerRound) * (backwards ? -1 : 1),
      [ox, oy] = [(py / far) * reach, (-px / far) * reach];
    s.v.push([x + px, y + py]);
    s.o.push([x + px - ox, y + py - oy]);
    s.i.push([x + px + ox, y + py + oy]);
  }
  return s;
}

// ── Parts of a curve ──

const pieces = (s) => {
  const out = [];
  for (let k = 0; k + 1 < s.v.length; k++) out.push([s.v[k], s.o[k], s.i[k + 1], s.v[k + 1]]);
  if (s.c && s.v.length > 1) out.push([s.v.at(-1), s.o.at(-1), s.i[0], s.v[0]]);
  return out;
};
const pointAt = ([a, b, c, d], t) => {
  const u = 1 - t,
    [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a[0] * p + b[0] * q + c[0] * r + d[0] * s, a[1] * p + b[1] * q + c[1] * r + d[1] * s];
};
function part([a, b, c, d], from, to) {
  const cut = (p, t) => {
    const ab = mix(p[0], p[1], t),
      bc = mix(p[1], p[2], t),
      cd = mix(p[2], p[3], t),
      l = mix(ab, bc, t),
      r = mix(bc, cd, t),
      m = mix(l, r, t);
    return [[p[0], ab, l, m], [m, r, cd, p[3]]];
  };
  let p = [a, b, c, d];
  if (to < 1) p = cut(p, to)[0];
  if (from > 0) p = cut(p, from / to)[1];
  return p;
}
const STEPS = 40;
/** How long a curve is, and which share of it lies where. */
export function measure(curve) {
  const straight = near(curve[0], curve[1]) && near(curve[2], curve[3]);
  if (straight) {
    const length = Math.hypot(curve[3][0] - curve[0][0], curve[3][1] - curve[0][1]);
    // Its handles lie on its ends, so its middle is reached evenly but its speed is not.
    return { length, at: (d) => solveEven(d / (length || 1)) };
  }
  const table = [0];
  let last = curve[0],
    length = 0;
  for (let k = 1; k <= STEPS; k++) {
    const p = pointAt(curve, k / STEPS);
    length += Math.hypot(p[0] - last[0], p[1] - last[1]);
    table.push(length);
    last = p;
  }
  return {
    length,
    at(d) {
      if (d <= 0) return 0;
      if (d >= length) return 1;
      let [lo, hi] = [0, STEPS];
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (table[m] <= d) lo = m;
        else hi = m;
      }
      return (lo + (d - table[lo]) / (table[hi] - table[lo] || 1)) / STEPS;
    },
  };
}
// The place t where 3t² - 2t³ is x.
const solveEven = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 0.5 - Math.sin(Math.asin(1 - 2 * x) / 3));

/** The point and direction a length along a contour, for words on a path. */
export function along(s) {
  const list = pieces(s).map((curve) => ({ curve, ...measure(curve) })),
    length = list.reduce((n, p) => n + p.length, 0);
  return {
    length,
    at(d) {
      if (!list.length) return { x: 0, y: 0, turn: 0 };
      if (s.c && length) d = ((d % length) + length) % length;
      let k = 0;
      while (k < list.length - 1 && d > list[k].length) d -= list[k++].length;
      const { curve, length: long, at } = list[k],
        t = at(Math.max(0, Math.min(long, d))),
        [x, y] = pointAt(curve, t),
        a = pointAt(curve, Math.max(0, t - 0.005)),
        b = pointAt(curve, Math.min(1, t + 0.005)),
        turn = Math.atan2(b[1] - a[1], b[0] - a[0]),
        over = d < 0 ? d : d > long ? d - long : 0; // Before or past an open path: straight on.
      return { x: x + Math.cos(turn) * over, y: y + Math.sin(turn) * over, turn };
    },
  };
}

function fromPieces(list) {
  const out = [];
  let s = null,
    end = null;
  for (const [a, b, c, d] of list) {
    if (!s || !near(end, a)) {
      s = { v: [a], i: [a], o: [b], c: false };
      out.push(s);
    } else s.o[s.o.length - 1] = b;
    s.v.push(d);
    s.i.push(c);
    s.o.push(d);
    end = d;
  }
  return out;
}

/** The part of some contours from one share of their length to another. `offset` moves both. */
export function trimmed(contours, start, end, offset) {
  let [a, b] = [Math.max(0, Math.min(1, start)), Math.max(0, Math.min(1, end))];
  if (a > b) [a, b] = [b, a];
  if (b - a >= 1 - 1e-6) return contours;
  if (b - a < 1e-6) return [];
  const turn = (((a + offset) % 1) + 1) % 1;
  [a, b] = [turn, turn + (b - a)];
  const windows = b > 1 ? [[a, 1], [0, b - 1]] : [[a, b]];
  const lists = contours.map((s) => pieces(s).map((curve) => ({ curve, ...measure(curve) }))),
    total = lists.flat().reduce((n, p) => n + p.length, 0),
    out = [];
  for (const [from, to] of windows) {
    let at = 0;
    for (const list of lists) {
      const kept = [];
      for (const p of list) {
        const lo = Math.max(from * total, at),
          hi = Math.min(to * total, at + p.length);
        if (hi - lo > total * 1e-7) kept.push(part(p.curve, lo <= at ? 0 : p.at(lo - at), hi >= at + p.length ? 1 : p.at(hi - at)));
        at += p.length;
      }
      out.push(...fromPieces(kept));
    }
  }
  // Around the seam of a closed outline the two ends belong together.
  if (windows.length === 2 && contours.length === 1 && contours[0].c && out.length === 2 && near(out[0].v.at(-1), out[1].v[0])) {
    const [x, y] = out;
    x.o[x.o.length - 1] = y.o[0];
    return [{ v: [...x.v, ...y.v.slice(1)], i: [...x.i, ...y.i.slice(1)], o: [...x.o, ...y.o.slice(1)], c: false }];
  }
  return out;
}

export function rounded(s, radius) {
  const n = s.v.length;
  if (radius <= 0 || n < 3) return s;
  const out = { v: [], i: [], o: [], c: s.c },
    push = (v, i, o) => (out.v.push(v), out.i.push(i), out.o.push(o));
  s.v.forEach((v, k) => {
    if ((!s.c && (k === 0 || k === n - 1)) || !near(v, s.i[k]) || !near(v, s.o[k])) return push(v, s.i[k], s.o[k]);
    const before = s.v[(k + n - 1) % n],
      after = s.v[(k + 1) % n],
      share = (p) => {
        const far = Math.hypot(p[0] - v[0], p[1] - v[1]);
        return far ? Math.min(far / 2, radius) / far : 0;
      },
      a = mix(v, before, share(before)),
      b = mix(v, after, share(after));
    push(a, a, mix(a, v, ROUND));
    push(b, mix(b, v, ROUND), b);
  });
  return out;
}

export function puckered(s, amount) {
  const n = s.v.length;
  if (!amount || !n) return s;
  const mid = [s.v.reduce((t, p) => t + p[0], 0) / n, s.v.reduce((t, p) => t + p[1], 0) / n];
  return { v: s.v.map((p) => mix(p, mid, amount)), i: s.i.map((p) => mix(p, mid, -amount)), o: s.o.map((p) => mix(p, mid, -amount)), c: s.c };
}

const normalAt = (curve, t) => {
  const a = pointAt(curve, Math.max(0, t - 0.01)),
    b = pointAt(curve, Math.min(1, t + 0.01)),
    far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[1] - a[1]) / far, -(b[0] - a[0]) / far];
};
export function zigzag(s, size, ridges, smooth) {
  const list = pieces(s),
    count = Math.max(0, Math.min(200, Math.round(ridges)));
  if (!size || !list.length) return s;
  const points = [];
  let side = 1;
  list.forEach((curve, k) => {
    for (let j = 0; j <= count; j++) {
      const t = j / (count + 1);
      let n = normalAt(curve, t);
      const before = list[k - 1] || (s.c ? list.at(-1) : null);
      if (!j && before) {
        const m = normalAt(before, 1),
          sum = [n[0] + m[0], n[1] + m[1]],
          far = Math.hypot(...sum) || 1;
        n = [sum[0] / far, sum[1] / far];
      }
      points.push([add(pointAt(curve, t), n, size * side), n, side]);
      side = -side;
    }
  });
  if (!s.c) points.push([add(s.v.at(-1), normalAt(list.at(-1), 1), size * side), normalAt(list.at(-1), 1), side]);
  const v = points.map((p) => p[0]);
  if (!smooth) return { v, i: v, o: v, c: s.c };
  const reach = (k, to) => {
    const p = points[k],
      q = points[(k + to + points.length) % points.length],
      far = Math.hypot(q[0][0] - p[0][0], q[0][1] - p[0][1]) * 0.35;
    return add(p[0], [-p[1][1], p[1][0]], far * to);
  };
  return { v, i: v.map((_, k) => reach(k, -1)), o: v.map((_, k) => reach(k, 1)), c: s.c };
}

/** A contour moved outwards (or inwards) by a distance. join: 1 pointed, 2 round, 3 cut off. */
export function moved(s, distance, join, limit = 4) {
  const list = pieces(s).filter((c) => !(near(c[0], c[3]) && near(c[0], c[1]) && near(c[2], c[3])));
  if (!distance || !list.length) return s;
  // Outwards is to the other side when the points run the other way round.
  const area = s.v.reduce((n, p, k) => {
      const q = s.v[(k + 1) % s.v.length];
      return n + p[0] * q[1] - q[0] * p[1];
    }, 0),
    d = s.c && area < 0 ? -distance : distance;
  const cuts = list.flatMap((c) => (near(c[0], c[1]) && near(c[2], c[3]) ? [c] : [0, 1, 2, 3].map((k) => part(c, k / 4, (k + 1) / 4))));
  const lines = cuts.map((c) => {
    const [n, m] = [normalAt(c, 0), normalAt(c, 1)],
      a = add(c[0], n, d),
      b = add(c[3], m, d),
      was = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) || 1,
      k = Math.hypot(b[0] - a[0], b[1] - a[1]) / was;
    return { curve: [a, add(a, [c[1][0] - c[0][0], c[1][1] - c[0][1]], k), add(b, [c[2][0] - c[3][0], c[2][1] - c[3][1]], k), b], n, m, corner: c[3] };
  });
  const out = [];
  lines.forEach((l, k) => {
    out.push(l.curve);
    const next = lines[k + 1] || (s.c ? lines[0] : null);
    if (!next || near(l.curve[3], next.curve[0])) return;
    const [a, b] = [l.curve[3], next.curve[0]],
      sum = [l.m[0] + next.n[0], l.m[1] + next.n[1]],
      far = Math.hypot(...sum),
      outward = (l.m[0] * next.n[1] - l.m[1] * next.n[0]) * d > 0;
    if (outward && far > 1e-3) {
      const tip = add(l.corner, [sum[0] / far, sum[1] / far], (2 * d) / far);
      if (join === 2) {
        const top = add(l.corner, [sum[0] / far, sum[1] / far], d);
        out.push([a, mix(a, tip, ROUND * 0.55), mix(top, tip, 0), top], [top, top, mix(b, tip, ROUND * 0.55), b]);
        return;
      }
      if (join !== 3 && 2 / far <= limit) return void out.push([a, a, tip, tip], [tip, tip, b, b]);
    }
    out.push([a, a, b, b]);
  });
  const [first] = fromPieces(out);
  if (s.c && near(first.v[0], first.v.at(-1))) {
    first.i[0] = first.i.at(-1);
    for (const key of ['v', 'i', 'o']) first[key].pop();
  }
  return { ...first, c: s.c };
}

/** Draws contours into a Path2D, moved by a matrix [a, b, c, d, e, f]. */
export function trace(path, contours, m) {
  const x = m ? (p) => m[0] * p[0] + m[2] * p[1] + m[4] : (p) => p[0],
    y = m ? (p) => m[1] * p[0] + m[3] * p[1] + m[5] : (p) => p[1];
  for (const s of contours) {
    const n = s.v.length;
    if (!n) continue;
    path.moveTo(x(s.v[0]), y(s.v[0]));
    const line = (k, to) => path.bezierCurveTo(x(s.o[k]), y(s.o[k]), x(s.i[to]), y(s.i[to]), x(s.v[to]), y(s.v[to]));
    for (let k = 1; k < n; k++) line(k - 1, k);
    if (s.c) {
      line(n - 1, 0);
      path.closePath();
    }
  }
}
