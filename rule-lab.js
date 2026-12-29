// Shapes that grow from rules, as an engine of the Workshop.
import { buildForm, element, targets, validStops, validateOptions } from './lab-form.js';
import { along, turnHue } from './dot-painter.js';
import { EXAMPLES, MOST_TEXT, checkRules, grow } from './rule-shapes.js';

const limits = {
  seed: [1, 65535, 1],
  most: [100, 20000, 100],
  more: [-3, 3, 1],
  grown: [0, 1, 0.001],
  seconds: [1, 120, 0.5],
  sway: [0, 2, 0.01],
  pace: [0, 4, 0.01],
  turn: [-180, 180, 0.5],
  x: [-1, 1, 0.001],
  y: [-1, 1, 0.001],
  size: [0.2, 8, 0.01],
  thick: [0.2, 4, 0.01],
  spread: [0, 3, 0.01],
  flow: [-1, 1, 0.01],
  response: [0, 2, 0.01],
};
const NAMES = {
  most: 'Shapes at most',
  more: 'More or fewer steps',
  grown: 'How far it has grown',
  seconds: 'Seconds to grow',
  sway: 'Sways in the wind',
  pace: 'Speed of the wind and colours',
  turn: 'Turned',
  x: 'Left or right',
  y: 'Down or up',
  size: 'Size',
  thick: 'Thickness of lines',
  spread: 'Colours from root to tip',
  flow: 'Colours flow',
  response: 'Audio response',
};
const GROWS = { still: 'Stays grown', once: 'Grows once', again: 'Grows again and again, each one different', beat: 'Another one on loud beats', music: 'Grows with the loudness' };
const COLOURING = { growth: 'From root to tip, with the colours below', rules: 'As the rules say' };

export function ruleDefaults() {
  return {
    text: EXAMPLES['Old oak'],
    seed: 5,
    most: 5000,
    more: 0,
    grows: 'again',
    grown: 1,
    seconds: 12,
    sway: 0.35,
    pace: 1,
    turn: 0,
    x: 0,
    y: 0,
    size: 1,
    thick: 1,
    colouring: 'growth',
    paper: false,
    spread: 1,
    flow: 0,
    response: 0.7,
    palette: ['#5b3a29', '#8a6a3f', '#4f9d4b', '#b7e36b', '#ffd6e8'].map((color, i) => ({ color, at: i / 4 })),
  };
}
export function validateRules(value) {
  const s = validateOptions(value, ruleDefaults(), limits, { grows: Object.keys(GROWS), colouring: Object.keys(COLOURING) }, ['paper']);
  s.text = value.text ?? s.text;
  checkRules(s.text);
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateRules, edit);
  const box = form.group('Rules');
  const pick = element('select');
  pick.add(new Option('Choose an example…', ''));
  for (const name of Object.keys(EXAMPLES)) pick.add(new Option(name, name));
  form.row(box, 'Example', pick);
  const area = element('textarea');
  Object.assign(area, { rows: 14, maxLength: MOST_TEXT, spellcheck: false, className: 'rf-rules' });
  area.dataset.param = 'text';
  area.setAttribute('aria-label', 'Rules');
  const wrong = element('p');
  wrong.className = 'rf-message';
  wrong.setAttribute('role', 'status');
  const hint = element('p', 'A shape is made of smaller copies of itself, or a line of letters is rewritten again and again. The guide explains both ways to write them.');
  hint.className = 'hint';
  box.append(area, wrong, hint);
  let shown = null,
    timer = 0;
  const use = () => {
    clearTimeout(timer);
    // Half-written rules leave the picture as it was.
    try {
      const now = form.get();
      grow(area.value, { seed: now.seed, most: 100, more: now.more });
      wrong.textContent = '';
    } catch (e) {
      wrong.textContent = e.message;
      return;
    }
    if (area.value !== form.get().text) form.change({ text: (shown = area.value) });
  };
  area.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(use, 400);
  };
  area.onchange = use;
  form.cleanups.push(() => clearTimeout(timer));
  pick.onchange = () => {
    if (pick.value) form.change({ text: EXAMPLES[pick.value] });
    pick.value = '';
    wrong.textContent = '';
  };
  form.bindings.push((s) => {
    if (s.text !== shown) area.value = shown = s.text;
  });
  form.range(box, 'seed', 'Chance', limits.seed);
  const other = element('button', 'Another one by chance');
  other.type = 'button';
  other.onclick = () => form.change({ seed: 1 + Math.floor(Math.random() * 65535) });
  box.append(other);
  for (const key of ['more', 'most']) form.range(box, key, NAMES[key], limits[key]);
  const life = form.group('Growing and wind');
  form.select(life, 'grows', 'Growing', GROWS);
  for (const key of ['seconds', 'grown', 'sway', 'pace', 'response']) form.range(life, key, NAMES[key], limits[key]);
  const place = form.group('Place');
  for (const key of ['size', 'x', 'y', 'turn', 'thick']) form.range(place, key, NAMES[key], limits[key], key === 'turn' ? '°' : '');
  const look = form.group('Colours');
  form.select(look, 'colouring', 'Coloured', COLOURING);
  form.check(look, 'paper', 'Paint the background the rules ask for');
  for (const key of ['spread', 'flow']) form.range(look, key, NAMES[key], limits[key]);
  form.palette(look);
  form.sync();
  return () => form.dispose();
}

