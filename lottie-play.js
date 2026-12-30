// Plays vector animations (Lottie) on a canvas: layers, shapes, words from outlines in the
// file, masks and mattes, one moment at a time. No code in a file is ever carried out.
import { along, ellipse, fromFile, measure, moved, puckered, rectangle, rounded, star, trace, trimmed, zigzag } from './lottie-shapes.js';

const RAD = Math.PI / 180;
const DEEPEST = 32;
const BLENDS = ['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter', 'hard-light'];
const list = (v) => (Array.isArray(v) ? v : []);

// ── Matrices [a, b, c, d, e, f], as the canvas has them ──
const ONE = [1, 0, 0, 1, 0, 0];
const times = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const turned = (r) => {
  const [c, s] = [Math.cos(r), Math.sin(r)];
  return [c, s, -s, c, 0, 0];
};
function placed(p, turn, skew, axis, s, a) {
  let m = [1, 0, 0, 1, p[0], p[1]];
  if (turn) m = times(m, turned(turn * RAD));
  if (skew) m = times(times(times(m, turned(-axis * RAD)), [1, 0, Math.tan(-skew * RAD), 1, 0, 0]), turned(axis * RAD));
  return times(times(m, [s[0] / 100, 0, 0, s[1] / 100, 0, 0]), [1, 0, 0, 1, -a[0], -a[1]]);
}

// ── Values that change over time ──

/** The easing curve through (0, 0), two handles and (1, 1). */
function easing(x1, y1, x2, y2) {
  if (x1 === y1 && x2 === y2) return (x) => x;
  const at = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let k = 0; k < 6; k++) {
      const slope = 3 * (1 - 3 * x2 + 3 * x1) * t * t + 2 * (3 * x2 - 6 * x1) * t + 3 * x1;
      if (Math.abs(slope) < 1e-5) break;
      t -= (at(x1, x2, t) - x) / slope;
    }
    if (!(t >= 0 && t <= 1) || Math.abs(at(x1, x2, t) - x) > 1e-4) {
      let [lo, hi] = [0, 1];
      for (let k = 0; k < 30; k++) {
        t = (lo + hi) / 2;
        if (at(x1, x2, t) < x) lo = t;
        else hi = t;
      }
    }
    return at(y1, y2, t);
  };
}
/** Whether a file was written before a version, for what the format did differently then. */
function before(doc, ...than) {
  const own = String(doc.v || '100').split('.').map(Number),
    k = than.findIndex((v, n) => (own[n] || 0) !== v);
  return k >= 0 && (own[k] || 0) < than[k];
}
/** A copy of a very old file, put as later ones put it. */
function modern(doc) {
  doc = structuredClone(doc);
  const [closing, counting, plain] = [[4, 4, 18], [4, 1, 9], [4, 4, 14]].map((v) => before(doc, ...v));
  const values = (k) => list(k).some((x) => x?.t !== undefined) ? k.flatMap((x) => [x.s, x.e]).filter(Boolean) : [k];
  const shapes = (items) => {
    for (const it of list(items)) {
      if (it.ty === 'gr') shapes(it.it);
      else if (it.ty === 'sh' && closing) for (const v of values(it.ks?.k)) [v].flat()[0].c = !!it.closed; // Said beside the outline.
      else if ((it.ty === 'fl' || it.ty === 'st') && counting) for (const v of values(it.c?.k)) v.forEach((x, n) => (v[n] = x / 255)); // Colours counted to 255.
    }
  };
  for (const layers of [doc.layers, ...list(doc.assets).map((a) => a.layers)])
    for (const l of list(layers)) {
      if (l.ty === 4) shapes(l.shapes);
      if (l.ty === 5 && plain && l.t?.d && !Array.isArray(l.t.d.k)) l.t.d = { k: [{ s: l.t.d, t: 0 }] };
    }
  return doc;
}
// A curve whose handles lie on the line between its ends goes straight from one to the other.
const straight = ([a, p, q, b]) => [p, q].every((h) => Math.abs((b[0] - a[0]) * (h[1] - a[1]) - (b[1] - a[1]) * (h[0] - a[0])) < 0.001);
const num = (v, k, or) => (Array.isArray(v) ? (v[k] ?? v[0] ?? or) : (v ?? or));
const eases = (key, size) => Array.from({ length: size }, (_, k) => easing(num(key.o?.x, k, 0), num(key.o?.y, k, 0), num(key.i?.x, k, 1), num(key.i?.y, k, 1)));
const between = (a, b, k) => a + (b - a) * k;
function mixPath(a, b, k) {
  if (!a || !b || a.v.length !== b.v.length) return k < 1 ? a : b;
  const l = (x, y) => x.map((p, n) => [between(p[0], y[n][0], k), between(p[1], y[n][1], k)]);
  return { v: l(a.v, b.v), i: l(a.i, b.i), o: l(a.o, b.o), c: a.c };
}

