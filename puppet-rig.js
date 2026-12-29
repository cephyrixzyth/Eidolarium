// Moves the bones and face shapes of a 3D character from puppet numbers
// (puppet-model.js). Works in the character's own space: y up, facing +z.
import { FINGERS, cross, findBones, plainShapes, shapeRule, unit } from './puppet-model.js';

const DEFAULT_ARM = { left: { upper: unit([0.3, -1, 0.04]), lower: unit([0.12, -1, 0.22]) }, right: { upper: unit([-0.3, -1, 0.04]), lower: unit([-0.12, -1, 0.22]) } };
const cap = (side, bone) => side + bone[0].toUpperCase() + bone.slice(1);

// VRM files say which bone is which and what each expression moves. Their names, for the rules.
export function vrmOf(doc) {
  const one = doc.extensions?.VRMC_vrm,
    old = doc.extensions?.VRM;
  if (!one && !old) return null;
  const bones = {},
    names = {};
  const list = one ? Object.entries(one.humanoid?.humanBones || {}).map(([bone, b]) => [bone, b.node]) : (old.humanoid?.humanBones || []).map((b) => [b.bone, b.node]);
  for (const [bone, node] of list) names[bone] = node;
  for (const key of ['hips', 'spine', 'chest', 'neck', 'head', 'jaw']) bones[key] = names[key];
  bones.chest ??= names.upperChest;
  for (const side of ['left', 'right']) {
    for (const part of ['shoulder', 'upperArm', 'lowerArm', 'hand', 'upperLeg', 'lowerLeg', 'eye']) bones[cap(side, part)] = names[cap(side, part)];
    for (const f of FINGERS) {
      const joints = (f === 'thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']).map((j) => names[cap(side, f) + j]).filter((n) => n !== undefined);
      // The older files call the thumb's three joints like those of the others.
      const thumb = f === 'thumb' && names[cap(side, f) + 'Intermediate'] !== undefined ? ['Proximal', 'Intermediate', 'Distal'].map((j) => names[cap(side, f) + j]).filter((n) => n !== undefined) : null;
      if (joints.length) bones[cap(side, f)] = thumb || joints;
    }
  }
  const faces = one
    ? Object.entries({ ...one.expressions?.preset, ...one.expressions?.custom }).map(([name, e]) => ({ name, binds: (e.morphTargetBinds || []).map((b) => ({ node: b.node, index: b.index, weight: b.weight })) }))
    : (old.blendShapeMaster?.blendShapeGroups || []).map((e) => ({ name: e.presetName && e.presetName !== 'unknown' ? e.presetName : e.name || '', binds: (e.binds || []).map((b) => ({ mesh: b.mesh, index: b.index, weight: b.weight / 100 })) }));
  return { bones: Object.fromEntries(Object.entries(bones).filter(([, v]) => v !== undefined)), faces, backwards: !one };
}

