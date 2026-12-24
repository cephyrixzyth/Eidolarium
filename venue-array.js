// Live copies on the Plan page: an object with effectors stands in the room
// several times, and every copy follows it until it is made separate ("baked").
// An effector works on what the ones before it made, so a row can be mirrored.
import { axes } from './model3d.js';
import { frameOf, freshId, toWorld, trussPoint } from './venue-model.js';

const RAD = Math.PI / 180;
export const MAX_EFFECTORS = 3;
export const MAX_COPIES = 60;
// Fields: [key, label, unit, lowest, highest, step, default, scale].
const COUNT = ['count', 'How many in all', '', 2, 36, 1, 3];
export const EFFECTORS = {
  row: { label: 'In a line', fields: [COUNT, ['x', 'Sideways', 'm', -500, 500, 0.5, 2], ['y', 'Up', 'm', -500, 500, 0.1, 0], ['z', 'Backwards', 'm', -500, 500, 0.5, 0]] },
  ring: { label: 'Round a spot', fields: [COUNT, ['sweep', 'Part of the circle', '°', -360, 360, 15, 360], ['cx', 'Spot, left or right', 'm', -5000, 5000, 0.5, 0], ['cz', 'Spot, towards the audience', 'm', -5000, 5000, 0.5, 0]] },
  fan: { label: 'Fanned out where it stands', fields: [COUNT, ['angle', 'Angle between them', '°', -360, 360, 5, 20]] },
  'mirror-x': { label: 'Mirrored, left and right', fields: [['at', 'Mirror line at', 'm', -5000, 5000, 0.5, 0]] },
  'mirror-z': { label: 'Mirrored, front and back', fields: [['at', 'Mirror line at', 'm', -5000, 5000, 0.5, 0]] },
  truss: { label: 'Along its truss', mounted: true, fields: [COUNT, ['to', 'Last one at', '%', 0, 100, 5, 0.9, 100]] },
};
export const canRepeat = (kind) => kind !== 'measure' && kind !== 'ink';
export const newEffector = (way) => ({ way, ...Object.fromEntries(EFFECTORS[way].fields.map(([key, , , , , , value]) => [key, value])) });
const countOf = (e) => e.count ?? 2;
export const copiesOf = (list) => (list || []).reduce((n, e) => n * countOf(e), 1);

/** A saved list of effectors, checked. Throws when it makes no sense. */
export function cleanEffectors(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_EFFECTORS) throw new Error('copies');
  const out = list.map((e) => {
    const spec = Object.hasOwn(EFFECTORS, e?.way) && EFFECTORS[e.way];
    if (!spec) throw new Error('copies');
    const clean = { way: e.way };
    for (const [key, , , low, high, , value, scale = 1] of spec.fields) {
      const v = e[key] === undefined ? value : e[key];
      if (typeof v !== 'number' || !(v >= low / scale && v <= high / scale) || (key === 'count' && !Number.isInteger(v))) throw new Error('copies');
      clean[key] = v;
    }
    return clean;
  });
  if (copiesOf(out) > MAX_COPIES) throw new Error('more than ' + MAX_COPIES + ' copies of one object');
  return out;
}

// One step from a thing to its copy: turn (degrees, about [x, z]), or a flip of
// one axis at a line, or a move.
const turned = ([x, y, z], a, [cx, cz]) => {
  const c = Math.cos(a * RAD), s = Math.sin(a * RAD), [dx, dz] = [x - cx, z - cz];
  return [cx + dx * c - dz * s, y, cz + dx * s + dz * c];
};
const wrap = (a) => (a >= -180 && a <= 180 ? a : ((((a + 180) % 360) + 360) % 360) - 180);
function put(o, step) {
  const out = structuredClone(o);
  if (step.flip !== undefined) {
    out.pos[step.flip] = 2 * step.at - o.pos[step.flip];
    out.turn = [wrap(step.flip ? 180 - o.turn[0] : -o.turn[0]), o.turn[1], -o.turn[2]];
    // The far side of a mirror also swaps the object's own left and right.
    if (o.kind === 'projector') Object.assign(out, { shiftH: -o.shiftH, shiftLeft: o.shiftRight, shiftRight: o.shiftLeft, stackX: -o.stackX });
    if (o.kind === 'light') out.pan = -o.pan;
    return out;
  }
  if (step.turn) {
    out.pos = turned(o.pos, step.turn, step.about);
    out.turn[0] = wrap(o.turn[0] + step.turn);
  }
  if (step.move) out.pos = out.pos.map((v, k) => v + step.move[k]);
  return out;
}
function stepOf(e, k, o, truss) {
  if (e.way === 'mirror-x' || e.way === 'mirror-z') return { flip: e.way === 'mirror-x' ? 0 : 2, at: e.at };
  if (e.way === 'row') {
    const [right, , back] = axes([o.turn[0], 0, 0]);
    return { move: [0, 1, 2].map((i) => (right[i] * e.x + back[i] * e.z + (i === 1 ? e.y : 0)) * k) };
  }
  if (e.way === 'fan') return { turn: e.angle * k, about: [o.pos[0], o.pos[2]] };
  // A full circle has no last place: it would be the first one again.
  if (e.way === 'ring') return { turn: (e.sweep / (Math.abs(e.sweep) === 360 ? e.count : e.count - 1)) * k, about: [e.cx, e.cz] };
  const from = o.mount.along, along = from + ((e.to - from) * k) / (e.count - 1);
  const [a, b] = [from, along].map((v) => toWorld(frameOf(truss), trussPoint(truss, v, o.mount.chord)));
  const round = { ring: 360, arc: truss.sweep }[truss.shape] || 0;
  return { turn: (from - along) * round, about: [o.pos[0], o.pos[2]], move: b.map((v, i) => v - a[i]), along };
}