/** A setting of the file as a function of the frame. `kind`: 'number', 'list' or 'path'. `fixed` tells that it never changes. */
function setting(raw, kind, or, slots) {
  if (raw?.sid && slots?.[raw.sid]?.p) raw = slots[raw.sid].p;
  const read =
    kind === 'path' ? (v) => fromFile(Array.isArray(v) ? v[0] : v)
    : kind === 'number' ? (v) => Number(Array.isArray(v) ? v[0] : v) || 0
    : (v) => (Array.isArray(v) ? v.map((x) => Number(x) || 0) : [Number(v) || 0]);
  const still = (value) => Object.assign(() => value, { fixed: true });
  if (raw === undefined || raw === null || raw.k === undefined) return still(typeof raw === 'number' || Array.isArray(raw) ? read(raw) : or);
  const keys = raw.k;
  if (!(Array.isArray(keys) && keys.length && typeof keys[0] === 'object' && keys[0] && 't' in keys[0])) return still(read(keys));
  const steps = keys.map((key, n) => {
    const next = keys[n + 1],
      s = key.s ?? keys[n - 1]?.e ?? next?.s,
      e = next ? (next.s ?? key.e ?? s) : s,
      a = read(s),
      b = read(e);
    const step = { t: key.t, to: next?.t ?? Infinity, a, b, hold: key.h === 1 || !next };
    if (step.hold) return step;
    const curved = kind === 'list' && Array.isArray(key.to) && Array.isArray(key.ti) && [...key.to, ...key.ti].some((v) => v);
    step.ease = eases(key, kind === 'list' && !curved && Array.isArray(key.o?.x) ? Math.min(a.length, key.o.x.length) : 1);
    if (curved) {
      step.curve = [a, [a[0] + key.to[0], a[1] + key.to[1]], [b[0] + key.ti[0], b[1] + key.ti[1]], b];
      if ((a[0] !== b[0] || a[1] !== b[1]) && straight(step.curve)) step.curve = [a, a, b, b];
      step.long = measure(step.curve);
    }
    return step;
  });
  let was = 0,
    seen = NaN,
    value;
  const get = (f) => {
    if (f === seen) return value;
    seen = f;
    if (f <= steps[0].t) return (value = steps[0].a);
    let k = steps[was].t <= f ? was : 0;
    while (steps[k].to <= f) k++;
    was = k;
    const s = steps[k];
    if (s.hold) return (value = s.a);
    const x = (f - s.t) / (s.to - s.t || 1);
    if (kind === 'number') value = between(s.a, s.b, s.ease[0](x));
    else if (kind === 'path') value = mixPath(s.a, s.b, s.ease[0](x));
    else if (s.curve) {
      const share = s.ease[0](x);
      if (share < 0 || share > 1) {
        // Before or past its curve: straight on.
        const [p, q] = share < 0 ? [s.curve[0], s.curve[1]] : [s.curve[2], s.curve[3]],
          far = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1,
          over = (share < 0 ? share : share - 1) * s.long.length;
        value = (share < 0 ? s.a : s.b).map((v, n) => (n < 2 ? v + ((q[n] - p[n]) / far) * over : v));
      } else {
        const t = s.long.at(share * s.long.length),
          u = 1 - t;
        value = [0, 1].map((n) => u * u * u * s.curve[0][n] + 3 * u * u * t * s.curve[1][n] + 3 * u * t * t * s.curve[2][n] + t * t * t * s.curve[3][n]);
        if (s.a.length > 2) value.push(between(s.a[2], s.b[2] ?? s.a[2], share));
      }
    } else value = s.a.map((v, n) => between(v, s.b[n] ?? v, s.ease[Math.min(n, s.ease.length - 1)](x)));
    return value;
  };
  get.last = steps.at(-1).t;
  get.direction = (f) => {
    const s = steps.findLast((x) => x.t <= f) || steps[0],
      side = s.to < Infinity ? [f, Math.min(f + 0.5, s.to)] : [f - 0.5, f];
    const [a, b] = side.map((x) => get(x).slice());
    return a[0] === b[0] && a[1] === b[1] ? 0 : Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;
  };
  return get;
}

/** The place, size and turn of a layer or group. */
function movement(ks, slots, auto) {
  ks ||= {};
  const get = (key, kind, or) => setting(ks[key], kind, or, slots),
    split = ks.p?.s && ks.p.x,
    a = get('a', 'list', [0, 0]),
    p = split ? null : get('p', 'list', [0, 0]),
    [x, y] = split ? [setting(ks.p.x, 'number', 0, slots), setting(ks.p.y, 'number', 0, slots)] : [],
    s = get('s', 'list', [100, 100]),
    solid = !ks.r && ['rx', 'ry', 'or', 'rz'].some((k) => ks[k]),
    r = get(ks.r ? 'r' : 'rz', 'number', 0),
    rx = get('rx', 'number', 0),
    ry = get('ry', 'number', 0),
    or = get('or', 'list', [0, 0, 0]),
    sk = get('sk', 'number', 0),
    sa = get('sa', 'number', 0),
    parts = [a, ...(split ? [x, y] : [p]), s, r, rx, ry, or, sk, sa],
    fixed = parts.every((v) => v.fixed) && !auto;
  let seen = NaN,
    m;
  const matrix = (f) => {
    if (f === seen || (fixed && m)) return m;
    seen = f;
    const at = split ? [x(f), y(f)] : p(f),
      size = s(f),
      wide = size.length > 1 ? size : [size[0], size[0]],
      turn = r(f) + (auto && p?.direction ? p.direction(f) : 0);
    if (!solid || !(rx(f) || ry(f) || or(f).some((v) => v))) return (m = placed(at, turn, sk(f), sa(f), wide, a(f)));
    // Turned in space and seen from straight ahead: what lies deeper is not smaller.
    let q = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const spin = (n, deg) => {
      const [c, d] = [Math.cos(deg * RAD), Math.sin(deg * RAD)],
        w = [[1, 0, 0, 0, c, -d, 0, d, c], [c, 0, d, 0, 1, 0, -d, 0, c], [c, -d, 0, d, c, 0, 0, 0, 1]][n];
      q = q.map((_, k) => [0, 1, 2].reduce((sum, j) => sum + q[k - (k % 3) + j] * w[j * 3 + (k % 3)], 0));
    };
    const [ox, oy, oz] = or(f);
    for (const [n, deg] of [[0, ox], [1, oy], [2, oz], [0, rx(f)], [1, ry(f)], [2, turn]]) if (deg) spin(n, deg);
    return (m = times([q[0], q[3], q[1], q[4], at[0], at[1]], placed([0, 0], 0, sk(f), sa(f), wide, a(f))));
  };
  return { matrix, fixed, opacity: get('o', 'number', 100) };
}

const paint = (c, alpha) => 'rgba(' + [0, 1, 2].map((k) => Math.round(Math.max(0, Math.min(1, c[k] || 0)) * 255)).join() + ',' + Math.max(0, Math.min(1, alpha)) + ')';

