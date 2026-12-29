// An avatar as an engine of the Workshop: a character that copies the head,
// face, arms and hands of whoever stands in front of the camera, or that lives
// by itself and speaks with the sound.
import { buildForm, element, targets, validateOptions } from './lab-form.js';
import { CHARACTERS, DRAWN, drawCharacter, drawOwnFace } from './avatar-draw.js';
import { faceShape } from './face-shape.js';
import { embedImage, prepareImage } from './media-assets.js';
import { validatePicture } from './media-model.js';
import { turnHue } from './dot-painter.js';
import { follow, livingFace, soundMouth } from './puppet-model.js';
import { cameraRow, watchPerson } from './puppet-sight.js';

const SOURCES = { camera: 'The camera', voice: 'The camera, the mouth by the sound', sound: 'Nobody: it lives by itself and speaks with the sound' };
const limits = {
  people: [1, 4, 1],
  size: [0.2, 2, 0.01],
  x: [0, 1, 0.001],
  y: [0, 1, 0.001],
  travel: [0, 1.5, 0.01],
  turning: [0, 2, 0.01],
  feeling: [0, 2, 0.01],
  talk: [0, 3, 0.01],
  steady: [0, 1, 0.01],
  bounce: [0, 1, 0.01],
  line: [0, 4, 0.01],
  jaw: [0, 1, 0.01],
  smile: [-1, 1, 0.01],
};
const NAMES = {
  people: 'How many people it copies',
  size: 'Size',
  x: 'Place, left to right',
  y: 'Place, top to bottom',
  travel: 'Moves about with you',
  turning: 'Turns its head with you',
  feeling: 'Shows what the face does',
  talk: 'Mouth with the sound',
  steady: 'Steadiness',
  bounce: 'Bounces with the beat',
  line: 'Line width',
  jaw: 'Opens the mouth',
  smile: 'Smiles',
};
const COLORS = { skin: 'Skin', second: 'Second colour', accent: 'Eyes and lights', lines: 'Lines' };
// Colours that suit each character, taken when it is chosen.
const COSTUMES = {
  monster: ['#7ed957', '#ff8a3d', '#ffcf33'], cat: ['#f4a259', '#5b8e7d', '#8cd867'], rabbit: ['#e9e4f0', '#f7a8b8', '#7b4b94'], robot: ['#9fb4c7', '#4f6d8a', '#4be3ff'],
  ghost: ['#eef4ff', '#b7c8ee', '#8f7bff'], skull: ['#efe8d2', '#5a4e7c', '#ff4d4d'], alien: ['#8be28b', '#5a3f9e', '#d3ff5c'], pumpkin: ['#f58a1f', '#4d7c34', '#ffd23f'],
  dots: ['#3fd8ff', '#7d6bff', '#ffffff'], wires: ['#3fd8ff', '#4b7dff', '#ffffff'], pictures: ['#ffffff', '#ffffff', '#ffffff'],
};
const PICTURES = { shut: 'Mouth shut', open: 'Mouth open', blink: 'Eyes shut', both: 'Eyes shut, mouth open' };
const COLOR = /^#[0-9a-f]{6}$/i;