const hex = (n) => '#' + n.toString(16).padStart(3, '0');
function hsb({ hue, sat, bright }, turn) {
  const f = (n) => {
    const k = (n + hue / 60) % 6,
      kk = k < 0 ? k + 6 : k;
    return Math.round(255 * bright * (1 - sat * Math.max(0, Math.min(kk, 4 - kk, 1))));
  };
  return 'rgb(' + turnHue([f(5), f(3), f(1)], turn).map(Math.round).join() + ')';
}
/** Puts one shape on the path, in its own unit space. */
function trace(g, shape) {
  if (shape === 'SQUARE') g.rect(-0.5, -0.5, 1, 1);
  else if (shape === 'LINE') g.rect(-0.5, 0, 1, 1);
  else if (shape === 'CIRCLE') g.moveTo(0.5, 0), g.arc(0, 0, 0.5, 0, 2 * Math.PI);
  else if (shape === 'RING') g.moveTo(0.5, 0), g.arc(0, 0, 0.5, 0, 2 * Math.PI), g.moveTo(0.42, 0), g.arc(0, 0, 0.42, 0, 2 * Math.PI, true);
  else if (shape === 'LEAF') g.moveTo(0, 0), g.quadraticCurveTo(-0.45, 0.45, 0, 1), g.quadraticCurveTo(0.45, 0.45, 0, 0);
  else {
    const n = shape === 'TRIANGLE' ? 3 : shape === 'HEXAGON' ? 6 : 10,
      r = shape === 'TRIANGLE' ? 0.57735 : 0.5;
    for (let i = 0; i < n; i++) {
      const a = Math.PI / 2 + (i * 2 * Math.PI) / n,
        q = shape === 'STAR' && i % 2 ? r * 0.42 : r;
      g[i ? 'lineTo' : 'moveTo'](q * Math.cos(a), q * Math.sin(a));
    }
    g.closePath();
  }
}

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d');
  let s = initial,
    form = null,
    made = '',
    world = new Float64Array(0),
    last = null,
    clock = 0,
    heardHit = 0,
    round = 0,
    beatAt = 0,
    loud = 0;
  function build(seed) {
    const key = JSON.stringify([s.text, seed, s.most, s.more]);
    if (key === made) return;
    made = key;
    try {
      form = grow(s.text, { seed, most: s.most, more: s.more });
      world = new Float64Array(form.nodes.length * 6);
    } catch {
      form = null; // by this chance the rules draw nothing
    }
  }
  return {
    setSettings(next) {
      s = next;
    },
    clearHistory() {
      last = null;
      clock = round = beatAt = loud = 0;
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {},
        { width: w, height: h } = canvas;
      const dt = last === null ? (options.offline ? t : 0) : t < last ? 0 : Math.min(options.offline ? 60 : 0.1, t - last);
      last = t;
      const rate = 0.45 + 1.375 * controls.motion;
      clock += dt * rate;
      const hit = heard.hit || 0;
      if (s.grows === 'beat' && hit > 0.6 && heardHit <= 0.6 && clock - beatAt > 0.35) round++, (beatAt = clock);
      heardHit = hit;
      loud += ((heard.level || 0) - loud) * (1 - Math.exp(-dt * 6));
      let grown = v.grown,
        light = 1;
      if (s.grows === 'once') grown *= Math.min(1, clock / v.seconds);
      else if (s.grows === 'again') {
        // It grows, stands for a while, and makes room for the next.
        const phase = clock / v.seconds / 1.5;
        round = Math.floor(phase);
        grown *= Math.min(1, (phase - round) * 1.5);
        light = Math.min(1, (1 - (phase - round)) * 12);
      } else if (s.grows === 'beat') grown *= round ? Math.min(1, 0.3 + (clock - beatAt) * 2.5) : 1;
      else if (s.grows === 'music') grown *= Math.min(1, 0.25 + 1.2 * loud * Math.max(0.3, v.response));
      build(((s.seed - 1 + round) % 65535) + 1);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.clearRect(0, 0, w, h);
      if (!form) return;
      const { nodes, order, deepest, box } = form;
      if (s.paper && form.paper) {
        g.globalAlpha = form.paper.alpha;
        g.fillStyle = hsb(form.paper, controls.hue);
        g.fillRect(0, 0, w, h);
      }
      const zoom = Math.min(w / (box[2] - box[0] || 1), h / (box[3] - box[1] || 1)) * 0.86 * v.size * (0.65 + 0.7 * controls.scale) * (1 + 0.08 * v.response * hit),
        spin = (v.turn * Math.PI) / 180,
        co = Math.cos(spin) * zoom,
        si = Math.sin(spin) * zoom,
        cx = (box[0] + box[2]) / 2,
        cy = (box[1] + box[3]) / 2,
        // Upwards on paper is downwards on a screen.
        base = [co, -si, -si, -co, 0, 0];
      base[4] = w * (0.5 + v.x / 2) - co * cx + si * cy;
      base[5] = h * (0.5 - v.y / 2) + si * cx + co * cy;
      // The wind bends every joint a little; together they bend a branch.
      const wind = (v.sway * (0.55 + 0.9 * v.response * (heard.bass || 0))) / Math.max(6, deepest),
        time = clock * v.pace;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i],
          p = n.parent * 6,
          at = i * 6;
        let [a, b, c, d, e, f] = n.m;
        if (wind && i) {
          const angle = wind * (Math.sin(time * 1.1 + n.depth * 0.13) + 0.5 * Math.sin(time * 2.3 + n.depth * 0.4 + (i % 7))),
            [q, r] = [Math.cos(angle), Math.sin(angle)];
          [a, b, c, d] = [a * q + c * r, b * q + d * r, c * q - a * r, d * q - b * r];
        }
        if (i) {
          const A = world[p], B = world[p + 1], C = world[p + 2], D = world[p + 3];
          world[at] = A * a + C * b;
          world[at + 1] = B * a + D * b;
          world[at + 2] = A * c + C * d;
          world[at + 3] = B * c + D * d;
          world[at + 4] = A * e + C * f + world[p + 4];
          world[at + 5] = B * e + D * f + world[p + 5];
        } else world.set([base[0] * a + base[2] * b, base[1] * a + base[3] * b, base[0] * c + base[2] * d, base[1] * c + base[3] * d, base[0] * e + base[2] * f + base[4], base[1] * e + base[3] * f + base[5]], 0);
      }
      const colours = along(s.palette, controls.hue),
        glow = Math.min(1, 0.61 + 0.6 * controls.intensity) * light,
        front = grown * (deepest + 1);
      let fill = '',
        alpha = -1,
        way = null,
        open = false;
      const flush = () => {
        if (!open) return;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fill();
        open = false;
      };
      for (const i of order) {
        const n = nodes[i],
          part = Math.min(1, front - n.depth);
        if (part <= 0) continue;
        let colour;
        if (s.colouring === 'growth') {
          let k = (n.depth / (deepest || 1)) * v.spread + n.c.hue / 360 + time * v.flow * 0.2;
          k = Math.abs(((((k + 1) % 2) + 2) % 2) - 1); // there and back again
          colour = hex(colours[Math.round(k * 63)]);
        } else colour = n.css?.[controls.hue] ?? (n.css = { [controls.hue]: hsb(n.c, controls.hue) })[controls.hue];
        const see = Math.round(glow * n.c.alpha * 50) / 50;
        if (colour !== fill || see !== alpha) {
          flush();
          g.fillStyle = fill = colour;
          g.globalAlpha = alpha = see;
        }
        const at = i * 6,
          facing = world[at] * world[at + 3] > world[at + 1] * world[at + 2];
        // In one path, a mirrored shape would cut a hole in the others.
        if (facing !== way) flush(), (way = facing);
        if (!open) g.beginPath(), (open = true);
        const line = n.shape === 'LINE',
          sx = line ? (n.wide ?? 1) * v.thick : part,
          sy = line ? (n.long ?? 1) * part : part;
        g.setTransform(world[at] * sx, world[at + 1] * sx, world[at + 2] * sy, world[at + 3] * sy, world[at + 4], world[at + 5]);
        trace(g, n.shape);
        if (see < 1) flush();
      }
      flush();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
    },
    dispose() {},
  };
}

export const ruleLab = {
  id: 'rules',
  title: 'Shapes that grow from rules',
  defaults: ruleDefaults,
  validate: validateRules,
  motionTargets: targets(Object.fromEntries(['grown', 'sway', 'pace', 'turn', 'x', 'y', 'size', 'thick', 'spread', 'flow', 'response'].map((k) => [k, NAMES[k]])), limits, ruleDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
