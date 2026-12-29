// Games of cells: the Game of Life and other rules, rules on a line, falling
// sand and slime mould, as an engine of the Workshop.
import { buildForm, clamp, colorAt, element, targets, validStops, validateOptions } from './lab-form.js';
import { turnHue } from './dot-painter.js';
import { chance } from './weather-lab.js';
import { AIR, RULES, SAND, WALL, WATER, createSlime, readRule, stepLife, stepLine, stepSand } from './cell-worlds.js';

const limits = {
  cells: [24, 480, 1],
  pace: [0, 60, 0.5],
  fill: [0, 1, 0.01],
  seed: [1, 65535, 1],
  line: [0, 255, 1],
  fade: [0, 1, 0.01],
  gap: [0, 0.8, 0.01],
  handX: [0, 1, 0.001],
  pour: [0, 1, 0.01],
  water: [0, 1, 0.01],
  drain: [0, 1, 0.01],
  walkers: [500, 40000, 100],
  angle: [5, 120, 1],
  turn: [1, 90, 1],
  far: [2, 30, 0.5],
  stay: [0.5, 0.99, 0.005],
  flow: [-1, 1, 0.01],
  response: [0, 2, 0.01],
};
const NAMES = {
  cells: 'Cells from top to bottom',
  pace: 'Steps a second',
  fill: 'How full at the start',
  seed: 'Chance',
  line: 'Number of the rule',
  fade: 'What dies glows on',
  gap: 'Gaps between the cells',
  handX: 'Where it pours, left to right',
  pour: 'How much pours',
  water: 'Part of it that is water',
  drain: 'Runs out at the bottom',
  walkers: 'Walkers',
  angle: 'They look to the side',
  turn: 'They turn',
  far: 'They look ahead',
  stay: 'The trail stays',
  flow: 'Colours flow',
  response: 'Audio response',
};
export const WORLDS = { life: 'Game of Life and its rules', line: 'Rules on a line', sand: 'Falling sand and water', slime: 'Slime mould' };
const CELLS = { square: 'Squares', round: 'Round' };
const START = {
  life: { cells: 120, pace: 12, gap: 0.15, fade: 0.5, palette: ['#ffffff', '#ffe08a', '#ff7a59', '#b83b8e', '#3b2a8c'] },
  line: { cells: 160, pace: 30, gap: 0, fade: 0, palette: ['#4be1ec', '#6a7bff', '#d05bff', '#ff6a9a'] },
  sand: { cells: 150, pace: 60, gap: 0, fade: 0, palette: ['#c2452d', '#e8963a', '#f4d35e', '#6fb98f', '#3f7cac'] },
  slime: { cells: 240, pace: 30, gap: 0, fade: 0, palette: ['#04120e', '#0f6b52', '#6fe08a', '#f6ffb0', '#ffffff'] },
};
const stops = (list) => list.map((color, i) => ({ color, at: i / (list.length - 1) }));
export function cellDefaults(world = 'life') {
  return {
    world, rule: 'life', own: 'B36/S125', line: 30, fill: 0.3, seed: 9, words: '', again: true, shape: 'square',
    handX: 0.5, pour: 0.5, water: 0.25, drain: 0.3, walkers: 9000, angle: 35, turn: 28, far: 9, stay: 0.9, flow: 0, response: 0.7,
    ...START[world], palette: stops(START[world].palette),
  };
}
export function validateCells(value) {
  const s = validateOptions(value, cellDefaults(), limits, { world: Object.keys(WORLDS), rule: Object.keys(RULES), shape: Object.keys(CELLS) }, ['again']);
  s.own = String(value.own ?? s.own).slice(0, 30);
  if (!readRule(s.own)) throw new Error('A rule looks like B3/S23, or B2/S345/4 when cells fade through 4 states.');
  s.words = String(value.words ?? '').slice(0, 80);
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateCells, edit);
  const what = form.group('World');
  const pick = form.select(what, 'world', 'World', WORLDS);
  pick.onchange = () => form.change({ world: pick.value, ...START[pick.value], palette: stops(START[pick.value].palette) });
  const only = (world, control) => form.bindings.push((s) => (control.closest('label').hidden = !(typeof world === 'function' ? world(s) : world.includes(s.world))));
  const rule = form.select(what, 'rule', 'Rule', Object.fromEntries(Object.entries(RULES).map(([k, [n]]) => [k, n])));
  rule.onchange = () => form.change({ rule: rule.value, fill: RULES[rule.value][2] });
  only(['life'], rule);
  const own = element('input');
  Object.assign(own, { type: 'text', maxLength: 30, spellcheck: false });
  own.dataset.param = 'own';
  own.onchange = () => form.change({ own: own.value });
  form.row(what, 'My rule (born/stays)', own);
  form.bindings.push((s) => (own.value = s.own));
  only((s) => s.world === 'life' && s.rule === 'own', own);
  const ranges = { line: ['line'], fill: ['life', 'line'], handX: ['sand'], pour: ['sand'], water: ['sand'], drain: ['sand'], walkers: ['slime'], angle: ['slime'], turn: ['slime'], far: ['slime'], stay: ['slime'], fade: ['life'] };
  for (const key of ['line', 'cells', 'pace', 'fill', 'handX', 'pour', 'water', 'drain', 'walkers', 'angle', 'turn', 'far', 'stay', 'response', 'seed']) {
    const control = form.range(what, key, NAMES[key], limits[key], key === 'angle' || key === 'turn' ? '°' : '');
    if (ranges[key]) only(ranges[key], control);
  }
  const words = element('input');
  Object.assign(words, { type: 'text', maxLength: 80 });
  words.dataset.param = 'words';
  words.onchange = () => form.change({ words: words.value });
  form.row(what, 'Words in it', words);
  form.bindings.push((s) => (words.value = s.words));
  form.check(what, 'again', 'Begins again when nothing much happens');
  const hint = element('p', 'Words are walls for the sand to pile up on. In the Game of Life they are the first cells, and the walkers of the slime mould start on them.');
  hint.className = 'hint';
  what.append(hint);
  const look = form.group('Look');
  form.select(look, 'shape', 'Cells', CELLS);
  for (const key of ['gap', 'fade', 'flow']) form.range(look, key, NAMES[key], limits[key]);
  form.palette(look);
  form.sync();
  return () => form.dispose();
}

