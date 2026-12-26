// The Touch painting card on the Live stage: the settings, and a pad that
// shows the program and takes strokes from a mouse, pen or touch screen.
import { COLOURS, LOOKS, PAINT_BLENDS } from './live-paint.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
/** Sends touches on an element to send([[pointer, x, y, pressure, colour, down]]). */
export function watchTouches(pad, send, colour) {
  const down = new Set();
  const at = (e, first) => {
    const r = pad.getBoundingClientRect(),
      // A mouse and most fingers have no real pressure.
      force = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return [e.pointerId, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, force, colour(), first ? 1 : 0];
  };
  pad.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    down.add(e.pointerId);
    send([at(e, true)]);
  });
  pad.addEventListener('pointermove', (e) => {
    if (!down.has(e.pointerId)) return;
    const steps = e.getCoalescedEvents?.() || [];
    send((steps.length ? steps.slice(-16) : [e]).map((s) => at(s, false)));
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(type, (e) => down.delete(e.pointerId));
}

export function mountLivePaint({ host, get, change, points, clear, getFrame }) {
  let colour = 0;
  const on = el('input', { type: 'checkbox', id: 'paint-on' }),
    wipe = el('button', { type: 'button', className: 'secondary', id: 'paint-clear', textContent: 'Clear' }),
    pad = el('canvas', { className: 'paint-pad', id: 'paint-pad', width: 480, height: 270 }),
    colours = el('div', { className: 'paint-colours' });
  pad.setAttribute('role', 'img');
  pad.setAttribute('aria-label', 'Paint here with a mouse, pen or finger');
  colours.setAttribute('role', 'group');
  colours.setAttribute('aria-label', 'Colours');
  const picks = [],
    swatches = [];
  for (let i = 0; i < COLOURS; i++) {
    const pick = el('button', { type: 'button', className: 'paint-colour', id: 'paint-colour-' + (i + 1), title: 'Paint with colour ' + (i + 1) });
    pick.setAttribute('aria-label', 'Paint with colour ' + (i + 1));
    pick.onclick = () => {
      colour = i;
      sync();
    };
    const swatch = el('input', { type: 'color', ariaLabel: 'Change colour ' + (i + 1) });
    swatch.onchange = () => change({ colours: get().colours.map((c, k) => (k === i ? swatch.value : c)) });
    picks.push(pick);
    swatches.push(swatch);
    colours.append(el('span', { className: 'paint-swatch' }, pick, swatch));
  }
  const inputs = {};
  const select = (key, options, label) => {
    inputs[key] = el('select', { id: 'paint-' + key });
    inputs[key].append(...options.map(([v, l]) => new Option(l, v)));
    inputs[key].onchange = () => change({ [key]: inputs[key].value });
    return el('label', { className: 'cx-field' }, el('span', { textContent: label }), inputs[key]);
  };
  const slider = (key, label, min, max, step) => {
    inputs[key] = el('input', { type: 'range', id: 'paint-' + key, min, max, step });
    inputs[key].oninput = () => change({ [key]: Number(inputs[key].value) });
    return el('label', { className: 'cx-field' }, el('span', { textContent: label }), inputs[key]);
  };
  inputs.dry = el('input', { type: 'number', id: 'paint-dry', min: 0, max: 600, step: 1 });
  inputs.dry.onchange = () => change({ dry: Number(inputs.dry.value) || 0 });
  const body = el(
    'div',
    { className: 'paint-body' },
    el('div', { className: 'paint-canvas' }, pad, colours),
    el(
      'div',
      { className: 'paint-fields' },
      select('look', LOOKS, 'Paint'),
      select('blend', PAINT_BLENDS, 'Lies on the picture'),
      slider('size', 'Brush size', 0.005, 0.2, 0.005),
      slider('flow', 'Flow', 0, 1, 0.01),
      slider('music', 'Moved by the music', 0, 1, 0.01),
      slider('opacity', 'Opacity', 0, 1, 0.01),
      el('label', { className: 'cx-field' }, el('span', { textContent: 'Gone after (seconds, 0 stays)' }), inputs.dry),
    ),
  );
  host.append(
    el(
      'section',
      { className: 'panel seq-panel paint-panel', id: 'paint-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Touch painting' }), el('div', { className: 'seq-tools' }, el('label', { className: 'st-check' }, on, ' Paint over the program'), wipe)),
      el('p', { className: 'hint', textContent: 'Paint here, or on a phone or tablet with the remote’s Paint pad. The paint goes out with the program.' }),
      body,
    ),
  );
  on.onchange = () => change({ armed: on.checked });
  wipe.onclick = clear;
  watchTouches(
    pad,
    points,
    () => colour,
  );
  function sync() {
    const s = get();
    on.checked = s.armed;
    body.hidden = !s.armed;
    for (const [key, input] of Object.entries(inputs)) if (document.activeElement !== input || input.type !== 'number') input.value = s[key];
    picks.forEach((p, i) => {
      p.style.background = s.colours[i];
      p.setAttribute('aria-pressed', String(i === colour));
      swatches[i].value = s.colours[i];
    });
  }
  sync();
  const ctx = pad.getContext('2d', { alpha: false });
  return {
    sync,
    /** The program under your hand, while the pad is in view. */
    frame() {
      if (body.hidden || !pad.offsetParent) return;
      const f = getFrame(),
        high = Math.round((pad.width * f.height) / f.width);
      if (pad.height !== high) pad.height = high;
      ctx.drawImage(f, 0, 0, pad.width, pad.height);
    },
  };
}
