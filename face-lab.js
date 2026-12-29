// A face that sings the words of the song: drawn, in lights, or from own pictures.
import { buildForm, element, targets, validateOptions } from './lab-form.js';
import { turnHue } from './dot-painter.js';
import { embedImage, prepareImage } from './media-assets.js';
import { validatePicture } from './media-model.js';
import { livingFace, soundMouth } from './puppet-model.js';
import { MOUTHS, mouthAt, readLines, sungAt } from './singing.js';

export const FACES = { cartoon: 'Cartoon', pumpkin: 'Carved pumpkin', snowman: 'Snowman', skull: 'Skull', robot: 'Robot', lines: 'Drawn in lines', lights: 'Strings of lights', picture: 'My own pictures' };
const FROM = { song: 'The words of the song, else its sound', sound: 'The sound', own: 'The lines below' };
const WHO = { all: 'Every line', voice1: 'The first voice of a duet', voice2: 'The second voice of a duet', odd: 'Lines 1, 3, 5 …', even: 'Lines 2, 4, 6 …' };
const COLORS = { skin: 'Face', ink: 'Eyes and outlines', mouth: 'Mouth', light: 'Teeth and light' };
const LOOKS = {
  cartoon: ['#ffcf9e', '#2b1d14', '#8c1f2b', '#ffffff'],
  pumpkin: ['#e8741c', '#ffd34d', '#ffd34d', '#fff2a8'],
  snowman: ['#f2f6fb', '#23262b', '#23262b', '#ff8b2b'],
  skull: ['#ece6d6', '#14110f', '#14110f', '#ffffff'],
  robot: ['#7b8794', '#0f1a22', '#0f1a22', '#5df2ff'],
  lines: ['#ffffff', '#ffffff', '#ff5d7a', '#ffffff'],
  lights: ['#49d17a', '#6fd3ff', '#ff5d5d', '#ffffff'],
};
const LOOK = Object.fromEntries(Object.entries(LOOKS).map(([k, c]) => [k, Object.fromEntries(Object.keys(COLORS).map((n, i) => [n, c[i]]))]));
const MOUTH_NAMES = { rest: 'Closed, at rest', MBP: 'M, B, P', AI: 'A, I', E: 'E', O: 'O', U: 'U', WQ: 'W, Q', FV: 'F, V', L: 'L, TH', ETC: 'Other sounds', shut: 'Eyes shut (over the others)' };
// When a picture is missing, the one that is nearest.
const NEAR = { MBP: ['rest'], E: ['ETC', 'AI'], O: ['U', 'WQ', 'AI'], U: ['WQ', 'O'], WQ: ['U', 'O'], FV: ['ETC', 'E'], L: ['ETC', 'E', 'AI'], ETC: ['E', 'FV', 'AI'], AI: ['E', 'O', 'L'] };
const MOST_SAID = 4000;
const MOST_PICTURES = 24_000_000; // characters of all pictures together

const limits = {
  seed: [1, 999, 1],
  x: [-1, 1, 0.001],
  y: [-1, 1, 0.001],
  size: [0.1, 4, 0.01],
  turn: [-180, 180, 0.5],
  eyes: [0.3, 2, 0.01],
  mouthSize: [0.3, 2, 0.01],
  line: [0.2, 4, 0.01],
  mood: [-1, 1, 0.01],
  life: [0, 2, 0.01],
  strength: [0, 2, 0.01],
  late: [-0.5, 0.5, 0.01],
  jaw: [0, 1, 0.001],
  lookX: [-1, 1, 0.01],
  lookY: [-1, 1, 0.01],
};
const NAMES = {
  x: 'Left or right', y: 'Down or up', size: 'Size', turn: 'Turned', eyes: 'Size of the eyes', mouthSize: 'Size of the mouth', line: 'Thickness of lines',
  mood: 'Sad or happy', life: 'Looks about and nods', strength: 'How far the mouth opens', late: 'Mouth later or earlier', jaw: 'Where the jaw is cut', lookX: 'Looks left or right', lookY: 'Looks down or up',
};
const PARTS = { showHead: 'Head', showEyes: 'Eyes', showNose: 'Nose', showMouth: 'Mouth' };

