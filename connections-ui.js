// Settings panels for the control bridge: connection status and the phone
// remote address, DMX light fixtures, and PJ-Link projectors.
import { mountLedFiles } from './led-files-ui.js';
import { mountLightSequences } from './light-sequence-ui.js';
import { describeOsc } from './signal-monitor.js';
import {
  FIXTURES_KEY,
  FIXTURE_TYPES,
  MOVES,
  ORDERS,
  addressClashes,
  brightestPoint,
  buildUniverses,
  channelCount,
  stripParts,
  MAX_STRIP,
  defaultFixture,
  encodeUniverses,
  isMover,
  moverAims,
  fanHeads,
  isFigure,
  sampleFixtures,
  sanitizeFixtures,
  smoothAims,
  smoothColours,
  LAYOUTS,
  ROLES,
  TESTS,
  pixelPlaces,
} from './dmx.js';
import { applyPatterns } from './led-patterns.js';
import { patchCsv, readFixtureFile } from './fixture-files.js';
import { mountMonitor, mountPatterns, mountSerial } from './lights-extras-ui.js';
import { projectorOrder } from './show-control.js';

export const WATCH_KEY = 'eidolarium.projector-watch.v1';
const PROJECTORS_KEY = 'eidolarium.projectors.v1';
// How to talk to a projector: the usual port, and how its inputs are named.
export const PROJECTOR_KINDS = [
  ['pjlink', 'PJ-Link (most makers)', 4352, 'Input (31 = HDMI 1)'],
  ['epson', 'Epson (ESC/VP.net)', 3629, 'Input (30 = HDMI 1)'],
  ['panasonic', 'Panasonic', 1024, 'Input (HD1 = HDMI 1)'],
  ['sony', 'Sony (ADCP)', 53595, 'Input (hdmi1)'],
  ['nec', 'NEC and Sharp', 7142, 'Input (1A = HDMI 1, by model)'],
  ['christie', 'Christie', 3002, 'Input (3 = HDMI 1, by model)'],
  ['barco', 'Barco (Pulse)', 9090, 'Input (its name on the projector)'],
];
const kindOf = (id) => PROJECTOR_KINDS.find(([k]) => k === id) || PROJECTOR_KINDS[0];
// Makers whose own protocol sets the light level.
const DIMMABLE = new Set(['epson', 'sony', 'christie', 'barco']);


const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const button = (label, cls = 'secondary', title) => {
  const b = el('button', cls, label);
  b.type = 'button';
  if (title) b.title = title;
  return b;
};
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

const NOT_RUNNING =
  'The control bridge is not running. Start Eidolarium with launch.py (or the Launch Eidolarium shortcut) on this computer, then reload. On a server it needs EIDOLARIUM_BRIDGE=lan and sign-in.';

// The phone remote's address with the PIN in the hash, so scanning pairs it.
export function pairingUrl(address, pin) {
  return pin ? address.replace(/#.*$/, '') + '#pin=' + encodeURIComponent(pin) : address;
}
const qrCache = new Map();
export async function qrSvg(text) {
  if (qrCache.has(text)) return qrCache.get(text);
  const rows = (await import('./qr.js')).qrCode(text),
    size = rows.length + 8; // four light squares on each side, as the standard asks
  const dark = rows.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${dark}"/></svg>`;
  if (qrCache.size > 8) qrCache.clear();
  qrCache.set(text, svg);
  return svg;
}

// ── Connection status and the remote address ────────────────────────────
export const OSC_HELP = [
  ['/eidolarium/go', 'Next cue with the crossfade'],
  ['/eidolarium/cut', 'Cut to the next cue'],
  ['/eidolarium/back', 'Previous cue'],
  ['/eidolarium/cue/3', 'Take cue 3 (or /eidolarium/cue 3)'],
  ['/eidolarium/blackout', 'Blackout on or off'],
  ['/eidolarium/tap', 'Tap tempo'],
  ['/eidolarium/scene/next', 'Next scene (also prev, random)'],
  ['/eidolarium/macro/1 0.5', 'Macro 1 to 50%'],
  ['/eidolarium/set/look.dimmer 0.8', 'Any control, 0 to 1 across its range'],
  ['/eidolarium/action/strobe', 'Any keyboard action by its id'],
  ['/eidolarium/text "Hello"', 'Show a line of text'],
  ['/eidolarium/bpm 128', 'Set the tempo (from DJ software, Mixxx, beat-link-trigger)'],
  ['/eidolarium/beat', 'Mark a downbeat (/eidolarium/beat 3 marks beat 3 of the bar)'],
];

export function mountBridgeStatus(content, { bridge, settings, notify }) {
  const state = el('p', 'cx-status');
  const remote = el('div', 'cx-remote');
  const errors = el('p', 'cx-error');
  errors.hidden = true;
  const details = el('details', 'cx-help');
  details.append(el('summary', null, 'OSC addresses'));
  const dl = el('dl');
  for (const [address, text] of OSC_HELP) dl.append(el('dt', null, address), el('dd', null, text));
  const rest = el(
    'p',
    'cx-note',
    'Every key action also works as /eidolarium/action/<id>; the ids are listed in docs/control-bridge.md. The REST API takes the same commands as JSON at POST /api/command from this computer.',
  );
  details.append(dl, rest);
  // The last OSC messages the bridge heard, matched or not.
  const monitor = el('details', 'cx-help cx-osc-monitor');
  const monitorList = el('ol', 'signal-list');
  const monitorEmpty = el('p', 'signal-empty', 'No OSC messages yet. Send one to the port above.');
  monitor.append(el('summary', null, 'Monitor incoming OSC'), monitorEmpty, monitorList);
  let shownSeq = -1;
  const paintMonitor = (recent = []) => {
    const last = recent.at(-1)?.seq ?? 0;
    if (!monitor.open || last === shownSeq) return;
    shownSeq = last;
    monitorEmpty.hidden = recent.length > 0;
    monitorList.replaceChildren(
      ...recent
        .slice()
        .reverse()
        .map((entry) => {
          const { text, result } = describeOsc(entry);
          const line = el('li');
          line.append(
            el('span', null, text),
            el('span', null, new Date(entry.time * 1000).toLocaleTimeString([], { hour12: false })),
            el('small', null, result),
          );
          return line;
        }),
    );
  };
  let latest = [];
  monitor.addEventListener('toggle', () => {
    shownSeq = -1;
    paintMonitor(latest);
  });
  content.append(state, remote, errors, details, monitor);

  bridge.subscribe(({ available, info, remoteClients, lead }) => {
    if (!available) {
      state.textContent = NOT_RUNNING;
      state.dataset.tone = 'warn';
      remote.replaceChildren();
      errors.hidden = true;
      monitor.hidden = true;
      return;
    }
    state.dataset.tone = 'ok';
    monitor.hidden = !info.osc.enabled;
    latest = info.osc.recent || [];
    paintMonitor(latest);
    const parts = [lead === false ? 'Bridge running, but another studio tab is in charge of it' : 'Bridge running'];
    if (info.osc.enabled)
      parts.push('OSC on port ' + info.osc.port + (info.osc.oscquery ? ' (OSCQuery on TCP ' + info.osc.oscquery + ')' : '') + ' (' + info.osc.received + ' messages received)');
    if (info.remote.enabled) parts.push(remoteClients + (remoteClients === 1 ? ' remote connected' : ' remotes connected'));
    parts.push(...syncParts(info.sync), ...videoParts(info.video));
    state.textContent = parts.join(' · ') + '.';
    remote.replaceChildren();
    if (info.remote.enabled && info.remote.addresses.length) {
      remote.append(el('span', 'st-label', 'Open on your phone or tablet:'));
      for (const url of info.remote.addresses) {
        const a = el('code', null, url);
        remote.append(a);
      }
      const pin = el('span', 'cx-pin');
      if (info.remoteSignIn === 'account') pin.append('Sign in with an Eidolarium name and password');
      else pin.append('PIN ', el('strong', null, info.pin));
      const copy = button('Copy address');
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(info.remote.addresses[0]);
          notify('Remote address copied.');
        } catch {
          notify(info.remote.addresses[0]);
        }
      };
      const qr = el('div', 'cx-qr');
      const pairUrl = pairingUrl(info.remote.addresses[0], info.remoteSignIn === 'account' ? '' : info.pin);
      qrSvg(pairUrl).then((svg) => {
        qr.innerHTML = svg;
        qr.title = 'Scan with a phone camera to open the remote' + (info.remoteSignIn === 'account' ? '.' : ' already paired with this PIN.');
      });
      remote.append(pin, copy, qr);
      if (info.remoteSignIn !== 'account' && !settings.get('bridge.pin'))
        remote.append(el('small', null, 'This PIN changes each time Eidolarium starts. Set your own above to keep it.'));
    }
    const video = info.video || {};
    const problems = [
      info.osc.error,
      info.remote.error,
      settings.get('dmx.enabled') ? info.dmx.error : '',
      info.sync?.mode !== 'off' && !info.sync?.connected ? info.sync?.error : '',
      ...['ndi', 'omt', 'spout', 'syphon', 'webcam', 'overlay'].map((k) => (video[k]?.enabled ? video[k].error : '')),
    ].filter(Boolean);
    errors.hidden = !problems.length;
    errors.textContent = problems.join(' ');
  });
}

