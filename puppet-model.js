// What a puppet does: head, eyes, brows, mouth, arms and fingers as plain
// numbers, from what the camera models see or, with nobody there, from the
// sound and the clock. No browser features here, so it is unit tested in Node.
//
// Sides are the puppet's own. Angles are radians: yaw turns the face to the
// right of the picture, pitch lifts it, roll tilts it against the clock.

const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const mix = (a, b, k) => a + (b - a) * k;

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'];
export const REST_FACE = {
  x: 0.5, y: 0.45, size: 0.3, yaw: 0, pitch: 0, roll: 0,
  eyeL: 1, eyeR: 1, lookX: 0, lookY: 0, browL: 0, browR: 0, jaw: 0, smile: 0, pucker: 0, puff: 0,
};

/** One face as the model saw it ({ points, shapes, matrix }) as the numbers of a puppet's face. */
export function faceNumbers({ points, shapes: b, matrix: m }, mirror = true) {
  let [x1, x2, y1, y2] = [1, 0, 1, 0];
  for (let i = 0; i < points.length; i += 3) {
    x1 = Math.min(x1, points[i]);
    x2 = Math.max(x2, points[i]);
    y1 = Math.min(y1, points[i + 1]);
    y2 = Math.max(y2, points[i + 1]);
  }
  const at = (name) => b[name] || 0,
    // An open eye still scores a little; the lids are down well before 1.
    open = (side) => clamp(1 - (at('eyeBlink' + side) - 0.3) / 0.3) * (1 + 0.35 * at('eyeWide' + side)),
    brow = (side) => clamp(at('browInnerUp') * 0.7 + at('browOuterUp' + side) * 0.7 - Math.max(0, at('browDown' + side) - 0.35), -1, 1);
  const f = {
    x: (x1 + x2) / 2, y: (y1 + y2) / 2, size: y2 - y1,
    yaw: m.length < 16 ? 0 : Math.atan2(m[8], m[10]),
    pitch: m.length < 16 ? 0 : Math.asin(clamp(m[9], -1, 1)),
    roll: m.length < 16 ? 0 : Math.atan2(m[1], m[5]),
    eyeL: open('Left'), eyeR: open('Right'),
    // To the right of the picture is outwards for the left eye.
    lookX: clamp((at('eyeLookOutLeft') + at('eyeLookInRight') - at('eyeLookInLeft') - at('eyeLookOutRight')) / 1.3, -1, 1),
    lookY: clamp((at('eyeLookUpLeft') + at('eyeLookUpRight') - at('eyeLookDownLeft') - at('eyeLookDownRight')) / 1.3, -1, 1),
    browL: brow('Left'), browR: brow('Right'),
    jaw: clamp(at('jawOpen') * 1.5 - 0.05),
    smile: clamp((at('mouthSmileLeft') + at('mouthSmileRight')) / 2 - (at('mouthFrownLeft') + at('mouthFrownRight')) * 1.5, -1, 1),
    pucker: clamp(Math.max(at('mouthPucker') - 0.35, at('mouthFunnel')) * 1.5),
    puff: clamp(at('cheekPuff') * 2),
  };
  if (!mirror) return f;
  return { ...f, x: 1 - f.x, yaw: -f.yaw, roll: -f.roll, lookX: -f.lookX, eyeL: f.eyeR, eyeR: f.eyeL, browL: f.browR, browR: f.browL };
}
/** The model's own 52 names, with left and right changed over in a mirror. */
export function mirrorShapes(shapes) {
  const out = {};
  for (const [name, v] of Object.entries(shapes)) out[name.replace(/Left|Right/, (side) => (side === 'Left' ? 'Right' : 'Left'))] = v;
  return out;
}

// ---- Hands and arms ----

