// Panels beside the light fixtures: patterns, the USB output, and a view of the
// channels that are sent.
import { uiLocale } from './languages.js';
import { BLENDS, EFFECTS_KEY, MAX_LAYERS, PATTERNS, SPREADS, defaultLayer, sanitizeLayers } from './led-patterns.js';
import { SERIAL_KINDS, createSerialLights, frameMs, isPixelKind, pixelRun } from './serial-lights.js';

const USB_KEY = 'eidolarium.usb-lights.v1';
const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* A full store keeps the change until the page closes. */
  }
};
const make = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => make('label', { className: 'cx-field' }, make('span', { textContent: label }), input);
function pick(options, value, onChange) {
  const s = make('select');
  for (const [v, l] of options) s.append(new Option(l, v));
  s.value = value;
  s.onchange = () => onChange(s.value);
  return s;
}
function number(value, min, max, step, onChange) {
  const i = make('input', { type: 'number', min, max, step, value });
  i.onchange = () => {
    if (!i.checkValidity() || i.value === '') return (i.value = value);
    onChange((value = i.valueAsNumber));
  };
  return i;
}

export function mountPatterns(host, { groups }) {
  let layers = sanitizeLayers(read(EFFECTS_KEY));
  const box = make('details', { id: 'light-patterns', className: 'cx-extra' });
  const count = make('span', { className: 'cx-note' });
  const add = make('button', { type: 'button', className: 'secondary', textContent: 'Add a pattern', id: 'pattern-add' });
  const list = make('div', { className: 'cx-fixtures' });
  box.append(make('summary', {}, 'Patterns ', count), make('p', { className: 'cx-note', textContent: 'Light patterns in time with the tempo, over the colors from the picture. Later patterns lie on top.' }), list, add);
  host.append(box);
  const save = () => write(EFFECTS_KEY, layers);
  const change = (i, patch) => {
    layers[i] = { ...layers[i], ...patch };
    layers = sanitizeLayers(layers);
    save();
    tally();
  };
  const tally = () => {
    const on = layers.filter((l) => l.on).length;
    count.textContent = on ? '(' + on + ' running)' : '';
  };
  add.onclick = () => {
    if (layers.length >= MAX_LAYERS) return;
    layers.push({ ...defaultLayer(), on: true });
    save();
    render();
  };
  let shownGroups = '';
  function render() {
    shownGroups = groups().join('|');
    const targets = [['', 'All lights'], ['strips', 'All LED strips'], ['lights', 'All single lights'], ...groups().map((g) => [g, 'Group: ' + g])];
    list.replaceChildren(
      ...layers.map((l, i) => {
        const where = 'Pattern ' + (i + 1);
        const on = make('button', { type: 'button', className: 'secondary', textContent: 'On' });
        on.setAttribute('aria-pressed', String(l.on));
        on.setAttribute('aria-label', where + ' on');
        on.onclick = () => {
          change(i, { on: !layers[i].on });
          on.setAttribute('aria-pressed', String(layers[i].on));
        };
        // Held down, a pattern runs only as long as the button is pressed.
        const hold = make('button', { type: 'button', className: 'secondary', textContent: 'Hold' });
        hold.title = 'Runs while you press it';
        let held = false;
        const set = (v) => {
          held = v;
          change(i, { on: v });
          on.setAttribute('aria-pressed', String(v));
        };
        hold.onpointerdown = (e) => {
          hold.setPointerCapture(e.pointerId);
          set(true);
        };
        hold.onpointerup = hold.onpointercancel = () => set(false);
        hold.onkeydown = (e) => {
          if ([' ', 'Enter'].includes(e.key) && !e.repeat) {
            e.preventDefault();
            set(true);
          }
        };
        hold.onkeyup = (e) => [' ', 'Enter'].includes(e.key) && set(false);
        hold.onblur = () => held && set(false);
        const remove = make('button', { type: 'button', className: 'text-button', textContent: 'Remove' });
        remove.onclick = () => {
          layers.splice(i, 1);
          save();
          render();
        };
        const colour = (key) => {
          const c = make('input', { type: 'color', value: l[key] });
          c.oninput = () => change(i, { [key]: c.value });
          return c;
        };
        const reverse = make('input', { type: 'checkbox', checked: l.reverse });
        reverse.onchange = () => change(i, { reverse: reverse.checked });
        const known = targets.some(([v]) => v === l.target) ? targets : [...targets, [l.target, 'Group: ' + l.target + ' (no lights)']];
        return make(
          'div',
          { className: 'cx-fixture' },
          make('div', { className: 'cx-fixture-head' }, on, hold, field('', pick(PATTERNS, l.pattern, (pattern) => change(i, { pattern }))), remove),
          make(
            'div',
            { className: 'cx-fixture-grid' },
            field('On', pick(known, l.target, (target) => change(i, { target }))),
            field('Runs', pick(SPREADS, l.spread, (spread) => change(i, { spread }))),
            field('Mixes', pick(BLENDS, l.blend, (blend) => change(i, { blend }))),
            field('Color', colour('color')),
            field('Second color', colour('color2')),
            field('Beats per turn', number(l.beats, 0.25, 64, 0.25, (beats) => change(i, { beats }))),
            field('Width %', number(Math.round(l.width * 100), 1, 100, 1, (v) => change(i, { width: v / 100 }))),
            field('Level %', number(Math.round(l.level * 100), 0, 100, 1, (v) => change(i, { level: v / 100 }))),
            field('Backwards', reverse),
          ),
        );
      }),
    );
    add.disabled = layers.length >= MAX_LAYERS;
    tally();
  }
  render();
  return {
    get layers() {
      return layers;
    },
    /** Group names may have changed. */
    refresh: () => groups().join('|') !== shownGroups && render(),
    reload() {
      layers = sanitizeLayers(read(EFFECTS_KEY));
      render();
    },
  };
}