// Tempo followers and video sharing, as the bridge reports them.
export function syncParts(sync) {
  if (!sync || sync.mode === 'off') return [];
  const bpm = sync.bpm ? ' at ' + Math.round(sync.bpm * 10) / 10 + ' BPM' : '';
  if (sync.mode === 'link') {
    if (!sync.connected) return ['Ableton Link: waiting for a Link session' + (sync.via ? ' (' + sync.via + ')' : '')];
    const peers = sync.peers === 1 ? '1 other app' : sync.peers + ' other apps';
    return ['Ableton Link: ' + peers + bpm];
  }
  if (sync.mode === 'os2l') {
    const who = sync.devices?.length;
    if (!who) return ['OS2L: waiting for DJ software on port ' + sync.port + (sync.note ? '. ' + sync.note : '')];
    return ['OS2L: ' + (who === 1 ? '1 program' : who + ' programs') + ' connected' + (sync.connected ? bpm : ', no beat yet')];
  }
  const [name, kind] = { stagelinq: ['StagelinQ', 'Denon DJ'], tcnet: ['TCNet', 'the'] }[sync.mode] || ['Pro DJ Link', 'Pioneer'];
  if (!sync.connected) {
    const seen = sync.devices?.length ? sync.devices.length + ' players seen, none playing' : 'listening for ' + kind + ' players';
    return [name + ': ' + seen];
  }
  const track = sync.track?.title ? ', ' + [sync.track.artist, sync.track.title].filter(Boolean).join(' - ') : '';
  return [name + ': following player ' + sync.player + bpm + track];
}
export function videoParts(video) {
  if (!video) return [];
  const out = [];
  for (const [key, label] of [['ndi', 'NDI'], ['omt', 'OMT'], ['spout', 'Spout'], ['syphon', 'Syphon'], ['webcam', 'Virtual camera'], ['overlay', 'Desktop overlay']]) {
    const o = video[key];
    if (!o?.enabled || o.error) continue;
    const who = key === 'ndi' || key === 'omt' ? (o.receivers === 1 ? '1 receiver' : o.receivers + ' receivers') + ({ program: ', on air there', preview: ', in preview there' }[o.tally] || '') : o.receivers ? 'in use' : 'ready';
    out.push(label + ' "' + video.name + '": ' + (video.receiving ? who : 'waiting for frames'));
  }
  return out;
}

/** One RGB light for each lamp of a Hue entertainment area: left to right as in the room, high lamps high on the picture. */
export const areaFixtures = (area) =>
  area.channels.map((c, i) => ({ ...defaultFixture(i), name: area.name.slice(0, 40) + ' ' + (i + 1), universe: 0, address: i * 3 + 1, x: (c.x + 1) / 2, y: (1 - c.z) / 2, size: 0.2 }));

// Fixtures for lamps found on the network, in the order the launcher fills them: a lamp with
// several pixels becomes a strip, placed as its panels or tiles hang when it knows that.
export function lampFixtures(lamps) {
  const at = (pixel) => ({ universe: Math.floor(pixel / 170), address: (pixel % 170) * 3 + 1 });
  let pixel = 0;
  return lamps.flatMap((lamp, i) => {
    const out = [],
      base = { ...defaultFixture(i), name: String(lamp.name).slice(0, 50) };
    const across = (i + 0.5) / lamps.length;
    if (lamp.pixels === 1) out.push({ ...base, ...at(pixel), x: across, y: 0.5, size: 0.2 });
    for (let from = 0; lamp.pixels > 1 && from < lamp.pixels; from += MAX_STRIP) {
      const count = Math.min(MAX_STRIP, lamp.pixels - from);
      const points = lamp.places?.slice(from, from + count);
      out.push({ ...base, ...at(pixel + from), type: 'strip', count, order: 'rgb', x: 0.1, x2: 0.9, y: across, y2: across, size: 0.06, ...(points?.length === count && { layout: 'points', points }) });
    }
    pixel += lamp.pixels;
    return out;
  });
}