/** Finds the bones and shapes of one copy of a character. `vrm` is what vrmOf found, its nodes marked in userData. */
export function createRig(root, vrm = null) {
  const Quaternion = root.quaternion.constructor,
    Vector3 = root.position.constructor;
  const byName = new Map(),
    byNode = new Map(),
    meshes = [];
  root.traverse((o) => {
    if (o !== root && o.name && !o.isMesh && !byName.has(o.name)) byName.set(o.name, o);
    if (o.userData.node !== undefined && !byNode.has(o.userData.node)) byNode.set(o.userData.node, o);
    if (o.isMesh && o.morphTargetDictionary) meshes.push(o);
  });
  const found = vrm ? vrm.bones : findBones([...byName.keys()]),
    get = (id) => (vrm ? byNode.get(id) : byName.get(id)),
    bone = {};
  for (const [key, id] of Object.entries(found)) {
    const o = Array.isArray(id) ? id.map(get).filter(Boolean) : get(id);
    if (Array.isArray(o) ? o.length : o) bone[key] = o;
  }
  // A head without a body turns as a whole.
  if (!bone.neck && !bone.chest && !bone.spine) bone.head = root;
  const all = Object.values(bone).flat(),
    rest = new Map(all.map((o) => [o, o.quaternion.clone()])),
    shown = new Map(all.map((o) => [o, o.quaternion.clone()]));

  // Turns and places in the character's own space.
  const turnOf = (o) => {
    const q = o.quaternion.clone();
    for (let p = o.parent; p && p !== root.parent; p = p.parent) q.premultiply(p.quaternion);
    return q;
  };
  root.updateMatrixWorld(true);
  const placeOf = (o) => root.parent.worldToLocal(o.getWorldPosition(new Vector3()));
  const between = (a, b) => (a && b ? placeOf(b).sub(placeOf(a)).normalize() : null);
  // Directions at rest, kept in the space of the bone itself so that they turn with it.
  const inBone = (o, v) => v && v.clone().applyQuaternion(turnOf(o).invert());
  const along = new Map();
  for (const side of ['left', 'right']) {
    const at = (part) => bone[cap(side, part)],
      hand = at('hand');
    for (const [a, b] of [['upperArm', 'lowerArm'], ['lowerArm', 'hand'], ['upperLeg', 'lowerLeg']]) if (at(a) && at(b)) along.set(at(a), inBone(at(a), between(at(a), at(b))));
    if (at('lowerLeg')) {
      const foot = at('lowerLeg').children.find((c) => c.isBone);
      if (foot) along.set(at('lowerLeg'), inBone(at('lowerLeg'), between(at('lowerLeg'), foot)));
    }
    if (!hand) continue;
    const base = (f) => at(f)?.[0],
      middle = base('middle') || base('index');
    const way = middle ? between(hand, middle) : between(at('lowerArm'), hand);
    if (way) along.set(hand, inBone(hand, way));
    const first = base('index'),
      last = base('little') || base('ring');
    if (first && last && first !== last && way) {
      const over = unit(cross(placeOf(first).sub(placeOf(last)).toArray(), way.toArray())),
        back = new Vector3(...over).multiplyScalar(side === 'right' ? -1 : 1);
      hand.userData.puppetBack = inBone(hand, back).toArray();
    }
  }
  // What each shape of the face does. A character with the camera model's own shapes uses those alone.
  const shapes = [];
  let exact = 0;
  for (const m of meshes)
    for (const [name, index] of Object.entries(m.morphTargetDictionary)) {
      const rule = shapeRule(name);
      if (!rule) continue;
      if (rule.length > 1) exact++;
      shapes.push({ m, index, rule, weight: 1 });
    }
  if (vrm?.faces.length && exact < 20) {
    shapes.length = 0;
    const said = vrm.faces.map((e) => ({ ...e, rule: shapeRule(e.name) })).filter((e) => e.rule && e.binds.length);
    for (const e of said)
      for (const b of e.binds)
        for (const m of meshes) {
          const of = b.node !== undefined ? up(m, (o) => o.userData.node === b.node) : up(m, (o) => o.userData.mesh === b.mesh);
          if (of && b.index < m.morphTargetInfluences.length) shapes.push({ m, index: b.index, rule: e.rule, weight: b.weight });
        }
  }
  function up(o, test) {
    for (; o && o !== root.parent; o = o.parent) if (test(o)) return true;
    return false;
  }
  const feet = ['left', 'right'].map((s) => bone[cap(s, 'lowerLeg')]?.children.find((c) => c.isBone)).filter(Boolean),
    ground = feet.length ? Math.min(...feet.map((f) => placeOf(f).y)) : 0;
  const headAt = bone.head && bone.head !== root ? placeOf(bone.head) : null;

  const set = (o, wanted) => {
    // From a turn in the character's space to the bone's own.
    const parent = o.parent === root.parent ? new Quaternion() : turnOf(o.parent);
    o.quaternion.copy(parent.invert().multiply(wanted));
  };
  const turnBy = (o, q) => set(o, turnOf(o).premultiply(q));
  const aim = (o, to) => {
    const from = along.get(o);
    if (!from) return;
    turnBy(o, new Quaternion().setFromUnitVectors(from.clone().applyQuaternion(turnOf(o)).normalize(), new Vector3(...to)));
  };
  const X = new Vector3(1, 0, 0),
    Y = new Vector3(0, 1, 0),
    Z = new Vector3(0, 0, 1);
  const angles = (yaw, pitch, roll) => new Quaternion().setFromAxisAngle(Y, yaw).multiply(new Quaternion().setFromAxisAngle(X, -pitch)).multiply(new Quaternion().setFromAxisAngle(Z, roll));

  /** Poses the character. `animated`: an animation plays underneath and keeps the limbs the camera can't see. */
  function pose(face, { body = null, hands = {}, animated = false, legs = false } = {}, dt = 0, steady = 0.35) {
    if (!animated) for (const [o, q] of rest) o.quaternion.copy(q);
    if (body?.across || body?.up) {
      const twist = body.across ? Math.max(-0.9, Math.min(0.9, Math.atan2(-body.across[2], Math.abs(body.across[0]) + 1e-6))) : 0,
        lean = body.up ? Math.max(-0.6, Math.min(0.6, Math.atan2(-body.up[0], Math.max(0.2, body.up[1])))) : 0,
        parts = [bone.spine, bone.chest].filter(Boolean);
      for (const o of parts) turnBy(o, angles((twist * 0.8) / parts.length, 0, lean / parts.length));
    }
    const necks = [bone.neck, bone.head].filter(Boolean);
    // The head's turn is the camera's, whatever the body does below it.
    for (const o of necks) turnBy(o, angles((face.yaw * 0.9) / necks.length, (face.pitch * 0.9) / necks.length, (face.roll * 0.9) / necks.length));
    for (const side of ['left', 'right']) {
      const at = (part) => bone[cap(side, part)],
        arm = body?.arms[side],
        hand = hands[side],
        o = at('hand');
      if (at('upperArm') && (arm?.upper || !animated)) {
        aim(at('upperArm'), arm?.upper || DEFAULT_ARM[side].upper);
        if (at('lowerArm')) aim(at('lowerArm'), arm?.lower || (arm?.upper ? arm.upper : DEFAULT_ARM[side].lower));
      }
      if (o && hand) {
        aim(o, hand.along);
        const kept = o.userData.puppetBack;
        if (kept) {
          // Turned round its own length until the back of the hand is right.
          const flat = (v) => v.sub(new Vector3(...hand.along).multiplyScalar(v.dot(new Vector3(...hand.along))));
          const now = flat(new Vector3(...kept).applyQuaternion(turnOf(o))),
            to = flat(new Vector3(...hand.back));
          if (now.length() > 0.05 && to.length() > 0.05) turnBy(o, new Quaternion().setFromUnitVectors(now.normalize(), to.normalize()));
          const back = new Vector3(...kept).applyQuaternion(turnOf(o)),
            axis = back.clone().cross(new Vector3(...along.get(o).toArray()).applyQuaternion(turnOf(o))).normalize();
          FINGERS.forEach((f, i) =>
            (at(f) || []).forEach((joint, k) => turnBy(joint, new Quaternion().setFromAxisAngle(axis, hand.bends[i] * (f === 'thumb' ? 0.55 : [1.2, 1.6, 1.0][k])))),
          );
        }
      } else if (o && !animated) {
        const kept = o.userData.puppetBack;
        if (kept) {
          // At rest fingers are never quite straight.
          const axis = new Vector3(...kept).applyQuaternion(turnOf(o)).cross(along.get(o).clone().applyQuaternion(turnOf(o))).normalize();
          for (const f of FINGERS.slice(1)) for (const joint of at(f) || []) turnBy(joint, new Quaternion().setFromAxisAngle(axis, 0.18));
        }
      }
      if (legs && body?.legs[side].upper && at('upperLeg')) {
        aim(at('upperLeg'), body.legs[side].upper);
        if (at('lowerLeg')) aim(at('lowerLeg'), body.legs[side].lower || body.legs[side].upper);
      }
      const eye = at('eye');
      if (eye) turnBy(eye, angles(face.lookX * 0.35, face.lookY * 0.25, 0));
    }
    if (bone.jaw && !shapes.some((q) => q.rule({ ...face, jaw: 1, pucker: 0 }, null) > 0.5)) turnBy(bone.jaw, angles(0, -face.jaw * 0.4, 0));
    // Glide, so that a misread frame does not make the limbs jump.
    const k = dt > 0 && steady > 0 ? 1 - Math.exp(-dt / (0.02 + steady * 0.2)) : 1;
    for (const [o, q] of shown) {
      q.slerp(o.quaternion, k);
      o.quaternion.copy(q);
    }
    const seen = plainShapes(face.shapes),
      sum = new Map();
    for (const { m, index, rule, weight } of shapes) {
      const list = sum.get(m) || sum.set(m, new Map()).get(m);
      list.set(index, (list.get(index) || 0) + Math.max(0, Math.min(1, rule(face, seen))) * weight);
    }
    for (const [m, list] of sum) for (const [index, value] of list) m.morphTargetInfluences[index] = Math.min(1, value);
    if (legs && feet.length && body?.legs.left.upper && body.legs.right.upper) {
      root.updateMatrixWorld(true);
      return ground - Math.min(...feet.map((f) => placeOf(f).y));
    }
    return 0;
  }
  return { pose, headAt, bones: Object.keys(bone), shapes: shapes.length };
}