export function mountSerial(host, { notify, serial }) {
  const saved = read(USB_KEY) || {};
  const options = {
    kind: SERIAL_KINDS.some(([k]) => k === saved.kind) ? saved.kind : 'pro',
    baud: Number.isInteger(saved.baud) && saved.baud >= 9600 && saved.baud <= 4000000 ? saved.baud : 115200,
    universe: Number.isInteger(saved.universe) && saved.universe >= 0 ? saved.universe : 0,
    auto: saved.auto === true,
  };
  const status = make('span', { className: 'cx-note', id: 'usb-lights-state' });
  status.setAttribute('role', 'status');
  const port = createSerialLights({ serial, onState: (text) => ((status.textContent = text), sync()) });
  const connect = make('button', { type: 'button', className: 'secondary', id: 'usb-lights-connect' });
  const baud = pick([9600, 57600, 115200, 230400, 460800, 500000, 921600, 1000000, 1500000, 2000000].map((b) => [String(b), b.toLocaleString(uiLocale())]), String(options.baud), (v) => save({ baud: Number(v) }));
  const baudField = field('Speed', baud);
  const box = make('details', { id: 'usb-lights', className: 'cx-extra' });
  const save = (patch) => {
    Object.assign(options, patch);
    write(USB_KEY, options);
    port.configure({ kind: options.kind, baud: options.baud });
    if (port.connected && ('kind' in patch || 'baud' in patch)) port.close('Connect again to use the new settings.');
    sync();
  };
  function sync() {
    connect.textContent = port.connected ? 'Disconnect' : 'Connect';
    baudField.hidden = !isPixelKind(options.kind);
  }
  connect.onclick = async () => {
    if (port.connected) {
      save({ auto: false });
      return port.close('Disconnected.');
    }
    try {
      await port.choose();
      save({ auto: true });
    } catch (e) {
      if (e.name !== 'NotFoundError') notify('USB lights: ' + e.message);
    }
  };
  box.append(make('summary', { textContent: 'USB output' }));
  if (!port.supported) box.append(make('p', { className: 'cx-note', textContent: 'This browser cannot use USB serial ports. Open the studio in Chrome or Edge on a computer.' }));
  else
    box.append(
      make('p', { className: 'cx-note', textContent: 'For a USB DMX interface or an LED controller on a cable. It works beside the network output and does not need the launcher.' }),
      make(
        'div',
        { className: 'cx-fixture-grid' },
        field('Device', pick(SERIAL_KINDS.map(([k, l]) => [k, l]), options.kind, (kind) => save({ kind }))),
        field('First universe', number(options.universe, 0, 32767, 1, (universe) => save({ universe }))),
        baudField,
      ),
      make('div', { className: 'cx-toolbar' }, connect, status),
    );
  host.append(box);
  port.configure({ kind: options.kind, baud: options.baud });
  sync();
  if (options.auto) port.resume().catch(() => {});
  let slow = false;
  return {
    get connected() {
      return port.connected;
    },
    send(universes, fixtures, fps) {
      if (isPixelKind(options.kind)) {
        const ms = frameMs(pixelRun(universes, fixtures, options.universe).length + 6, options.baud);
        const now = ms > 1000 / fps;
        if (now !== slow) {
          slow = now;
          status.textContent = slow ? 'Connected. The cable carries about ' + Math.max(1, Math.floor(1000 / ms)) + ' frames a second at this speed; choose a higher one if the controller allows it.' : 'Connected.';
        }
      }
      return port.send(universes, fixtures, options.universe);
    },
    async dark(fixtures) {
      if (port.connected) await port.send(new Map(), fixtures, options.universe);
    },
    close: () => port.close(),
  };
}

