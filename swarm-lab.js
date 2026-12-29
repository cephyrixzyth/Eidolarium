// A swarm of lights that forms shapes, words and pictures, as an engine of the Workshop.
import { buildForm, colorAt, element, targets, validStops, validateOptions } from './lab-form.js';
import { LOOKS, along, createDots, fade, pack, turnHue } from './dot-painter.js';
import { embedImage, prepareImage } from './media-assets.js';
import { validatePicture } from './media-model.js';
import { randomFrom } from './particle-life.js';
import { FLIGHTS, MOST_STEPS, PICTURE, SHAPES, fly, picturePoints, readSteps, shapePoints, timed } from './swarm-shapes.js';

const COLOURING = { own: 'Of the picture, else the palette', place: 'From left to right', height: 'From bottom to top', step: 'One for each shape', chance: 'By chance' };
const limits = {
  seed: [1, 65535, 1],
  count: [50, 4000, 1],
  hold: [0, 60, 0.1],
  fly: [0.2, 30, 0.1],
  step: [0, MOST_STEPS, 0.01],
  spread: [0, 2, 0.01],
  zoom: [0.2, 2, 0.01],
  turn: [-180, 180, 0.1],
  spin: [-90, 90, 0.1],
  tilt: [-90, 90, 0.1],
  breath: [0, 1, 0.01],
  twinkle: [0, 1, 0.01],
  response: [0, 2, 0.01],
  size: [0.3, 4, 0.01],
  trail: [0, 1, 0.01],
  handX: [0, 1, 0.001],
  handY: [0, 1, 0.001],
  hand: [-1, 1, 0.01],
};
const NAMES = {
  count: 'How many',
  hold: 'Each shape stays',
  fly: 'Each flight takes',
  step: 'Shape (0 is the first, 0.5 halfway to the second)',
  spread: 'How far out they fly',
  zoom: 'Size of the shapes',
  turn: 'Turned',
  spin: 'Turns by itself',
  tilt: 'Tilt',
  breath: 'Drift in the air',
  twinkle: 'Twinkle',
  response: 'Audio force',
  size: 'Size of a light',
  trail: 'Trails',
  hand: 'Hand pushes away (−1 draws in)',
  handX: 'Hand, left to right',
  handY: 'Hand, top to bottom',
};
const COLOURS = ['#2fd8ff', '#4d7bff', '#c65bff', '#ff5c9a', '#ffc04d'];