/** The colour stops of a gradient: colours first, then places where it is see-through. */
function stopsOf(raw, count, alpha) {
  const colours = [],
    clear = [];
  for (let k = 0; k < count; k++) colours.push([raw[k * 4], raw.slice(k * 4 + 1, k * 4 + 4)]);
  for (let k = count * 4; k + 1 < raw.length; k += 2) clear.push([raw[k], [raw[k + 1]]]);
  const at = (stops, x) => {
    const n = stops.findIndex((s) => s[0] >= x);
    if (n < 0) return stops.at(-1)[1];
    if (n === 0) return stops[0][1];
    const [a, b] = [stops[n - 1], stops[n]],
      k = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 1;
    return a[1].map((v, j) => between(v, b[1][j], k));
  };
  if (!clear.length) return colours.map(([x, c]) => [x, paint(c, alpha)]);
  // At a place with two stops both stay, so that hard edges stay hard.
  const all = [...colours.map((s, n) => [s[0], n, s[1], at(clear, s[0])]), ...clear.map((s, n) => [s[0], n, at(colours, s[0]), s[1]])];
  return all.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([x, , c, a]) => [x, paint(c, a[0] * alpha)]);
}

// ── Shapes ──

function compilePaint(it, slots) {
  const get = (raw, kind, or) => setting(raw, kind, or, slots),
    line = it.ty === 'st' || it.ty === 'gs',
    gradient = it.ty === 'gf' || it.ty === 'gs';
  const all = { o: get(it.o, 'number', 100) };
  if (gradient) Object.assign(all, { s: get(it.s, 'list', [0, 0]), e: get(it.e, 'list', [0, 0]), g: get(it.g?.k, 'list', []), h: get(it.h, 'number', 0), a: get(it.a, 'number', 0) });
  else all.c = get(it.c, 'list', [0, 0, 0]);
  if (line) all.w = get(it.w, 'number', 1);
  const dashes = line ? list(it.d).map((d) => [d.n, get(d.v, 'number', 0)]) : [];
  return {
    line, fixed: Object.values(all).every((v) => v.fixed) && dashes.every((d) => d[1].fixed),
    rule: it.r === 2 ? 'evenodd' : 'nonzero', blend: BLENDS[it.bm] || BLENDS[0],
    cap: ['butt', 'butt', 'round', 'square'][it.lc] || 'round', join: ['miter', 'miter', 'round', 'bevel'][it.lj] || 'round', miter: it.ml || 4,
    /** Everything about it at a frame. */
    at(f) {
      const out = { alpha: all.o(f) / 100 };
      if (line) {
        out.width = Math.max(0, all.w(f));
        if (dashes.length) {
          out.dash = dashes.filter((d) => d[0] !== 'o').map((d) => Math.max(0, d[1](f)));
          out.shift = dashes.find((d) => d[0] === 'o')?.[1](f) || 0;
          if (!out.dash.some((d) => d > 0)) out.dash = null;
        }
      }
      if (!gradient) out.c = all.c(f);
      else Object.assign(out, { from: all.s(f), to: all.e(f), stops: all.g(f), count: it.g?.p || 0, round: it.t === 2, h: all.h(f), a: all.a(f) });
      return out;
    },
  };
}
function brush(g, p, alpha) {
  if (p.c) return paint(p.c, alpha * p.alpha);
  const [a, b] = [p.from, p.to];
  let fill;
  if (p.round) {
    const r = Math.hypot(b[0] - a[0], b[1] - a[1]),
      turn = Math.atan2(b[1] - a[1], b[0] - a[0]) + p.a * RAD,
      far = Math.max(-0.99, Math.min(0.99, p.h / 100)) * r;
    fill = g.createRadialGradient(a[0] + Math.cos(turn) * far, a[1] + Math.sin(turn) * far, 0, a[0], a[1], r);
  } else fill = g.createLinearGradient(a[0], a[1], b[0], b[1]);
  let last = 0;
  for (const [x, c] of stopsOf(p.stops, p.count, alpha * p.alpha)) {
    last = Math.max(last, Math.min(1, x || 0));
    fill.addColorStop(last, c);
  }
  return fill;
}