// ── Lights ───────────────────────────────────────────────────────────────
export function mountLights(content, { settings, bridge, program, notify, getBeats = () => 0, getLevel = () => 0, getMaster = () => 1, download = () => {} }) {
  let fixtures = sanitizeFixtures(read(FIXTURES_KEY, []));
  let colours = [],
    aims = [],
    selected = fixtures.length ? 0 : -1,
    identify = -1,
    identifyUntil = 0,
    identifyFrom = 0,
    testMode = 'white',
    timer = 0,
    sending = false,
    lastTick = -1e9,
    lastError = '',
    releaseAfterSend = false,
    blackedOut = false,
    mapping = null;
  const save = () => {
    write(FIXTURES_KEY, fixtures);
    // Merging needs the desk's levels for the universes in use.
    if (settings.get('dmx.merge') !== 'off') bridge.refreshConfig?.();
  };

  const toolbar = el('div', 'cx-toolbar');
  const addLight = button('Add light');
  const addStrip = button('Add LED strip');
  const addMover = button('Add moving head');
  const status = el('span', 'cx-note');
  // Fixtures from a file, and the whole patch as a table.
  const importFile = el('input');
  Object.assign(importFile, { type: 'file', accept: '.csv,.json,.gdtf,.mvr', hidden: true, id: 'fixture-file' });
  const importBtn = button('Import lights', 'secondary', 'A patch table (CSV), an Open Fixture Library file (JSON), a GDTF fixture or an MVR rig');
  importBtn.onclick = () => importFile.click();
  const exportBtn = button('Save patch (CSV)');
  exportBtn.id = 'patch-export';
  exportBtn.onclick = () => (fixtures.length ? download(new Blob([patchCsv(fixtures)], { type: 'text/csv' }), 'eidolarium lights.csv') : notify('There are no lights to save yet.'));
  const modes = el('div', 'cx-toolbar');
  modes.id = 'fixture-modes';
  modes.hidden = true;
  const pairHue = button('Pair with the Hue Bridge', 'secondary', 'Press the round button on the bridge, then this one within 30 seconds');
  pairHue.id = 'hue-pair';
  pairHue.onclick = async () => {
    pairHue.disabled = true;
    try {
      const r = await (await bridge.post('/api/hue-pair', JSON.stringify({ host: settings.get('dmx.host') }))).json();
      if (r.ok) {
        settings.set('dmx.hueKey', r.key);
        settings.set('dmx.hueClientKey', r.clientKey || '');
      }
      notify(!r.ok ? r.error : settings.get('dmx.protocol') === 'hue-area' ? 'Paired. Now find the entertainment areas and choose one.' : 'Paired. Each light, or each pixel of a strip, now colours one Hue bulb, in the order of their addresses.');
    } catch {
      notify('The launcher is not running, so the Hue Bridge cannot be reached.');
    }
    pairHue.disabled = false;
  };
  // The rooms made for light shows in the Hue app, for the fast stream.
  const areaRow = el('div', 'cx-toolbar');
  areaRow.id = 'hue-area-row';
  const areaPick = el('select');
  areaPick.id = 'hue-area';
  areaPick.setAttribute('aria-label', 'Hue entertainment area');
  const findAreas = button('Find areas');
  const placeArea = button('Place its lights', 'secondary', 'Adds one light for each lamp of the area, where the Hue app says it stands');
  let areas = [];
  const showAreas = () => {
    const chosen = settings.get('dmx.hueArea');
    const list = areas.some((a) => a.id === chosen) || !chosen ? areas : [{ id: chosen, name: 'The saved area' }, ...areas];
    areaPick.replaceChildren(new Option('Choose an entertainment area', ''), ...list.map((a) => new Option(a.name + (a.channels ? ' (' + a.channels.length + ' lights)' : ''), a.id)));
    areaPick.value = chosen;
    placeArea.disabled = !areas.some((a) => a.id === chosen);
  };
  areaPick.onchange = () => {
    settings.set('dmx.hueArea', areaPick.value);
    showAreas();
  };
  findAreas.onclick = async () => {
    findAreas.disabled = true;
    try {
      const r = await (await bridge.post('/api/hue-areas', JSON.stringify({ host: settings.get('dmx.host') }))).json();
      areas = r.areas;
      if (!r.ok) notify(r.error);
      else if (!settings.get('dmx.hueArea') && areas.length === 1) settings.set('dmx.hueArea', areas[0].id);
      showAreas();
    } catch {
      notify('The launcher is not running, so the Hue Bridge cannot be reached.');
    }
    findAreas.disabled = false;
  };
  placeArea.onclick = () => {
    const area = areas.find((a) => a.id === settings.get('dmx.hueArea'));
    if (!area) return;
    if (fixtures.length) notify('The lamps of a Hue area take the first channels. Move other lights to a later universe if their addresses overlap.');
    fixtures = sanitizeFixtures([...fixtures, ...areaFixtures(area)]);
    selected = fixtures.length - 1;
    save();
    render();
  };
  areaRow.append(areaPick, findAreas, placeArea);
  // LIFX, Govee and Nanoleaf lamps, found on the network.
  const roomRow = el('div', 'cx-toolbar');
  roomRow.id = 'room-lights-row';
  const pairPanels = button('Pair with the panels', 'secondary', 'Hold the power button on the panels until its light flashes, then press this within 30 seconds');
  const findLamps = button('Find lamps');
  const placeLamps = button('Place them on the picture', 'secondary', 'Adds a light or a strip for every lamp, in the right order');
  const lampList = el('span', 'cx-note');
  lampList.setAttribute('role', 'status');
  let lamps = [];
  const showLamps = (text = '') => {
    placeLamps.disabled = !lamps.length;
    lampList.textContent = text || lamps.map((l) => l.name + (l.pixels > 1 ? ' (' + l.pixels + ' pixels)' : '')).join(', ');
  };
  const askLauncher = async (path, body) => {
    try {
      return await (await bridge.post(path, JSON.stringify(body))).json();
    } catch {
      return { ok: false, error: 'The launcher is not running, so the lamps cannot be reached.' };
    }
  };
  findLamps.onclick = async () => {
    findLamps.disabled = true;
    showLamps('Looking for lamps…');
    const kind = settings.get('dmx.protocol');
    const r = await askLauncher('/api/room-lights', { kind, host: settings.get('dmx.host') });
    if (kind === settings.get('dmx.protocol')) {
      lamps = r.lamps || [];
      showLamps(r.ok ? '' : r.error);
    }
    findLamps.disabled = false;
  };
  pairPanels.onclick = async () => {
    pairPanels.disabled = true;
    const r = await askLauncher('/api/nanoleaf-pair', { host: settings.get('dmx.host') });
    if (r.ok) settings.set('dmx.nanoleafKeys', r.keys);
    notify(r.ok ? 'Paired. Now find the lamps and place them on the picture.' : r.error);
    pairPanels.disabled = false;
  };
  placeLamps.onclick = () => {
    if (fixtures.length) notify('These lamps take the first channels. Move other lights to a later universe if their addresses overlap.');
    const before = fixtures.length;
    fixtures = sanitizeFixtures([...fixtures, ...lampFixtures(lamps)]);
    selected = Math.min(before, fixtures.length - 1);
    save();
    render();
  };
  roomRow.append(pairPanels, findLamps, placeLamps, lampList);
  let roomKind = '';
  const showPair = () => {
    const protocol = settings.get('dmx.protocol');
    pairHue.hidden = protocol !== 'hue' && protocol !== 'hue-area';
    areaRow.hidden = protocol !== 'hue-area';
    roomRow.hidden = !['lifx', 'govee', 'nanoleaf'].includes(protocol);
    pairPanels.hidden = protocol !== 'nanoleaf';
    if (roomKind !== protocol) {
      roomKind = protocol;
      lamps = [];
      showLamps();
    }
    showAreas();
  };
  settings.subscribe((keys) => keys.some((k) => k === 'dmx.protocol' || k === 'dmx.hueArea') && showPair());
  showPair();
  toolbar.append(addLight, addStrip, addMover, importBtn, exportBtn, pairHue, importFile, status);
  importFile.onchange = async () => {
    const file = importFile.files[0];
    importFile.value = '';
    if (!file) return;
    try {
      const found = await readFixtureFile(file);
      if (found.modes) return chooseMode(found.modes);
      if (!found.fixtures.length) throw new Error('No lights were found in this file.' + (found.notes?.length ? ' ' + found.notes[0] : ''));
      const before = fixtures.length;
      fixtures = sanitizeFixtures([...fixtures, ...found.fixtures]);
      selected = Math.min(before, fixtures.length - 1);
      save();
      render();
      const added = fixtures.length - before,
        left = found.fixtures.length - added;
      notify('Added ' + added + (added === 1 ? ' light.' : ' lights.') + (left ? ' ' + left + ' did not fit: a rig holds 128.' : '') + (found.notes?.length ? ' ' + found.notes.slice(0, 3).join(' ') : ''));
    } catch (e) {
      notify(e.message);
    }
  };
  // One fixture type: choose its DMX mode, then it goes after the last light.
  function chooseMode(found) {
    if (!found.length) return notify('This file has no DMX modes.');
    const mode = el('select');
    found.forEach((m, i) => mode.append(new Option((m.mode || 'Mode ' + (i + 1)) + ' (' + m.channels.length + ' channels)', i)));
    mode.setAttribute('aria-label', 'DMX mode');
    const go = button('Add');
    go.onclick = () => {
      const m = found[mode.value];
      const f = defaultFixture(fixtures.length, fixtures.at(-1));
      Object.assign(f, { name: m.name.slice(0, 60), type: 'custom', channels: m.channels.slice(0, 64) });
      if (f.address + f.channels.length - 1 > 512) Object.assign(f, { universe: f.universe + 1, address: 1 });
      fixtures = sanitizeFixtures([...fixtures, f]);
      selected = fixtures.length - 1;
      modes.hidden = true;
      save();
      render();
      if (m.channels.length > 64) notify('This mode has ' + m.channels.length + ' channels. The first 64 are used.');
    };
    const cancel = button('Cancel', 'text-button');
    cancel.onclick = () => (modes.hidden = true);
    modes.replaceChildren(found[0].name + ': ', mode, go, cancel);
    modes.hidden = false;
  }
  // This computer's addresses, to pick the lighting network's adapter.
  const adapters = el('p', 'cx-note');
  adapters.hidden = true;
  let adapterKey = '';
  bridge.subscribe(({ available, info }) => {
    const list = available ? info?.addresses || [] : [];
    const key = list.join('|') + '|' + settings.get('dmx.adapter');
    if (key === adapterKey) return;
    adapterKey = key;
    adapters.hidden = !list.length;
    adapters.replaceChildren('This computer’s addresses (click to send lights from that network): ');
    for (const ip of list) {
      const b = button(ip, ip === settings.get('dmx.adapter') ? 'secondary active' : 'secondary');
      b.setAttribute('aria-pressed', String(ip === settings.get('dmx.adapter')));
      b.onclick = () => {
        const next = settings.get('dmx.adapter') === ip ? '' : ip;
        settings.set('dmx.adapter', next);
        notify(next ? 'Lights now go out on the network of ' + next + '.' : 'Lights go out on the default network again.');
        adapterKey = '';
        bridge.refresh();
      };
      adapters.append(' ', b);
    }
  });
  const layout = el('div', 'cx-lights');
  const map = el('canvas', 'cx-map');
  map.width = 320;
  map.height = 180;
  map.title = 'Click to place the selected light. Shift-click sets the far end of a strip, Alt-click the bend of a curved one.';
  map.setAttribute('aria-label', 'Picture with light positions');
  const list = el('div', 'cx-fixtures');
  layout.append(map, list);
  const warn = el('p', 'cx-error');
  warn.hidden = true;
  content.append(toolbar, areaRow, roomRow, modes, adapters, layout, warn);
  const groupNames = () => [...new Set(fixtures.map((f) => f.group).filter(Boolean))].sort();
  const patterns = mountPatterns(content, { groups: groupNames });
  const usb = mountSerial(content, { notify });
  const monitor = mountMonitor(content);
  const dither = new Map();

  const sampler = el('canvas');
  sampler.width = 64;
  sampler.height = 36;
  const sctx = sampler.getContext('2d', { willReadFrequently: true });

  function add(type) {
    const f = defaultFixture(fixtures.length, fixtures.at(-1));
    f.type = type;
    if (type === 'strip') {
      Object.assign(f, { x: 0.1, y: 0.5, x2: 0.9, y2: 0.5, size: 0.05 });
      if (f.address + channelCount(f) - 1 > 512) {
        f.universe += 1;
        f.address = 1;
      }
    }
    fixtures.push(f);
    fixtures = sanitizeFixtures(fixtures);
    selected = fixtures.length - 1;
    save();
    render();
  }
  addLight.onclick = () => add('rgb');
  addStrip.onclick = () => add('strip');
  addMover.onclick = () => add('mover');

  function field(label, input) {
    const l = el('label', 'cx-field');
    l.append(el('span', null, label), input);
    return l;
  }
  function numberInput(value, min, max, step, onChange) {
    const i = el('input');
    Object.assign(i, { type: 'number', min, max, step, value });
    i.onchange = () => {
      if (!i.checkValidity() || i.value === '') return (i.value = value);
      onChange(i.valueAsNumber);
    };
    return i;
  }
  function selectInput(options, value, onChange) {
    const s = el('select');
    for (const [v, l] of options) s.append(new Option(l, v));
    s.value = value;
    s.onchange = () => onChange(s.value);
    return s;
  }
  function update(i, patch) {
    fixtures[i] = { ...fixtures[i], ...patch };
    fixtures = sanitizeFixtures(fixtures);
    save();
    render();
  }

  function render() {
    list.replaceChildren();
    if (!fixtures.length) {
      list.append(el('p', 'cx-note', 'No lights yet. Add a light or an LED strip, then click the picture to place it.'));
    }
    fixtures.forEach((f, i) => {
      const card = el('div', 'cx-fixture');
      card.classList.toggle('selected', i === selected);
      card.onclick = (e) => {
        if (e.target.closest('input,select,button')) return;
        selected = i;
        render();
      };
      const swatch = el('span', 'cx-swatch');
      swatch.dataset.index = i;
      const name = el('input');
      Object.assign(name, { type: 'text', value: f.name, maxLength: 60 });
      name.setAttribute('aria-label', 'Light name');
      name.onchange = () => update(i, { name: name.value });
      const head = el('div', 'cx-fixture-head');
      const ident = button('Identify', 'text-button', 'Light this fixture white for two seconds');
      ident.onclick = () => {
        identify = i;
        identifyFrom = performance.now();
        identifyUntil = identifyFrom + (testMode === 'white' ? 2000 : 8000);
      };
      const test = selectInput(TESTS, testMode, (v) => {
        testMode = v;
        render();
      });
      test.setAttribute('aria-label', 'What Identify shows');
      const remove = button('Remove', 'text-button');
      remove.onclick = () => {
        fixtures.splice(i, 1);
        if (identify === i) identify = -1;
        else if (identify > i) identify--;
        selected = Math.min(selected, fixtures.length - 1);
        save();
        render();
      };
      head.append(swatch, name, ident);
      if (f.type === 'strip') head.append(test);
      head.append(remove);
      const end = f.address + channelCount(f) - 1;
      const grid = el('div', 'cx-fixture-grid');
      grid.append(
        field('Type', selectInput(FIXTURE_TYPES.map(([v, l]) => [v, l]), f.type, (type) => update(i, { type }))),
        field('Universe', numberInput(f.universe, 0, 32767, 1, (universe) => update(i, { universe }))),
        field('Start address', numberInput(f.address, 1, 512, 1, (address) => update(i, { address }))),
        field('Colour order', selectInput(ORDERS, f.order, (order) => update(i, { order }))),
        field('Sample size %', numberInput(Math.round(f.size * 100), 1, 100, 1, (s) => update(i, { size: s / 100 }))),
      );
      const group = el('input');
      Object.assign(group, { type: 'text', value: f.group || '', maxLength: 40, placeholder: 'None' });
      group.onchange = () => update(i, { group: group.value });
      grid.append(
        field('Group', group),
        field('Brightness curve', numberInput(f.gamma || 1, 1, 3, 0.1, (gamma) => update(i, { gamma }))),
      );
      if (f.type === 'strip') {
        const white = el('input');
        white.type = 'checkbox';
        white.checked = !!f.white;
        white.onchange = () => update(i, { white: white.checked });
        grid.append(
          field('Pixels', numberInput(f.count, 1, MAX_STRIP, 1, (count) => update(i, { count }))),
          field('Layout', selectInput(LAYOUTS, f.layout || 'line', (layout) => update(i, { layout }))),
          field('RGBW pixels', white),
          field('Supply limit A (0 is none)', numberInput(f.maxAmps || 0, 0, 200, 0.5, (maxAmps) => update(i, { maxAmps }))),
        );
        if (f.cols) grid.append(field('Pixels per row', numberInput(f.cols, 1, f.count, 1, (cols) => update(i, { cols }))));
        // From the tape's own label to a number of pixels.
        const length = el('input'),
          perMetre = el('input');
        Object.assign(length, { type: 'number', min: 0.01, max: 1000, step: 'any', placeholder: 'm' });
        Object.assign(perMetre, { type: 'number', min: 1, max: 500, step: 1, value: 60 });
        length.onchange = perMetre.onchange = () => length.valueAsNumber > 0 && perMetre.valueAsNumber > 0 && update(i, { count: Math.round(length.valueAsNumber * perMetre.valueAsNumber) });
        grid.append(field('Or: tape length in m', length), field('LEDs per metre', perMetre));
      }
      if (f.type === 'custom') {
        const chans = el('div', 'cx-channels');
        const setRole = (k, c) => update(i, { channels: f.channels.map((x, n) => (n === k ? c : x)) });
        f.channels.forEach((c, k) => {
          const role = selectInput(ROLES, c.role, (r) => setRole(k, { role: r, value: 0 }));
          role.setAttribute('aria-label', f.name + ' channel ' + (k + 1));
          const row = el('span', null, k + 1 + ' ');
          row.append(role);
          if (c.role === 'fixed') row.append(numberInput(c.value, 0, 255, 1, (value) => setRole(k, { role: 'fixed', value })));
          chans.append(row);
        });
        const more = button('Add a channel', 'text-button');
        more.onclick = () => update(i, { channels: [...f.channels, { role: 'fixed', value: 0 }] });
        const less = button('Remove the last', 'text-button');
        less.disabled = f.channels.length < 2;
        less.onclick = () => update(i, { channels: f.channels.slice(0, -1) });
        chans.append(more, less);
        grid.append(chans);
      }
      if (isMover(f)) {
        const pct = (v) => Math.round(v * 100);
        grid.append(
          field('Movement', selectInput(MOVES, f.move, (move) => update(i, { move }))),
          field('Pan from %', numberInput(pct(f.panMin), 0, 100, 1, (v) => update(i, { panMin: v / 100 }))),
          field('Pan to %', numberInput(pct(f.panMax), 0, 100, 1, (v) => update(i, { panMax: v / 100 }))),
          field('Tilt from %', numberInput(pct(f.tiltMin), 0, 100, 1, (v) => update(i, { tiltMin: v / 100 }))),
          field('Tilt to %', numberInput(pct(f.tiltMax), 0, 100, 1, (v) => update(i, { tiltMax: v / 100 }))),
        );
        if (isFigure(f.move)) {
          const fan = button('Spread the heads', 'text-button', 'Each head of this group that does the same movement starts a little later than the one to its left');
          fan.dataset.fan = i;
          fan.onclick = () => {
            fixtures = fanHeads(fixtures, i);
            save();
            render();
          };
          grid.append(
            field('Beats per round', numberInput(f.moveBeats, 0.5, 64, 0.5, (moveBeats) => update(i, { moveBeats }))),
            field('Movement size %', numberInput(pct(f.moveSize), 0, 100, 5, (v) => update(i, { moveSize: v / 100 }))),
            field('Starts later by %', numberInput(pct(f.movePhase), 0, 100, 5, (v) => update(i, { movePhase: v / 100 }))),
            fan,
          );
        }
      }
      const parts = stripParts(f);
      const where =
        parts.length > 1
          ? parts.map((p) => 'universe ' + p.universe + ' ch ' + p.address + '–' + (p.address + p.channels - 1)).join(', ')
          : 'Channels ' + f.address + '–' + end;
      card.append(head, grid, el('small', 'cx-note', where + ' · ' + channelCount(f) + ' channels'));
      list.append(card);
    });
    patterns.refresh();
    const clashes = addressClashes(fixtures);
    warn.hidden = !clashes.length;
    warn.textContent = clashes.length ? 'Overlapping addresses: ' + clashes.map((c) => c.join(' and ')).join('; ') + '.' : '';
  }

  map.onclick = (e) => {
    if (selected < 0) return;
    const r = map.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    update(selected, e.altKey && fixtures[selected].layout === 'curve' ? { cx: x, cy: y } : e.shiftKey && fixtures[selected].type === 'strip' ? { x2: x, y2: y } : { x, y });
  };

  function drawMap() {
    const ctx = map.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, map.width, map.height);
    if (program?.width) ctx.drawImage(program, 0, 0, map.width, map.height);
    fixtures.forEach((f, i) => {
      ctx.strokeStyle = i === selected ? '#e8ba7c' : 'rgba(255,255,255,0.8)';
      ctx.lineWidth = i === selected ? 2 : 1;
      const w = f.size * map.width,
        h = f.size * map.height;
      if (f.type === 'strip') {
        ctx.beginPath();
        for (const [x, y] of f.layout ? pixelPlaces(f) : [[f.x, f.y], [f.x2, f.y2]]) ctx.lineTo(x * map.width, y * map.height);
        if (f.layout === 'ring') ctx.closePath();
        ctx.stroke();
        ctx.strokeRect(f.x2 * map.width - 3, f.y2 * map.height - 3, 6, 6);
      }
      ctx.strokeRect(f.x * map.width - w / 2, f.y * map.height - h / 2, w, h);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText(String(i + 1), f.x * map.width + w / 2 + 2, f.y * map.height - h / 2 + 9);
    });
  }

  const sentUniverses = new Set();
  const sequences = mountLightSequences(content, { notify, protocol: () => settings.get('dmx.protocol') });
  mountLedFiles(content, {
    program,
    download,
    notify,
    getStrip: () => (fixtures[selected]?.type === 'strip' ? fixtures[selected] : null),
    place: (patch) => update(selected, patch),
    light(list) {
      mapping = list && { index: selected, list };
      lastTick = -1e9;
    },
    canSend: () => (usb.connected || (settings.get('dmx.enabled') && bridge.available && bridge.lead) ? '' : 'Turn on Send to lights, or connect a USB output, so the LEDs can blink.'),
  });

  async function tick() {
    const v = settings.values();
    const visible = content.isConnected && content.offsetParent !== null;
    if (visible) drawMap();
    if ((!fixtures.length && !sentUniverses.size && !sequences.playing) || !program?.width) return;
    sctx.drawImage(program, 0, 0, sampler.width, sampler.height);
    const pixels = sctx.getImageData(0, 0, sampler.width, sampler.height).data;
    colours = smoothColours(colours, sampleFixtures(fixtures, pixels, sampler.width, sampler.height), v['dmx.smoothing']);
    const running = patterns.layers.some((l) => l.on);
    const shown = running
      ? applyPatterns(fixtures, colours, patterns.layers, { beats: getBeats(), bpm: v['tempo.bpm'], level: getLevel(), maxFlashes: v['safety.limiter'] ? v['safety.maxFlashes'] : 0 })
      : colours;
    if (fixtures.some(isMover)) {
      const brightest = fixtures.some((f) => f.move === 'follow') ? brightestPoint(pixels, sampler.width, sampler.height) : null;
      // Heads glide at least a little, even with colour smoothing off.
      aims = smoothAims(aims, moverAims(fixtures, { brightest, beats: getBeats() }), Math.max(0.5, v['dmx.smoothing']));
    } else aims = [];
    if (identify >= fixtures.length || (identify >= 0 && performance.now() > identifyUntil)) identify = -1;
    if (visible)
      for (const s of list.querySelectorAll('.cx-swatch')) {
        const c = shown[Number(s.dataset.index)]?.[0] || [0, 0, 0];
        s.style.background = 'rgb(' + c.map((x) => Math.round(x)).join(',') + ')';
      }
    const network = v['dmx.enabled'] && bridge.available && bridge.lead && !sending;
    let universes = null;
    if (network || usb.connected || sequences.playing || (visible && monitor.open)) {
      if (!v['dmx.dither']) dither.clear();
      universes = buildUniverses(fixtures, shown, mapping ? 0 : v['dmx.master'], mapping ? mapping.index : identify, aims, { testList: mapping?.list || null, test: testMode, testMs: performance.now() - identifyFrom, dither: v['dmx.dither'] ? dither : null });
      if (!mapping) sequences.mix(universes, performance.now(), v['dmx.master'] * getMaster());
      if (visible && monitor.open) monitor.draw(new Map(universes));
      if (usb.connected) usb.send(new Map(universes), fixtures, v['dmx.fps']);
    }
    if (!network) {
      status.textContent = !v['dmx.enabled']
        ? 'Sending is off.' + (blackedOut ? ' The lights were blacked out.' : '')
        : !bridge.available
          ? 'Bridge not running.'
          : !bridge.lead
            ? 'Another studio tab is sending the lights.'
            : status.textContent;
      return;
    }
    sending = true;
    blackedOut = false;
    try {
      // Receivers can hold their last values after a universe stops arriving.
      const activeUniverses = new Set(universes.keys());
      const retired = [];
      for (const universe of sentUniverses) {
        if (universes.size >= 256) break; // The bridge accepts up to 256 per frame.
        if (activeUniverses.has(universe)) continue;
        universes.set(universe, new Uint8Array(512));
        retired.push(universe);
      }
      const r = await bridge.post('/api/dmx', encodeUniverses(universes), 'application/octet-stream');
      const result = await r.json();
      const sent = new Set(result.sent ?? (result.ok ? universes.keys() : []));
      for (const universe of activeUniverses) {
        if (sent.has(universe)) sentUniverses.add(universe);
      }
      for (const universe of retired) {
        sentUniverses.delete(universe);
        // Failed clears stay queued behind the other retired universes.
        if (!sent.has(universe)) sentUniverses.add(universe);
      }
      status.textContent = result.ok ? 'Sending ' + v['dmx.fps'] + ' times a second.' : result.error;
      if (!result.ok && result.error !== lastError) notify(result.error);
      lastError = result.ok ? '' : result.error;
    } catch {
      status.textContent = 'Could not reach the bridge.';
    }
    sending = false;
    if (releaseAfterSend) release();
  }
  // DMX receivers hold the last frame they got, so stopping the stream would
  // leave every fixture on its last colours. When sending is switched off or
  // the studio closes, one all-zero frame goes to each universe this tab lit.
  function release({ closing = false } = {}) {
    releaseAfterSend = false;
    if (!settings.get('dmx.releaseOnStop')) {
      sentUniverses.clear();
      return false;
    }
    if (!sentUniverses.size || !bridge.available || !bridge.lead) return false;
    if (sending && !closing) {
      // A frame already on its way would light them again; clear after it lands.
      releaseAfterSend = true;
      return false;
    }
    const all = [...sentUniverses].sort((a, b) => a - b);
    sentUniverses.clear();
    // Keep-alive requests are limited to 64 KB, so send at most 100 universes in each.
    for (let i = 0; i < all.length; i += 100) {
      const zeros = new Map(all.slice(i, i + 100).map((u) => [u, new Uint8Array(512)]));
      bridge.postKeepalive('/api/dmx', encodeUniverses(zeros), 'application/octet-stream').catch(() => {});
    }
    blackedOut = true;
    if (!closing) status.textContent = 'Sending is off. The lights were blacked out.';
    return true;
  }
  // Lights follow the studio's frame clock, which keeps running (in a worker)
  // while the studio window is hidden behind a full-screen output. The timer
  // is a fallback for when no frames arrive; browsers slow it to about once a
  // second in hidden windows.
  function due(now) {
    if (now - lastTick < 1000 / settings.get('dmx.fps') - 2) return false;
    lastTick = now;
    return true;
  }
  function frame(now = performance.now()) {
    if (due(now)) tick();
  }
  function schedule() {
    clearInterval(timer);
    timer = setInterval(() => frame(performance.now()), 1000 / settings.get('dmx.fps'));
  }
  settings.subscribe((keys) => {
    if (keys.includes('dmx.fps')) schedule();
    if (keys.includes('dmx.enabled') && !settings.get('dmx.enabled')) release();
  });
  schedule();
  render();
  return {
    frame,
    release,
    // What light number n does now, for the Plan page: its colour, level and
    // where a moving head points in degrees.
    now(n) {
      const f = fixtures[n - 1], c = colours[n - 1]?.[0];
      if (!f || !c) return null;
      const level = Math.max(...c) / 255, aim = aims[n - 1];
      return { level, colour: level ? c.map((v) => v / 255 / level) : [1, 1, 1], ...(aim && { pan: (aim[0] - 0.5) * 540, tilt: (aim[1] - 0.5) * 270 }) };
    },
    get universes() {
      return [...buildUniverses(fixtures, []).keys()];
    },
    /** A cue's order: the name of a light sequence, or off. Resolves to what is wrong, or ''. */
    sequence: (order) => sequences.order(order),
    reload() {
      fixtures = sanitizeFixtures(read(FIXTURES_KEY, []));
      patterns.reload();
      render();
    },
    dispose() {
      clearInterval(timer);
      release({ closing: true });
      usb.dark(fixtures);
    },
  };
}

