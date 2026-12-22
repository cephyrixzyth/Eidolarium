// Draws one page of a control surface and turns touches into studio commands.
// Used by the studio panel and by the phone remote. Every widget takes its own
// pointer, so several fingers can move several faders at once.
import { commandFor, hexToHsv, holdsValue, hsvToHex, labelText, valueFor } from './control-surface.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const el = (tag, cls) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
};

/**
 * send(command) takes a bridge command. wait is the least time in ms between
 * two values of one address, for slow links; the last value always arrives.
 */
export function createSurfaceView({ host, send, wait = 0 }) {
  const grid = el('div', 'cs-grid');
  host.append(grid);
  let widgets = [], // { w, node, paint(state) }
    state = {},
    editing = false;
  const held = new Map(); // address → time it may follow the studio again
  const queue = new Map(); // address → { at, timer, value }

  function put(address, value) {
    if (!address) return;
    held.set(address, performance.now() + 500);
    const q = queue.get(address) || { at: -Infinity, timer: 0, value };
    q.value = value;
    queue.set(address, q);
    if (q.timer) return;
    const fire = () => {
      q.timer = 0;
      q.at = performance.now();
      const cmd = commandFor(address, q.value);
      if (cmd) send(cmd);
    };
    const left = wait - (performance.now() - q.at);
    if (left > 0) q.timer = setTimeout(fire, left);
    else fire();
  }
  // The studio's value, unless this widget was moved a moment ago.
  const read = (address) => (performance.now() < (held.get(address) || 0) ? undefined : valueFor(address, state));

  // Follows a pointer over `area`: move(x, y) in 0..1 from the bottom left.
  function drag(area, move) {
    const at = (e) => {
      const r = area.getBoundingClientRect();
      move(clamp01((e.clientX - r.left) / r.width), clamp01(1 - (e.clientY - r.top) / r.height), r);
    };
    area.addEventListener('pointerdown', (e) => {
      if (editing || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      area.focus?.({ preventScroll: true });
      area.setPointerCapture(e.pointerId);
      at(e);
    });
    area.addEventListener('pointermove', (e) => area.hasPointerCapture(e.pointerId) && at(e));
  }
  function slider(cls, name, vertical) {
    const s = el('div', 'cs-slider ' + cls);
    s.tabIndex = 0;
    s.setAttribute('role', 'slider');
    s.setAttribute('aria-label', name);
    s.setAttribute('aria-valuemin', 0);
    s.setAttribute('aria-valuemax', 100);
    s.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal');
    s.append(el('span', 'cs-fill'));
    return s;
  }
  // A bar that holds one value. Returns paint().
  function bar(node, address, vertical) {
    let value = 0;
    const show = (v) => {
      value = v;
      node.style.setProperty('--v', v);
      node.setAttribute('aria-valuenow', Math.round(v * 100));
    };
    const set = (v) => {
      show(clamp01(v));
      put(address, value);
    };
    drag(node, (x, y) => set(vertical ? y : x));
    node.addEventListener('keydown', (e) => {
      if (editing) return;
      const step = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02, PageUp: 0.1, PageDown: -0.1 }[e.key];
      if (step) set(value + step);
      else if (e.key === 'Home') set(0);
      else if (e.key === 'End') set(1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    show(0);
    return () => {
      const v = read(address);
      node.classList.toggle('cs-idle', !address || v === null);
      if (typeof v === 'number') show(v);
    };
  }

  const make = {
    fader(w, node) {
      const s = slider(w.across ? 'cs-across' : 'cs-up', w.label || 'Fader', !w.across);
      node.append(s, caption(w));
      return bar(s, w.to[0], !w.across);
    },
    multi(w, node) {
      const row = el('div', 'cs-bars');
      const paints = w.to.map((address, i) => {
        const s = slider('cs-up', (w.label || 'Slider') + ' ' + (i + 1), true);
        row.append(s);
        return bar(s, address, true);
      });
      // One finger drawn across the bars sets each one it passes.
      row.addEventListener('pointermove', (e) => {
        const from = e.target.closest?.('.cs-slider');
        if (editing || !from?.hasPointerCapture(e.pointerId)) return;
        const r = row.getBoundingClientRect();
        const under = row.children[Math.floor(clamp01((e.clientX - r.left) / r.width) * row.children.length)];
        if (under && under !== from) under.setPointerCapture(e.pointerId);
      });
      node.append(row, caption(w));
      return () => paints.forEach((p) => p());
    },
    button(w, node) {
      const b = el('button', 'cs-button');
      b.type = 'button';
      const address = w.to[0];
      const value = holdsValue(address);
      let on = false;
      const light = (v) => {
        on = v;
        b.classList.toggle('on', v);
        if (value || typeof valueFor(address, state) === 'boolean') b.setAttribute('aria-pressed', String(v));
      };
      const down = () => {
        if (!value) return put(address, 1);
        const next = w.mode === 'toggle' ? !on : true;
        light(next);
        put(address, next ? 1 : 0);
      };
      const up = () => {
        if (value && w.mode !== 'toggle' && on) {
          light(false);
          put(address, 0);
        }
      };
      let touched = 0;
      b.addEventListener('pointerdown', (e) => {
        if (editing || (e.pointerType === 'mouse' && e.button !== 0)) return;
        touched = performance.now();
        b.setPointerCapture(e.pointerId);
        b.classList.add('down');
        down();
      });
      for (const type of ['pointerup', 'pointercancel'])
        b.addEventListener(type, () => {
          if (!b.classList.contains('down')) return;
          b.classList.remove('down');
          touched = performance.now();
          up();
        });
      // Enter, Space and screen readers click without a pointer.
      b.addEventListener('click', (e) => {
        if (editing || performance.now() - touched < 500 || e.detail > 1) return;
        down();
        setTimeout(up, 80);
      });
      b.append(caption(w));
      node.append(b);
      return () => {
        const v = read(address);
        if (value ? typeof v === 'number' && !b.classList.contains('down') : typeof v === 'boolean') light(value ? v >= 0.5 : v);
        b.classList.toggle('cs-idle', !address);
      };
    },
    xy(w, node) {
      const pad = el('div', 'cs-pad');
      pad.tabIndex = 0;
      pad.setAttribute('role', 'slider');
      pad.setAttribute('aria-roledescription', 'XY pad');
      pad.setAttribute('aria-label', w.label || 'XY pad');
      pad.append(el('span', 'cs-dot'));
      const at = [0.5, 0.5];
      const show = () => {
        pad.style.setProperty('--x', at[0]);
        pad.style.setProperty('--y', at[1]);
        pad.setAttribute('aria-valuenow', Math.round(at[0] * 100));
        pad.setAttribute('aria-valuetext', Math.round(at[0] * 100) + '% across, ' + Math.round(at[1] * 100) + '% up');
      };
      const set = (x, y) => {
        [x, y].forEach((v, i) => {
          v = clamp01(v);
          if (v === at[i]) return;
          at[i] = v;
          put(w.to[i], v);
        });
        show();
      };
      drag(pad, set);
      pad.addEventListener('keydown', (e) => {
        const d = { ArrowUp: [0, 0.02], ArrowDown: [0, -0.02], ArrowRight: [0.02, 0], ArrowLeft: [-0.02, 0] }[e.key];
        if (editing || !d) return;
        set(at[0] + d[0], at[1] + d[1]);
        e.preventDefault();
        e.stopPropagation();
      });
      node.append(pad, caption(w));
      show();
      return () => {
        w.to.forEach((address, i) => {
          const v = read(address);
          if (typeof v === 'number') at[i] = v;
        });
        show();
      };
    },
    wheel(w, node) {
      const disc = el('div', 'cs-wheel');
      disc.append(el('span', 'cs-dot'));
      const box = el('div', 'cs-wheel-box');
      box.append(disc);
      const light = slider('cs-across cs-light', (w.label || 'Colour') + ' brightness', false);
      const field = el('input', 'cs-hex');
      field.type = 'color';
      field.setAttribute('aria-label', w.label || 'Colour');
      const hsv = { h: 0, s: 0, v: 1 };
      const show = () => {
        const angle = hsv.h * 2 * Math.PI;
        disc.style.setProperty('--x', 0.5 + (Math.sin(angle) * hsv.s) / 2);
        disc.style.setProperty('--y', 0.5 + (Math.cos(angle) * hsv.s) / 2);
        light.style.setProperty('--v', hsv.v);
        light.setAttribute('aria-valuenow', Math.round(hsv.v * 100));
        field.value = hsvToHex(hsv.h, hsv.s, hsv.v);
      };
      const set = (next) => {
        Object.assign(hsv, next);
        show();
        put(w.to[0], field.value);
      };
      drag(disc, (x, y) => {
        const dx = x - 0.5,
          dy = y - 0.5;
        // From black, touching the wheel should show the colour.
        set({ h: (Math.atan2(dx, dy) / (2 * Math.PI) + 1) % 1, s: Math.min(1, 2 * Math.hypot(dx, dy)), v: hsv.v || 1 });
      });
      drag(light, (x) => set({ v: x }));
      light.addEventListener('keydown', (e) => {
        const step = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02 }[e.key];
        if (editing || !step) return;
        set({ v: clamp01(hsv.v + step) });
        e.preventDefault();
        e.stopPropagation();
      });
      field.addEventListener('input', () => set(hexToHsv(field.value)));
      const foot = el('div', 'cs-wheel-foot');
      foot.append(light, field);
      node.append(box, foot, caption(w));
      show();
      return () => {
        const v = read(w.to[0]);
        if (typeof v !== 'string' || v === field.value) return;
        const next = hexToHsv(v);
        // Black and greys have no hue; keep the one the wheel stood at.
        Object.assign(hsv, next.v ? { s: next.s, v: next.v, ...(next.s ? { h: next.h } : {}) } : { v: 0 });
        show();
      };
    },
    label(w, node) {
      const t = el('p', 'cs-text');
      node.append(t);
      return () => {
        const next = labelText(w.label, state);
        if (t.textContent !== next) t.textContent = next;
      };
    },
    input(w, node) {
      const form = el('form', 'cs-form');
      const field = el('input');
      Object.assign(field, { type: 'text', maxLength: 400, placeholder: w.label || 'Text on screen' });
      field.setAttribute('aria-label', w.label || 'Text on screen');
      const go = el('button', 'secondary');
      go.textContent = 'Show';
      form.append(field, go);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!editing) send({ type: 'text', text: field.value });
      });
      node.append(form);
      return () => {};
    },
  };
  function caption(w) {
    const c = el('span', 'cs-caption');
    c.textContent = w.label;
    c.hidden = !w.label;
    return c;
  }

  function render(page) {
    grid.style.setProperty('--cs-columns', page?.columns || 1);
    grid.style.setProperty('--cs-rows', page?.rows || 1);
    widgets = (page?.widgets || []).map((w, i) => {
      const node = el('div', 'cs-widget cs-w-' + w.type);
      node.dataset.index = i;
      node.style.gridArea = `${w.y + 1} / ${w.x + 1} / span ${w.h} / span ${w.w}`;
      if (w.color) node.style.setProperty('--cs-color', w.color);
      return { w, node, paint: make[w.type](w, node) };
    });
    grid.replaceChildren(...widgets.map((x) => x.node));
    for (const x of widgets) x.paint();
  }
  return {
    grid,
    render,
    // New values from the studio.
    update(next) {
      state = next || {};
      for (const x of widgets) x.paint();
    },
    // While editing, widgets keep still and pass every touch to the editor.
    set editing(v) {
      editing = v;
      grid.classList.toggle('editing', v);
      for (const n of grid.querySelectorAll('.cs-slider, .cs-pad, .cs-button, input, .cs-form button')) n.inert = v;
    },
    get editing() {
      return editing;
    },
  };
}