export function faceDefaults() {
  return {
    face: 'cartoon', from: 'song', who: 'all', lines: 'Hello, everybody!\nAre you ready?\n\nLet us sing together.',
    seed: 1, x: 0, y: 0, size: 1, turn: 0, eyes: 1, mouthSize: 1, line: 1, mood: 0.4, life: 1, strength: 1, late: 0, jaw: 0.62, lookX: 0, lookY: 0,
    showHead: true, showEyes: true, showNose: true, showMouth: true, ...LOOK.cartoon, pictures: {},
  };
}
export function validateFace(value) {
  const s = validateOptions(value, faceDefaults(), limits, { face: Object.keys(FACES), from: Object.keys(FROM), who: Object.keys(WHO) }, Object.keys(PARTS));
  for (const key of Object.keys(COLORS)) {
    s[key] = value[key] ?? s[key];
    if (!/^#[0-9a-f]{6}$/i.test(s[key])) throw new Error('Colours are written like #ff8800.');
  }
  s.lines = value.lines ?? s.lines;
  if (typeof s.lines !== 'string' || s.lines.length > MOST_SAID) throw new Error('The lines hold up to ' + MOST_SAID + ' characters.');
  s.pictures = {};
  let size = 0;
  for (const key of Object.keys(MOUTH_NAMES)) {
    const p = validatePicture(value.pictures?.[key]);
    if (p) (s.pictures[key] = p), (size += p.data.length);
  }
  if (size > MOST_PICTURES) throw new Error('The pictures of this face are too large together. Use smaller ones.');
  return s;
}
/** Which mouth a file is, by the end of its name: "face-AI.png", "santa_mbp.png", "closed.png". */
export function mouthOfFile(name) {
  const words = name.replace(/\.[a-z0-9]+$/i, '').split(/[^A-Za-z]+/).filter(Boolean).reverse();
  for (const w of words.map((x) => x.toLowerCase())) {
    const hit = Object.keys(MOUTH_NAMES).find((k) => k.toLowerCase() === w);
    if (hit) return hit;
    if (['closed', 'neutral', 'silence'].includes(w)) return 'rest';
    if (['blink', 'eyesclosed'].includes(w)) return 'shut';
    if (['a', 'i', 'open'].includes(w)) return 'AI';
    if (['m', 'b', 'p'].includes(w)) return 'MBP';
    if (['f', 'v'].includes(w)) return 'FV';
    if (['w', 'q'].includes(w)) return 'WQ';
    if (['th'].includes(w)) return 'L';
  }
  return '';
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateFace, edit);
  let closed = false;
  const who = form.group('Face');
  const face = form.select(who, 'face', 'Drawn as', FACES);
  face.onchange = () => form.change({ face: face.value, ...LOOK[face.value] });
  for (const [key, name] of Object.entries(COLORS)) {
    const input = element('input');
    input.type = 'color';
    input.dataset.param = key;
    input.onchange = () => form.change({ [key]: input.value });
    form.bindings.push((s) => (input.value = s[key]));
    form.row(who, name, input);
  }
  for (const [key, name] of Object.entries(PARTS)) form.check(who, key, 'Show: ' + name.toLowerCase());
  for (const key of ['eyes', 'mouthSize', 'line', 'mood']) form.range(who, key, NAMES[key], limits[key]);
  const sing = form.group('Singing');
  form.select(sing, 'from', 'The mouth follows', FROM);
  form.select(sing, 'who', 'It sings', WHO);
  const area = element('textarea');
  Object.assign(area, { rows: 5, maxLength: MOST_SAID });
  area.dataset.param = 'lines';
  area.onchange = () => form.change({ lines: area.value });
  form.bindings.push((s) => {
    if (document.activeElement !== area) area.value = s.lines;
  });
  form.row(sing, 'Lines of its own', area);
  const hint = element('p', 'Words come from the lyrics that follow the song, from a karaoke song, or from a line you show by hand. Its own lines go round and round; give them times as in an .lrc file to sing with a song. An empty line is a pause.');
  hint.className = 'hint';
  sing.append(hint);
  for (const key of ['strength', 'late', 'life', 'lookX', 'lookY']) form.range(sing, key, NAMES[key], limits[key], key === 'late' ? ' s' : '');
  form.range(sing, 'seed', 'Its own way of moving', limits.seed);
  const place = form.group('Place');
  for (const key of ['x', 'y', 'size', 'turn']) form.range(place, key, NAMES[key], limits[key], key === 'turn' ? '°' : '');
  const own = form.group('My own pictures'),
    note = element('p'),
    list = element('div');
  note.className = 'hint';
  const read = async (files, fixed) => {
    const pictures = { ...form.get().pictures },
      lost = [];
    note.textContent = 'Reading the pictures…';
    try {
      for (const file of files) {
        const key = fixed || (files.length === 1 && !Object.keys(pictures).length ? mouthOfFile(file.name) || 'rest' : mouthOfFile(file.name));
        if (key) pictures[key] = await embedImage(file);
        else lost.push(file.name);
      }
      if (closed) return;
      form.change({ pictures, face: 'picture' });
      if (lost.length) note.textContent = 'Not known by their names: ' + lost.join(', ') + '. Choose the mouth for them below.';
    } catch (e) {
      note.textContent = e.message;
    }
  };
  const chooser = (label, fixed) => {
    const input = element('input');
    Object.assign(input, { type: 'file', accept: 'image/*', multiple: !fixed });
    input.setAttribute('aria-label', label);
    input.dataset.mouth = fixed || 'all';
    input.onchange = async () => {
      const files = [...input.files];
      input.value = '';
      if (files.length) await read(files, fixed);
    };
    return input;
  };
  form.row(own, 'Several at once, named by their mouth', chooser('Several pictures'));
  for (const [key, name] of Object.entries(MOUTH_NAMES)) {
    const remove = element('button', 'Remove');
    remove.type = 'button';
    remove.onclick = () => {
      const pictures = { ...form.get().pictures };
      delete pictures[key];
      form.change({ pictures });
    };
    remove.setAttribute('aria-label', 'Remove the picture for ' + name);
    form.row(list, name, chooser(name, key));
    list.lastElementChild.after(remove);
    form.bindings.push((s) => (remove.hidden = !s.pictures[key]));
  }
  form.bindings.push((s) => {
    const n = Object.keys(s.pictures).length;
    note.textContent = n === 1 ? 'With one picture, the part below the cut moves down as a jaw.' : n ? n + ' pictures. Missing mouths use the nearest one.' : 'One picture gets a moving jaw. With more, each mouth has its own: name the files by it, such as face-AI.png or face-MBP.png.';
  });
  form.range(own, 'jaw', NAMES.jaw, limits.jaw);
  own.append(list, note);
  form.sync();
  return () => {
    closed = true;
    form.dispose();
  };
}