// ── Projectors (PJ-Link) ─────────────────────────────────────────────────
// The projectors saved on this computer.
export const savedProjectors = () => sanitizeProjectors(read(PROJECTORS_KEY, []));
export function sanitizeProjectors(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 32).flatMap((p, i) =>
    p && typeof p === 'object'
      ? [
          {
            name: typeof p.name === 'string' && p.name.trim() ? p.name.slice(0, 60) : 'Projector ' + (i + 1),
            host: typeof p.host === 'string' ? p.host.trim().slice(0, 120) : '',
            kind: kindOf(p.kind)[0],
            port: Number.isInteger(p.port) && p.port > 0 && p.port < 65536 ? p.port : kindOf(p.kind)[2],
            password: typeof p.password === 'string' ? p.password.slice(0, 32) : '',
          },
        ]
      : [],
  );
}

/** Sends one command to a projector; resolves to { ok, reply, message }. */
export const askProjector = async (bridge, { kind, host, port, password }, command, value) =>
  (await bridge.post('/api/projector', JSON.stringify({ kind, host, port, password, command, value }))).json();

/** A cue's "projector <name>: close shutter", or "projector all: light 60". Resolves to the first problem, or ''. */
export async function runProjectors(bridge, name, words, projectors = savedProjectors()) {
  const order = projectorOrder(words);
  const chosen = name.toLowerCase() === 'all' ? projectors : projectors.filter((p) => p.name.toLowerCase() === name.toLowerCase());
  if (!order) return 'Projectors take on, standby, close shutter, open shutter, input or light.';
  if (!chosen.length) return 'There is no projector called ' + name + '. Add it in Settings, Projectors.';
  const answers = await Promise.all(chosen.map(async (p) => [p, p.host ? await askProjector(bridge, p, ...order) : { ok: false, message: 'it has no address' }]));
  return answers.filter(([, r]) => !r.ok).map(([p, r]) => p.name + ': ' + r.message).join(' ');
}