/** Which cells a text covers, on a field w by h. */
function wordCells(text, w, h, where = 0.5) {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  Object.assign(c.canvas, { width: w, height: h });
  c.font = '800 100px system-ui, sans-serif';
  const size = Math.min(h * 0.6, (w * 0.86 * 100) / Math.max(1, c.measureText(text).width));
  c.font = '800 ' + size + 'px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, w / 2, h * where + size * 0.05);
  const d = c.getImageData(0, 0, w, h).data;
  return Uint8Array.from({ length: w * h }, (_, i) => (d[i * 4 + 3] > 110 ? 1 : 0));
}

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d'),
    sheet = document.createElement('canvas').getContext('2d'),
    tile = document.createElement('canvas').getContext('2d');
  let s = initial,
    last = null,
    clock = 0,
    due = 0,
    heardHit = 0,
    loud = 0,
    bump = 0,
    worldOf = '',
    world = null,
    table = null,
    tableOf = '',
    tileOf = '',
    random = chance(1);

  function begin(w, h) {
    random = chance(s.seed + (world?.round || 0) * 101);
    const n = w * h,
      words = s.words ? wordCells(s.words, w, h, s.world === 'sand' ? 0.62 : 0.5) : null,
      next = { w, h, round: (world?.round || 0) + 1, tick: 0, counts: [], from: 0 };
    if (s.world === 'life') {
      next.now = words || new Uint8Array(n);
      if (!words) {
        // A world that fills itself starts from a patch in the middle.
        const small = s.fill < 0.1,
          r = small ? Math.max(6, h * 0.12) : 1e9;
        for (let i = 0; i < n; i++) if (Math.hypot((i % w) - w / 2, Math.floor(i / w) - h / 2) < r && random() < (small ? 0.4 : s.fill)) next.now[i] = 1;
      }
      next.then = new Uint8Array(n);
      next.age = new Uint8Array(n);
      next.glow = new Float32Array(n);
    } else if (s.world === 'line') {
      next.rows = new Uint8Array(n);
      next.at = 0;
      if (s.fill < 0.02) next.rows[Math.floor(w / 2)] = 1;
      else for (let x = 0; x < w; x++) next.rows[x] = random() < s.fill ? 1 : 0;
    } else if (s.world === 'sand') {
      next.now = new Uint8Array(n);
      next.tint = new Uint8Array(n);
      if (words) words.forEach((on, i) => on && (next.now[i] = WALL));
      else
        for (let k = 0; k < 5; k++) {
          // Ledges for it to fall from.
          const [x, y, wide, lean] = [random() * w * 0.8, h * (0.3 + 0.13 * k), w * (0.12 + 0.12 * random()), (random() - 0.5) * 0.6];
          for (let i = 0; i < wide; i++) for (const t of [0, 1]) {
            const [px, py] = [Math.floor(x + i), Math.floor(y + i * lean) + t];
            if (px < w && py > 2 && py < h) next.now[py * w + px] = WALL;
          }
        }
    } else {
      next.slime = createSlime(Math.round(s.walkers), w, h, random);
      if (words) {
        const on = [...words.keys()].filter((i) => words[i]);
        if (on.length) for (let i = 0; i < next.slime.walkers.length; i += 3) {
          const at = on[Math.floor(random() * on.length)];
          next.slime.walkers[i] = at % w;
          next.slime.walkers[i + 1] = Math.floor(at / w);
          next.slime.walkers[i + 2] = random() * 2 * Math.PI;
        }
      }
    }
    world = next;
  }
  function step(v, hit) {
    const { w, h } = world;
    world.tick++;
    if (s.world === 'life') {
      const rule = readRule(s.rule === 'own' ? s.own : RULES[s.rule][1]);
      if (hit && v.response > 0)
        for (let k = 0; k < 1 + 3 * v.response; k++) {
          // A beat throws a handful of cells in.
          const [x, y] = [Math.floor(random() * w), Math.floor(random() * h)];
          for (let i = 0; i < 14; i++) world.now[((y + Math.floor(random() * 5)) % h) * w + ((x + Math.floor(random() * 5)) % w)] = 1;
        }
      stepLife(world.now, world.then, world.age, w, h, rule);
      [world.now, world.then] = [world.then, world.now];
      if (world.tick % 5 === 0) {
        let count = 0;
        for (const c of world.now) count += c === 1;
        world.counts.push(count);
        if (world.counts.length > 40) world.counts.shift();
        const few = Math.min(...world.counts),
          many = Math.max(...world.counts);
        if (s.again && (count === 0 || (world.counts.length === 40 && many - few <= Math.max(3, many * 0.012)))) begin(w, h);
      }
    } else if (s.world === 'line') {
      const old = world.rows.subarray(world.at * w, world.at * w + w);
      world.at = (world.at + 1) % h;
      const now = world.rows.subarray(world.at * w, world.at * w + w);
      if (hit && v.response > 0) for (let i = 0; i < 8; i++) old[Math.floor(random() * w)] ^= 1;
      stepLine(old, now, Math.round(v.line));
      if (s.again && !now.includes(1) !== !now.includes(0) && ++world.from > 30) begin(w, h);
    } else if (s.world === 'sand') {
      const wide = Math.max(1, Math.round(h * 0.02 * (1 + 2 * loud * v.response))),
        x = Math.floor(clamp(v.handX, 0, 1) * (w - 1));
      for (let k = -wide; k <= wide; k++) {
        const i = x + k;
        if (i < 0 || i >= w || world.now[i] !== AIR || random() > v.pour * (0.5 + loud * v.response)) continue;
        world.now[i] = random() < v.water ? WATER : SAND;
        world.tint[i] = Math.floor(((clock * 0.09) % 1) * 200 + random() * 30);
      }
      if (hit && v.response > 0)
        for (let i = 0; i < 60 * v.response; i++) {
          const j = Math.floor(random() * w);
          if (world.now[j] === AIR) (world.now[j] = SAND), (world.tint[j] = 220 + Math.floor(random() * 35));
        }
      for (let i = (h - 1) * w; i < h * w; i++) if (world.now[i] !== WALL && random() < v.drain * 0.5) world.now[i] = AIR;
      stepSand(world.now, world.tint, w, h, world.tick, random);
      // A full world empties itself.
      if (s.again && world.now[w * 3 + x] !== AIR && world.now[w * 3 + x] !== WALL && ++world.from > 90) begin(w, h);
      else if (world.now[w * 3 + x] === AIR) world.from = 0;
    } else {
      const deg = Math.PI / 180;
      world.slime.step({ angle: v.angle * deg * (1 + 0.6 * bump * v.response), turn: v.turn * deg * (1 + 0.8 * loud * v.response), far: v.far, speed: 1 + 0.8 * bump * v.response, stay: v.stay });
    }
  }
  function show(v, dt) {
    const { w, h } = world,
      out = sheet.createImageData(w, h),
      d = out.data,
      shift = clock * v.flow * 0.2;
    const put = (i, k, alpha) => {
      let c = k + shift;
      if (shift) c = 1 - Math.abs((((c % 2) + 2) % 2) - 1);
      const [r, gr, b] = table[Math.round(clamp(c, 0, 1) * 63)];
      d[i * 4] = r;
      d[i * 4 + 1] = gr;
      d[i * 4 + 2] = b;
      d[i * 4 + 3] = alpha * 255;
    };
    if (s.world === 'life') {
      const { now, age, glow } = world,
        { states } = readRule(s.rule === 'own' ? s.own : RULES[s.rule][1]),
        cool = Math.exp(-dt / (0.02 + v.fade * v.fade * 2.5));
      for (let i = 0; i < now.length; i++) {
        if (now[i] === 1) (glow[i] = 1), put(i, clamp(Math.log2(age[i]) / 7, 0, 1) * 0.6, 1);
        else {
          glow[i] *= cool;
          const still = now[i] ? 1 - (now[i] - 1) / states : 0,
            k = Math.max(still, glow[i] * v.fade);
          if (k > 0.02) put(i, 1 - k * 0.6, k);
        }
      }
    } else if (s.world === 'line') {
      for (let y = 0; y < h; y++) {
        const from = ((world.at + 1 + y) % h) * w;
        for (let x = 0; x < w; x++) if (world.rows[from + x]) put(y * w + x, y / h, 1);
      }
    } else if (s.world === 'sand') {
      const [lr, lg, lb] = table[63];
      for (let i = 0; i < world.now.length; i++) {
        const c = world.now[i];
        if (c === SAND) put(i, (world.tint[i] / 255) * 0.8, 1);
        else if (c === WATER) [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]] = [lr, lg, lb, 200];
        else if (c === WALL) [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]] = [120, 124, 134, 255];
      }
    } else {
      const { trail } = world.slime;
      for (let i = 0; i < trail.length; i++) {
        const k = 1 - Math.exp(-trail[i] * 1.1);
        put(i, k, Math.min(1, k * 2.2));
      }
    }
    if (sheet.canvas.width !== w || sheet.canvas.height !== h) Object.assign(sheet.canvas, { width: w, height: h });
    sheet.putImageData(out, 0, 0);
  }
  return {
    setSettings(next) {
      s = next;
    },
    clearHistory() {
      last = null;
      clock = due = 0;
      world = null;
      worldOf = '';
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {},
        { width: w, height: h } = canvas;
      const dt = last === null ? 0 : t < last ? 0 : Math.min(options.offline ? 1 : 0.1, t - last);
      last = t;
      const fast = 0.45 + 1.375 * controls.motion;
      clock += dt * fast;
      const now = heard.hit || 0,
        hit = now > 0.6 && heardHit <= 0.6;
      heardHit = now;
      bump = Math.max(now, bump * Math.exp(-dt * 6));
      loud += ((heard.level || 0) - loud) * (1 - Math.exp(-dt * 6));
      const down = Math.max(12, Math.round(s.cells * (1.5 - controls.scale))),
        across = Math.max(12, Math.min(960, Math.round((down * w) / h))),
        key = JSON.stringify([s.world, down, across, s.seed, s.words, s.world === 'life' && [s.rule, s.own, s.fill], s.world === 'line' && s.fill, s.world === 'slime' && s.walkers]);
      if (key !== worldOf) (worldOf = key), (world = null), begin(across, down);
      const inks = JSON.stringify([s.palette, controls.hue]);
      if (inks !== tableOf) (tableOf = inks), (table = Array.from({ length: 64 }, (_, i) => turnHue(colorAt(s.palette, i / 63), controls.hue).map(Math.round)));
      due = Math.min(due + dt * fast * v.pace, options.offline ? 60 : 4);
      let first = hit;
      for (; due >= 1; due--) step(v, first), (first = false);
      if (first) step(v, true);
      show(v, dt);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, w, h);
      g.globalAlpha = Math.min(1, 0.61 + 0.6 * controls.intensity);
      g.imageSmoothingEnabled = s.world === 'slime';
      g.drawImage(sheet.canvas, 0, 0, w, h);
      g.globalAlpha = 1;
      if ((v.gap > 0 || s.shape === 'round') && s.world !== 'slime') {
        // Everything between the cells is taken away with one repeating tile.
        const side = 32,
          mask = s.shape + ' ' + v.gap.toFixed(2);
        if (mask !== tileOf) {
          tileOf = mask;
          Object.assign(tile.canvas, { width: side, height: side });
          tile.fillStyle = '#000';
          tile.beginPath();
          const r = (side / 2) * (1 - v.gap);
          if (s.shape === 'round') tile.arc(side / 2, side / 2, r, 0, 2 * Math.PI);
          else tile.rect(side / 2 - r, side / 2 - r, r * 2, r * 2);
          tile.fill();
        }
        const pattern = g.createPattern(tile.canvas, 'repeat');
        pattern.setTransform(new DOMMatrix([w / world.w / side, 0, 0, h / world.h / side, 0, 0]));
        g.globalCompositeOperation = 'destination-in';
        g.imageSmoothingEnabled = true;
        g.fillStyle = pattern;
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = 'source-over';
      }
      g.imageSmoothingEnabled = true;
    },
    dispose() {},
  };
}

export const cellLab = {
  id: 'cells',
  title: 'Games of cells',
  defaults: () => cellDefaults(),
  validate: validateCells,
  motionTargets: targets(Object.fromEntries(['pace', 'line', 'fade', 'gap', 'handX', 'pour', 'water', 'drain', 'angle', 'turn', 'far', 'stay', 'flow', 'response'].map((k) => [k, NAMES[k]])), limits, cellDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
