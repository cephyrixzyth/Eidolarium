import test from 'node:test';
import assert from 'node:assert/strict';
import { blinkAt, bodyNumbers, faceNumbers, findBones, fingerBends, follow, handNumbers, keepPlaces, livingFace, mirrorShapes, plainShapes, shapeRule, REST_FACE } from '../puppet-model.js';
import { createRig, vrmOf } from '../puppet-rig.js';
import { avatarDefaults, avatarLab, validateAvatar } from '../avatar-lab.js';
import { faceShape } from '../face-shape.js';
import { validateFigure } from '../figure-model.js';
import * as T from '../vendor/three-0.188.0.min.js';

const near = (a, b, by = 0.02) => assert.ok(Math.abs(a - b) < by, a + ' is not near ' + b);
// Column after column, as the face model gives it: turned right, then lifted, then tilted.
function matrix(yaw, pitch, roll) {
  const q = new T.Group();
  q.rotation.set(-pitch, yaw, roll, 'YXZ');
  q.updateMatrix();
  return q.matrix.elements;
}
const face = (more = {}, m = matrix(0, 0, 0)) => ({ points: [0.3, 0.2, 0, 0.5, 0.6, 0], shapes: more, matrix: [...m] });

test('a face becomes numbers, and a mirror changes the sides', () => {
  const seen = face({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0.1, jawOpen: 0.5, mouthSmileLeft: 0.8, mouthSmileRight: 0.8, eyeLookOutLeft: 0.8, eyeLookInRight: 0.8 }, matrix(0.4, 0.2, -0.3));
  const f = faceNumbers(seen, false);
  near(f.yaw, 0.4);
  near(f.pitch, 0.2);
  near(f.roll, -0.3);
  near(f.x, 0.4);
  near(f.size, 0.4);
  assert.equal(f.eyeL, 0);
  assert.equal(f.eyeR, 1);
  assert.ok(f.jaw > 0.6 && f.smile > 0.7 && f.lookX > 0.9);
  const m = faceNumbers(seen, true);
  near(m.yaw, -0.4);
  near(m.pitch, 0.2);
  near(m.roll, 0.3);
  near(m.x, 0.6);
  assert.equal(m.eyeL, 1);
  assert.equal(m.eyeR, 0);
  assert.deepEqual(mirrorShapes({ eyeBlinkLeft: 1, jawOpen: 2 }), { eyeBlinkRight: 1, jawOpen: 2 });
  assert.ok(Number.isFinite(faceNumbers({ points: [0, 0, 0], shapes: {}, matrix: [] }).yaw), 'no turn given');
});

// A left hand, palm to the camera, fingers up: the thumb is on the right of the picture… of its owner's own left hand seen from the front.
function hand(bend = 0) {
  const p = [[0, 0, 0]];
  const add = (x, y, count, len) => {
    let [a, b, c, angle] = [x, y, 0, 0];
    p.push([a, b, c]);
    for (let i = 0; i < count; i++) {
      angle += bend;
      b -= Math.cos(angle) * len;
      c -= Math.sin(angle) * len; // towards the camera, where the palm is
      p.push([a, b, c]);
    }
  };
  add(-0.03, -0.03, 3, 0.02);
  add(-0.03, -0.09, 3, 0.025);
  add(-0.01, -0.09, 3, 0.03);
  add(0.01, -0.085, 3, 0.027);
  add(0.03, -0.08, 3, 0.02);
  return p;
}
test('fingers bend, and the back of the hand is found on both sides', () => {
  assert.ok(fingerBends(hand(0)).every((v) => v < 0.05));
  assert.ok(fingerBends(hand(1.3)).slice(1).every((v) => v > 0.75), String(fingerBends(hand(1.3))));
  const seen = { world: hand(), points: hand().map(([x, y]) => ({ x: x + 0.5, y: y + 0.5 })), side: 'left', sign: '' };
  const n = handNumbers(seen, false);
  assert.equal(n.side, 'left');
  near(n.along[1], 1, 0.05);
  assert.ok(n.back[2] < -0.9, 'the palm looks at the camera, the back away from it: ' + n.back);
  const m = handNumbers(seen, true);
  assert.equal(m.side, 'right');
  assert.ok(m.back[2] < -0.9);
  near(m.flat[5][0], -n.flat[5][0]);
});

