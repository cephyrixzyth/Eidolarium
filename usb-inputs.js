// Knobs, buttons and sensors on a USB port, straight from the browser: Arduino
// boards (Web Serial) and controllers that are no keyboard, mouse or standard
// gamepad (WebHID). Every one of them becomes a named value from 0 to 1.

import { knownDevice } from './hid-devices.js';

export const USB_KEY = 'eidolarium.usb-inputs.v1';
export const BOARD_KINDS = [
  ['firmata', 'Arduino with StandardFirmata', 57600],
  ['lines', 'Own sketch that prints lines such as knob 0.5', 115200],
];
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Firmata, as StandardFirmata speaks it: analog pins A0 to A5, buttons on D2 to D13. */
export function createFirmata(onValue) {
  let buf = [],
    analog = {},
    digital = {};
  return {
    /** Asks for the analog pins and for the digital pins with their pull-ups on. */
    hello() {
      const out = [];
      for (let pin = 2; pin <= 13; pin++) out.push(0xf4, pin, 0x0b);
      for (let pin = 0; pin < 6; pin++) out.push(0xc0 | pin, 1);
      return Uint8Array.from([...out, 0xd0, 1, 0xd1, 1]);
    },
    /** Returns true when the board said its version, so it is ready for hello(). */
    feed(bytes) {
      let ready = false;
      for (const b of bytes) {
        if (b >= 0x80 && b !== 0xf7) buf = [b];
        else if (buf.length && buf.length < 4096) buf.push(b);
        const op = buf[0];
        if (op === 0xf0 || op === undefined) {
          if (b === 0xf7) buf = [];
          continue;
        }
        if (buf.length < 3) continue;
        const value = buf[1] | (buf[2] << 7),
          n = op & 15;
        if (op === 0xf9) ready = true;
        else if (op >> 4 === 0xe) {
          // The last bits of an analog pin never rest.
          if (analog[n] === undefined || Math.abs(analog[n] - value) > 2 || ((value === 0 || value === 1023) && analog[n] !== value)) {
            analog[n] = value;
            onValue('A' + n, clamp(value / 1023));
          }
        } else if (op >> 4 === 9)
          for (let i = 0; i < 8; i++) {
            const pin = n * 8 + i,
              // A button connects its pin to ground.
              pressed = value & (1 << i) ? 0 : 1;
            if (pin < 2 || pin > 13 || digital[pin] === pressed) continue;
            digital[pin] = pressed;
            onValue('D' + pin, pressed);
          }
        buf = [];
      }
      return ready;
    },
  };
}

/** Lines of text: a name and a value from 0 to 1, with a space, a colon, a comma or = between them. */
export function createLineReader(onValue) {
  let text = '';
  const decoder = new TextDecoder();
  return {
    feed(bytes) {
      const lines = (text + decoder.decode(bytes, { stream: true })).split(/[\r\n]+/);
      text = lines.pop().slice(-200);
      for (const line of lines) {
        const m = /^\s*([^\s:=,][^:=,]{0,30}?)\s*[\s:=,]\s*(-?\d*\.?\d+)\s*$/.exec(line);
        if (m) onValue(m[1], clamp(Number(m[2])));
      }
      return false;
    },
  };
}

const AXIS_NAMES = { 0x30: 'X', 0x31: 'Y', 0x32: 'Z', 0x33: 'Rx', 0x34: 'Ry', 0x35: 'Rz', 0x36: 'Slider', 0x37: 'Dial', 0x38: 'Wheel', 0x39: 'Hat' };
const usageName = (usage) => {
  const page = usage >>> 16,
    id = usage & 0xffff;
  if (page === 1) return AXIS_NAMES[id] || 'Control ' + id;
  if (page === 9) return 'Button ' + id;
  return '';
};

/** What the bits of each report mean: Map of report id to fields. */
export function hidFields(collections) {
  const reports = new Map(),
    names = new Map();
  const unique = (name) => {
    const n = (names.get(name) || 0) + 1;
    names.set(name, n);
    return n > 1 ? name + ' (' + n + ')' : name;
  };
  const walk = (list) => {
    for (const c of list || []) {
      for (const r of c.inputReports || []) {
        if (reports.has(r.reportId)) continue;
        const fields = [];
        let bit = 0;
        for (const item of r.items || []) {
          const size = item.reportSize || 0,
            usages = item.usages || [];
          for (let i = 0; i < (item.reportCount || 0) && fields.length < 256; i++, bit += size) {
            if (item.isConstant || size < 1 || size > 32) continue;
            const usage = item.isRange ? item.usageMinimum + i : (usages[i] ?? usages.at(-1) ?? 0);
            const field = { bit, size, min: item.logicalMinimum ?? 0, max: item.logicalMaximum ?? 0 };
            if (item.isArray) fields.push({ ...field, keys: item.isRange ? item.usageMinimum & 0xffff : 0 });
            else fields.push({ ...field, name: unique(usageName(usage) || 'Value ' + (r.reportId ? r.reportId + '.' : '') + (bit / 8 + 1)) });
          }
          // Past the limit the rest of the report still has its place.
        }
        reports.set(r.reportId, fields);
      }
      walk(c.children);
    }
  };
  walk(collections);
  return reports;
}