export function swarmDefaults() {
  return {
    shapes: 'ground\nball\nheart\nHELLO\ngalaxy\nbird',
    clock: 'time',
    flight: 'glide',
    colouring: 'height',
    look: 'light',
    font: 'sans-serif',
    seed: 5,
    count: 900,
    hold: 4,
    fly: 3,
    step: 0,
    spread: 0.6,
    zoom: 0.8,
    turn: 0,
    spin: 0,
    tilt: 0,
    breath: 0.25,
    twinkle: 0.2,
    response: 0.6,
    size: 1,
    trail: 0.1,
    handX: 0.5,
    handY: 0.5,
    hand: 0,
    picture: null,
    palette: COLOURS.map((color, i) => ({ color, at: i / (COLOURS.length - 1) })),
  };
}
export function validateSwarm(value) {
  const s = validateOptions(value, swarmDefaults(), limits, {
    clock: ['time', 'control'],
    flight: Object.keys(FLIGHTS),
    colouring: Object.keys(COLOURING),
    look: Object.keys(LOOKS),
    font: ['sans-serif', 'serif', 'monospace'],
  });
  s.shapes = value.shapes ?? s.shapes;
  if (typeof s.shapes !== 'string' || s.shapes.length > 1000) throw new Error('Use up to 1,000 characters for the list of shapes.');
  s.picture = validatePicture(value.picture);
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateSwarm, edit);
  let closed = false;
  const list = form.group('What they form, one a line'),
    text = element('textarea');
  text.rows = 7;
  text.maxLength = 1000;
  text.setAttribute('aria-label', 'What they form, one a line');
  text.onchange = () => form.change({ shapes: text.value });
  form.bindings.push((s) => {
    if (document.activeElement !== text) text.value = s.shapes;
  });
  const add = element('select');
  add.add(new Option('Add a shape…', ''));
  for (const [id, name] of Object.entries(SHAPES)) add.add(new Option(name, id));
  add.add(new Option('The picture', PICTURE));
  add.onchange = () => {
    if (add.value) form.change({ shapes: (form.get().shapes.trimEnd() + '\n' + add.value).trim() });
    text.value = form.get().shapes;
    add.value = '';
  };
  list.append(text);
  form.row(list, 'Add a shape', add);
  const file = element('input'),
    hint = element('p');
  file.type = 'file';
  file.accept = 'image/*';
  hint.className = 'hint';
  file.onchange = async () => {
    const [chosen] = file.files;
    file.value = '';
    if (!chosen) return;
    hint.textContent = 'Reading the picture…';
    try {
      const picture = await embedImage(chosen);
      if (closed) return;
      const { shapes } = form.get(),
        has = readSteps(shapes).some((s) => s.picture);
      form.change({ picture, shapes: has ? shapes : (shapes.trimEnd() + '\n' + PICTURE).trim() });
    } catch (e) {
      hint.textContent = e.message;
    }
  };
  form.row(list, 'Picture or logo', file);
  form.bindings.push((s) => {
    hint.textContent =
      (s.picture ? s.picture.name + ' is used where the list says “picture”. ' : '') +
      'Any other word is written in lights, emoji too. Pictures work best with a see-through background; without one, the dark parts are left out.';
  });
  list.append(hint);
  form.select(list, 'font', 'Letters', { 'sans-serif': 'Sans', serif: 'Serif', monospace: 'Monospace' });
  const move = form.group('Flight');
  form.select(move, 'clock', 'Goes on', { time: 'By itself', control: 'With the control “Shape”' });
  form.range(move, 'step', NAMES.step, limits.step);
  form.range(move, 'hold', NAMES.hold, limits.hold, ' s');
  form.range(move, 'fly', NAMES.fly, limits.fly, ' s');
  form.select(move, 'flight', 'They fly', FLIGHTS);
  for (const key of ['spread', 'breath', 'response']) form.range(move, key, NAMES[key], limits[key]);
  form.range(move, 'seed', 'Chance', limits.seed);
  const look = form.group('Look');
  form.range(look, 'count', NAMES.count, limits.count);
  form.select(look, 'look', 'Drawn as', LOOKS);
  form.select(look, 'colouring', 'Colours', COLOURING);
  for (const key of ['size', 'twinkle', 'trail', 'zoom']) form.range(look, key, NAMES[key], limits[key]);
  form.range(look, 'turn', NAMES.turn, limits.turn, '°');
  form.range(look, 'spin', NAMES.spin, limits.spin, '°/s');
  form.range(look, 'tilt', NAMES.tilt, limits.tilt, '°');
  const hand = form.group('Hand control');
  for (const key of ['hand', 'handX', 'handY']) form.range(hand, key, NAMES[key], limits[key]);
  form.palette(form.group('Colours'));
  form.sync();
  return () => {
    closed = true;
    form.dispose();
  };
}

