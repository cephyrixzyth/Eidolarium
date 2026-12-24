// Turns the Plan page's room and its light sums into the triangles, lines and
// labels venue-view.js draws, with the colours of each way to look at it.
import { ACUITY_FINE, ACUITY_COARSE, CONTRAST_MIN, CONTRAST_IDEAL } from './plan-model.js';
import { MODES, RAMP_MODES, CORNERS, FOCUS_SHARP, FOCUS_NEAR, meshOf, frameOf, toWorld, rayOf, lensOfThing, castRay, buildTree, BLOCKING, trussPieces, trussPoint, measureOf, lightAxis, canReceive } from './venue-model.js';

export const LENS_COLOURS = ['#59b0ff', '#ffb547', '#7ed87e', '#ff7a9c', '#b38cff', '#4fd6c8', '#f2e35b', '#ff8f4f'];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const n = Math.hypot(...a) || 1;
  return a.map((v) => v / n);
};
// Dark blue to yellow, readable without telling red from green.
const RAMP = ['#1b1045', '#4a1c7a', '#8c2a81', '#cf4a63', '#f58a42', '#fbd35c'].map(rgb);
export function rampColour(t) {
  const x = Math.min(1, Math.max(0, t)) * (RAMP.length - 1), i = Math.min(RAMP.length - 2, Math.floor(x));
  return RAMP[i].map((v, k) => v + (RAMP[i + 1][k] - v) * (x - i));
}
const NONE = rgb('#30343c'), BLUE = rgb('#3d6fd6'), GREEN = rgb('#3aa858'), AMBER = rgb('#e2b13c'), RED = rgb('#d8503f');
const UNITS = { lux: 'lux', nits: 'nits', density: 'px/m', stretch: '×' };
// The range the colours run over: the user's own limits, else what is there.
export function rampRange(room, lit) {
  const { mode, low, high } = room.view;
  if (!RAMP_MODES.includes(mode)) return null;
  let [a, b] = [Infinity, -Infinity];
  for (const s of lit.surfaces) if (s.thing.target) for (const c of s.cells) if (c.count) [a, b] = [Math.min(a, c[mode]), Math.max(b, c[mode])];
  if (a > b) [a, b] = [0, 1];
  if (mode === 'stretch') [a, b] = [1, Math.max(2, b)];
  else if (!room.view.log) a = 0;
  return { low: low ?? a, high: Math.max((low ?? a) + 1e-6, high ?? b), unit: UNITS[mode], log: room.view.log };
}
const ramped = (v, { low, high, log }) => (log ? Math.log(Math.max(v, 1e-3) / Math.max(low, 1e-3)) / Math.log(Math.max(high, 2e-3) / Math.max(low, 1e-3)) : (v - low) / (high - low));
export function cellColour(cell, room, range) {
  const { mode } = room.view;
  if (!cell.count) return NONE;
  if (mode === 'projection') return rgb(LENS_COLOURS[cell.index % LENS_COLOURS.length]);
  if (mode === 'overlap') return cell.count === 1 ? BLUE : cell.count === 2 ? AMBER : RED;
  if (mode === 'contrast') {
    const c = room.ambient ? (cell.lux + room.ambient) / room.ambient : Infinity;
    return c < CONTRAST_MIN ? RED : c < CONTRAST_IDEAL ? AMBER : GREEN;
  }
  if (mode === 'focus') return cell.blur <= FOCUS_SHARP ? GREEN : cell.blur <= FOCUS_NEAR ? AMBER : RED;
  if (mode === 'acuity') return !cell.arc ? NONE : cell.arc < ACUITY_FINE ? BLUE : cell.arc <= ACUITY_COARSE ? GREEN : RED;
  return rampColour(ramped(cell[mode], range));
}
// What the colours mean: [colour, words] rows, or a ramp with its ends.
export function legendOf(room, lit) {
  const { mode } = room.view, hex = (c) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  const range = rampRange(room, lit);
  if (range) return { ramp: RAMP.map(hex), low: range.low, high: range.high, unit: range.unit };
  const none = [hex(NONE), 'No picture'];
  return {
    rows: {
      picture: [],
      projection: [...lit.lenses.map((l, i) => [LENS_COLOURS[i % LENS_COLOURS.length], l.thing.name]), none],
      overlap: [[hex(BLUE), 'One projector'], [hex(AMBER), 'Two'], [hex(RED), 'Three or more'], none],
      contrast: [[hex(GREEN), '10:1 or better'], [hex(AMBER), '5:1 to 10:1'], [hex(RED), 'Under 5:1'], none],
      focus: [[hex(GREEN), 'Sharp'], [hex(AMBER), 'Slightly soft'], [hex(RED), 'Out of focus'], none],
      acuity: [[hex(BLUE), 'Finer than ' + (lit.viewer?.name || 'a person') + ' can see'], [hex(GREEN), 'About right'], [hex(RED), 'Pixels can be seen'], none],
    }[mode],
  };
}
export const modeName = (id) => MODES.find(([m]) => m === id)?.[1] || '';