/** The values in one report: [[name, 0..1]]. */
export function readHid(fields, data) {
  const out = [],
    held = new Set();
  for (const f of fields || []) {
    if (f.bit + f.size > data.byteLength * 8) continue;
    let raw = 0;
    for (let i = 0; i < f.size; i++) if (data.getUint8((f.bit + i) >> 3) & (1 << ((f.bit + i) & 7))) raw += 2 ** i;
    if (f.min < 0 && raw >= 2 ** (f.size - 1)) raw -= 2 ** f.size;
    if (f.keys !== undefined) {
      if (raw >= f.min && raw <= f.max && raw) held.add('Key ' + (f.keys + raw - f.min));
      continue;
    }
    // Some devices say 0 to -1 for the full range.
    const max = f.max > f.min ? f.max : f.min + 2 ** f.size - 1;
    // A hat at rest is outside its range.
    out.push([f.name, raw < f.min || raw > max ? 0 : (raw - f.min) / (max - f.min)]);
  }
  return { values: out, held };
}

export function createUsbInputs({ serial = globalThis.navigator?.serial, hid = globalThis.navigator?.hid, storage = globalThis.localStorage, onChange = () => {}, onState = () => {} } = {}) {
  const values = new Map(),
    devices = new Map();
  let board = null,
    boardState = '';
  const say = (text) => {
    boardState = text;
    onState();
  };
  const put = (name, value) => {
    if (values.get(name) === value) return;
    values.set(name, value);
    onChange(name);
  };
  const forget = (names) => {
    for (const n of names) values.delete(n);
    onChange('');
  };
  const remember = (saved) => {
    try {
      if (saved) storage.setItem(USB_KEY, JSON.stringify(saved));
      else storage.removeItem(USB_KEY);
    } catch {}
  };

  async function openBoard(port, kind) {
    await closeBoard();
    const baudRate = BOARD_KINDS.find(([k]) => k === kind)?.[2] || 57600;
    await port.open({ baudRate });
    const names = new Set();
    const got = (name, value) => {
      if (names.size >= 64 && !names.has(name)) return;
      names.add(name);
      put(name, value);
    };
    const parser = kind === 'lines' ? createLineReader(got) : createFirmata(got);
    const me = { port, names, reader: port.readable.getReader(), open: true };
    board = me;
    const write = async (bytes) => {
      const w = port.writable.getWriter();
      try {
        await w.write(bytes);
      } finally {
        w.releaseLock();
      }
    };
    say(kind === 'lines' ? 'The board is connected. Waiting for its first line…' : 'The board is connected. Waiting for Firmata to start…');
    me.done = (async () => {
      let greeted = kind === 'lines',
        text = 'The board was unplugged.';
      try {
        // Boards that do not restart when the port opens are asked for their version.
        if (!greeted) await write(Uint8Array.of(0xf9));
        for (;;) {
          const { value, done } = await me.reader.read();
          if (done) break;
          if (parser.feed(value) && !greeted) {
            greeted = true;
            await write(parser.hello());
          }
          if (names.size && boardState.includes('Waiting')) say('The board is connected.');
        }
      } catch (e) {
        text = 'The board stopped answering: ' + e.message;
      }
      try {
        me.reader.releaseLock();
      } catch {}
      try {
        await port.close();
      } catch {}
      if (board === me) board = null;
      forget(names);
      say(me.open ? text : '');
    })();
  }
  async function closeBoard() {
    const me = board;
    if (!me) return;
    me.open = false;
    try {
      await me.reader.cancel();
    } catch {}
    await me.done;
  }

  async function openHid(device) {
    if (devices.has(device)) return;
    if (!device.opened) await device.open();
    const reports = hidFields(device.collections),
      known = knownDevice(device);
    let label = known?.label || (device.productName || 'Controller').trim().slice(0, 24);
    if ([...devices.values()].some((d) => d.label === label)) label += ' ' + (devices.size + 1);
    const entry = { label, names: new Set(), held: new Map() };
    const got = (name, value) => {
      const full = label + ': ' + name;
      entry.names.add(full);
      put(full, value);
    };
    entry.listen = (e) => {
      const own = known?.read?.(e.reportId, e.data);
      if (own) {
        for (const [name, value] of own) got(name, value);
        return;
      }
      const { values: list, held } = readHid(reports.get(e.reportId), e.data);
      for (const [name, value] of list) got(known?.rename?.(name) || name, value);
      const before = entry.held.get(e.reportId) || new Set();
      for (const k of before) if (!held.has(k)) got(k, 0);
      for (const k of held) got(k, 1);
      entry.held.set(e.reportId, held);
    };
    device.addEventListener('inputreport', entry.listen);
    devices.set(device, entry);
    onState();
    // Without it the buttons may still answer, so a refusal is no reason to give up.
    await known?.start?.().catch(() => {});
  }
  function dropHid(device) {
    const entry = devices.get(device);
    if (!entry) return;
    devices.delete(device);
    device.removeEventListener('inputreport', entry.listen);
    forget(entry.names);
    onState();
  }
  hid?.addEventListener?.('disconnect', (e) => dropHid(e.device));
  hid?.addEventListener?.('connect', (e) => void openHid(e.device).catch(() => {}));

  let near = new Set();
  return {
    values,
    /** Values the launcher hears from sensors on this computer: {name: 0..1}. */
    outside(list) {
      const names = new Set(Object.keys(list).slice(0, 64));
      const gone = [...near].filter((n) => !names.has(n));
      near = names;
      if (gone.length) forget(gone);
      for (const n of names) if (Number.isFinite(list[n])) put(n, clamp(list[n]));
    },
    serialSupported: !!serial,
    hidSupported: !!hid,
    get board() {
      return !!board;
    },
    get boardState() {
      return boardState;
    },
    get controllers() {
      return [...devices.values()].map((d) => d.label);
    },
    /** From a click: the browser asks which port the board is on. */
    async chooseBoard(kind) {
      const port = await serial.requestPort();
      await openBoard(port, kind);
      const { usbVendorId, usbProductId } = port.getInfo?.() || {};
      remember({ kind, usbVendorId, usbProductId });
    },
    async closeBoard() {
      remember(null);
      await closeBoard();
    },
    /** From a click: the browser asks which controller to use. */
    async chooseHid() {
      for (const d of await hid.requestDevice({ filters: [] })) await openHid(d);
    },
    /** Takes a controller away, also for the next start. */
    async forgetHid(label) {
      for (const [device, entry] of devices)
        if (entry.label === label) {
          dropHid(device);
          await device.close();
          await device.forget?.();
        }
    },
    /** Without asking: what was allowed and used before. */
    async resume() {
      for (const d of (await hid?.getDevices?.()) || []) await openHid(d).catch(() => {});
      let saved = null;
      try {
        saved = JSON.parse(storage.getItem(USB_KEY));
      } catch {}
      if (!saved || board) return;
      const port = ((await serial?.getPorts?.()) || []).find((p) => {
        const i = p.getInfo?.() || {};
        return i.usbVendorId === saved.usbVendorId && i.usbProductId === saved.usbProductId;
      });
      if (port) await openBoard(port, saved.kind).catch((e) => say('The board could not be opened: ' + e.message));
    },
  };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

/** The buttons that connect them, above the list of what each one moves. */
export function mountUsbInputs(host, { onChange, notify = () => {}, ...options }) {
  const status = el('p', { className: 'cx-note', id: 'usb-inputs-status' }),
    kind = el('select', { id: 'usb-board-kind', ariaLabel: 'What runs on the board' }),
    boardButton = el('button', { type: 'button', className: 'secondary', id: 'usb-board' }),
    hidButton = el('button', { type: 'button', className: 'secondary', id: 'usb-hid', textContent: 'Connect a USB controller' }),
    list = el('span', { className: 'cx-toolbar', id: 'usb-controllers' });
  status.setAttribute('role', 'status');
  kind.append(...BOARD_KINDS.map(([v, l]) => new Option(l, v)));
  const usb = createUsbInputs({ ...options, onChange, onState: () => paint() });
  function paint() {
    boardButton.textContent = usb.board ? 'Disconnect the board' : 'Connect an Arduino board';
    kind.disabled = usb.board || !usb.serialSupported;
    boardButton.disabled = !usb.serialSupported;
    hidButton.disabled = !usb.hidSupported;
    list.replaceChildren(
      ...usb.controllers.map((label) => {
        const b = el('button', { type: 'button', className: 'text-button', textContent: 'Remove ' + label });
        b.onclick = () => void usb.forgetHid(label);
        return b;
      }),
    );
    const text = !usb.serialSupported && !usb.hidSupported ? 'USB boards and controllers need Chrome or Edge.' : [usb.boardState, usb.controllers.length ? 'Connected: ' + usb.controllers.join(', ') + '.' : ''].filter(Boolean).join(' ');
    if (status.textContent !== text) status.textContent = text;
  }
  const ask = async (work) => {
    try {
      await work();
    } catch (e) {
      // Closing the browser's list is no error.
      if (e.name !== 'NotFoundError') notify('The USB device could not be opened: ' + e.message + ' Another program may be using it.');
    }
    paint();
  };
  boardButton.onclick = () => ask(() => (usb.board ? usb.closeBoard() : usb.chooseBoard(kind.value)));
  hidButton.onclick = () => ask(() => usb.chooseHid());
  host.append(el('div', { className: 'cx-toolbar' }, boardButton, kind, hidButton, list), status);
  paint();
  void usb.resume().finally(paint);
  return usb;
}