const board = (w, h) => {
  const c = document.createElement('canvas');
  [c.width, c.height] = [w, h];
  return [c, c.getContext('2d', { willReadFrequently: true })];
};
function wordPoints(word, font, count) {
  const face = '700 160px ' + font,
    [c, g] = board(16, 16);
  g.font = face;
  const wide = Math.max(40, Math.min(3000, Math.ceil(g.measureText(word).width) + 20));
  [c.width, c.height] = [wide, 220];
  g.font = face;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(word, wide / 2, 112);
  const { data } = g.getImageData(0, 0, wide, 220);
  let colourful = false;
  for (let i = 0; i < data.length && !colourful; i += 4) colourful = data[i + 3] > 200 && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 60;
  return picturePoints(data, wide, 220, count, colourful);
}
function imagePoints(image, count) {
  const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight)),
    w = Math.max(1, Math.round(image.naturalWidth * scale)),
    h = Math.max(1, Math.round(image.naturalHeight * scale)),
    [, g] = board(w, h);
  g.drawImage(image, 0, 0, w, h);
  const { data } = g.getImageData(0, 0, w, h);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 110) clear++;
  // Without a see-through background, dark means nothing is there.
  if (clear < (w * h) / 50) for (let i = 0; i < data.length; i += 4) if (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < 40) data[i + 3] = 0;
  return picturePoints(data, w, h, count, true);
}

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d'),
    dots = createDots({ steady: !!options.offline }),
    ready = new Map(); // the places of every shape, by its text
  let s = initial,
    image = prepared || null,
    steps = readSteps(s.shapes),
    chance = null,
    where = null,
    order = null,
    depth = null,
    colours = null,
    hue = 0,
    last = null,
    clock = 0, // seconds flown, at the pace of the motion control
    turned = 0,
    gone = false;
  function begin() {
    const random = randomFrom(s.seed);
    chance = Float32Array.from({ length: s.count * 3 }, random);
    where = new Float32Array(s.count * 3);
    order = Array.from({ length: s.count }, (_, i) => i);
    depth = new Float32Array(s.count);
    ready.clear();
  }
  function load() {
    const wanted = s.picture;
    prepareImage(wanted)
      .then((decoded) => {
        if (gone || s.picture?.data !== wanted.data) return;
        image = decoded;
        ready.delete(PICTURE);
      })
      .catch(() => {});
  }
  begin();
  if (s.picture && !image) load();
  const places = (step) => {
    const key = step.picture ? PICTURE : (step.shape || '"' + step.word) + '';
    if (!ready.has(key)) ready.set(key, step.picture ? (image ? imagePoints(image, s.count) : shapePoints('sky', s.count)) : step.shape ? shapePoints(step.shape, s.count) : wordPoints(step.word, s.font, s.count));
    return ready.get(key);
  };
  return {
    setSettings(next) {
      const before = s;
      s = next;
      steps = readSteps(s.shapes);
      colours = null;
      if (next.count !== before.count || next.seed !== before.seed || next.font !== before.font) begin();
      if (next.picture?.data !== before.picture?.data) {
        image = null;
        ready.delete(PICTURE);
        if (next.picture) load();
      }
      // Words that are no longer in the list don't stay in memory.
      if (ready.size > MOST_STEPS * 2) ready.clear();
    },
    clearHistory() {
      last = null;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {},
        { width: w, height: h } = canvas,
        pace = 0.45 + 1.375 * controls.motion,
        fresh = last === null || t < last,
        dt = fresh ? t : t - last;
      if (fresh) clock = turned = 0;
      last = t;
      clock += dt * pace;
      turned += dt * pace * v.spin;
      fade(g, w, h, fresh ? 0 : v.trail, dt);
      if (!steps.length) return;
      if (!colours || controls.hue !== hue) colours = along(s.palette, (hue = controls.hue));
      const at = s.clock === 'control' ? Math.min(steps.length - 1, v.step) : timed(clock, steps.length, v.hold, v.fly),
        one = Math.floor(at),
        a = places(steps[one % steps.length]),
        b = places(steps[(one + 1) % steps.length]),
        k = at - one,
        n = s.count,
        beat = v.response * (heard.hit || 0),
        bass = v.response * (heard.bass || 0);
      fly(where, a.p, b.p, k, s.flight, chance, v.spread);
      const wide = Math.min(w / h, 1.6),
        size = (h / 2) * v.zoom * (0.65 + 0.7 * controls.scale) * Math.min(1, wide) * (1 + 0.08 * bass),
        yaw = ((v.turn + turned) * Math.PI) / 180,
        pitch = (v.tilt * Math.PI) / 180,
        [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)],
        light = s.look === 'light',
        r = h * (light ? 0.016 : 0.0065) * v.size * (1 + 0.6 * beat),
        hx = v.handX * w,
        hy = v.handY * h,
        shown = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const c = i * 3,
          drift = v.breath * 0.03;
        let x = where[c] + drift * Math.sin(t * (0.7 + chance[c]) + chance[c + 1] * 9),
          y = where[c + 1] + drift * Math.sin(t * (0.6 + chance[c + 1]) + chance[c + 2] * 9),
          z = where[c + 2] + drift * Math.sin(t * (0.8 + chance[c + 2]) + chance[c] * 9);
        [x, z] = [x * cy + z * sy, z * cy - x * sy];
        [y, z] = [y * cp - z * sp, y * sp + z * cp];
        const near = 1 / (1 - Math.min(0.9, z * 0.28));
        x = w / 2 + x * size * near;
        y = h / 2 - y * size * near;
        if (v.hand) {
          const dx = x - hx,
            dy = y - hy,
            d = Math.hypot(dx, dy) + 1,
            push = v.hand * h * 0.22 * Math.exp(-((d / (h * 0.2)) ** 2)),
            far = v.hand < 0 ? Math.max(push, -d) : push;
          x += (dx / d) * far;
          y += (dy / d) * far;
        }
        shown[i * 2] = x;
        shown[i * 2 + 1] = y;
        depth[i] = near;
      }
      dots.begin(s.look);
      // Of overlapping lights the brighter one shows, so crowds keep their colour; solid things have to be drawn from the back to the front.
      if (light) g.globalCompositeOperation = 'lighten';
      else order.sort((p, q) => depth[p] - depth[q]);
      const bright = 0.61 + 0.6 * controls.intensity,
        own = s.colouring === 'own',
        stepColour = (i) => (steps.length < 2 ? 0 : (i % steps.length) / (steps.length - 1)),
        blend = Math.min(1, Math.max(0, k * 1.6 - 0.3)),
        tone = stepColour(one) * (1 - blend) + stepColour(one + 1) * blend;
      for (const i of order) {
        const c = i * 3,
          x = shown[i * 2],
          y = shown[i * 2 + 1];
        let u = 0;
        if (s.colouring === 'place') u = (where[c] + 1) / 2;
        else if (s.colouring === 'step') u = tone;
        else if (s.colouring === 'chance') u = chance[c + 2];
        else u = (where[c + 1] + 1) / 2;
        let colour = colours[Math.max(0, Math.min(63, Math.round(u * 63)))];
        if (own && (a.rgb || b.rgb)) {
          const plain = colorAt(s.palette, Math.max(0, Math.min(1, u))),
            mixed = [0, 1, 2].map((q) => (a.rgb ? a.rgb[c + q] : plain[q]) * (1 - blend) + (b.rgb ? b.rgb[c + q] : plain[q]) * blend);
          colour = pack(...turnHue(mixed, controls.hue));
        }
        const spark = 1 - v.twinkle * (0.5 + 0.5 * Math.sin(t * (2 + 5 * chance[c]) + chance[c + 1] * 40)) * 0.85;
        g.globalAlpha = Math.max(0, Math.min(1, bright * (light ? spark * (1 + beat) : 1)));
        dots.put(g, colour, x, y, r * depth[i] * (light ? 1 : 0.7 + 0.3 * spark));
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    },
    dispose() {
      gone = true;
      ready.clear();
      dots.dispose();
    },
  };
}

export const swarmLab = {
  id: 'swarm',
  title: 'Swarm that forms shapes',
  defaults: swarmDefaults,
  validate: validateSwarm,
  motionTargets: targets(Object.fromEntries(['step', 'spread', 'zoom', 'turn', 'spin', 'tilt', 'breath', 'twinkle', 'response', 'size', 'trail', 'handX', 'handY', 'hand'].map((k) => [k, NAMES[k]])), limits, swarmDefaults()),
  prepare: (s) => prepareImage(s.picture).catch(() => null),
  mountEditor: editor,
  createPlayer: player,
};