export function mountMonitor(host, { id = 'dmx-monitor', title = 'Channel monitor', onOpen = () => {} } = {}) {
  const box = make('details', { id, className: 'cx-extra' });
  const pickUniverse = make('select');
  pickUniverse.setAttribute('aria-label', 'Universe');
  const canvas = make('canvas', { width: 640, height: 320, className: 'cx-monitor' });
  const read = make('span', { className: 'cx-note', textContent: 'Point at a channel to read it.' });
  box.append(make('summary', { textContent: title }), make('div', { className: 'cx-toolbar' }, field('Universe', pickUniverse), read), canvas);
  box.addEventListener('toggle', () => box.open && onOpen());
  host.append(box);
  let last = new Map(),
    over = -1;
  canvas.onpointermove = (e) => {
    const r = canvas.getBoundingClientRect();
    over = Math.floor(((e.clientY - r.top) / r.height) * 16) * 32 + Math.floor(((e.clientX - r.left) / r.width) * 32);
    show();
  };
  canvas.onpointerleave = () => {
    over = -1;
  };
  function show() {
    const data = last.get(Number(pickUniverse.value));
    if (data && over >= 0 && over < 512) read.textContent = 'Channel ' + (over + 1) + ': ' + data[over] + ' (' + Math.round(data[over] / 2.55) + '%)';
  }
  return {
    get open() {
      return box.open;
    },
    draw(universes) {
      last = universes;
      const keys = [...universes.keys()].sort((a, b) => a - b).map(String);
      if (keys.join() !== [...pickUniverse.options].map((o) => o.value).join()) {
        const was = pickUniverse.value;
        pickUniverse.replaceChildren(...keys.map((k) => new Option(k, k)));
        if (keys.includes(was)) pickUniverse.value = was;
      }
      const g = canvas.getContext('2d');
      const data = universes.get(Number(pickUniverse.value));
      g.fillStyle = '#161a16';
      g.fillRect(0, 0, 640, 320);
      if (!data) return;
      g.font = '9px system-ui, sans-serif';
      for (let i = 0; i < 512; i++) {
        const x = (i % 32) * 20,
          y = Math.floor(i / 32) * 20;
        if (data[i]) {
          g.fillStyle = 'rgba(232, 186, 124, ' + (0.15 + (0.85 * data[i]) / 255) + ')';
          g.fillRect(x + 1, y + 1, 18, 18);
        }
        g.fillStyle = data[i] > 120 ? '#1b1a16' : '#a5ada1';
        g.fillText(data[i] || '·', x + 3, y + 13);
      }
      show();
    },
  };
}