test('arms point where they point, and what is out of the picture is left out', () => {
  const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 })),
    world = Array.from({ length: 33 }, () => [0, 0, 0]);
  // Facing the camera, the left side is on the right of the picture.
  Object.assign(world, { 11: [0.2, -0.4, 0], 12: [-0.2, -0.4, 0], 13: [0.5, -0.4, 0], 15: [0.5, -0.7, 0], 14: [-0.2, -0.1, 0], 16: [-0.2, 0.2, 0], 23: [0.1, 0, 0], 24: [-0.1, 0, 0] });
  landmarks[16].visibility = 0.1;
  const n = bodyNumbers({ landmarks, world }, false);
  near(n.arms.left.upper[0], 1);
  near(n.arms.left.lower[1], 1);
  near(n.arms.right.upper[1], -1);
  assert.equal(n.arms.right.lower, null);
  near(n.across[0], 1);
  near(n.up[1], 1);
  const m = bodyNumbers({ landmarks, world }, true);
  near(m.arms.right.upper[0], -1);
  assert.equal(m.arms.left.lower, null);
  near(m.across[0], 1);
  landmarks[11].visibility = 0;
  assert.equal(bodyNumbers({ landmarks, world }), null);
});

test('a face by itself blinks, looks about and speaks only with the sound', () => {
  let shut = 0;
  for (let t = 0; t < 40; t += 1 / 30) {
    const f = livingFace(t, {}, 3);
    if (f.eyeL < 0.2) shut++;
    assert.ok(f.jaw === 0 && Math.abs(f.yaw) < 0.6 && Math.abs(f.lookX) <= 1);
  }
  assert.ok(shut > 10 && shut < 200, String(shut));
  assert.equal(blinkAt(7.3, 2), blinkAt(7.3, 2));
  assert.ok(livingFace(1, { mid: 0.8, level: 0.6 }).jaw > 0.5);
  const half = follow({ yaw: 0, jaw: 0 }, { yaw: 1, jaw: 1 }, 0.05, 0.3);
  assert.ok(half.jaw > half.yaw && half.yaw > 0.1, 'the mouth is quicker than the head');
});

test('people keep their places', () => {
  const at = (x) => ({ x, y: 0.5, size: 0.2 });
  let list = keepPlaces([], [at(0.2), at(0.8)], 3);
  assert.deepEqual(list.map((f) => f?.x), [0.2, 0.8, undefined]);
  list = keepPlaces(list, [at(0.78), at(0.22)], 3);
  assert.deepEqual(list.map((f) => f?.x), [0.22, 0.78, undefined]);
  list = keepPlaces(list, [at(0.79)], 3);
  assert.deepEqual(list.map((f) => f?.x), [undefined, 0.79, undefined]);
});

test('bones and shapes are known by many names', () => {
  const mixamo = findBones(['mixamorigHips', 'mixamorigSpine', 'mixamorigHead', 'mixamorigLeftArm', 'mixamorigLeftForeArm', 'mixamorigLeftHand', 'mixamorigLeftHandIndex1', 'mixamorigLeftHandIndex2', 'mixamorigLeftUpLeg', 'mixamorigLeftLeg']);
  assert.equal(mixamo.leftUpperArm, 'mixamorigLeftArm');
  assert.equal(mixamo.leftLowerLeg, 'mixamorigLeftLeg');
  assert.deepEqual(mixamo.leftIndex, ['mixamorigLeftHandIndex1', 'mixamorigLeftHandIndex2']);
  assert.equal(mixamo.rightHand, undefined);
  const other = findBones(['upperarm_l', 'lowerarm_l', 'hand_r', 'index_01_l', 'pelvis', 'upper_arm.R', 'pinky_02_r']);
  assert.equal(other.leftUpperArm, 'upperarm_l');
  assert.equal(other.rightUpperArm, 'upper_arm.R');
  assert.equal(other.hips, 'pelvis');
  assert.deepEqual(other.rightLittle, ['pinky_02_r']);
  const f = { ...REST_FACE, jaw: 0.5, eyeL: 0 };
  assert.equal(shapeRule('eyeBlink_L')(f, null), 1);
  assert.equal(shapeRule('blendShape1.eyeBlinkRight')(f, plainShapes({ eyeBlinkRight: 0.4 })), 0.4);
  assert.equal(shapeRule('viseme_aa')(f), 0.5);
  assert.equal(shapeRule('Muscles'), null);
});