const less = (a, b) => [a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => {
  const n = Math.hypot(...a);
  return n > 1e-9 ? a.map((v) => v / n) : [0, 0, 0];
};
/** How far each finger is bent, 0 straight to 1 closed, from the 21 points of a hand in space. */
export function fingerBends(p) {
  return FINGERS.map((_, f) => {
    const at = 1 + f * 4,
      parts = f ? [p[0], p[at], p[at + 1], p[at + 2], p[at + 3]] : [p[at], p[at + 1], p[at + 2], p[at + 3]];
    let bend = 0;
    for (let i = 1; i < parts.length - 1; i++) bend += Math.acos(clamp(dot(unit(less(parts[i], parts[i - 1])), unit(less(parts[i + 1], parts[i]))), -1, 1));
    return clamp((bend - (f ? 0.8 : 0.5)) / (f ? 3.2 : 1.1));
  });
}
// The camera models have y down and z away from the viewer; puppets have y up and z towards the viewer.
const turned = ([x, y, z], mirror) => [mirror ? -x : x, -y, -z];
/** A hand in space: which way the fingers and the back of the hand point, and the bends. */
export function handNumbers({ world, points, side, sign }, mirror = true) {
  const p = world || points.map((q) => [q.x, q.y, 0]),
    own = mirror ? (side === 'left' ? 'right' : 'left') : side,
    palm = Math.max(1e-6, Math.hypot(...less(p[9], p[0]))),
    along = unit(less(p[9], p[0])),
    // From the little finger to the first finger, crossed with the fingers: out of the back of the hand.
    over = unit(cross(less(p[5], p[17]), along)),
    back = side === 'right' ? over.map((v) => -v) : over;
  return {
    side: own,
    sign: sign || '',
    along: turned(along, mirror),
    back: turned(back, mirror),
    bends: fingerBends(p),
    // Seen from the front, from the wrist, in lengths of the palm.
    flat: p.map((q) => { const v = turned(less(q, p[0]), mirror); return [v[0] / palm, -v[1] / palm]; }),
    points: points.map((q) => [mirror ? 1 - q.x : q.x, q.y]),
  };
}
const ARMS = { left: [11, 13, 15], right: [12, 14, 16] };
const LEGS = { left: [23, 25, 27], right: [24, 26, 28] };
/** Shoulders, arms, back and legs from a person's 33 points. A limb that is out of the picture is null. */
export function bodyNumbers({ landmarks, world }, mirror = true) {
  if (!landmarks || !world) return null;
  const seen = (i) => (landmarks[i].visibility ?? 1) > 0.5 && landmarks[i].y < 1.02,
    flat = (i) => [mirror ? 1 - landmarks[i].x : landmarks[i].x, landmarks[i].y],
    way = (a, b) => turned(unit(less(world[b], world[a])), mirror),
    limb = ([a, b, c]) => ({
      upper: seen(a) && seen(b) ? way(a, b) : null,
      lower: seen(b) && seen(c) ? way(b, c) : null,
      flat: [a, b, c].map((i) => (seen(i) ? flat(i) : null)),
    });
  if (!seen(11) || !seen(12)) return null;
  const out = { arms: {}, legs: {} };
  for (const side of ['left', 'right']) {
    const from = mirror ? (side === 'left' ? 'right' : 'left') : side;
    out.arms[side] = limb(ARMS[from]);
    out.legs[side] = limb(LEGS[from]);
  }
  const middle = (a, b) => world[a].map((v, i) => (v + world[b][i]) / 2);
  // From the puppet's right shoulder to its left one, and up the back.
  out.across = way(mirror ? 11 : 12, mirror ? 12 : 11);
  out.up = seen(23) && seen(24) ? turned(unit(less(middle(11, 12), middle(23, 24))), mirror) : null;
  out.shoulders = Math.hypot(landmarks[11].x - landmarks[12].x, landmarks[11].y - landmarks[12].y);
  return out;
}

// ---- With nobody there ----

const chance = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
// A slow, never repeating wander between -1 and 1.
const wander = (t, seed) => Math.sin(t * 0.7 + seed) * 0.5 + Math.sin(t * 0.43 + seed * 2.3) * 0.3 + Math.sin(t * 1.13 + seed * 5.1) * 0.2;
/** Eyelids: 1 open, 0 shut. A blink comes every two to six seconds, sometimes two in a row. */
export function blinkAt(t, seed = 0) {
  const beat = Math.floor(t / 4),
    into = t - beat * 4,
    first = 0.4 + chance(beat + seed * 31) * 2.8,
    lid = (at) => clamp(Math.abs(into - at) / 0.09 - 0.35);
  return Math.min(lid(first), chance(beat * 3 + seed) > 0.75 ? lid(first + 0.32) : 1);
}
/** A face that lives by itself: looks about, blinks, and speaks or sings with the sound. */
export function livingFace(t, audio = {}, seed = 0, liveliness = 1) {
  const glance = Math.floor(t / 1.7 + seed * 0.37),
    k = liveliness,
    lids = blinkAt(t, seed);
  return {
    ...REST_FACE,
    ...soundMouth(audio),
    yaw: wander(t * 0.8, seed + 1) * 0.45 * k,
    pitch: (wander(t * 0.7, seed + 7) * 0.2 - (audio.hit || 0) * 0.12) * k,
    roll: wander(t * 0.6, seed + 4) * 0.2 * k,
    x: 0.5 + wander(t * 0.5, seed + 9) * 0.02 * k,
    eyeL: lids, eyeR: lids,
    lookX: (chance(glance + seed) * 2 - 1) * 0.7 * k,
    lookY: (chance(glance * 7 + seed) * 2 - 1) * 0.35 * k,
    browL: wander(t * 1.1, seed + 12) * 0.4 * k + (audio.hit || 0) * 0.5,
    browR: wander(t * 1.1, seed + 12.6) * 0.4 * k + (audio.hit || 0) * 0.5,
  };
}
/** The mouth from the sound: how loud opens it, dark sounds round it, bright ones widen it. */
export function soundMouth(audio = {}) {
  const voice = clamp((audio.mid || 0) * 1.1 + (audio.level || 0) * 0.5 - 0.12),
    bright = (audio.treble || 0) - (audio.bass || 0) * 0.6;
  return { jaw: clamp(voice * 1.15), smile: clamp(0.25 + bright * 0.7, -0.2, 1), pucker: clamp(-bright * 1.6) * clamp(voice * 3), puff: 0 };
}

/** Moves the numbers of `from` towards `to`; `seconds` is how long the way takes, about. Eyelids and mouth stay quick. */
export function follow(from, to, dt, seconds) {
  if (!from) return { ...to };
  const slow = seconds > 0 ? 1 - Math.exp(-dt / seconds) : 1,
    quick = seconds > 0 ? 1 - Math.exp(-dt / Math.min(seconds, 0.045)) : 1,
    out = {};
  for (const [key, v] of Object.entries(to)) out[key] = Number.isFinite(from[key]) ? mix(from[key], v, /^(eye|jaw|pucker)/.test(key) ? quick : slow) : v;
  return out;
}
/** Gives each face a place in the list that it keeps while it is seen: nearest to where one was before. */
export function keepPlaces(before, now, most) {
  const out = Array(most).fill(null),
    left = [...now];
  before.slice(0, most).forEach((old, i) => {
    if (!old || !left.length) return;
    let best = 0;
    left.forEach((f, k) => {
      if (Math.hypot(f.x - old.x, f.y - old.y) < Math.hypot(left[best].x - old.x, left[best].y - old.y)) best = k;
    });
    if (Math.hypot(left[best].x - old.x, left[best].y - old.y) < Math.max(0.12, old.size)) out[i] = left.splice(best, 1)[0];
  });
  for (let i = 0; i < most && left.length; i++) if (!out[i]) out[i] = left.shift();
  return out;
}

// ---- The names 3D characters use ----

const plain = (name) => name.toLowerCase().replace(/^.*[:|]/, '').replace(/[^a-z0-9]/g, '');
// Bones by the names of the common skeletons. The first match in the file counts.
const SIDED = {
  shoulder: ['shoulder', 'clavicle', 'collar'],
  upperArm: ['upperarm', 'uparm', 'arm'],
  lowerArm: ['lowerarm', 'forearm', 'loarm'],
  hand: ['hand', 'wrist'],
  upperLeg: ['upperleg', 'upleg', 'thigh'],
  lowerLeg: ['lowerleg', 'leg', 'calf', 'shin'],
  eye: ['eye', 'eyeball'],
};
const CENTRE = { hips: ['hips', 'pelvis', 'hip'], spine: ['spine', 'spine1', 'spine01', 'abdomen'], chest: ['chest', 'spine2', 'spine02', 'spine3', 'upperchest'], neck: ['neck', 'neck1', 'neck01'], head: ['head'], jaw: ['jaw'] };
/** A list of bone names -> { head: name, leftUpperArm: name, leftIndex: [names], … }. */
export function findBones(names) {
  const out = {},
    table = new Map();
  for (const name of names) {
    const p = plain(name).replace(/^(mixamorig\d*|bip0*1?|def|jbip[clr]|jbipc|bone|cc(base)?)/, '');
    if (!table.has(p)) table.set(p, name);
  }
  const pick = (list) => {
    for (const w of list) if (table.has(w)) return table.get(w);
  };
  for (const [bone, words] of Object.entries(CENTRE)) out[bone] = pick(words);
  for (const [side, marks] of [['left', ['left', 'l']], ['right', ['right', 'r']]]) {
    const both = (w) => marks.flatMap((m) => [m + w, w + m]);
    for (const [bone, words] of Object.entries(SIDED)) out[side + bone[0].toUpperCase() + bone.slice(1)] = pick(words.flatMap(both));
    for (const finger of FINGERS) {
      const words = finger === 'little' ? ['little', 'pinky'] : [finger],
        joints = [];
      for (const n of [1, 2, 3]) {
        const found = pick(
          words.flatMap((w) => [...both('hand' + w).map((x) => x + n), ...both(w).flatMap((x) => [x + n, x + '0' + n]), ...marks.flatMap((m) => [w + n + m, w + '0' + n + m, m + w + ['proximal', 'intermediate', 'distal'][n - 1]])]),
        );
        if (found) joints.push(found);
      }
      if (joints.length) out[side + finger[0].toUpperCase() + finger.slice(1)] = joints;
    }
  }
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}
// How the shapes of a 3D face go by other names than the 52 the camera model has.
const SPOKEN = {
  aa: (f) => f.jaw * (1 - f.pucker), a: (f) => f.jaw * (1 - f.pucker),
  oh: (f) => f.jaw * f.pucker, o: (f) => f.jaw * f.pucker,
  ou: (f) => f.pucker * (1 - f.jaw), u: (f) => f.pucker * (1 - f.jaw),
  ih: (f) => clamp(f.smile) * f.jaw * 0.6, i: (f) => clamp(f.smile) * f.jaw * 0.6,
  ee: (f) => clamp(f.smile) * f.jaw * 0.4, e: (f) => clamp(f.smile) * f.jaw * 0.4,
  blink: (f) => clamp(1 - Math.max(f.eyeL, f.eyeR)),
  blinkleft: (f) => clamp(1 - f.eyeL), blinkl: (f) => clamp(1 - f.eyeL), eyesclosed: (f) => clamp(1 - Math.max(f.eyeL, f.eyeR)),
  blinkright: (f) => clamp(1 - f.eyeR), blinkr: (f) => clamp(1 - f.eyeR),
  happy: (f) => clamp((f.smile - 0.4) * 1.4), joy: (f) => clamp((f.smile - 0.4) * 1.4), smile: (f) => clamp(f.smile), mouthsmile: (f) => clamp(f.smile),
  sad: (f) => clamp(-f.smile), sorrow: (f) => clamp(-f.smile),
  surprised: (f) => clamp((f.browL + f.browR) / 2 - 0.5) * 1.5,
  mouthopen: (f) => f.jaw, jawopen: (f) => f.jaw,
};
for (const [viseme, from] of [['visemeaa', 'aa'], ['visemeo', 'oh'], ['visemeu', 'ou'], ['visemei', 'ih'], ['visemee', 'ee']]) SPOKEN[viseme] = SPOKEN[from];
/** The rule for a named shape: a function of (face numbers, the 52 by plain name), or null. */
export function shapeRule(name) {
  const p = plain(name).replace(/^(blendshapes?\d*|bs|morph|fclall|fcl|face|vrc)(?=.)/, '');
  const arkit = ARKIT.has(p) ? p : p.replace(/^(brow|eye|jaw|mouth|cheek|nose)(.*)([lr])$/, (all, part, rest, side) => part + rest + (side === 'l' ? 'left' : 'right'));
  const spoken = SPOKEN[p];
  if (ARKIT.has(arkit)) return (f, shapes) => shapes?.[arkit] ?? fromFace(arkit, f);
  return spoken ? (f) => spoken(f) : null;
}
const ARKIT = new Set(
  ('browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight ' +
    'jawForward jawLeft jawOpen jawRight mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft mouthSmileRight mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight noseSneerLeft noseSneerRight tongueOut')
    .toLowerCase()
    .split(' '),
);
// The same shapes for a face that lives by itself, where no camera gives them.
function fromFace(name, f) {
  const left = name.endsWith('left');
  if (name.startsWith('eyeblink')) return clamp(1 - (left ? f.eyeL : f.eyeR));
  if (name.startsWith('eyewide')) return clamp((left ? f.eyeL : f.eyeR) - 1);
  if (name.startsWith('eyelookup')) return clamp(f.lookY);
  if (name.startsWith('eyelookdown')) return clamp(-f.lookY);
  if (name === 'eyelookoutleft' || name === 'eyelookinright') return clamp(f.lookX);
  if (name === 'eyelookinleft' || name === 'eyelookoutright') return clamp(-f.lookX);
  if (name.startsWith('browdown')) return clamp(-(left ? f.browL : f.browR));
  if (name.startsWith('browouterup')) return clamp(left ? f.browL : f.browR);
  if (name === 'browinnerup') return clamp((f.browL + f.browR) / 2);
  if (name === 'jawopen') return f.jaw * 0.8;
  if (name.startsWith('mouthsmile')) return clamp(f.smile);
  if (name.startsWith('mouthfrown')) return clamp(-f.smile);
  if (name === 'mouthpucker') return f.pucker;
  if (name === 'mouthfunnel') return f.pucker * f.jaw;
  if (name === 'cheekpuff') return f.puff;
  return 0;
}
export const plainShapes = (shapes) => (shapes ? Object.fromEntries(Object.entries(shapes).map(([k, v]) => [k.toLowerCase(), v])) : null);