// Every kind of item in a group. Each gives act(nodes, frame): adds to what lies above it in the
// file, or changes it. A node is { contours }, { group, nodes, m, alpha } or { paint, set }.
function compileItems(items, slots, depth = 0) {
  if (depth > DEEPEST) return { fixed: true, nodes: () => [] };
  const acts = [];
  let fixed = true,
    transform = null;
  const get = (raw, kind, or) => {
    const v = setting(raw, kind, or, slots);
    fixed &&= !!v.fixed;
    return v;
  };
  const shape = (make) => acts.push((nodes, f) => nodes.push({ contours: make(f) }));
  const change = (make) =>
    acts.push((nodes, f) => {
      const shapes = [],
        go = (all) => all.forEach((n) => (n.contours ? shapes.includes(n) || shapes.push(n) : n.nodes && go(n.nodes)));
      go(nodes);
      make(shapes, f);
    });
  const each = (one) => change((shapes, f) => {
    const act = one(f);
    if (act) for (const s of shapes) s.contours = s.contours.map(act);
  });
  for (const it of list(items)) {
    if (!it || it.hd) continue;
    if (it.ty === 'gr') {
      const inner = compileItems(it.it, slots, depth + 1);
      fixed &&= inner.fixed;
      acts.push((nodes, f) => nodes.push(inner.group(f)));
    } else if (it.ty === 'tr') {
      transform = movement(it, slots);
      fixed &&= transform.fixed && !!transform.opacity.fixed;
    } else if (it.ty === 'sh') {
      const path = get(it.ks, 'path', null);
      shape((f) => (path(f)?.v.length ? [path(f)] : []));
    } else if (it.ty === 'rc') {
      const [p, s, r] = [get(it.p, 'list', [0, 0]), get(it.s, 'list', [0, 0]), get(it.r, 'number', 0)];
      shape((f) => [rectangle(p(f), s(f), r(f), it.d === 3)]);
    } else if (it.ty === 'el') {
      const [p, s] = [get(it.p, 'list', [0, 0]), get(it.s, 'list', [0, 0])];
      shape((f) => [ellipse(p(f), s(f), it.d === 3)]);
    } else if (it.ty === 'sr') {
      const [p, pt, r, or, os] = [get(it.p, 'list', [0, 0]), get(it.pt, 'number', 5), get(it.r, 'number', 0), get(it.or, 'number', 0), get(it.os, 'number', 0)],
        [ir, is] = it.sy === 2 ? [] : [get(it.ir, 'number', 0), get(it.is, 'number', 0)];
      shape((f) => [star(p(f), pt(f), r(f) * RAD, or(f), os(f) / 100, ir?.(f), is && is(f) / 100, it.d === 3)]);
    } else if (['fl', 'st', 'gf', 'gs'].includes(it.ty)) {
      const p = compilePaint(it, slots);
      fixed &&= p.fixed;
      // A line or colour takes the shapes above it, also those that a later item adds to them.
      acts.push((nodes, f) => nodes.push({ paint: p, set: p.at(f), of: nodes.slice() }));
    } else if (it.ty === 'tm') {
      const [s, e, o] = [get(it.s, 'number', 0), get(it.e, 'number', 100), get(it.o, 'number', 0)];
      change((shapes, f) => {
        const [a, b, c] = [s(f) / 100, e(f) / 100, o(f) / 360];
        if (it.m !== 2 || shapes.length < 2) for (const x of shapes) x.contours = trimmed(x.contours, a, b, c);
        else {
          // One after another: as if all were one long line.
          const whole = shapes.map((x) => x.contours.reduce((n, k) => n + along(k).length, 0)),
            total = whole.reduce((n, v) => n + v, 0);
          let [lo, hi] = [Math.min(a, b), Math.max(a, b)].map((v) => Math.max(0, Math.min(1, v)));
          if (hi - lo >= 1 || !total) return;
          const turn = (((lo + c) % 1) + 1) % 1;
          [lo, hi] = [turn, turn + hi - lo];
          let at = 0;
          shapes.forEach((x, k) => {
            const own = whole[k] / total,
              from = at,
              contours = x.contours;
            at += own;
            x.contours = !own ? [] : [[lo, Math.min(1, hi)], [0, hi - 1]].flatMap(([p, q]) => {
              const [u, v] = [Math.max(0, (p - from) / own), Math.min(1, (q - from) / own)];
              return v > u ? trimmed(contours, u, v, 0) : [];
            });
          });
        }
      });
    } else if (it.ty === 'rd') {
      const r = get(it.r, 'number', 0);
      each((f) => r(f) > 0 && ((s) => rounded(s, r(f))));
    } else if (it.ty === 'pb') {
      const a = get(it.a, 'number', 0);
      each((f) => a(f) && ((s) => puckered(s, a(f) / 100)));
    } else if (it.ty === 'zz') {
      const [s, r, pt] = [get(it.s, 'number', 0), get(it.r, 'number', 0), get(it.pt, 'number', 1)];
      each((f) => s(f) && ((c) => zigzag(c, s(f), r(f), pt(f) === 2)));
    } else if (it.ty === 'op') {
      const [a, ml] = [get(it.a, 'number', 0), get(it.ml, 'number', 4)];
      each((f) => a(f) && ((c) => moved(c, a(f), it.lj, ml(f))));
    } else if (it.ty === 'rp') {
      const [c, o] = [get(it.c, 'number', 1), get(it.o, 'number', 0)],
        tr = it.tr || {},
        [a, p, s, r, so, eo] = [get(tr.a, 'list', [0, 0]), get(tr.p, 'list', [0, 0]), get(tr.s, 'list', [100, 100]), get(tr.r, 'number', 0), get(tr.so, 'number', 100), get(tr.eo, 'number', 100)];
      acts.push((nodes, f) => {
        const count = Math.max(0, Math.min(1000, Math.ceil(c(f)))),
          own = nodes.splice(0),
          copies = [];
        for (let k = 0; k < count; k++) {
          const n = k + o(f),
            [px, py] = p(f),
            [ax, ay] = a(f),
            size = s(f).map((v) => 100 * Math.pow(Math.abs(v / 100), n) * (v < 0 && Math.round(n) % 2 ? -1 : 1)),
            m = times([1, 0, 0, 1, ax + px * n, ay + py * n], placed([0, 0], r(f) * n, 0, 0, size, [ax, ay]));
          copies.push({ nodes: own, m, alpha: between(so(f), eo(f), count > 1 ? k / (count - 1) : 0) / 100 });
        }
        // The first copy lies on top unless the file says otherwise.
        nodes.push(...(it.m === 2 ? copies.reverse() : copies));
      });
    }
  }
  const nodes = (f) => {
    const out = [];
    for (const act of acts) act(out, f);
    return out;
  };
  return { fixed, nodes, group: (f) => ({ nodes: nodes(f), m: transform ? transform.matrix(f) : ONE, alpha: transform ? Math.max(0, Math.min(1, transform.opacity(f) / 100)) : 1 }) };
}

/** The outlines a paint covers as one path, seen from the group of the paint. */
function pathOf(nodes) {
  const path = new Path2D();
  const go = (all, m) => {
    for (const n of all) {
      if (n.contours) trace(path, n.contours, m);
      else if (n.nodes) go(n.nodes, m ? times(m, n.m) : n.m);
    }
  };
  go(nodes, null);
  return path;
}
const paints = (nodes) => nodes.reduce((n, x) => n + (x.paint ? 1 : x.nodes ? paints(x.nodes) : 0), 0);

// ── Words, from outlines in the file ──