// A small figure of nothing but bones, arms stretched out.
function figure() {
  const root = new T.Group(),
    holder = new T.Group();
  holder.add(root);
  const add = (name, parent, x, y, z = 0) => {
    const b = new T.Group();
    b.name = name;
    b.isBone = true;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = add('Hips', root, 0, 1),
    chest = add('Chest', add('Spine', hips, 0, 0.2), 0, 0.2),
    head = add('Head', add('Neck', chest, 0, 0.15), 0, 0.1);
  const out = { root, head };
  for (const [side, k] of [['Left', 1], ['Right', -1]]) {
    const arm = add(side + 'Arm', chest, 0.2 * k, 0.1),
      fore = add(side + 'ForeArm', arm, 0.3 * k, 0),
      hand = add(side + 'Hand', fore, 0.3 * k, 0);
    // Turned bones: what the file calls straight is its own affair.
    hand.rotation.x = 0.7 * k;
    const spread = (name, z) => add(side + 'Hand' + name + '2', add(side + 'Hand' + name + '1', hand, 0.1 * k, Math.sin(0.7 * k) * z, Math.cos(0.7 * k) * z), 0.04 * k, 0);
    out['index' + side] = spread('Index', 0.03);
    spread('Middle', 0.01);
    spread('Pinky', -0.03);
    const leg = add(side + 'UpLeg', hips, 0.1 * k, 0),
      shin = add(side + 'Leg', leg, 0, -0.5);
    add(side + 'Foot', shin, 0, -0.5);
    Object.assign(out, { ['arm' + side]: arm, ['fore' + side]: fore, ['hand' + side]: hand, ['foot' + side]: shin.children[0] });
  }
  return out;
}
const at = (o) => o.getWorldPosition(new T.Vector3());
const way = (a, b) => at(b).sub(at(a)).normalize();

test('a skeleton follows the head, the arms, the hands and the legs', () => {
  const f = figure(),
    rig = createRig(f.root);
  near(rig.headAt.y, 1.65);
  rig.pose({ ...REST_FACE }, {}, 0);
  f.root.updateMatrixWorld(true);
  assert.ok(way(f.armLeft, f.foreLeft).y < -0.9, 'arms hang when nobody moves them');
  const body = {
    across: [1, 0, 0], up: [0, 1, 0],
    arms: { left: { upper: [0, 1, 0], lower: [0, 0, 1] }, right: { upper: [-1, 0, 0], lower: null } },
    legs: { left: { upper: [0.7071, -0.7071, 0], lower: [0, -1, 0] }, right: { upper: [-0.7071, -0.7071, 0], lower: [0, -1, 0] } },
  };
  const hands = { left: { along: [0, 1, 0], back: [0, 0, -1], bends: [0, 0, 0, 0, 0] } };
  const lift = rig.pose({ ...REST_FACE, yaw: 0.6 }, { body, hands, legs: true }, 0);
  f.root.updateMatrixWorld(true);
  near(way(f.armLeft, f.foreLeft).y, 1);
  near(way(f.foreLeft, f.handLeft).z, 1);
  near(way(f.armRight, f.foreRight).x, -1);
  near(way(f.handLeft, f.indexLeft.parent.parent.children[1]).y, 1, 0.05);
  // Palm to the viewer, fingers up: the first finger of a left hand is on the left of the picture.
  assert.ok(at(f.indexLeft).x < at(f.handLeft.children[2]).x - 0.03, 'the hand is the right way round');
  near(new T.Vector3(0, 0, 1).applyQuaternion(f.head.getWorldQuaternion(f.head.quaternion.clone())).x, Math.sin(0.54), 0.03);
  near(lift, -(1 - 0.5 * 0.7071 - 0.5), 0.02);
  // Closed, the fingertips come round to the palm.
  rig.pose({ ...REST_FACE }, { body, hands: { left: { ...hands.left, bends: [1, 1, 1, 1, 1] } } }, 0);
  f.root.updateMatrixWorld(true);
  assert.ok(way(f.indexLeft.parent, f.indexLeft).z > 0.8);
});

test('the file of a character names its bones and expressions', () => {
  const doc = { extensions: { VRM: { humanoid: { humanBones: [{ bone: 'head', node: 4 }, { bone: 'leftUpperArm', node: 5 }, { bone: 'leftIndexProximal', node: 6 }] }, blendShapeMaster: { blendShapeGroups: [{ presetName: 'a', binds: [{ mesh: 0, index: 2, weight: 100 }] }] } } } };
  const v = vrmOf(doc);
  assert.deepEqual(v.bones, { head: 4, leftUpperArm: 5, leftIndex: [6] });
  assert.equal(v.backwards, true);
  const one = vrmOf({ extensions: { VRMC_vrm: { humanoid: { humanBones: { head: { node: 1 } } }, expressions: { preset: { aa: { morphTargetBinds: [{ node: 3, index: 0, weight: 1 }] } } } } } });
  assert.deepEqual(one.faces[0].binds, [{ node: 3, index: 0, weight: 1 }]);
  assert.equal(vrmOf({}), null);
});

test('settings are checked', () => {
  const d = avatarLab.validate({});
  assert.deepEqual(validateAvatar(d), avatarDefaults());
  assert.throws(() => validateAvatar({ character: 'dog' }));
  assert.throws(() => validateAvatar({ people: 9 }));
  assert.throws(() => validateAvatar({ skin: 'red' }));
  assert.throws(() => validateAvatar({ pictures: { open: { data: 'x' } } }));
  assert.equal(validateFigure({}).puppet, 'none', 'old shows keep their animations');
  assert.throws(() => validateFigure({ puppet: 'dog' }));
  assert.equal(faceShape().length, 468 * 3);
});