export function avatarDefaults() {
  const [skin, second, accent] = COSTUMES.monster;
  return {
    character: 'monster', style: 'solid', source: 'camera', people: 1,
    size: 0.8, x: 0.5, y: 0.45, travel: 0.6, turning: 1, feeling: 1, talk: 1, steady: 0.35, bounce: 0.15, line: 1, jaw: 0, smile: 0,
    mirror: true, body: true, alone: true, skin, second, accent, lines: '#140d18', pictures: { shut: null, open: null, blink: null, both: null },
  };
}
export function validateAvatar(value) {
  const d = avatarDefaults(),
    s = validateOptions(value, d, limits, { character: Object.keys(CHARACTERS), style: Object.keys(DRAWN), source: Object.keys(SOURCES) }, ['mirror', 'body', 'alone']);
  for (const key of Object.keys(COLORS)) if (!COLOR.test((s[key] = value[key] ?? d[key]))) throw new Error('Choose a colour.');
  s.pictures = Object.fromEntries(Object.keys(PICTURES).map((key) => [key, validatePicture(value.pictures?.[key])]));
  return s;
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateAvatar, edit);
  let closed = false;
  const who = form.group('Character');
  const character = form.select(who, 'character', 'Character', CHARACTERS);
  character.onchange = () => {
    const [skin, second, accent] = COSTUMES[character.value];
    form.change({ character: character.value, skin, second, accent });
  };
  form.select(who, 'style', 'Drawn as', DRAWN);
  const style = who.lastElementChild;
  form.range(who, 'line', NAMES.line, limits.line);
  const colours = [];
  for (const [key, name] of Object.entries(COLORS)) {
    const input = element('input');
    input.type = 'color';
    input.dataset.param = key;
    input.onchange = () => form.change({ [key]: input.value });
    form.bindings.push((s) => (input.value = s[key]));
    colours.push(form.row(who, name, input));
  }
  const own = form.group('My own pictures'),
    note = element('p');
  for (const [key, name] of Object.entries(PICTURES)) {
    const file = element('input');
    file.type = 'file';
    file.accept = 'image/*';
    file.dataset.picture = key;
    file.onchange = async () => {
      const [chosen] = file.files;
      file.value = '';
      if (!chosen) return;
      note.textContent = 'Reading the picture…';
      try {
        const picture = await embedImage(chosen);
        if (!closed) form.change({ pictures: { ...form.get().pictures, [key]: picture } });
      } catch (e) {
        note.textContent = e.message;
      }
    };
    form.row(own, name, file);
  }
  note.className = 'hint';
  own.append(note);
  form.bindings.push((s) => {
    own.hidden = s.character !== 'pictures';
    style.hidden = ['pictures', 'dots', 'wires'].includes(s.character);
    colours.forEach((row, i) => (row.hidden = s.character === 'pictures' || (i === 3 && (s.style !== 'solid' || ['dots', 'wires'].includes(s.character)))));
    const have = Object.entries(PICTURES).filter(([k]) => s.pictures[k]).map(([, n]) => n.toLowerCase());
    note.textContent = have.length ? 'Chosen: ' + have.join(', ') + '. Missing ones use the nearest.' : 'Choose at least “Mouth shut” and “Mouth open”, with a see-through background and of the same size.';
  });
  const moves = form.group('Moved by');
  form.select(moves, 'source', 'Moved by', SOURCES);
  cameraRow(form, moves, (s) => s.source !== 'sound');
  for (const key of ['people', 'travel', 'turning', 'feeling', 'talk', 'steady', 'bounce', 'jaw', 'smile']) form.range(moves, key, NAMES[key], limits[key]);
  form.check(moves, 'mirror', 'Like a mirror');
  form.check(moves, 'body', 'Shoulders, arms and hands too');
  form.check(moves, 'alone', 'Lives by itself while nobody is there');
  const place = form.group('Place');
  for (const key of ['size', 'x', 'y']) form.range(place, key, NAMES[key], limits[key]);
  form.sync();
  return () => {
    closed = true;
    form.dispose();
  };
}

