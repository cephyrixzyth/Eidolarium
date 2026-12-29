// A lighting desk or a tracking system steering the studio: channels of an
// Art-Net or sACN universe, PosiStageNet trackers and TUIO markers, each tied
// to a control. The launcher does the listening (desk_input.py). USB boards and
// controllers (usb-inputs.js) use the same rows.
import { TARGETS, TARGET } from './performance-model.js';
import { mountUsbInputs } from './usb-inputs.js';

export const MAP_KEY = 'eidolarium.desk-map.v1';
export const MAX_ROWS = 64;
export const AXES = [['x', 'X (left, right)'], ['y', 'Y'], ['z', 'Z']];
const MACROS = Array.from({ length: 8 }, (_, i) => ['macro.' + (i + 1), 'Macro ' + (i + 1)]);
const EXTRAS = [['cue', 'Cue by number'], ['column', 'Clip column by number'], ...[1, 2, 3, 4].map((n) => ['clip.' + n, 'Clip layer ' + n + ' by number']), ['go', 'Next cue'], ['blackout', 'Blackout'], ['freeze', 'Freeze']];
export const DESTINATIONS = [['', 'Nothing yet'], ...TARGETS.map(([id, label]) => [id, label]), ...MACROS, ...EXTRAS];
const KNOWN = new Set(DESTINATIONS.map(([id]) => id));
const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, Number(v))) : d);

export function sanitizeMap(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_ROWS).flatMap((r) => {
    if (!r || typeof r !== 'object' || !KNOWN.has(r.to)) return [];
    const out = { to: r.to };
    if (r.from === 'tracker') {
      Object.assign(out, { from: 'tracker', tracker: String(r.tracker ?? '1').trim().slice(0, 40) || '1', axis: AXES.some(([a]) => a === r.axis) ? r.axis : 'x', near: num(r.near, -1000, 1000, 0), far: num(r.far, -1000, 1000, 1) });
      if (out.near === out.far) out.far = out.near + 1;
    } else if (r.from === 'usb') Object.assign(out, { from: 'usb', input: String(r.input ?? '').slice(0, 80) });
    else {
      const fine = r.fine === true;
      Object.assign(out, { from: 'dmx', universe: Math.round(num(r.universe, 0, 63999, 1)), channel: Math.round(num(r.channel, 1, fine ? 511 : 512, 1)) });
      if (fine) out.fine = true;
    }
    if (num(r.low, 0, 100, 0) !== 0) out.low = num(r.low, 0, 100, 0);
    if (num(r.high, 0, 100, 100) !== 100) out.high = num(r.high, 0, 100, 100);
    return [out];
  });
}

/** Sixteen channels in a row, the way a desk would patch the studio as one fixture. */
export const STANDARD = ['look.dimmer', 'control.intensity', 'control.scale', 'control.motion', 'control.hue', 'playback.speed', 'perf.crossfader', 'cue', ...MACROS.map(([id]) => id)];
export const standardRows = (universe, channel) => sanitizeMap(STANDARD.map((to, i) => ({ from: 'dmx', universe, channel: channel + i, to })).filter((r) => r.channel <= 512));

export const universesOf = (rows) => [...new Set(rows.filter((r) => r.from === 'dmx').map((r) => r.universe))];

/** The raw reading of a row: { at: 0..1, step: 0..255 } or null while nothing is sent. */
export function reading(row, desk) {
  if (row.from === 'tracker') {
    const p = desk.trackers.get(row.tracker);
    const v = p?.['xyz'.indexOf(row.axis)];
    if (!Number.isFinite(v)) return null;
    const at = Math.min(1, Math.max(0, (v - row.near) / (row.far - row.near)));
    return { at, step: Math.round(at * 255) };
  }
  if (row.from === 'usb') {
    const at = desk.inputs?.get(row.input);
    return at === undefined ? null : { at, step: Math.round(at * 255) };
  }
  const data = desk.universes.get(row.universe);
  if (!data || row.channel > data.length) return null;
  const coarse = data[row.channel - 1];
  return row.fine ? { at: (coarse * 256 + (data[row.channel] || 0)) / 65535, step: coarse } : { at: coarse / 255, step: coarse };
}

/** Turns new levels into studio commands. The first reading of a row only sets
 *  faders: a channel that is already up must not fire a cue or a blackout. */