const TAU = 2 * Math.PI;
/** The outline of the lips in a box of about 1 by 1 around 0, 0: [upper, lower] as points from left to right. */
export function lipLines({ open, wide, round }, smile, n = 16) {
  const w = (0.16 + 0.34 * wide) * (1 - 0.25 * round),
    h = open * (0.3 + 0.12 * round),
    bend = smile * 0.12 * (1 - round * 0.7);
  return [-0.35, 0.65].map((part) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const u = (i / n) * 2 - 1,
        arc = round > 0.5 ? Math.sqrt(Math.max(0, 1 - u * u)) : 1 - u * u;
      return [u * w, part * h * arc - bend * u * u + bend * 0.5];
    }),
  );
}
const path = (g, points, close) => {
  points.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
  if (close) g.closePath();
};
const oval = (g, x, y, rx, ry) => {
  g.moveTo(x + rx, y);
  g.ellipse(x, y, rx, Math.max(0.0001, ry), 0, 0, TAU);
};
/** Bulbs along points, the same distance apart. */
function bulbs(g, points, gap, r) {
  let next = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1],
      [bx, by] = points[i],
      d = Math.hypot(bx - ax, by - ay);
    for (; next < d; next += gap) oval(g, ax + ((bx - ax) * next) / d, ay + ((by - ay) * next) / d, r, r);
    next -= d;
  }
}
const ring = (x, y, rx, ry, n = 40) => Array.from({ length: n + 1 }, (_, i) => [x + rx * Math.cos((i / n) * TAU), y + ry * Math.sin((i / n) * TAU)]);