// options: { selected, labels, beams, live(lightNumber) -> { colour, level, pan, tilt } }
export function buildList(room, lit, { selected = '', labels = true, beams = true, live = null, sources = [] } = {}) {
  const solid = [], lines = [], glass = [], tags = [];
  const push = (out, p, n, uv, c, kind, pic = -1, shade = 0, gain = 1) => out.push(p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], c[0], c[1], c[2], c[3] ?? 1, kind, pic, shade, gain);
  const tri = (out, a, b, c, col, kind = 0) => {
    const n = unit(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) push(out, p, n, [0, 0], col, kind);
  };
  const line = (a, b, c) => {
    for (const p of [a, b]) push(lines, p, [0, 1, 0], [0, 0], c, 3);
  };
  const mesh = (m, colour, kind = 0, pic = -1, gain = 1) => {
    m.faces.forEach((f, i) => {
      const [a, b, c] = f.map((v) => m.points[v]), n = unit(cross(sub(b, a), sub(c, a)));
      f.forEach((v, k) => push(solid, m.points[v], n, m.uvs?.[i]?.[k] || [0, 0], colour, kind, pic, 0, gain));
    });
  };
  const beam = (a, b, thick, colour) => {
    // A square bar from a to b.
    const d = unit(sub(b, a)), s = unit(Math.abs(d[1]) > 0.9 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0])), t = cross(s, d), h = thick / 2;
    const at = (p, x, y) => add(add(p, s, x * h), t, y * h), ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ring.forEach(([x, y], i) => {
      const [u, v] = ring[(i + 1) % 4];
      tri(solid, at(a, x, y), at(b, x, y), at(b, u, v), colour);
      tri(solid, at(a, x, y), at(b, u, v), at(a, u, v), colour);
    });
  };
  const picture = (source) => Math.max(0, sources.indexOf(source));
  const range = rampRange(room, lit), plain = room.view.mode === 'picture';
  // The picture's edge is found for every pixel, not for every cell.
  const heat = { overlap: 8, projection: 7 }[room.view.mode] || 6;
  for (const { thing, cells } of lit.surfaces) {
    const own = thing.kind === 'floor' ? [0.5, 0.5, 0.52] : [1, 1, 1];
    for (const cell of cells) {
      // Counted surfaces carry the figures; the rest stay as lit objects.
      const colour = plain ? own : thing.target ? cellColour(cell.count ? cell : cell.edge || cell, room, range) : [0.2, 0.21, 0.24];
      const both = thing.rear || thing.kind === 'model' || thing.kind === 'dome';
      [cell.a, cell.b, cell.c].forEach((p, i) => push(solid, p, cell.n, cell.uv[i], colour, plain ? (both ? 4 : 1) : thing.target ? heat : 3, plain ? (thing.target ? picture(thing.source || 'program') : -1) : both ? 1 : 0, cell.shade, thing.gain));
    }
  }
  if (!room.floor.light) {
    const [x, z] = [room.floor.w / 2, room.floor.d / 2];
    tri(solid, [-x, 0, -z], [-x, 0, z], [x, 0, -z], [0.13, 0.14, 0.16]);
    tri(solid, [x, 0, -z], [-x, 0, z], [x, 0, z], [0.13, 0.14, 0.16]);
  }
  if (room.plate) {
    const { w, aspect, x, z, turn, opacity } = room.plate, d = w / aspect, a = (turn * Math.PI) / 180;
    const at = (u, v) => [x + (u - 0.5) * w * Math.cos(a) - (v - 0.5) * d * Math.sin(a), 0.012, z + (u - 0.5) * w * Math.sin(a) + (v - 0.5) * d * Math.cos(a)];
    for (const [u, v] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) push(solid, at(u, v), [0, 1, 0], [u, v], [1, 1, 1, opacity], 5);
  }
  const grid = [0.35, 0.37, 0.42, 0.35], [gx, gz] = [room.floor.w / 2, room.floor.d / 2], step = Math.max(room.floor.w, room.floor.d) > 80 ? 10 : 1;
  for (let x = Math.ceil(-gx / step) * step; x <= gx; x += step) line([x, 0.006, -gz], [x, 0.006, gz], x ? grid : [0.6, 0.62, 0.68, 0.6]);
  for (let z = Math.ceil(-gz / step) * step; z <= gz; z += step) line([-gx, 0.006, z], [gx, 0.006, z], z ? grid : [0.6, 0.62, 0.68, 0.6]);

  const triangles = [];
  for (const o of room.objects) {
    if (!BLOCKING.includes(o.kind)) continue;
    const m = meshOf(o);
    if (m.faces.length > 8000) continue;
    for (const f of m.faces) triangles.push({ a: m.points[f[0]], b: m.points[f[1]], c: m.points[f[2]], id: o.id });
  }
  const tree = buildTree(triangles);
  const reach = (from, d, far) => {
    const hit = castRay(tree, from, d, far), floor = d[1] < 0 ? -from[1] / d[1] : Infinity;
    return Math.min(far, hit ? hit.t : Infinity, floor > 0 ? floor : Infinity);
  };
  const lensIndex = new Map(lit.lenses.map((l, i) => [l.id, i]));
  for (const o of room.objects) {
    const f = frameOf(o), chosen = !!selected && (o.id === selected || o.of === selected), tag = (at, text, colour) => labels && tags.push({ at, text, colour });
    if (o.kind === 'led') {
      if (plain) mesh(meshOf(o), [1, 1, 1], 2, picture(o.source), o.nits * o.brightness);
      else mesh(meshOf(o), room.view.mode === 'acuity' && lit.viewer ? ledAcuity(o, lit.viewer) : NONE, 3);
    } else if (o.kind === 'person') {
      mesh(meshOf(o), [0.45, 0.62, 0.78]);
      line(toWorld(f, [0, o.eye, 0]), toWorld(f, [0, o.eye, -0.6]), [0.56, 0.83, 1, 1]);
    } else if (o.kind === 'mirror') mesh(meshOf(o), [0.75, 0.85, 0.95]);
    else if (o.kind === 'truss') {
      const c = [0.62, 0.64, 0.68], h = o.section / 2;
      for (const [a, b] of trussPieces(o)) {
        const d = unit(sub(b, a)), s = unit(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : cross(d, [0, 1, 0])), t = cross(s, d), legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => add(s.map((v) => v * h * x), t, h * y));
        for (const g of legs) beam(toWorld(f, add(a, g)), toWorld(f, add(b, g)), 0.05, c);
        const n = Math.max(1, Math.round(Math.hypot(...sub(b, a)) / Math.max(0.3, o.section * 1.5)));
        for (let i = 0; i < n; i++) legs.forEach((g, k) => line(toWorld(f, add(add(a, sub(b, a), i / n), g)), toWorld(f, add(add(a, sub(b, a), (i + 1) / n), legs[(k + 1) % 4])), [...c, 0.8]));
      }
    } else if (o.kind === 'projector') {
      const i = lensIndex.get(o.id) ?? 0, col = rgb(LENS_COLOURS[i % LENS_COLOURS.length]);
      for (let n = 0; n < o.stack; n++) {
        const at = (x, y, z) => toWorld(f, [x * o.bodyW / 2 + n * o.stackX, y * o.bodyH / 2 + n * o.stackY * (o.hung ? -1 : 1), z * o.bodyD]);
        const c = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map((p) => at(...p));
        for (const q of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]]) {
          tri(solid, c[q[0]], c[q[1]], c[q[2]], n ? col.map((v) => v * 0.6) : col);
          tri(solid, c[q[0]], c[q[2]], c[q[3]], n ? col.map((v) => v * 0.6) : col);
        }
      }
      const lens = lit.lenses[i]?.id === o.id ? lit.lenses[i] : { ...lensOfThing(o, room), focus: 10 };
      if (beams && !o.off) {
        const far = lens.focus * 1.3;
        const paths = CORNERS.map(([u, v]) => {
          const d = rayOf(lens, u, v);
          if (!lens.mirror) return [o.pos, add(o.pos, d, reach(o.pos, d, far))];
          const m = lens.mirror.frame, t = sub(m.pos, lens.pos).reduce((n, x, k) => n + x * m.back[k], 0) / d.reduce((n, x, k) => n + x * m.back[k], 0);
          if (!(t > 0)) return [o.pos, o.pos];
          const bounce = add(lens.pos, d, t + 1e-3);
          return [o.pos, bounce, add(bounce, d, reach(bounce, d, Math.max(0.1, far - t)))];
        });
        const strength = 0.03 + room.haze * 0.12;
        for (let k = 0; k < 4; k++) {
          const [p, q] = [paths[k], paths[(k + 1) % 4]];
          for (let s = 0; s + 1 < p.length; s++) {
            const near = [...col, strength], end = [...col, strength * 0.35];
            const quad = [[p[s], near], [p[s + 1], end], [q[s + 1], end], [p[s], near], [q[s + 1], end], [q[s], near]];
            for (const [at, c] of quad) push(glass, at, [0, 1, 0], [0, 0], c, 3);
            line(p[s], p[s + 1], [...col, chosen ? 1 : 0.45]);
            if (s + 2 === p.length) line(p[s + 1], q[s + 1], [...col, chosen ? 1 : 0.6]);
          }
        }
      }
      tag(toWorld(f, [0, o.bodyH / 2 + 0.25, o.bodyD / 2]), o.name, LENS_COLOURS[i % LENS_COLOURS.length]);
    } else if (o.kind === 'light') {
      const now = o.fixture && live ? live(o.fixture) : null, aim = lightAxis(now?.tilt !== undefined ? { ...o, pan: now.pan, tilt: now.tilt } : o), col = now?.colour || rgb(o.colour), level = now ? now.level : 1;
      beam(add(o.pos, [0, 0.22, 0]), add(o.pos, aim, 0.18), 0.2, [0.25, 0.26, 0.3]);
      if (beams && level > 0.01) {
        const s = unit(Math.abs(aim[1]) > 0.9 ? cross(aim, [1, 0, 0]) : cross(aim, [0, 1, 0])), t = cross(s, aim), wide = Math.tan((o.beam * Math.PI) / 360), n = 20;
        const end = Array.from({ length: n }, (_, i) => {
          const a = (i / n) * 2 * Math.PI, d = add(add(aim, s, Math.cos(a) * wide), t, Math.sin(a) * wide);
          return add(o.pos, d, reach(o.pos, d, 40));
        });
        const k = level * (0.05 + room.haze * 0.25), middle = end.reduce((m, p) => add(m, p, 1 / n), [0, 0, 0]);
        end.forEach((p, i) => {
          for (const [at, c] of [[o.pos, [...col, k]], [p, [...col, k * 0.15]], [end[(i + 1) % n], [...col, k * 0.15]]]) push(glass, at, [0, 1, 0], [0, 0], c, 3);
          for (const at of [middle, p, end[(i + 1) % n]]) push(glass, add(at, aim, -0.02), [0, 1, 0], [0, 0], [...col, level * 0.35], 3);
        });
      }
    } else if (o.kind === 'camera') {
      beam(o.pos, toWorld(f, [0, 0, 0.35]), 0.2, [0.35, 0.36, 0.42]);
      const [x, y] = [36 / o.focal / 2, (36 / o.focal / 2) * (o.pxH / o.pxW)], ends = [[-x, y], [x, y], [x, -y], [-x, -y]].map(([a, b]) => toWorld(f, [a, b, -1]));
      ends.forEach((p, i) => {
        line(o.pos, p, [1, 1, 1, 0.7]);
        line(p, ends[(i + 1) % 4], [1, 1, 1, 0.7]);
      });
      tag(toWorld(f, [0, 0.35, 0]), o.name);
    } else if (o.kind === 'note') tag(o.pos, o.text, '#ffe08a');
    else if (o.kind === 'measure') {
      const m = measureOf(room, o), c = [1, 0.82, 0.4, 1];
      for (let i = 1; i < m.points.length; i++) line(m.points[i - 1], m.points[i], c);
      for (const p of m.points) for (const k of [0, 1, 2]) line(add(p, [0, 1, 2].map((i) => (i === k ? -0.08 : 0))), add(p, [0, 1, 2].map((i) => (i === k ? 0.08 : 0))), c);
      tags.push({ at: m.middle, text: m.text, colour: '#ffd166' });
    } else if (o.kind === 'ink') for (const l of o.lines) for (let i = 0; i + 3 < l.length; i += 2) line([l[i], 0.03, l[i + 1]], [l[i + 2], 0.03, l[i + 3]], [...rgb(o.colour), 1]);
    if (chosen && (canReceive(o.kind) || ['led', 'person', 'mirror'].includes(o.kind))) {
      const pts = meshOf(o).points, low = [0, 1, 2].map((k) => pts.reduce((n, p) => Math.min(n, p[k]), Infinity) - 0.03), high = [0, 1, 2].map((k) => pts.reduce((n, p) => Math.max(n, p[k]), -Infinity) + 0.03);
      const c = (i) => [0, 1, 2].map((k) => ((i >> k) & 1 ? high[k] : low[k]));
      for (let i = 0; i < 8; i++) for (const k of [1, 2, 4]) if (!(i & k)) line(c(i), c(i | k), [1, 1, 1, 0.9]);
    } else if (chosen && o.kind === 'truss') for (let i = 0; i < 24; i++) line(toWorld(f, trussPoint(o, i / 24)), toWorld(f, trussPoint(o, (i + 1) / 24)), [1, 1, 1, 1]);
    else if (chosen) for (const k of [0, 1, 2]) line(add(o.pos, [0, 1, 2].map((i) => (i === k ? -0.5 : 0))), add(o.pos, [0, 1, 2].map((i) => (i === k ? 0.5 : 0))), [1, 1, 1, 1]);
  }
  const glow = 1 - Math.exp((-room.ambient * room.exposure) / 900);
  return {
    solid: new Float32Array(solid),
    lines: new Float32Array(lines),
    glass: new Float32Array(glass),
    labels: tags,
    lenses: lit.lenses.map(({ pos, right, up, axis, ratio, aspect, sx, sy, lumens }) => ({ pos, right, up, axis, ratio, aspect, sx, sy, lumens })),
    ambient: room.ambient,
    exposure: room.exposure,
    blend: room.view.blend,
    sky: [0.03 + glow * 0.3, 0.035 + glow * 0.3, 0.045 + glow * 0.32],
  };
}
function ledAcuity(o, viewer) {
  const m = meshOf(o), mid = m.points.reduce((s, p) => add(s, p, 1 / m.points.length), [0, 0, 0]);
  const arc = ((2 * Math.atan(o.tileW / o.pxW / 2 / Math.hypot(...sub(viewer.pos, mid))) * 180) / Math.PI) * 60 / viewer.limit;
  return arc < ACUITY_FINE ? BLUE : arc <= ACUITY_COARSE ? GREEN : RED;
}
// The straight-on views of the whole room: { target, turn, far, flat }.
export function standardView(room, name) {
  const pts = room.objects.flatMap((o) => (o.kind === 'truss' ? trussPieces(o).flat().map((p) => toWorld(frameOf(o), p)) : ['projector', 'light', 'camera'].includes(o.kind) ? [o.pos] : ['note', 'measure', 'ink'].includes(o.kind) ? [] : meshOf(o).points));
  if (!pts.length) pts.push([-5, 0, -5], [5, 4, 5]);
  const low = [0, 1, 2].map((k) => pts.reduce((n, p) => Math.min(n, p[k]), Infinity)), high = [0, 1, 2].map((k) => pts.reduce((n, p) => Math.max(n, p[k]), -Infinity));
  const target = low.map((v, k) => (v + high[k]) / 2), size = high.map((v, k) => Math.max(1, v - low[k])), zoom = 28 / 20.25;
  const fit = (wide, tall) => Math.max(wide / 1.6, tall) * 1.2 * zoom;
  if (name === 'top') return { target, turn: [0, -90, 0], far: fit(size[0], size[2]), flat: true };
  if (name === 'front') return { target, turn: [0, 0, 0], far: fit(size[0], size[1]), flat: true };
  if (name === 'side') return { target, turn: [-90, 0, 0], far: fit(size[2], size[1]), flat: true };
  return { target, turn: [-32, -22, 0], far: Math.hypot(...size) * 1.05 + 1, flat: false };
}