const SPACE = /\s|\u0003/;
function compileText(layer, doc, slots) {
  const chars = new Map(list(doc.chars).map((c) => [c.ch + '|' + c.fFamily + '|' + c.style, c])),
    fonts = new Map(list(doc.fonts?.list).map((f) => [f.fName, f])),
    keys = list(layer.t?.d?.k),
    outlines = new Map(),
    get = (raw, kind, or) => setting(raw, kind, or, slots);
  const animators = list(layer.t?.a).map(({ s = {}, a = {} }) => ({
    kind: s.sh || 1, by: s.b || 1, count: s.r === 2,
    s: s.s ? get(s.s, 'number', 0) : null, e: s.e ? get(s.e, 'number', 0) : null, o: get(s.o, 'number', 0), amount: get(s.a, 'number', 100), ne: get(s.ne, 'number', 0), xe: get(s.xe, 'number', 0), sm: get(s.sm, 'number', 100),
    set: Object.fromEntries(Object.entries({ a: 'list', p: 'list', s: 'list', r: 'number', sk: 'number', sa: 'number', o: 'number', fc: 'list', sc: 'list', sw: 'number', t: 'number' }).filter(([k]) => a[k]).map(([k, kind]) => [k, get(a[k], kind, 0)])),
  }));
  const align = get(layer.t?.m?.a, 'list', [0, 0]),
    guide = layer.t?.p?.m !== undefined ? list(layer.masksProperties)[layer.t.p.m] : null,
    onPath = guide && { path: get(guide.pt, 'path', null), first: get(layer.t.p.f, 'number', 0), back: get(layer.t.p.r, 'number', 0), upright: get(layer.t.p.p, 'number', 1) };
  const outline = (c) => {
    let path = outlines.get(c);
    if (!path) {
      path = new Path2D(); // Old files hold more groups: leftovers of making the letter.
      for (const it of list(list(c.data?.shapes)[0]?.it)) if (it.ty === 'sh') trace(path, [fromFile(it.ks?.k, before(doc, 4, 7, 99))]);
      outlines.set(c, path);
    }
    return path;
  };
  function layout(s) {
    const font = fonts.get(s.f) || {},
      k = (s.s || 10) / 100,
      gap = ((s.tr || 0) / 1000) * (s.s || 10),
      box = Array.isArray(s.sz) ? s.sz[0] : 0,
      text = [...String(s.ca === 1 ? s.t.toUpperCase() : s.t)].map((ch) => (/[\r\n\u0003]/.test(ch) ? '\n' : ch)),
      letters = text.map((ch) => {
        const c = chars.get(ch + '|' + font.fFamily + '|' + font.fStyle);
        return { ch, c, w: ch === '\n' ? 0 : (c?.w || 0) * k + gap, line: 0 };
      });
    // Lines: where the file breaks them, and where a box is full.
    const lines = [[]];
    let wide = 0,
      gapAt = -1;
    for (const l of letters) {
      if (l.ch === '\n') {
        lines.push([]);
        [wide, gapAt] = [0, -1];
        continue;
      }
      const now = lines.at(-1);
      if (box && wide + l.w - gap > box && !SPACE.test(l.ch) && now.length) {
        const rest = gapAt >= 0 ? now.splice(gapAt + 1) : [];
        lines.push(rest);
        wide = rest.reduce((n, r) => n + r.w, 0);
        gapAt = -1;
      }
      if (SPACE.test(l.ch)) gapAt = lines.at(-1).length;
      lines.at(-1).push(l);
      wide += l.w;
    }
    const step = s.lh || (s.s || 10) * 1.2,
      top = box ? (s.ps?.[1] || 0) + (font.ascent || 75) * k : 0,
      left = box ? s.ps?.[0] || 0 : 0;
    const out = [];
    let [char, solid, word] = [0, 0, -1],
      inWord = false;
    lines.forEach((line, n) => {
      let end = line.length;
      while (end && SPACE.test(line[end - 1].ch)) end--;
      const width = line.slice(0, end).reduce((sum, l) => sum + l.w, 0) - (end ? gap : 0),
        spare = (box || 0) - width;
      let x = left + (s.j === 1 ? spare : s.j === 2 ? spare / 2 : 0);
      inWord = false;
      line.forEach((l) => {
        const space = SPACE.test(l.ch);
        if (!space && !inWord) word++;
        inWord = !space;
        out.push({ ...l, x, y: top + n * step - (s.ls || 0), place: [char++, space ? solid : solid++, Math.max(0, word), n] });
        x += l.w;
      });
    });
    const totals = [char, solid, word + 1, lines.length];
    // What turns and grows together: a letter, a word, a line or all of it.
    const by = { 2: 2, 3: 3 }[layer.t?.m?.g],
      groups = new Map();
    for (const l of out) {
      const key = layer.t?.m?.g === 4 ? 0 : by ? l.place[3] + '|' + l.place[by] : l,
        group = groups.get(key) || { from: Infinity, to: -Infinity };
      if (!by || !SPACE.test(l.ch)) [group.from, group.to] = [Math.min(group.from, l.x), Math.max(group.to, l.x + l.w - gap)];
      groups.set(key, group);
      l.group = group;
    }
    return { letters: out, totals, k, s };
  }
  const laid = keys.map((k) => ({ t: k.t || 0, ...(typeof k.s?.t === 'string' ? layout(k.s) : { letters: [] }) }));
  function reach(a, letter, totals, f) {
    const total = totals[a.by - 1] || 1,
      unit = a.count ? 1 : 100 / total,
      off = a.o(f) / unit,
      n = letter.place[a.by - 1];
    let s = (a.s ? a.s(f) / unit : 0) + off,
      e = (a.e ? a.e(f) / unit : total) + off;
    if (s > e) [s, e] = [e, s];
    const [ne, xe] = [a.ne(f), a.xe(f)],
      ease = easing(ne > 0 ? ne / 100 : 0, ne > 0 ? 0 : -ne / 100, xe > 0 ? 1 - xe / 100 : 1, xe > 0 ? 1 : 1 + xe / 100),
      into = e === s ? (n >= e ? 1 : 0) : Math.max(0, Math.min(1, (n + 0.5 - s) / (e - s)));
    let k;
    if (a.kind === 2) k = ease(into);
    else if (a.kind === 3) k = ease(1 - into);
    else if (a.kind === 4) k = e === s ? 0 : ease(into < 0.5 ? into * 2 : 2 - into * 2);
    else if (a.kind === 5) k = e === s ? 0 : ease(Math.sqrt(Math.max(0, 1 - (2 * into - 1) ** 2)));
    else if (a.kind === 6) k = e === s ? 0 : ease((1 + Math.cos(Math.PI + Math.PI * 2 * into)) / 2);
    else k = ease(n < Math.floor(s) ? 0 : Math.max(0, Math.min(1, n < s ? Math.min(e, 1) - (s - n) : e - n)));
    const smooth = a.sm(f) / 100;
    if (smooth !== 1) k = Math.max(0, Math.min(1, (k - 0.5 + smooth / 2) / (smooth || 1e-8)));
    return (k * a.amount(f)) / 100;
  }
  return (g, base, alpha, f) => {
    const now = laid.findLast((d) => d.t <= f) || laid[0];
    if (!now?.letters.length) return;
    const { s, k, letters, totals } = now,
      track = onPath?.path(f) && along(onPath.back(f) ? { ...onPath.path(f), v: [...onPath.path(f).v].reverse(), i: [...onPath.path(f).o].reverse(), o: [...onPath.path(f).i].reverse() } : onPath.path(f)),
      [ax, ay] = align(f);
    // Tracking that moves pushes the letters after it, and the line stays where it is set.
    const pushed = new Map();
    let push = 0,
      line = -1;
    const all = letters.map((l) => {
      const mults = animators.map((a) => reach(a, l, totals, f)),
        own = animators.reduce((sum, a, n) => sum + (a.set.t ? a.set.t(f) * mults[n] : 0), 0),
        fresh = l.place[3] !== line;
      if (fresh) [line, push] = [l.place[3], 0];
      if (!fresh || s.j) push += own;
      pushed.set(line, push + (s.j === 2 ? pushed.get('first' + line) ?? own : 0));
      if (fresh) pushed.set('first' + line, own);
      return { l, mults, shift: push };
    });
    for (const { l, mults, shift } of all) {
      if (!l.c) continue;
      const extra = pushed.get(l.place[3]) || 0,
        x = l.x + shift - (s.j === 1 ? extra : s.j === 2 ? extra / 2 : 0),
        half = (l.group.to - l.group.from) / 2,
        // It turns and grows about the middle of its group, on the line it stands on.
        mid = [l.group.from + half - l.x + (ax * half) / 100, (ay * (s.s || 10) * 1.2 * 0.714) / 100];
      let [fill, edge, width, clear] = [s.fc, s.sc, s.sw || 0, 1],
        [px, py] = [0, 0],
        m = ONE;
      animators.forEach(({ set }, n) => {
        const amount = mults[n];
        if (set.p) [px, py] = [px + set.p(f)[0] * amount, py + (set.p(f)[1] || 0) * amount];
        if (set.sk) m = times(placed([0, 0], 0, set.sk(f) * amount, set.sa ? set.sa(f) * amount : 0, [100, 100], [0, 0]), m);
        if (set.r) m = times(turned(set.r(f) * amount * RAD), m);
        if (set.o) clear += ((set.o(f) / 100) * amount - clear) * amount;
        if (set.fc && fill) fill = [0, 1, 2].map((j) => between(fill[j], set.fc(f)[j], amount));
        if (set.sc) edge = [0, 1, 2].map((j) => between((edge || [0, 0, 0])[j], set.sc(f)[j], amount));
        if (set.sw) width += set.sw(f) * amount;
      });
      animators.forEach(({ set }, n) => {
        if (!set.s) return;
        const v = set.s(f);
        m = times(m, [1 + (v[0] / 100 - 1) * mults[n], 0, 0, 1 + ((v[1] ?? v[0]) / 100 - 1) * mults[n], 0, 0]);
      });
      animators.forEach(({ set }, n) => set.a && (m = times(m, [1, 0, 0, 1, -set.a(f)[0] * mults[n], -(set.a(f)[1] || 0) * mults[n]])));
      let spot;
      if (track) {
        const at = track.at(x + mid[0] + px + onPath.first(f) + (s.j === 2 ? track.length / 2 : s.j === 1 ? track.length : 0));
        spot = times([1, 0, 0, 1, at.x, at.y], onPath.upright(f) ? turned(at.turn) : ONE);
        spot = times(spot, [1, 0, 0, 1, 0, l.y + py + mid[1]]);
      } else spot = [1, 0, 0, 1, x + px + mid[0], l.y + py + mid[1]];
      m = times(times(times(spot, m), [1, 0, 0, 1, -mid[0], -mid[1]]), [k, 0, 0, k, 0, 0]);
      g.setTransform(...times(base, m));
      const path = outline(l.c),
        colour = (c) => paint(c, alpha * clear);
      const acts = [
        () => fill && ((g.fillStyle = colour(fill)), g.fill(path)),
        () => {
          if (!edge || !(width > 0)) return;
          Object.assign(g, { strokeStyle: colour(edge), lineWidth: width / k, lineJoin: 'round', lineCap: 'round' });
          g.setLineDash([]);
          g.stroke(path);
        },
      ];
      for (const act of s.of === false ? acts.reverse() : acts) act();
    }
  };
}