// The points of a face that nobody shows the camera, posed from its numbers.
function posedFace(f) {
  const shape = faceShape(),
    out = new Float32Array(shape.length),
    [cy, sy, cp, sp, cr, sr] = [Math.cos(f.yaw), Math.sin(f.yaw), Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.roll), Math.sin(f.roll)];
  for (let i = 0; i < shape.length; i += 3) {
    let [x, y, z] = [shape[i], shape[i + 1], shape[i + 2]];
    // The lips part at about -4.4; everything below goes down with the jaw.
    const under = Math.min(1, Math.max(0, (-4.35 - y) / 0.3)) * Math.max(0, 1 - Math.abs(x) / 7);
    y -= under * f.jaw * 2.2;
    const lip = Math.max(0, 1 - Math.hypot(x / 3.4, (y + 4.4) / 1.6));
    y += lip * Math.abs(x) * 0.35 * f.smile;
    x *= 1 + lip * (0.15 * f.smile - 0.4 * f.pucker);
    // The upper lids come down to the lower ones.
    const eye = x > 0 ? f.eyeL : f.eyeR,
      lid = Math.hypot((Math.abs(x) - 3.2) / 1.5, (y - 2.7) / 0.75);
    if (lid < 1 && y > 2.45) y += (2.45 - y) * (1 - Math.min(1, eye)) * 0.9;
    [y, z] = [y * cp + z * sp, z * cp - y * sp];
    [x, z] = [x * cy + z * sy, z * cy - x * sy];
    [x, y] = [x * cr - y * sr, y * cr + x * sr];
    out[i] = x / 8.8;
    out[i + 1] = -y / 8.8;
    out[i + 2] = -z / 8.8;
  }
  return out;
}

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d');
  let s = initial,
    images = prepared || {},
    watch = null,
    last = null,
    shown = [], // each place's smoothed face
    alone = [],
    limbs = { left: null, right: null },
    gone = false;
  const wanted = () => ({ faces: s.people, hands: s.body, body: s.body });
  function sight() {
    const on = !options.offline && s.source !== 'sound';
    if (!on) {
      watch?.dispose();
      watch = null;
    } else if (watch) watch.want(wanted());
    else watch = watchPerson(wanted());
  }
  sight();
  function load() {
    const now = s;
    preparePictures(now).then((next) => {
      if (!gone && s.pictures === now.pictures) images = next;
    });
  }
  // The points of a hand glide too, or its fingers would shake.
  function glide(side, hand, dt) {
    const before = limbs[side];
    if (!hand) return (limbs[side] = null);
    const k = before ? 1 - Math.exp(-dt / (0.02 + s.steady * 0.12)) : 1;
    return (limbs[side] = { ...hand, flat: hand.flat.map((p, i) => p.map((v, a) => (before ? before.flat[i][a] : v) * (1 - k) + v * k)), at: hand.points[0].map((v, a) => (before ? before.at[a] : v) * (1 - k) + v * k) });
  }
  return {
    setSettings(next, now) {
      const before = s;
      s = next;
      if (now) images = now;
      else if (JSON.stringify(before.pictures) !== JSON.stringify(next.pictures)) load();
      sight();
    },
    clearHistory() {
      last = null;
      shown = [];
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {},
        { width: w, height: h } = canvas,
        dt = last === null || t < last ? 0 : Math.min(0.25, t - last);
      if (dt === 0) shown = [];
      last = t;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, w, h);
      const pace = 0.45 + 1.375 * controls.motion,
        seen = watch?.look(s.mirror) || { faces: [], hands: {}, body: null, aspect: 1 },
        present = seen.faces.some(Boolean),
        count = present ? s.people : 1;
      const louder = Object.fromEntries(['level', 'bass', 'mid', 'treble', 'hit'].map((k) => [k, (heard[k] || 0) * v.talk]));
      let drawn = 0;
      for (let i = 0; i < count; i++) {
        const face = seen.faces[i];
        alone[i] = face ? 0 : (alone[i] ?? 9) + dt;
        // A face lost for a moment waits where it was; then the avatar goes on by itself.
        if (!face && (present || (watch && !s.alone) || (watch && alone[i] < 1.2 && shown[i]))) {
          if (alone[i] < 1.2 && shown[i]) this.one(shown[i], null, i, count, v, controls, heard, t, w, h);
          else shown[i] = null;
          continue;
        }
        let goal = face || livingFace(t * pace, louder, i * 7 + 1);
        if (s.source === 'voice' && face) {
          const mouth = soundMouth(louder);
          goal = { ...goal, jaw: mouth.jaw, pucker: mouth.pucker };
        }
        shown[i] = follow(shown[i], goal, dt, face ? 0.015 + v.steady * 0.25 : 0.08);
        this.one(shown[i], i === 0 && present ? { hands: seen.hands, body: seen.body, aspect: seen.aspect, dt } : null, i, count, v, controls, heard, t, w, h);
        drawn++;
      }
      this.seen = present ? drawn : 0;
    },
    one(f, more, i, count, v, controls, heard, t, w, h) {
      const own = f.points && ['dots', 'wires'].includes(s.character) && watch,
        feel = v.feeling,
        beat = v.bounce * (heard.hit || 0),
        half = h * 0.23 * v.size * (0.65 + 0.7 * controls.scale) * (own ? 1 : 1 + v.travel * 0.5 * Math.max(-0.6, Math.min(1.2, f.size / 0.3 - 1))),
        home = (i + 1) / (count + 1),
        cx = w * (v.x + (count > 1 ? home - 0.5 : 0) + (f.x - (count > 1 ? home : 0.5)) * v.travel),
        cy = h * (v.y + (f.y - 0.45) * v.travel) - beat * half * 0.5 + (s.character === 'ghost' ? Math.sin(t * 1.6 + i) * half * 0.07 : 0);
      const pose = {
        ...f,
        yaw: Math.max(-1.2, Math.min(1.2, f.yaw * v.turning)),
        pitch: Math.max(-0.9, Math.min(0.9, f.pitch * v.turning)),
        roll: f.roll * v.turning,
        jaw: Math.min(1, Math.max(f.jaw * feel, v.jaw)),
        smile: Math.max(-1, Math.min(1, f.smile * feel + v.smile)),
        browL: f.browL * feel, browR: f.browR * feel, puff: f.puff * feel, pucker: Math.min(1, f.pucker * feel),
      };
      const hue = (hex) => (controls.hue ? '#' + turnHue([1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)), controls.hue).map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('') : hex);
      const look = { style: s.style, width: 0.035 * v.line, line: hue(s.lines), skin: hue(s.skin), second: hue(s.second), accent: hue(s.accent) };
      g.save();
      g.globalAlpha = Math.min(1, 0.35 + controls.intensity);
      g.translate(cx, cy);
      if (s.character === 'pictures') {
        const shut = Math.max(pose.eyeL, pose.eyeR) < 0.35,
          open = pose.jaw > 0.16,
          order = shut ? (open ? ['both', 'blink', 'open', 'shut'] : ['blink', 'both', 'shut', 'open']) : open ? ['open', 'shut', 'both', 'blink'] : ['shut', 'open', 'blink', 'both'],
          image = order.map((k) => images[k]).find(Boolean);
        if (image) {
          const tall = half * 4,
            wide = (tall * image.naturalWidth) / image.naturalHeight,
            hop = open ? pose.jaw * 0.05 : 0;
          g.rotate(-pose.roll * 0.6);
          g.transform(1, 0, -pose.yaw * 0.12, 1, 0, 0);
          g.scale(1 - hop * 0.4, 1 + hop);
          g.drawImage(image, -wide / 2, -tall / 2 - hop * tall * 0.5, wide, tall);
        }
        g.restore();
        return;
      }
      g.scale(half, half);
      if (s.character === 'dots' || s.character === 'wires') {
        if (own) {
          // As it is seen, in the person's own proportions.
          const k = 2.1 / f.size,
            a = more?.aspect || f.aspect || 16 / 9;
          const x0 = s.mirror ? 1 - f.x : f.x;
          drawOwnFace(g, f.points, (x, y) => [(x - x0) * a * k * (s.mirror ? -1 : 1), (y - f.y) * k], look, s.character === 'wires');
          f.aspect = a;
        } else drawOwnFace(g, posedFace(pose), (x, y) => [x, y], look, s.character === 'wires');
        g.restore();
        return;
      }
      const hands = { left: null, right: null };
      if (more)
        for (const side of ['left', 'right']) {
          const hand = glide(side, more.hands?.[side], more.dt);
          // Where the hand is, measured in heads from the face.
          if (hand) hands[side] = { ...hand, from: [((hand.at[0] - f.x) * more.aspect * 2.1) / f.size, ((hand.at[1] - f.y) * 2.1) / f.size] };
        }
      drawCharacter(g, s.character, pose, more?.body || null, hands, look);
      g.restore();
    },
    dispose() {
      gone = true;
      watch?.dispose();
      watch = null;
    },
  };
}
async function preparePictures(s) {
  if (s.character !== 'pictures') return {};
  const found = await Promise.all(Object.keys(PICTURES).map(async (key) => [key, s.pictures[key] ? await prepareImage(s.pictures[key]).catch(() => null) : null]));
  return Object.fromEntries(found);
}

export const avatarLab = {
  id: 'avatar',
  title: 'Avatar that copies you',
  defaults: avatarDefaults,
  validate: validateAvatar,
  motionTargets: targets(Object.fromEntries(['size', 'x', 'y', 'travel', 'turning', 'feeling', 'talk', 'bounce', 'line', 'jaw', 'smile'].map((k) => [k, NAMES[k]])), limits, avatarDefaults()),
  prepare: preparePictures,
  mountEditor: editor,
  createPlayer: player,
};
