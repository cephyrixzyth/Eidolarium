// Particle life as an engine of the Workshop.
import { buildForm, element, targets, validStops, validateOptions } from './lab-form.js';
import { LOOKS, along, createDots, fade } from './dot-painter.js';
import { MOST_KINDS, RULES, createLife, rulesFor } from './particle-life.js';

const limits = {
  seed: [1, 65535, 1],
  count: [200, 4000, 1],
  kinds: [1, MOST_KINDS, 1],
  reach: [0.03, 0.2, 0.001],
  force: [0, 3, 0.01],
  thick: [2, 30, 0.1],
  near: [0.1, 0.6, 0.01],
  pace: [0, 3, 0.01],
  mood: [-1, 1, 0.01],
  response: [0, 2, 0.01],
  size: [0.3, 4, 0.01],
  trail: [0, 1, 0.01],
  handX: [0, 1, 0.001],
  handY: [0, 1, 0.001],
  hand: [-1, 1, 0.01],
};
const NAMES = {
  count: 'How many',
  kinds: 'Kinds',
  reach: 'How far they see',
  force: 'Strength',
  thick: 'Resistance',
  near: 'Room they keep',
  pace: 'Speed',
  mood: 'Friendlier or shyer',
  response: 'Audio force',
  size: 'Size',
  trail: 'Trails',
  hand: 'Hand draws in (−1 drives away)',
  handX: 'Hand, left to right',
  handY: 'Hand, top to bottom',
};
const COLOURS = ['#ff4d6d', '#ffb347', '#4de1c1', '#4d8bff', '#c77dff'];
const TABLE = MOST_KINDS * MOST_KINDS;

export function lifeDefaults() {
  return {
    rules: 'chance',
    seed: 12,
    count: 1500,
    kinds: 5,
    reach: 0.1,
    force: 1,
    thick: 12,
    near: 0.3,
    pace: 1,
    mood: 0,
    response: 0.7,
    size: 1,
    trail: 0.35,
    look: 'light',
    handX: 0.5,
    handY: 0.5,
    hand: 0,
    own: Array(TABLE).fill(0),
    palette: COLOURS.map((color, i) => ({ color, at: i / (COLOURS.length - 1) })),
  };
}
export function validateLife(value) {
  const s = validateOptions(value, lifeDefaults(), limits, { rules: Object.keys(RULES), look: Object.keys(LOOKS) });
  s.own = [...(value.own ?? s.own)];
  if (s.own.length !== TABLE || s.own.some((v) => !Number.isFinite(v) || v < -1 || v > 1)) throw new Error('The table needs ' + TABLE + ' numbers from −1 to 1.');
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}
const colourOf = (colours, k, kinds) => colours[kinds < 2 ? 0 : Math.round((k / (kinds - 1)) * 63)];
const css = (n) => '#' + n.toString(16).padStart(3, '0');

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateLife, edit);
  const box = form.group('Who likes whom');
  form.select(box, 'rules', 'Rules', RULES);
  form.range(box, 'kinds', NAMES.kinds, limits.kinds);
  form.range(box, 'seed', 'Chance', limits.seed);
  const other = element('button', 'Other rules by chance');
  other.type = 'button';
  other.onclick = () => form.change({ seed: 1 + Math.floor(Math.random() * 65535) });
  const table = element('table');
  table.className = 'rf-life';
  const hint = element('p', 'Each row says what one kind makes of the others: 1 follows, −1 flees. Change a number and the table becomes your own.');
  hint.className = 'hint';
  box.append(other, table, hint);
  form.bindings.push((s) => {
    const rules = rulesFor(s),
      colours = along(s.palette);
    if (table.contains(document.activeElement) && table.rows.length === s.kinds + 1) return;
    table.replaceChildren();
    const dot = (cell, k) => {
      const mark = element('span', '●');
      mark.style.color = css(colourOf(colours, k, s.kinds));
      mark.setAttribute('aria-label', 'Kind ' + (k + 1));
      cell.append(mark);
    };
    const head = table.insertRow();
    head.insertCell();
    for (let j = 0; j < s.kinds; j++) dot(head.insertCell(), j);
    for (let i = 0; i < s.kinds; i++) {
      const line = table.insertRow();
      dot(line.insertCell(), i);
      for (let j = 0; j < s.kinds; j++) {
        const input = element('input');
        Object.assign(input, { type: 'number', min: -1, max: 1, step: 0.1, value: Number(rules[i * s.kinds + j].toFixed(2)) });
        input.setAttribute('aria-label', 'Kind ' + (i + 1) + ' towards kind ' + (j + 1));
        input.onchange = () => {
          const now = form.get(),
            all = rulesFor(now),
            own = [...now.own];
          for (let a = 0; a < now.kinds; a++) for (let b = 0; b < now.kinds; b++) own[a * MOST_KINDS + b] = Number(all[a * now.kinds + b].toFixed(3));
          own[i * MOST_KINDS + j] = input.valueAsNumber;
          form.change({ rules: 'own', own });
        };
        line.insertCell().append(input);
      }
    }
  });
  const life = form.group('Movement');
  for (const key of ['count', 'reach', 'force', 'thick', 'near', 'pace', 'mood', 'response']) form.range(life, key, NAMES[key], limits[key]);
  const look = form.group('Look');
  form.select(look, 'look', 'Drawn as', LOOKS);
  for (const key of ['size', 'trail']) form.range(look, key, NAMES[key], limits[key]);
  const hand = form.group('Hand control');
  for (const key of ['hand', 'handX', 'handY']) form.range(hand, key, NAMES[key], limits[key]);
  form.palette(form.group('Colours, one part for each kind'));
  form.sync();
  return () => form.dispose();
}