/** One projector's answers as a badge: { on, tone, text }. */
export function projectorState(power, errors, lamp) {
  if (!power.ok) return { on: false, tone: 'warn', text: power.message };
  const faults = errors?.ok && errors.message !== 'No errors' ? errors.message : '';
  return {
    on: power.message === 'On' || power.message === 'Warming up',
    tone: faults ? 'warn' : 'ok',
    text: [power.message, faults, lamp?.ok && lamp.message].filter(Boolean).join(' · '),
  };
}

export function mountProjectors(content, { bridge, notify }) {
  let projectors = sanitizeProjectors(read(PROJECTORS_KEY, []));
  const save = () => write(PROJECTORS_KEY, projectors);
  const toolbar = el('div', 'cx-toolbar');
  const add = button('Add projector');
  const allLabel = el('span', 'cx-note', 'All projectors:');
  const all = [
    ['powerOn', 'Power on'],
    ['powerOff', 'Standby'],
    ['shutterClose', 'Close shutter'],
    ['shutterOpen', 'Open shutter'],
  ].map(([cmd, label]) => {
    const b = button(label);
    b.onclick = () => projectors.forEach((p, i) => send(i, cmd));
    return b;
  });
  toolbar.append(add, allLabel, ...all);
  // The dashboard: asks every projector how it is, now or every half minute.
  const check = button('Check all');
  check.id = 'projectors-check';
  const watch = el('input');
  watch.type = 'checkbox';
  watch.id = 'projectors-watch';
  watch.checked = read(WATCH_KEY, false) === true;
  const watchLabel = el('label', 'cx-note');
  watchLabel.append(watch, ' Check every 30 seconds');
  const summary = el('span', 'cx-note');
  summary.id = 'projectors-summary';
  summary.setAttribute('role', 'status');
  const board = el('div', 'cx-toolbar');
  board.append(check, watchLabel, summary);
  const list = el('div', 'cx-projectors');
  content.append(toolbar, board, list);
  let states = [],
    checking = false;
  async function ask(p, command) {
    return askProjector(bridge, p, command);
  }
  async function checkAll() {
    if (checking) return;
    if (!bridge.available) return void (summary.textContent = NOT_RUNNING);
    checking = true;
    check.disabled = true;
    const asked = projectors;
    const next = await Promise.all(
      asked.map(async (p) => {
        if (!p.host) return null;
        try {
          const power = await ask(p, 'power');
          if (!power.ok) return projectorState(power);
          return projectorState(power, await ask(p, 'errors'), await ask(p, 'lamp'));
        } catch {
          return projectorState({ ok: false, message: 'Could not reach the bridge.' });
        }
      }),
    );
    checking = false;
    check.disabled = false;
    // Projectors were added or removed meanwhile: these answers no longer line up.
    if (asked !== projectors) return;
    // Only what is new is worth interrupting for.
    next.forEach((s, i) => s?.tone === 'warn' && states[i]?.text !== s.text && notify(asked[i].name + ': ' + s.text));
    states = next;
    paintStates();
  }
  function paintStates() {
    states.forEach((s, i) => {
      const badge = list.querySelector('[data-state="' + i + '"]');
      if (!badge) return;
      badge.textContent = s ? s.text : '';
      badge.dataset.tone = s?.tone || '';
    });
    const known = states.filter(Boolean);
    const bad = known.filter((s) => s.tone === 'warn').length;
    summary.textContent = known.length ? known.filter((s) => s.on).length + ' of ' + known.length + ' on, ' + (bad ? bad + ' need attention.' : 'no faults.') : '';
  }
  check.onclick = checkAll;
  watch.onchange = () => {
    write(WATCH_KEY, watch.checked);
    if (watch.checked) checkAll();
  };
  setInterval(() => watch.checked && bridge.available && bridge.lead && checkAll(), 30000);

  async function send(i, command, value) {
    const p = projectors[i];
    const out = list.querySelector('[data-out="' + i + '"]');
    if (!bridge.available) return notify(NOT_RUNNING);
    if (!p?.host) return notify('Enter the address of ' + (p?.name || 'the projector') + ' first.');
    if (out) out.textContent = 'Asking…';
    try {
      const result = await askProjector(bridge, p, command, value);
      if (out) {
        out.textContent = result.message;
        out.dataset.tone = result.ok ? 'ok' : 'warn';
      }
      if (!result.ok) notify(p.name + ': ' + result.message);
    } catch {
      if (out) out.textContent = 'Could not reach the bridge.';
    }
  }
  add.onclick = () => {
    projectors.push({ name: 'Projector ' + (projectors.length + 1), host: '', port: 4352, password: '' });
    save();
    render();
  };
  function render() {
    list.replaceChildren();
    if (!projectors.length)
      list.append(el('p', 'cx-note', 'Add a network projector. Most speak PJ-Link; choose its maker instead to set the light level too, or when PJ-Link is missing.'));
    projectors.forEach((p, i) => {
      const row = el('div', 'cx-projector');
      const input = (key, label, type = 'text', width) => {
        const f = el('input');
        Object.assign(f, { type, value: p[key], placeholder: label, spellcheck: false, autocomplete: 'off' });
        if (width) f.style.width = width;
        f.setAttribute('aria-label', label);
        f.onchange = () => {
          projectors[i] = { ...projectors[i], [key]: type === 'number' ? f.valueAsNumber : type === 'password' ? f.value : f.value.trim() };
          projectors = sanitizeProjectors(projectors);
          save();
        };
        return f;
      };
      const fields = el('div', 'cx-projector-fields');
      const kind = el('select');
      for (const [id, label] of PROJECTOR_KINDS) kind.append(new Option(label, id));
      kind.value = p.kind;
      kind.setAttribute('aria-label', 'Control protocol');
      kind.onchange = () => {
        projectors = sanitizeProjectors(projectors.map((q, k) => (k === i ? { ...q, kind: kind.value, port: kindOf(kind.value)[2] } : q)));
        states[i] = null;
        save();
        render();
      };
      fields.append(
        input('name', 'Name'),
        kind,
        input('host', 'IP address'),
        input('port', 'Port', 'number', '84px'),
        input('password', p.kind === 'panasonic' ? 'Password, or name:password' : 'Password (if set)', 'password'),
      );
      const actions = el('div', 'cx-projector-actions');
      for (const [cmd, label] of [
        ['powerOn', 'On'],
        ['powerOff', 'Standby'],
        ['shutterClose', 'Close shutter'],
        ['shutterOpen', 'Open shutter'],
        ['power', 'Status'],
        ['errors', 'Errors'],
        ['lamp', 'Lamp hours'],
      ]) {
        const b = button(label);
        b.onclick = () => send(i, cmd);
        actions.append(b);
      }
      const inputSel = el('input');
      Object.assign(inputSel, { type: 'text', placeholder: kindOf(p.kind)[3], maxLength: 60, size: 18 });
      inputSel.setAttribute('aria-label', 'Input number');
      const setInput = button('Switch input');
      setInput.onclick = () => send(i, 'setInput', inputSel.value.trim());
      const remove = button('Remove', 'text-button');
      remove.onclick = () => {
        projectors = projectors.filter((_, k) => k !== i);
        states.splice(i, 1);
        save();
        render();
      };
      if (DIMMABLE.has(p.kind)) {
        const level = el('input');
        Object.assign(level, { type: 'range', min: 0, max: 100, step: 1, value: 100, title: 'Light level' });
        level.setAttribute('aria-label', p.name + ' light level');
        level.onchange = () => send(i, 'light', level.valueAsNumber);
        const label = el('label', 'cx-note', 'Light level ');
        label.append(level);
        actions.append(label);
      }
      actions.append(inputSel, setInput, remove);
      const out = el('output', 'cx-out');
      out.dataset.out = i;
      const badge = el('span', 'cx-out');
      badge.dataset.state = i;
      row.append(badge, fields, actions, out);
      list.append(row);
    });
    paintStates();
  }
  render();
  return { reload: () => ((projectors = sanitizeProjectors(read(PROJECTORS_KEY, []))), render()) };
}