/** The room's objects with every copy in it. Objects are where they really are
 * (resolveVenue has moved the mounted ones); a copy carries `of`, the id of the
 * object that is edited, and `by`, the one whose effectors made it. */
export function expandCopies(objects) {
  if (!objects.some((o) => o.array)) return objects;
  const byId = new Map(objects.map((o) => [o.id, o])), out = [], held = new Map();
  const add = (o) => {
    out.push(o);
    if (o.mount) held.set(o.mount.to, [...(held.get(o.mount.to) || []), o]);
  };
  // A projector and what goes with it: its fold mirror.
  const party = (o) => {
    const fold = o.kind === 'projector' && o.mirror && byId.get(o.mirror);
    return fold && fold.kind === 'mirror' ? [o, fold] : [o];
  };
  const spread = (o) => {
    let all = [party(o)];
    for (const e of o.array)
      all = all.flatMap((group) => {
        const [lead] = group, truss = lead.mount && byId.get(lead.mount.to);
        // Taken off its truss, it stands there once.
        return Array.from({ length: e.way === 'truss' && truss?.kind !== 'truss' ? 1 : countOf(e) }, (_, k) => {
          if (!k) return group;
          const step = stepOf(e, k, lead, truss);
          return group.map((x) => {
            const next = put(x, step);
            if (step.along !== undefined && next.mount) next.mount.along = step.along;
            else delete next.mount; // it stands where the first one hangs, moved
            return next;
          });
        });
      });
    return all.slice(1);
  };
  const name = (o, n) => (o.name.replace(/ \d+$/, '') + ' ' + n).slice(0, 60);
  const plain = ({ array: _array, ...o }) => o;
  for (const o of objects) {
    if (o.kind === 'truss') continue;
    add(plain(o));
    if (!o.array) continue;
    spread(o).forEach(([lead, fold], i) => {
      const id = o.id + '-' + (i + 2), extra = fold && { ...plain(fold), id: fold.id + '-' + id, of: fold.id, by: o.id, name: name(fold, i + 2) };
      if (extra) out.push(extra);
      add({ ...plain(lead), id, of: o.id, by: o.id, name: name(o, i + 2), ...(extra && { mirror: extra.id }) });
    });
  }
  // A copied truss brings what hangs on it.
  for (const o of objects) {
    if (o.kind !== 'truss') continue;
    out.push(plain(o));
    if (!o.array) continue;
    const load = (held.get(o.id) || []).flatMap((x) => {
      const fold = x.mirror && out.find((m) => m.id === x.mirror);
      return fold ? [fold, x] : [x];
    });
    let all = [[o, ...load]];
    for (const e of o.array.filter((x) => x.way !== 'truss'))
      all = all.flatMap((group) => Array.from({ length: countOf(e) }, (_, k) => {
        if (!k) return group;
        const step = stepOf(e, k, group[0]);
        return group.map((x) => {
          const next = put(x, step);
          // Seen in a mirror, the truss's far end is its near end.
          if (step.flip !== undefined && next.mount && o.shape !== 'tower') next.mount.along = 1 - next.mount.along;
          return next;
        });
      }));
    all.slice(1).forEach(([truss, ...rest], i) => {
      const n = i + 2, id = o.id + '-' + n;
      out.push({ ...plain(truss), id, of: o.id, by: o.id, name: name(o, n) });
      for (const x of rest)
        out.push({ ...x, id: x.id + '-' + id, of: x.of || x.id, by: o.id, name: (x.name + ' · ' + n).slice(0, 60), ...(x.mount && { mount: { ...x.mount, to: id } }), ...(x.mirror && { mirror: x.mirror + '-' + id }) });
    });
  }
  return out;
}

/** Turns the copies of one object into objects of their own. `room` is the
 * resolved room. Returns the venue's new list of objects. */
export function bakeCopies(objects, room, id) {
  const source = objects.find((o) => o.id === id);
  if (!source?.array) return objects;
  const made = room.objects.filter((o) => o.by === id);
  const names = new Map(), out = objects.map((o) => {
    if (o.id !== id) return o;
    const { array: _array, ...rest } = o;
    return rest;
  });
  const fresh = made.map((o) => {
    const { of: _of, by: _by, ...rest } = structuredClone(o), next = freshId([...objects, ...[...names.values()].map((x) => ({ id: x }))]);
    names.set(o.id, next);
    return { ...rest, id: next };
  });
  for (const o of fresh) {
    if (o.mount && names.has(o.mount.to)) o.mount.to = names.get(o.mount.to);
    if (o.mirror && names.has(o.mirror)) o.mirror = names.get(o.mirror);
  }
  return [...out, ...fresh].map((o) => (o.kind === 'measure' && o.points.some((p) => names.has(p.on)) ? { ...o, points: o.points.map((p) => (names.has(p.on) ? { ...p, on: names.get(p.on) } : p)) } : o));
}