export function createDeskReader() {
  let last = [];
  return {
    reset() {
      last = [];
    },
    read(rows, desk) {
      const out = [];
      rows.forEach((row, i) => {
        const r = reading(row, desk);
        if (!r) return;
        const was = last[i];
        last[i] = r;
        if (!row.to || (was && was.at === r.at)) return;
        const low = (row.low ?? 0) / 100,
          high = (row.high ?? 100) / 100;
        if (TARGET.has(row.to)) out.push({ type: 'set', target: row.to, value: low + (high - low) * r.at, normalized: true });
        else if (row.to.startsWith('macro.')) out.push({ type: 'macro', index: Number(row.to.slice(6)) - 1, value: low + (high - low) * r.at });
        else if (!was) return;
        // 0 stops the layer.
        else if (row.to.startsWith('clip.')) {
          if (r.step !== was.step) out.push({ type: 'clip', layer: Number(row.to.slice(5)) - 1, slot: r.step ? r.step - 1 : null });
        }
        else if (row.to === 'cue' || row.to === 'column') {
          if (r.step > 0 && r.step !== was.step) out.push(row.to === 'cue' ? { type: 'cue', index: r.step - 1 } : { type: 'clip', column: r.step - 1 });
        } else {
          const now = r.at >= 0.5,
            before = was.at >= 0.5;
          // Next cue on the way up; blackout and freeze follow the fader both ways.
          if (now !== before && (row.to !== 'go' || now)) out.push({ type: 'action', id: row.to === 'go' ? 'nextCue' : row.to, want: row.to === 'go' ? undefined : now });
        }
      });
      return out;
    },
  };
}

/** The studio's copy of what the desk and the trackers send. */
export function readDeskEvent(msg) {
  const universes = new Map(),
    trackers = new Map();
  for (const [u, hex] of Object.entries(msg?.universes || {}))
    if (typeof hex === 'string' && /^([0-9a-f]{2}){1,512}$/.test(hex)) universes.set(Number(u), Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16)));
  for (const [id, p] of Object.entries(msg?.trackers || {})) if (Array.isArray(p)) trackers.set(id, p.map(Number));
  return { universes, trackers };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input, cls = '') => el('label', { className: 'cx-field ' + cls }, el('span', { textContent: label }), input);