/** Draws a face of about 2 by 2 around 0, 0, with y down. */
function drawFace(g, s, c, f, m, v) {
  const fill = (colour, make, rule) => {
      g.beginPath();
      make();
      g.fillStyle = colour;
      g.fill(rule);
    },
    stroke = (colour, width, make) => {
      g.beginPath();
      make();
      g.strokeStyle = colour;
      g.lineWidth = width * v.line;
      g.stroke();
    };
  g.lineCap = g.lineJoin = 'round';
  const kind = s.face,
    outline = kind === 'lines' || kind === 'lights',
    lips = lipLines(m, v.mood + f.browL * 0.15),
    put = ([x, y]) => [x * v.mouthSize * 1.22, y * v.mouthSize * 1.5 + 0.46],
    top = lips[0].map(put),
    low = lips[1].map(put),
    whole = [...top, ...low.slice().reverse()],
    lookX = f.lookX * 0.45,
    lookY = -f.lookY * 0.45,
    lid = Math.min(f.eyeL, f.eyeR),
    e = v.eyes;
  if (outline) {
    const draw = (colour, points) =>
      kind === 'lines'
        ? stroke(colour, 0.035, () => path(g, points))
        : (g.globalAlpha *= 0.35, fill(colour, () => bulbs(g, points, 0.085, 0.048 * v.line)), (g.globalAlpha /= 0.35), fill(colour, () => bulbs(g, points, 0.085, 0.026 * v.line)));
    if (s.showHead) draw(c.skin, ring(0, 0, 0.86, 0.96, 60));
    if (s.showEyes)
      for (const side of [-1, 1]) {
        draw(c.ink, ring(side * 0.33, -0.22, 0.17 * e, Math.max(0.004, 0.2 * e * lid)));
        if (lid > 0.4) fill(c.ink, () => oval(g, side * 0.33 + lookX * 0.16 * e, -0.22 + lookY * 0.16 * e, 0.06 * e, 0.06 * e));
        const b = side < 0 ? f.browL : f.browR;
        draw(c.ink, [-0.17, 0, 0.17].map((x) => [side * 0.33 + x * e, -0.52 - b * 0.1 - (x ? 0 : 0.05) + side * x * v.mood * -0.25]));
      }
    if (s.showNose) draw(c.light, [[0.02, -0.08], [-0.07, 0.14], [0.05, 0.16]]);
    if (s.showMouth) draw(c.mouth, [...whole, whole[0]]);
    return;
  }
  const carved = kind === 'pumpkin';
  if (s.showHead) {
    if (carved) {
      for (const [x, w] of [[-0.55, 0.42], [0.55, 0.42], [-0.28, 0.46], [0.28, 0.46], [0, 0.42]]) {
        fill(c.skin, () => oval(g, x, 0.05, w, 0.88));
        stroke('rgba(0,0,0,.22)', 0.02, () => oval(g, x, 0.05, w, 0.88));
      }
      fill('#4f7a2c', () => path(g, [[-0.08, -0.78], [-0.05, -1.04], [0.12, -1.1], [0.09, -0.78]], true));
    } else if (kind === 'robot') {
      fill(c.skin, () => g.roundRect(-0.82, -0.8, 1.64, 1.7, 0.16));
      stroke(c.light, 0.03, () => (g.moveTo(0, -0.8), g.lineTo(0, -0.98)));
      fill(c.light, () => oval(g, 0, -1.02, 0.06, 0.06));
      for (const side of [-1, 1]) fill(c.ink, () => g.roundRect(side < 0 ? -0.94 : 0.82, -0.2, 0.12, 0.42, 0.04));
    } else if (kind === 'skull') {
      fill(c.skin, () => oval(g, 0, -0.18, 0.86, 0.78));
      fill(c.skin, () => g.roundRect(-0.5, 0.2, 1, 0.42 + m.open * 0.34, 0.16));
    } else {
      fill(c.skin, () => oval(g, 0, 0, 0.86, 0.96));
      if (kind === 'cartoon') for (const side of [-1, 1]) (g.globalAlpha *= 0.25), fill(c.mouth, () => oval(g, side * 0.55, 0.22, 0.14, 0.09)), (g.globalAlpha /= 0.25);
    }
  }
  if (s.showEyes)
    for (const side of [-1, 1]) {
      const x = side * 0.34,
        y = -0.22,
        b = side < 0 ? f.browL : f.browR;
      if (carved) {
        const h = 0.3 * e * Math.max(0.08, lid);
        fill(c.ink, () => path(g, [[x - 0.2 * e, y + h * 0.5], [x + 0.2 * e, y + h * 0.5], [x + side * 0.05 * e + lookX * 0.1, y - h * (0.6 + b * 0.2)]], true));
      } else if (kind === 'snowman') fill(c.ink, () => oval(g, x + lookX * 0.06, y + lookY * 0.06, 0.1 * e, 0.11 * e * Math.max(0.12, lid)));
      else if (kind === 'skull') {
        fill(c.ink, () => oval(g, x, y, 0.24 * e, 0.25 * e));
        if (lid > 0.3) (g.globalAlpha *= 0.9), fill(c.light, () => oval(g, x + lookX * 0.22 * e, y + lookY * 0.22 * e, 0.05 * e, 0.05 * e * lid)), (g.globalAlpha /= 0.9);
      } else if (kind === 'robot') {
        fill(c.ink, () => g.roundRect(x - 0.2 * e, y - 0.17 * e, 0.4 * e, 0.34 * e, 0.05));
        fill(c.light, () => g.roundRect(x - 0.1 * e + lookX * 0.14 * e, y - 0.1 * e * lid + lookY * 0.08 * e, 0.2 * e, Math.max(0.015, 0.2 * e * lid), 0.02));
      } else {
        fill(c.light, () => oval(g, x, y, 0.19 * e, 0.22 * e * Math.max(0.02, lid)));
        if (lid > 0.12) {
          g.save();
          g.beginPath();
          oval(g, x, y, 0.19 * e, 0.22 * e * lid);
          g.clip();
          fill(c.ink, () => oval(g, x + lookX * 0.2 * e, y + lookY * 0.2 * e, 0.09 * e, 0.1 * e));
          fill(c.light, () => oval(g, x + lookX * 0.2 * e - 0.03, y + lookY * 0.2 * e - 0.035, 0.025 * e, 0.025 * e));
          g.restore();
        } else stroke(c.ink, 0.03, () => (g.moveTo(x - 0.19 * e, y), g.lineTo(x + 0.19 * e, y)));
        stroke(c.ink, 0.05, () => {
          const lift = -0.33 * e - b * 0.1;
          g.moveTo(x - side * 0.17, y + lift + 0.1 * -v.mood * -0.6);
          g.quadraticCurveTo(x, y + lift - 0.07, x + side * 0.2, y + lift + 0.05 * v.mood + 0.02);
        });
      }
    }
  if (s.showNose) {
    if (carved || kind === 'skull') fill(c.ink, () => path(g, [[-0.08, 0.16], [0.08, 0.16], [0, 0]], true));
    else if (kind === 'snowman') fill(c.light, () => path(g, [[0, -0.04], [0.5, 0.1], [0, 0.12]], true));
    else if (kind === 'cartoon') stroke(c.ink, 0.03, () => g.arc(0, 0.08, 0.08, 0.1 * Math.PI, 0.9 * Math.PI));
  }
  if (!s.showMouth) return;
  if (kind === 'snowman') {
    // Pieces of coal along the lips; the mouth opens between two rows.
    const coal = (points) => {
      for (let i = 1; i < points.length; i += 3) fill(c.mouth, () => oval(g, points[i][0], points[i][1], 0.045, 0.045));
    };
    coal(top);
    if (m.open > 0.12) coal(low);
  } else if (kind === 'robot') {
    fill(c.ink, () => g.roundRect(-0.46 * v.mouthSize, 0.46 - 0.2 * v.mouthSize, 0.92 * v.mouthSize, 0.44 * v.mouthSize, 0.05));
    const bars = 9;
    for (let i = 0; i < bars; i++) {
      const u = (i / (bars - 1)) * 2 - 1,
        reach = (0.35 + 0.65 * m.wide) * (1 - 0.4 * m.round),
        h = Math.max(0.02, Math.abs(u) > reach ? 0 : m.open * 0.36 * (1 - 0.6 * u * u)) * v.mouthSize;
      fill(c.light, () => g.rect(u * 0.38 * v.mouthSize - 0.03, 0.48 - h / 2, 0.06, h));
    }
  } else {
    const inside = m.open > 0.03;
    if (inside) {
      fill(c.mouth, () => path(g, whole, true));
      g.save();
      g.beginPath();
      path(g, whole, true);
      g.clip();
      if (carved) {
        // Two teeth left standing in the cut.
        if (s.showHead) for (const [x, y] of [[-0.12, top[8][1]], [0.14, low[8][1] - 0.1]]) fill(c.skin, () => g.rect(x * v.mouthSize - 0.05, y - 0.02, 0.1, 0.12));
      } else {
        if (m.tongue > 0.1) fill('#e0707c', () => oval(g, 0, low[8][1] + 0.1 - 0.16 * m.tongue, 0.2 * v.mouthSize, 0.12));
        if (m.teeth > 0.1) {
          fill(c.light, () => g.rect(-1, top[8][1] - 0.02, 2, 0.02 + 0.07 * m.teeth * v.mouthSize));
          if (kind === 'skull') fill(c.light, () => g.rect(-1, low[8][1] - 0.07 * v.mouthSize, 2, 0.2));
        }
      }
      g.restore();
    }
    if (kind === 'skull') {
      for (const row of [top, low]) stroke(c.ink, 0.018, () => row.forEach(([x, y], i) => i % 3 === 1 && (g.moveTo(x, y - 0.06), g.lineTo(x, y + 0.06))));
      if (!inside) stroke(c.ink, 0.02, () => path(g, top));
    } else if (!inside || kind === 'cartoon') stroke(carved ? c.mouth : inside ? c.mouth : c.ink, carved ? 0.05 : 0.035, () => path(g, inside ? whole : top, inside));
  }
}

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d');
  let s = initial,
    said = readLines(s.lines),
    images = prepared || {},
    last = null,
    clock = 0,
    mouth = { ...MOUTHS.rest },
    shown = 'rest',
    gone = false;
  const load = () =>
    preparePictures(s).then((got) => {
      if (!gone) images = got;
    });
  if (!prepared && Object.keys(s.pictures).length) load();
  /** The mouth to go to, or null when this face is silent. */
  function wanted(t, audio) {
    let sung = null;
    if (s.from === 'own') {
      if (!said.length) return null;
      sung = sungAt(said, (t + s.late) % (said.at(-1).end + 1.5));
    } else if (s.from === 'song' && audio.sung?.length) {
      const voice = s.who === 'voice2' ? audio.sung[1] : audio.sung[0];
      sung = voice && voice.lines ? sungAt(voice.lines, voice.t + s.late) : { word: '', line: -1 };
    }
    if (sung) {
      if (!sung.word || (s.who === 'odd' && sung.line % 2) || (s.who === 'even' && sung.line % 2 !== 1)) return null;
      return mouthAt(sung.word, sung.into, sung.seconds);
    }
    const m = soundMouth(audio);
    if (m.jaw < 0.05) return null;
    const kind = m.pucker > 0.45 ? 'O' : m.jaw > 0.55 ? 'AI' : m.smile > 0.55 ? 'E' : 'ETC';
    return { kind, open: m.jaw, wide: 0.45 + 0.5 * Math.max(0, m.smile), round: m.pucker, teeth: 0.7, tongue: m.jaw * 0.6 };
  }
  function pictures(f, v, w, h) {
    const p = s.pictures,
      only = Object.keys(p).filter((k) => k !== 'shut'),
      key = p[shown] ? shown : (NEAR[shown] || []).find((k) => p[k]) || (p.rest ? 'rest' : only[0]),
      image = images[key];
    if (!image) return;
    const k = 2 / Math.max(p[key].width, p[key].height),
      W = p[key].width * k,
      H = p[key].height * k;
    if (only.length === 1 && s.showMouth) {
      const cut = p[key].height * v.jaw,
        top = H * v.jaw,
        drop = mouth.open * 0.2 * v.mouthSize;
      g.fillStyle = s.mouth;
      if (drop > 0.005) g.fillRect(-W * 0.22, -H / 2 + top - 0.01, W * 0.44, drop + 0.02);
      if (cut > 0) g.drawImage(image, 0, 0, p[key].width, cut, -W / 2, -H / 2, W, top);
      if (cut < p[key].height) g.drawImage(image, 0, cut, p[key].width, p[key].height - cut, -W / 2, -H / 2 + top + drop, W, H - top);
    } else g.drawImage(image, -W / 2, -H / 2, W, H);
    if (images.shut && Math.min(f.eyeL, f.eyeR) < 0.5) {
      const q = 2 / Math.max(p.shut.width, p.shut.height);
      g.drawImage(images.shut, (-p.shut.width * q) / 2, (-p.shut.height * q) / 2, p.shut.width * q, p.shut.height * q);
    }
  }
  return {
    setSettings(next) {
      const before = s;
      s = next;
      if (next.lines !== before.lines) said = readLines(next.lines);
      if (Object.keys(MOUTH_NAMES).some((k) => next.pictures[k]?.data !== before.pictures[k]?.data)) load();
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {},
        { width: w, height: h } = canvas;
      const dt = last === null || t < last ? 0 : Math.min(0.1, t - last);
      if (last === null || options.offline) clock = t;
      else clock += dt * (0.45 + 1.375 * controls.motion);
      const start = last === null;
      last = t;
      const goal = wanted(t, heard),
        to = goal || MOUTHS.rest,
        speed = start ? 1 : 1 - Math.exp(-dt / 0.035);
      shown = goal ? goal.kind : 'rest';
      for (const key of Object.keys(mouth)) mouth[key] += (to[key] * (key === 'open' ? Math.min(1.4, v.strength) : 1) - mouth[key]) * speed;
      const f = livingFace(clock, { ...heard, hit: heard.hit || 0 }, s.seed, v.life);
      f.lookX = Math.max(-1, Math.min(1, f.lookX + v.lookX * 1.4));
      f.lookY = Math.max(-1, Math.min(1, f.lookY + v.lookY * 1.4));
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      const zoom = (Math.min(w, h) / 2.3) * v.size * (0.65 + 0.7 * controls.scale),
        nod = f.pitch * 0.12 + (goal ? mouth.open * -0.015 * v.life : 0);
      g.translate(w * (0.5 + v.x / 2 + (f.x - 0.5)), h * (0.5 - v.y / 2) - nod * zoom);
      g.rotate((v.turn * Math.PI) / 180 + f.roll * 0.5);
      g.scale(zoom, zoom);
      g.globalAlpha = Math.min(1, 0.61 + 0.6 * controls.intensity);
      if (s.face === 'picture') pictures(f, v, w, h);
      else {
        const c = {};
        for (const key of Object.keys(COLORS)) {
          const n = parseInt(s[key].slice(1), 16);
          c[key] = 'rgb(' + turnHue([n >> 16, (n >> 8) & 255, n & 255], controls.hue).map(Math.round).join() + ')';
        }
        drawFace(g, s, c, f, mouth, v);
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
    },
    dispose() {
      gone = true;
    },
  };
}
async function preparePictures(s) {
  const out = {};
  for (const [key, p] of Object.entries(s.pictures)) out[key] = await prepareImage(p).catch(() => null);
  return out;
}

export const faceLab = {
  id: 'face',
  title: 'A face that sings',
  defaults: faceDefaults,
  validate: validateFace,
  motionTargets: targets(Object.fromEntries(['x', 'y', 'size', 'turn', 'eyes', 'mouthSize', 'mood', 'life', 'strength', 'lookX', 'lookY'].map((k) => [k, NAMES[k]])), limits, faceDefaults()),
  mountEditor: editor,
  createPlayer: player,
  prepare: preparePictures,
  looks: LOOK,
};
