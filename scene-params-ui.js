// The Scene parameters panel on the Live stage: a control for each of the
// running scene's own parameters, and the list of running animations.
//
// Controls are numbered from the top (scene-param-1, scene-param-2, ...), so a
// knob learned to the first one drives the first parameter of whichever scene
// is on air, as a controller's dashboard knobs do elsewhere.
import { animId } from './param-animation.js';
import { coerceParam } from './scene-params.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
export function paramText(p, v) {
  if (p.integer) return String(v);
  const span = p.max - p.min;
  return Number(v).toFixed(span >= 100 ? 0 : span >= 10 ? 1 : span >= 0.5 ? 2 : 3);
}
const hex2 = (x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0');
export const toHex = (c) => '#' + c.slice(0, 3).map(hex2).join('');
export const fromHex = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export function mountSceneParams({
  host,
  // { groups, convertible } for the running scene, and its id.
  describe,
  sceneId,
  values, // live values of this scene: { key: value }
  setValue, // (key, value | undefined): undefined goes back to the scene's own
  resetAll,
  makeAdjustable,
  animations,
  editAnimation, // ({ scene, key, axis, label, at, anchor })
  updateAnimation, // (id, patch | null)
  playAnimation,
  sceneName,
}) {
  const panel = el('section', 'panel scene-params-panel');
  panel.id = 'scene-params-panel';
  // Undo steps name a control by id, and here the same id means another
  // parameter once the scene changes, so this panel has its own resets instead.
  panel.dataset.noHistory = 'true';
  const title = el('div', 'panel-title');
  const reset = el('button', 'secondary', 'Reset all');
  reset.type = 'button';
  reset.id = 'scene-params-reset';
  reset.title = "Go back to the scene's own values";
  reset.onclick = () => {
    resetAll();
    render();
  };
  title.append(el('h2', null, 'Scene parameters'), reset);
  const body = el('div', 'sp-body');
  const anims = el('div', 'sp-anims');
  anims.id = 'animations';
  panel.append(title, body, anims);
  host.append(panel);

  let rows = []; // { p, axis, input, show, mark }
  let serial = 0;
  const open = new Map(); // which groups are folded, by title and kind
  const has = (key) => values()[key] !== undefined;
  const valueOf = (p) => {
    const v = coerceParam(p, values()[p.key]);
    return v === undefined ? p.value : v;
  };
  const animated = (p, axis = -1) => animations().find((a) => a.scene === sceneId() && a.key === p.key && a.axis === axis);

  function animateButton(p, axis, label, fraction) {
    const b = el('button', 'icon-button sp-animate', '∿');
    b.type = 'button';
    const on = !!animated(p, axis);
    b.setAttribute('aria-pressed', String(on));
    b.title = b.ariaLabel = (on ? 'Edit the animation of ' : 'Animate ') + label;
    b.onclick = () => editAnimation({ scene: sceneId(), key: p.key, axis, label, at: fraction(), anchor: b });
    return b;
  }
  function slider(p, axis, label, min, max, step) {
    const read = () => (axis < 0 ? valueOf(p) : valueOf(p)[axis]);
    const box = el('div', 'parameter sp-param');
    const input = el('input');
    Object.assign(input, { type: 'range', min, max, step, id: 'scene-param-' + ++serial });
    input.dataset.reset = 'dblclick';
    input.dataset.animKey = p.key;
    input.dataset.animAxis = axis;
    const name = el('label', null, label);
    name.htmlFor = input.id;
    const out = el('output');
    out.setAttribute('for', input.id);
    name.append(out);
    const show = (v = read()) => {
      input.value = v;
      input.style.setProperty('--value', Math.round((100 * (v - min)) / (max - min || 1)) + '%');
      out.textContent = paramText(axis < 0 ? p : { min, max }, v);
      box.classList.toggle('changed', has(p.key));
    };
    input.oninput = () => {
      if (axis < 0) setValue(p.key, input.valueAsNumber);
      else {
        const next = [...valueOf(p)];
        next[axis] = input.valueAsNumber;
        setValue(p.key, next);
      }
      show();
    };
    // Back to the scene's own value, keyframes and macro bindings included.
    input.ondblclick = () => {
      if (axis < 0) setValue(p.key, undefined);
      else {
        const next = [...valueOf(p)];
        next[axis] = p.value[axis];
        setValue(p.key, next.every((v, i) => v === p.value[i]) ? undefined : next);
      }
      show();
    };
    const mark = el('span', 'sp-live');
    mark.hidden = true;
    mark.setAttribute('aria-hidden', 'true');
    const line = el('div', 'sp-line');
    const track = el('div', 'sp-track');
    track.append(input, mark);
    line.append(track, animateButton(p, axis, label, () => (read() - min) / (max - min || 1)));
    box.append(name, line);
    rows.push({ p, axis, min, max, out, mark, show });
    show();
    return box;
  }
  function xyPad(p) {
    const box = el('div', 'sp-xy');
    const pad = el('div', 'sp-pad');
    const dot = el('span', 'sp-dot');
    pad.append(dot);
    pad.setAttribute('aria-hidden', 'true'); // The X and Y sliders beside it are the accessible controls.
    const place = () => {
      const v = valueOf(p);
      dot.style.left = (100 * (v[0] - p.min[0])) / (p.max[0] - p.min[0] || 1) + '%';
      dot.style.bottom = (100 * (v[1] - p.min[1])) / (p.max[1] - p.min[1] || 1) + '%';
    };
    const sliders = [0, 1].map((i) =>
      slider(p, i, p.label + (i ? ' Y' : ' X'), p.min[i], p.max[i], (p.max[i] - p.min[i]) / 200 || 0.01),
    );
    const mine = rows.slice(-2);
    for (const s of sliders) s.querySelector('input').addEventListener('input', place);
    const move = (e) => {
      const r = pad.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
        y = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      setValue(p.key, [p.min[0] + x * (p.max[0] - p.min[0]), p.min[1] + y * (p.max[1] - p.min[1])]);
      for (const m of mine) m.show();
      place();
    };
    pad.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      pad.setPointerCapture(e.pointerId);
      move(e);
    });
    pad.addEventListener('pointermove', (e) => pad.hasPointerCapture(e.pointerId) && move(e));
    place();
    const side = el('div', 'sp-xy-sliders');
    side.append(...sliders);
    box.append(pad, side);
    return box;
  }
  function simple(p) {
    const box = el('label', 'sp-field');
    let input;
    if (p.type === 'bool') {
      input = el('input');
      input.type = 'checkbox';
      input.checked = valueOf(p);
      input.onchange = () => setValue(p.key, input.checked);
    } else if (p.type === 'choice') {
      input = el('select');
      input.append(...p.options.map(([, label], i) => new Option(label, i)));
      input.selectedIndex = p.options.findIndex(([v]) => v === valueOf(p));
      input.onchange = () => setValue(p.key, p.options[input.selectedIndex][0]);
    } else {
      input = el('input');
      input.type = 'color';
      input.value = toHex(valueOf(p));
      // The picker has no opacity, so the parameter keeps its own.
      input.oninput = () => setValue(p.key, [...fromHex(input.value), valueOf(p)[3]]);
    }
    input.id = 'scene-param-' + ++serial;
    const sync = () => box.classList.toggle('changed', has(p.key));
    input.addEventListener('change', sync);
    sync();
    box.append(el('span', null, p.label), input);
    return box;
  }
  function control(p) {
    const node = p.type === 'number' ? slider(p, -1, p.label, p.min, p.max, p.step) : p.type === 'xy' ? xyPad(p) : simple(p);
    if (p.keyframed || p.macro)
      node.title = (p.keyframed ? 'Has keyframes in the scene.' : 'Follows macro ' + p.macro + '.') + ' Moving it here takes over until you reset it.';
    return node;
  }
  function render() {
    const { groups, convertible } = describe();
    rows = [];
    serial = 0;
    reset.disabled = !Object.keys(values()).length;
    const nodes = groups.map((g) => {
      const box = el('details', 'sp-group');
      const id = (g.placement ? 'placement:' : 'own:') + g.title;
      box.open = open.get(id) ?? !g.placement;
      box.ontoggle = () => open.set(id, box.open);
      const grid = el('div', 'sp-grid');
      grid.append(...g.params.map(control));
      box.append(el('summary', null, g.title + (g.placement ? ' · placement' : '')), grid);
      return box;
    });
    if (!nodes.length) {
      nodes.push(el('p', 'notes-empty', 'This scene has no parameters of its own beyond the four scene controls.'));
      if (convertible) {
        const make = el('button', 'secondary', 'Make an adjustable copy');
        make.type = 'button';
        make.id = 'scene-params-copy';
        make.title = 'Adds a layered copy of this scene to the show and takes it live';
        make.onclick = async () => {
          make.disabled = true;
          try {
            await makeAdjustable();
          } finally {
            make.disabled = false;
          }
        };
        nodes.push(make);
      }
    }
    body.replaceChildren(...nodes);
    renderAnimations();
  }
  function renderAnimations() {
    const list = animations();
    anims.hidden = !list.length;
    anims.replaceChildren(
      el('h3', null, 'Animations'),
      ...list.map((a, i) => {
        const id = animId(a);
        const row = el('div', 'sp-anim');
        row.dataset.anim = id;
        const on = el('input');
        on.type = 'checkbox';
        on.checked = a.on;
        on.id = 'animation-' + (i + 1) + '-on';
        on.setAttribute('aria-label', a.label + ' animation on');
        on.onchange = () => updateAnimation(id, { on: on.checked });
        const where = a.scene ? (a.scene === sceneId() ? 'this scene' : sceneName(a.scene) || 'another scene') : 'studio';
        const button = (text, label, key, run) => {
          const b = el('button', 'text-button', text);
          b.type = 'button';
          b.id = 'animation-' + (i + 1) + '-' + key;
          b.title = b.ariaLabel = label + ' ' + a.label;
          b.onclick = () => run(b);
          return b;
        };
        const meter = el('meter');
        meter.setAttribute('aria-hidden', 'true');
        row.append(
          on,
          el('span', 'sp-anim-name', a.label + ' · ' + where),
          meter,
          button('Play', 'Start again:', 'play', () => playAnimation(id)),
          button('Edit', 'Edit the animation of', 'edit', (b) => editAnimation({ scene: a.scene, key: a.key, axis: a.axis, label: a.label, at: a.from, anchor: b })),
          button('Remove', 'Remove the animation of', 'remove', () => updateAnimation(id, null)),
        );
        return row;
      }),
    );
  }
  // Moving values, at most 15 times a second. running: createAnimationClock().tick().
  let last = 0;
  function paint(now, running) {
    if (now - last < 66 || panel.closest('.layout-collapsed, .layout-hidden')) return;
    last = now;
    const current = sceneId();
    for (const r of rows) {
      const hit = running.find((x) => x.anim.scene === current && x.anim.key === r.p.key && x.anim.axis === r.axis);
      if (r.mark.hidden !== !hit) {
        r.mark.hidden = !hit;
        if (!hit) r.show();
      }
      if (!hit) continue;
      r.mark.style.left = hit.value * 100 + '%';
      r.out.textContent = paramText(r.axis < 0 ? r.p : r, r.min + (r.max - r.min) * hit.value);
    }
    for (const row of anims.querySelectorAll('.sp-anim')) {
      const hit = running.find((x) => animId(x.anim) === row.dataset.anim);
      row.classList.toggle('running', !!hit?.running);
      row.querySelector('meter').value = hit?.value ?? 0;
    }
  }
  render();
  return { render, renderAnimations, paint };
}