const STEP = 1 / 60;
function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d'),
    dots = createDots({ steady: !!options.offline }),
    box = canvas.width / canvas.height;
  let s = initial,
    table = rulesFor(s),
    colours = along(s.palette),
    hue = 0,
    life = createLife({ ...s, box }),
    last = null,
    due = 0;
  function restart() {
    life = createLife({ ...s, box });
    last = null;
    due = 0;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
  }
  return {
    setSettings(next) {
      const again = ['count', 'kinds'].some((k) => next[k] !== s[k]);
      s = next;
      table = rulesFor(s);
      colours = along(s.palette, hue);
      if (again) restart();
    },
    clearHistory() {
      restart();
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {};
      if (last !== null && t < last) restart();
      const dt = last === null ? 0 : Math.min(options.offline ? 1 : 0.1, t - last);
      last = t;
      // Whole steps of one length, so a render comes out the same at any frame rate.
      due += dt * v.pace * (0.45 + 1.375 * controls.motion);
      const steps = Math.min(options.offline ? 400 : 4, Math.floor(due / STEP + 1e-6));
      due = Math.min(STEP, Math.max(0, due - steps * STEP));
      const rules = v.mood ? table.map((n) => Math.max(-1, Math.min(1, n + v.mood))) : table,
        more = {
          reach: v.reach,
          force: v.force * (1 + 0.8 * v.response * (heard.bass || 0)),
          thick: v.thick,
          near: v.near,
          kick: 0.25 * v.response * (heard.hit || 0) ** 2,
          hand: v.hand ? { x: v.handX * box, y: v.handY, pull: v.hand } : null,
        };
      for (let i = 0; i < steps; i++) life.step(STEP, rules, more);
      const { width: w, height: h } = canvas,
        zoom = 0.65 + 0.7 * controls.scale,
        light = s.look === 'light',
        r = h * (light ? 0.013 : 0.0055) * v.size * zoom * (1 + 0.5 * v.response * (heard.hit || 0));
      fade(g, w, h, v.trail, Math.max(dt, 1 / 120));
      dots.begin(s.look);
      if (controls.hue !== hue) colours = along(s.palette, (hue = controls.hue));
      if (light) g.globalCompositeOperation = 'lighten';
      g.globalAlpha = Math.min(1, 0.61 + 0.6 * controls.intensity);
      const kinds = Array.from({ length: s.kinds }, (_, k) => colourOf(colours, k, s.kinds)),
        // Zoomed out, the world repeats: its edges join.
        near = zoom < 1 ? [-1, 0, 1] : [0];
      for (const a of near)
        for (const b of near)
          for (let i = 0; i < life.x.length; i++) {
            const x = (life.x[i] + a * box - box / 2) * h * zoom + w / 2,
              y = (life.y[i] + b - 0.5) * h * zoom + h / 2;
            if (x > -r && x < w + r && y > -r && y < h + r) dots.put(g, kinds[life.kind[i]], x, y, r);
          }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    },
    dispose() {
      dots.dispose();
    },
  };
}

export const lifeLab = {
  id: 'life',
  title: 'Particle life',
  defaults: lifeDefaults,
  validate: validateLife,
  motionTargets: targets(Object.fromEntries(['reach', 'force', 'thick', 'near', 'pace', 'mood', 'response', 'size', 'trail', 'handX', 'handY', 'hand'].map((k) => [k, NAMES[k]])), limits, lifeDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