// ── Layers ──

const EFFECTS = { 21: 'fill', 25: 'shadow', 29: 'blur' };
function compileEffects(layer, slots) {
  return list(layer.ef).flatMap((e) => {
    const kind = EFFECTS[e?.ty];
    if (!kind || e.en === 0) return [];
    const v = list(e.ef).map((x) => setting(x?.v, Array.isArray(x?.v?.k) && typeof x.v.k[0] === 'number' ? 'list' : x?.ty === 2 ? 'list' : 'number', 0, slots));
    return [{ kind, v, fixed: v.every((x) => x.fixed) }];
  });
}
function compileMasks(layer, slots) {
  return list(layer.masksProperties)
    .filter((m) => m && m.mode !== 'n')
    .map((m) => ({ mode: m.mode || 'a', inv: !!m.inv, path: setting(m.pt, 'path', null, slots), o: setting(m.o, 'number', 100, slots) }));
}

let lumaFilter;
/** Whether the canvas can turn brightness into opacity by itself. */
function luma() {
  if (lumaFilter !== undefined) return lumaFilter;
  lumaFilter = '';
  if (typeof document !== 'undefined' && document.body && 'filter' in CanvasRenderingContext2D.prototype) {
    const box = document.createElement('div');
    box.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="eidolarium-luma" filterUnits="objectBoundingBox" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .2126 .7152 .0722 0 0"/></filter></svg>';
    document.body.append(box.firstChild);
    lumaFilter = 'url(#eidolarium-luma)';
  }
  return lumaFilter;
}