export function mountDeskControl(host, { settings, bridge, send, notify = () => {}, mountMonitor }) {
  let rows = [];
  try {
    rows = sanitizeMap(JSON.parse(localStorage.getItem(MAP_KEY) || '[]'));
  } catch {}
  let desk = readDeskEvent(null),
    learning = -1,
    before = null,
    watch = null,
    meters = null,
    known = 0;
  const reader = createDeskReader();
  const status = el('p', { className: 'cx-note', id: 'desk-status' });
  status.setAttribute('role', 'status');
  const list = el('div', { className: 'cx-list', id: 'desk-rows' });
  const add = el('button', { type: 'button', className: 'secondary', id: 'desk-add', textContent: 'Add a channel' });
  const addTracker = el('button', { type: 'button', className: 'secondary', id: 'desk-add-tracker', textContent: 'Add a tracker' });
  const addUsb = el('button', { type: 'button', className: 'secondary', id: 'desk-add-usb', textContent: 'Add a USB or sensor control' });
  const universe = el('input', { type: 'number', min: 0, max: 63999, value: 1, id: 'desk-universe' });
  const start = el('input', { type: 'number', min: 1, max: 512, value: 1, id: 'desk-start' });
  const standard = el('button', { type: 'button', className: 'secondary', id: 'desk-standard', textContent: 'Add the 16-channel layout' });
  const find = el('button', { type: 'button', className: 'secondary', id: 'artnet-find', textContent: 'Find Art-Net devices' });
  const nodes = el('div', { id: 'artnet-nodes' });
  host.append(status, el('div', { className: 'cx-toolbar' }, add, addTracker, addUsb, field('Universe', universe), field('First channel', start), standard), list);
  const usb = mountUsbInputs(host, { notify, onChange: usbChanged });
  desk.inputs = usb.values;
  const monitor = mountMonitor(host, { id: 'desk-monitor', title: 'Incoming channels', onOpen: () => paint() });
  host.append(el('div', { className: 'cx-toolbar' }, find), nodes);

  const wanted = () => [...new Set([...universesOf(rows), ...(watch === null ? [] : [watch])])];
  function save() {
    try {
      localStorage.setItem(MAP_KEY, JSON.stringify(rows));
    } catch {
      notify('Local storage is full, so the desk channels were not saved.');
    }
    reader.reset();
    bridge.refreshConfig();
  }
  const change = (next) => {
    rows = sanitizeMap(next);
    learning = -1;
    save();
    render();
    follow();
  };
  // Controls go to where their faders are.
  const follow = () => {
    for (const cmd of reader.read(rows, desk)) send(cmd);
  };
  add.onclick = () => {
    const last = rows.filter((r) => r.from === 'dmx').at(-1);
    change([...rows, { from: 'dmx', universe: last?.universe ?? universe.valueAsNumber, channel: Math.min(512, last ? last.channel + (last.fine ? 2 : 1) : start.valueAsNumber || 1), to: '' }]);
  };
  addTracker.onclick = () => change([...rows, { from: 'tracker', tracker: [...desk.trackers.keys()][0] || '1', to: '' }]);
  addUsb.onclick = () => change([...rows, { from: 'usb', input: [...usb.values.keys()].find((k) => !rows.some((r) => r.input === k)) || '', to: '' }]);
  standard.onclick = () => change([...rows, ...standardRows(universe.valueAsNumber || 0, start.valueAsNumber || 1)]);
  universe.onchange = () => {
    watch = universe.checkValidity() ? universe.valueAsNumber : null;
    bridge.refreshConfig();
  };
  find.onclick = async () => {
    find.disabled = true;
    find.textContent = 'Looking…';
    try {
      const r = await (await bridge.post('/api/artnet-nodes', '{}')).json();
      const ports = (n) => [n.outputs.length && 'sends out universe ' + n.outputs.join(', '), n.inputs.length && 'takes in universe ' + n.inputs.join(', ')].filter(Boolean).join('; ');
      nodes.replaceChildren(
        r.nodes?.length
          ? el('ul', { className: 'cx-note' }, ...r.nodes.map((n) => el('li', { textContent: n.ip + ': ' + (n.name || 'no name') + (ports(n) ? ', ' + ports(n) : '') + (n.about ? '. ' + n.about : '') })))
          : el('p', { className: 'cx-note', textContent: r.ok ? 'No Art-Net device answered. Check the Network adapter in Lights (DMX).' : r.error }),
      );
    } catch {
      nodes.replaceChildren(el('p', { className: 'cx-note', textContent: 'The launcher is not running, so the network cannot be searched.' }));
    }
    find.disabled = false;
    find.textContent = 'Find Art-Net devices';
  };

  function render() {
    meters = [];
    list.replaceChildren(
      ...rows.map((row, i) => {
        const set = (patch) => change(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
        const number = (key, value, lo, hi, step = 1) => {
          const n = el('input', { type: 'number', min: lo, max: hi, step, value });
          n.onchange = () => (n.checkValidity() ? set({ [key]: n.valueAsNumber }) : render());
          return n;
        };
        const pick = (key, options) => {
          const s = el('select');
          s.append(...options.map(([v, l]) => new Option(l, v)));
          s.value = row[key];
          s.onchange = () => set({ [key]: s.value });
          return s;
        };
        const card = el('div', { className: 'cx-fixture' });
        const line = el('div', { className: 'cx-toolbar' });
        if (row.from === 'dmx') {
          const fine = el('input', { type: 'checkbox', checked: !!row.fine });
          fine.onchange = () => set({ fine: fine.checked });
          const learn = el('button', { type: 'button', className: 'secondary', textContent: learning === i ? 'Move a fader…' : 'Learn', title: 'Move one fader on the desk to choose its channel' });
          learn.setAttribute('aria-pressed', String(learning === i));
          learn.onclick = () => {
            learning = learning === i ? -1 : i;
            before = new Map([...desk.universes].map(([u, d]) => [u, d.slice()]));
            render();
          };
          line.append(field('Universe', number('universe', row.universe, 0, 63999)), field('Channel', number('channel', row.channel, 1, 512)), learn, field('16 bit (with the next channel)', fine));
        } else if (row.from === 'usb') {
          const names = [...new Set([row.input, ...usb.values.keys()])];
          const input = pick('input', names.map((n) => [n, n || 'Not chosen']));
          const learn = el('button', { type: 'button', className: 'secondary', textContent: learning === i ? 'Move a control…' : 'Learn', title: 'Move or press one control to choose it' });
          learn.setAttribute('aria-pressed', String(learning === i));
          learn.onclick = () => {
            learning = learning === i ? -1 : i;
            before = new Map(usb.values);
            render();
          };
          line.append(field('Control', input), learn);
        } else {
          const name = el('input', { type: 'text', value: row.tracker, maxLength: 40 });
          name.onchange = () => set({ tracker: name.value });
          line.append(field('Tracker', name), field('Axis', pick('axis', AXES)), field('From', number('near', row.near, -1000, 1000, 'any')), field('To', number('far', row.far, -1000, 1000, 'any')));
        }
        line.append(field('Moves', pick('to', DESTINATIONS)));
        if (TARGET.has(row.to) || row.to.startsWith('macro.')) line.append(field('Lowest %', number('low', row.low ?? 0, 0, 100)), field('Highest %', number('high', row.high ?? 100, 0, 100)));
        const meter = el('meter', { min: 0, max: 1, value: 0, title: 'What comes in' });
        const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Remove' });
        remove.setAttribute('aria-label', 'Remove row ' + (i + 1));
        remove.onclick = () => change(rows.filter((_, k) => k !== i));
        meters.push(meter);
        line.append(meter, remove);
        card.append(line);
        return card;
      }),
    );
    paint();
  }
  function paint() {
    rows.forEach((row, i) => meters[i] && (meters[i].value = reading(row, desk)?.at ?? 0));
    if (monitor.open) monitor.draw(desk.universes);
  }
  function usbChanged(name) {
    if (!meters) return;
    const row = rows[learning];
    if (row?.from === 'usb') {
      if (name && Math.abs(usb.values.get(name) - (before.get(name) ?? usb.values.get(name))) > 0.2) change(rows.map((r) => (r === row ? { ...r, input: name } : r)));
      else if (name && !before.has(name)) before.set(name, usb.values.get(name));
      return paint();
    }
    // A control that is new to the lists.
    if (known !== usb.values.size) {
      known = usb.values.size;
      if (rows.some((r) => r.from === 'usb') && !list.contains(document.activeElement)) render();
    }
    follow();
    paint();
  }
  function describe() {
    const { info, available, lead } = bridge.status();
    const d = info?.desk;
    const on = settings.get('desk.protocol') !== 'off',
      citp = settings.get('desk.citp'),
      tracking = settings.get('desk.tracking') !== 'off',
      near = [['hands', 'Hand sensor', 'the hand tracking service'], ['eyes', 'Eye tracker', 'the eye tracker’s own program']].filter(([k]) => settings.get('desk.' + k));
    let text = '';
    if (!on && !tracking && !citp && !near.length) text = 'Off. Choose Listen to a lighting desk or Tracking in Desk and tracking input.';
    else if (!available) text = 'The launcher is not running, so nothing can be heard.';
    else if (lead === false) text = 'Another studio tab is using the control bridge.';
    else {
      const parts = Object.values(d?.errors || {});
      if (on) {
        const heard = (d?.sources || []).map((s) => 'universe ' + s.universe + ' from ' + s.name + (s.live ? ' at ' + s.fps + ' a second (jitter ' + s.jitter + ' ms, priority ' + s.priority + ')' : ' has stopped'));
        parts.push(heard.length ? 'Hears ' + heard.join('; ') + '.' : wanted().length ? 'Listening. Nothing has come in on universe ' + wanted().join(', ') + '.' : 'Add a channel to choose the universe to listen to.');
      }
      if (d?.citp?.on) parts.push(d.citp.desks.length ? 'Cues and clips are shown on ' + d.citp.desks.join(', ') + '.' : 'No desk has asked for cues and clips yet.');
      if (d?.citp?.error) parts.push(d.citp.error);
      if (tracking) parts.push(d?.trackers?.length ? 'Trackers: ' + d.trackers.map((t) => t.id + (t.name ? ' (' + t.name + ')' : '')).join(', ') + '.' : 'No tracker has been heard yet.');
      for (const [k, label, program] of near) parts.push(label + (d?.near?.[k] === 'ready' ? ' connected.' : ': waiting for ' + program + ' on this computer.'));
      text = parts.join(' ');
    }
    if (status.textContent !== text) status.textContent = text;
  }
  const off = bridge.subscribe(describe);
  const unset = settings.subscribe((keys) => keys.some((k) => k.startsWith('desk.')) && describe());
  render();
  return {
    get rows() {
      return rows;
    },
    get universes() {
      return wanted();
    },
    receive(msg) {
      desk = { ...readDeskEvent(msg), inputs: usb.values };
      usb.outside(msg.near || {});
      if (rows[learning]?.from === 'dmx') {
        // The channel that moved furthest since Learn was pressed.
        let best = null;
        for (const [u, d] of desk.universes) d.forEach((v, c) => {
          const by = Math.abs(v - (before.get(u)?.[c] ?? 0));
          if (by >= 24 && by > (best?.by || 0)) best = { by, universe: u, channel: c + 1 };
        });
        if (best) change(rows.map((r, k) => (k === learning ? { ...r, universe: best.universe, channel: best.channel } : r)));
        paint();
        return;
      }
      follow();
      paint();
    },
    dispose() {
      off();
      unset();
    },
  };
}