/** An animation ready to be drawn: draw(context, frame, width, height). load() waits for its pictures. */
export function createPlayer(doc, { makeCanvas = () => document.createElement('canvas') } = {}) {
  if (before(doc, 4, 4, 18)) doc = modern(doc);
  const slots = doc.slots,
    assets = new Map(list(doc.assets).map((a) => [a.id, a])),
    pictures = new Map(),
    comps = new Map(),
    spare = [];
  let W = 1,
    H = 1;

  function compileComp(layers, depth) {
    const out = list(layers).filter(Boolean).map((l) => compileLayer(l, depth));
    const named = new Map(out.filter((l) => l.ind !== undefined).map((l) => [l.ind, l]));
    out.forEach((l, k) => {
      l.above = named.get(l.parent);
      if (l.matte) l.matteLayer = l.matteFrom !== undefined ? named.get(l.matteFrom) : out[k - 1];
      if (l.matteLayer) l.matteLayer.isMatte = true;
    });
    return out;
  }
  function compileLayer(l, depth) {
    const layer = {
      ind: l.ind, parent: l.parent, from: l.ip ?? -Infinity, to: l.op ?? Infinity, hidden: !!l.hd, matte: l.tt || 0, matteFrom: l.tp, isMatte: l.td === 1,
      move: movement(l.ks, slots, l.ao === 1), masks: compileMasks(l, slots), effects: compileEffects(l, slots), blend: BLENDS[l.bm] || BLENDS[0],
      single: false, draw: null,
    };
    if (l.ty === 0) {
      const inner = () => {
        let c = comps.get(l.refId);
        if (!c && depth < DEEPEST) {
          comps.set(l.refId, (c = { layers: [], busy: false }));
          c.layers = compileComp(assets.get(l.refId)?.layers, depth + 1);
        }
        return c;
      };
      const [start, stretch, rate] = [l.st || 0, l.sr || 1, assets.get(l.refId)?.fr || doc.fr],
        remap = l.tm ? setting(l.tm, 'number', 0, slots) : null;
      inner();
      layer.draw = (g, base, alpha, f) => {
        const c = inner();
        if (!c || c.busy) return; // A composition inside itself.
        c.busy = true;
        g.save();
        g.setTransform(...base);
        g.beginPath();
        g.rect(0, 0, l.w ?? doc.w, l.h ?? doc.h);
        g.clip();
        let at = remap ? remap(f) * rate : (f - start) / stretch;
        if (remap && at === l.op) at = l.op - 1;
        drawComp(g, c.layers, base, at, alpha);
        g.restore();
        c.busy = false;
      };
    } else if (l.ty === 1) {
      layer.single = true;
      layer.draw = (g, base, alpha) => {
        g.setTransform(...base);
        g.globalAlpha = alpha;
        g.fillStyle = l.sc || '#000';
        g.fillRect(0, 0, l.sw, l.sh);
        g.globalAlpha = 1;
      };
    } else if (l.ty === 2) {
      layer.single = true;
      const asset = assets.get(l.refId);
      if (asset?.p && !pictures.has(asset)) pictures.set(asset, null);
      layer.draw = (g, base, alpha) => {
        const picture = pictures.get(asset);
        if (!picture) return;
        g.setTransform(...base);
        g.globalAlpha = alpha;
        g.drawImage(picture, 0, 0, asset.w || picture.width, asset.h || picture.height);
        g.globalAlpha = 1;
      };
    } else if (l.ty === 4) {
      const items = compileItems(l.shapes, slots);
      let kept = null;
      const now = (f) => (items.fixed ? (kept ||= items.nodes(0)) : items.nodes(f));
      layer.count = (f) => paints(now(f));
      layer.draw = (g, base, alpha, f) => drawNodes(g, now(f), base, alpha);
    } else if (l.ty === 5) {
      const text = compileText(l, doc, slots);
      layer.single = !list(l.t?.d?.k).some((k) => k.s?.sc && k.s.sw);
      layer.draw = text;
    }
    return layer;
  }

  // Pictures to draw on the side, as large as the whole.
  function borrow() {
    const c = spare.pop() || makeCanvas();
    if (c.width !== W || c.height !== H) [c.width, c.height] = [W, H];
    const g = c.getContext('2d');
    g.reset ? g.reset() : (g.setTransform(1, 0, 0, 1, 0, 0), g.clearRect(0, 0, W, H));
    return g;
  }
  const giveBack = (...all) => all.forEach((g) => spare.push(g.canvas));
  function lay(g, from, blend, alpha = 1, filter = '') {
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = blend;
    g.globalAlpha = alpha;
    if (filter) g.filter = filter;
    g.drawImage(from.canvas, 0, 0);
    g.restore();
  }

  function drawNodes(g, nodes, base, alpha) {
    for (let k = nodes.length - 1; k >= 0; k--) {
      const n = nodes[k];
      if (n.nodes) {
        const clear = n.alpha;
        if (clear <= 0) continue;
        // Parts of a group that lie over each other become see-through together.
        if (clear < 1 && paints(n.nodes) > 1) {
          const side = borrow();
          drawNodes(side, n.nodes, times(base, n.m), 1);
          lay(g, side, 'source-over', alpha * clear);
          giveBack(side);
        } else drawNodes(g, n.nodes, times(base, n.m), alpha * clear);
      } else if (n.paint) {
        const { paint: p, set } = n;
        if (set.alpha <= 0 || (p.line && !set.width)) continue;
        n.path ||= pathOf(n.of);
        g.setTransform(...base);
        g.globalCompositeOperation = p.blend;
        const fill = brush(g, set, alpha);
        if (p.line) {
          Object.assign(g, { strokeStyle: fill, lineWidth: set.width, lineCap: p.cap, lineJoin: p.join, miterLimit: p.miter });
          g.setLineDash(set.dash || []);
          g.lineDashOffset = set.shift || 0;
          g.stroke(n.path);
        } else {
          g.fillStyle = fill;
          g.fill(n.path, p.rule);
        }
        g.globalCompositeOperation = 'source-over';
      }
    }
  }

  const whole = (l, f, depth = 0) => (l.above && depth < 200 ? times(whole(l.above, f, depth + 1), l.move.matrix(f)) : l.move.matrix(f));

  function maskShape(masks, base, f) {
    const g = borrow();
    if ('sid'.includes(masks[0].mode)) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, W, H);
    }
    for (const m of masks) {
      const path = new Path2D(),
        contour = m.path(f);
      if (contour) trace(path, [contour], base);
      if (m.inv) path.rect(-1e5, -1e5, 2e5 + W, 2e5 + H);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = Math.max(0, Math.min(1, m.o(f) / 100));
      g.globalCompositeOperation = { s: 'destination-out', i: 'destination-in', d: 'destination-in', f: 'xor' }[m.mode] || 'source-over';
      g.fillStyle = '#000';
      g.fill(path, m.inv ? 'evenodd' : 'nonzero');
    }
    return g;
  }

  function affect(g, effects, scale, f) {
    for (const e of effects) {
      const v = (k) => (e.v[k] ? e.v[k](f) : 0),
        other = borrow();
      if (e.kind === 'fill') {
        lay(other, g, 'source-over', Math.max(0, Math.min(1, e.v[6] ? v(6) : 1)));
        other.globalCompositeOperation = 'source-in';
        other.fillStyle = paint(list(v(2)), 1);
        other.fillRect(0, 0, W, H);
      } else if (e.kind === 'blur') {
        const size = Math.max(0, v(0)) * 0.3 * scale;
        lay(other, g, 'source-over', 1, size > 0.05 ? 'blur(' + size + 'px)' : '');
      } else {
        const turn = (v(2) - 90) * RAD,
          far = v(3) * scale;
        other.shadowColor = paint(list(v(0)), v(1) / 255);
        [other.shadowOffsetX, other.shadowOffsetY, other.shadowBlur] = [Math.cos(turn) * far, Math.sin(turn) * far, (v(4) / 2) * scale];
        other.drawImage(g.canvas, 0, 0);
      }
      giveBack(g);
      g = other;
    }
    return g;
  }

  function drawLayer(g, l, outer, f, alpha, asMatte = false) {
    const own = Math.max(0, Math.min(1, l.move.opacity(f) / 100));
    if (!l.draw || own <= 0) return;
    const base = times(outer, whole(l, f)),
      count = l.single ? 1 : l.count ? l.count(f) : 2,
      cuts = l.masks.length === 1 && l.masks[0].mode === 'a' && !l.masks[0].inv && l.masks[0].o(f) >= 100 ? l.masks[0] : null,
      matte = !asMatte || l.matteLayer ? l.matteLayer : null,
      side = matte || (l.masks.length && !cuts) || l.effects.length || l.blend !== 'source-over' || (own < 1 && count > 1);
    const draw = (to, a) => {
      if (!cuts) return l.draw(to, base, a, f);
      const contour = cuts.path(f);
      to.save();
      to.setTransform(...base);
      const path = new Path2D();
      if (contour) trace(path, [contour]);
      to.clip(path);
      l.draw(to, base, a, f);
      to.restore();
    };
    if (!side) return draw(g, alpha * own);
    let picture = borrow();
    draw(picture, 1);
    if (l.masks.length && !cuts) {
      const mask = maskShape(l.masks, base, f);
      lay(picture, mask, 'destination-in');
      giveBack(mask);
    }
    if (l.effects.length) picture = affect(picture, l.effects, Math.sqrt(Math.abs(outer[0] * outer[3] - outer[1] * outer[2])), f);
    if (matte) {
      const shape = borrow();
      if (f >= matte.from && f < matte.to) drawLayer(shape, matte, outer, f, 1, true);
      if (l.matte >= 3) {
        // By brightness: over black, so that edges count by how much of them is there.
        shape.setTransform(1, 0, 0, 1, 0, 0);
        shape.globalCompositeOperation = 'destination-over';
        shape.fillStyle = '#000';
        shape.fillRect(0, 0, W, H);
        const filter = luma();
        if (filter) {
          const bright = borrow();
          lay(bright, shape, 'source-over', 1, filter);
          lay(picture, bright, l.matte === 4 ? 'destination-out' : 'destination-in');
          giveBack(bright);
        } else {
          const image = shape.getImageData(0, 0, W, H),
            d = image.data;
          for (let k = 0; k < d.length; k += 4) d[k + 3] = d[k] * 0.2126 + d[k + 1] * 0.7152 + d[k + 2] * 0.0722;
          shape.putImageData(image, 0, 0);
          lay(picture, shape, l.matte === 4 ? 'destination-out' : 'destination-in');
        }
      } else lay(picture, shape, l.matte === 2 ? 'destination-out' : 'destination-in');
      giveBack(shape);
    }
    lay(g, picture, l.blend, alpha * own);
    giveBack(picture);
  }
  function drawComp(g, layers, base, f, alpha) {
    for (let k = layers.length - 1; k >= 0; k--) {
      const l = layers[k];
      if (l.hidden || l.isMatte || f < l.from || f >= l.to) continue;
      drawLayer(g, l, base, f, alpha);
    }
  }

  const root = compileComp(doc.layers, 0);
  return {
    async load(read = readPicture) {
      await Promise.all([...pictures.keys()].map(async (a) => pictures.set(a, await read(a).catch(() => null))));
    },
    /** Clears the picture and draws one moment, whole and in the middle. */
    draw(g, frame, width, height) {
      [W, H] = [width, height];
      const k = Math.min(width / doc.w, height / doc.h),
        base = [k, 0, 0, k, (width - doc.w * k) / 2, (height - doc.h * k) / 2];
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, width, height);
      g.save();
      g.setTransform(...base);
      g.beginPath();
      g.rect(0, 0, doc.w, doc.h);
      g.clip();
      drawComp(g, root, base, (doc.ip || 0) + frame, 1);
      g.restore();
    },
    dispose() {
      for (const c of spare.splice(0)) [c.width, c.height] = [1, 1];
      for (const p of pictures.values()) p?.close?.();
      pictures.clear();
    },
  };
}
async function readPicture(asset) {
  const image = new Image();
  image.src = asset.p;
  await image.decode();
  return image;
}
