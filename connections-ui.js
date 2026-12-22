// Settings panels for the control bridge: connection status and the phone
// remote address, DMX light fixtures, and PJ-Link projectors.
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
  sampleFixtures,
  sanitizeFixtures,
  smoothAims,
  smoothColours,
} from './dmx.js';

export const PROJECTORS_KEY = 'eidolarium.projectors.v1';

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
  'The control bridge is not running. Start Eidolarium with launch.py (or the Launch Eidolarium shortcut) on this computer, then reload.';

// The phone remote's address with the PIN in the hash, so scanning pairs it.
export function pairingUrl(address, pin) {
  return pin ? address.replace(/#.*$/, '') + '#pin=' + encodeURIComponent(pin) : address;
}
let qrModule = null;
const qrCache = new Map();
export async function qrSvg(text) {
  if (qrCache.has(text)) return qrCache.get(text);
  qrModule ||= import('./vendor/qrcode-generator-2.0.4.js');
  const { default: qrcode } = await qrModule;
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const svg = code.createSvgTag({ cellSize: 3, margin: 3, scalable: true });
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
      ...['ndi', 'spout', 'syphon'].map((k) => (video[k]?.enabled ? video[k].error : '')),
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
  if (!sync.connected) {
    const seen = sync.devices?.length ? sync.devices.length + ' players seen, none playing' : 'listening for Pioneer players';
    return ['Pro DJ Link: ' + seen];
  }
  return ['Pro DJ Link: following player ' + sync.player + bpm];
}
export function videoParts(video) {
  if (!video) return [];
  const out = [];
  for (const [key, label] of [['ndi', 'NDI'], ['spout', 'Spout'], ['syphon', 'Syphon']]) {
    const o = video[key];
    if (!o?.enabled || o.error) continue;
    const who = key === 'ndi' ? (o.receivers === 1 ? '1 receiver' : o.receivers + ' receivers') : o.receivers ? 'in use' : 'ready';
    out.push(label + ' "' + video.name + '": ' + (video.receiving ? who : 'waiting for frames'));
  }
  return out;
}

// ── Lights ───────────────────────────────────────────────────────────────
export function mountLights(content, { settings, bridge, program, notify, getBeats = () => 0 }) {
  let fixtures = sanitizeFixtures(read(FIXTURES_KEY, []));
  let colours = [],
    aims = [],
    selected = fixtures.length ? 0 : -1,
    identify = -1,
    identifyUntil = 0,
    timer = 0,
    sending = false,
    lastTick = -1e9,
    lastError = '',
    releaseAfterSend = false,
    blackedOut = false;
  const save = () => write(FIXTURES_KEY, fixtures);

  const toolbar = el('div', 'cx-toolbar');
  const addLight = button('Add light');
  const addStrip = button('Add LED strip');
  const addMover = button('Add moving head');
  const status = el('span', 'cx-note');
  toolbar.append(addLight, addStrip, addMover, status);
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
  map.title = 'Click to place the selected light. Shift-click sets the far end of a strip.';
  map.setAttribute('aria-label', 'Picture with light positions');
  const list = el('div', 'cx-fixtures');
  layout.append(map, list);
  const warn = el('p', 'cx-error');
  warn.hidden = true;
  content.append(toolbar, adapters, layout, warn);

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
        identifyUntil = performance.now() + 2000;
      };
      const remove = button('Remove', 'text-button');
      remove.onclick = () => {
        fixtures.splice(i, 1);
        if (identify === i) identify = -1;
        else if (identify > i) identify--;
        selected = Math.min(selected, fixtures.length - 1);
        save();
        render();
      };
      head.append(swatch, name, ident, remove);
      const end = f.address + channelCount(f) - 1;
      const grid = el('div', 'cx-fixture-grid');
      grid.append(
        field('Type', selectInput(FIXTURE_TYPES.map(([v, l]) => [v, l]), f.type, (type) => update(i, { type }))),
        field('Universe', numberInput(f.universe, 0, 32767, 1, (universe) => update(i, { universe }))),
        field('Start address', numberInput(f.address, 1, 512, 1, (address) => update(i, { address }))),
        field('Colour order', selectInput(ORDERS, f.order, (order) => update(i, { order }))),
        field('Sample size %', numberInput(Math.round(f.size * 100), 1, 100, 1, (s) => update(i, { size: s / 100 }))),
      );
      if (f.type === 'strip') grid.append(field('Pixels', numberInput(f.count, 1, MAX_STRIP, 1, (count) => update(i, { count }))));
      if (isMover(f)) {
        const pct = (v) => Math.round(v * 100);
        grid.append(
          field('Movement', selectInput(MOVES, f.move, (move) => update(i, { move }))),
          field('Pan from %', numberInput(pct(f.panMin), 0, 100, 1, (v) => update(i, { panMin: v / 100 }))),
          field('Pan to %', numberInput(pct(f.panMax), 0, 100, 1, (v) => update(i, { panMax: v / 100 }))),
          field('Tilt from %', numberInput(pct(f.tiltMin), 0, 100, 1, (v) => update(i, { tiltMin: v / 100 }))),
          field('Tilt to %', numberInput(pct(f.tiltMax), 0, 100, 1, (v) => update(i, { tiltMax: v / 100 }))),
        );
      }
      const parts = stripParts(f);
      const where =
        parts.length > 1
          ? parts.map((p) => 'universe ' + p.universe + ' ch ' + p.address + '–' + (p.address + p.channels - 1)).join(', ')
          : 'Channels ' + f.address + '–' + end;
      card.append(head, grid, el('small', 'cx-note', where + ' · ' + channelCount(f) + ' channels'));
      list.append(card);
    });
    const clashes = addressClashes(fixtures);
    warn.hidden = !clashes.length;
    warn.textContent = clashes.length ? 'Overlapping addresses: ' + clashes.map((c) => c.join(' and ')).join('; ') + '.' : '';
  }

  map.onclick = (e) => {
    if (selected < 0) return;
    const r = map.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    update(selected, e.shiftKey && fixtures[selected].type === 'strip' ? { x2: x, y2: y } : { x, y });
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
        ctx.moveTo(f.x * map.width, f.y * map.height);
        ctx.lineTo(f.x2 * map.width, f.y2 * map.height);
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

  async function tick() {
    const v = settings.values();
    const visible = content.isConnected && content.offsetParent !== null;
    if (visible) drawMap();
    if ((!fixtures.length && !sentUniverses.size) || !program?.width) return;
    sctx.drawImage(program, 0, 0, sampler.width, sampler.height);
    const pixels = sctx.getImageData(0, 0, sampler.width, sampler.height).data;
    colours = smoothColours(colours, sampleFixtures(fixtures, pixels, sampler.width, sampler.height), v['dmx.smoothing']);
    if (fixtures.some(isMover)) {
      const brightest = fixtures.some((f) => f.move === 'follow') ? brightestPoint(pixels, sampler.width, sampler.height) : null;
      // Heads glide at least a little, even with colour smoothing off.
      aims = smoothAims(aims, moverAims(fixtures, { brightest, beats: getBeats() }), Math.max(0.5, v['dmx.smoothing']));
    } else aims = [];
    if (identify >= fixtures.length || (identify >= 0 && performance.now() > identifyUntil)) identify = -1;
    if (visible)
      for (const s of list.querySelectorAll('.cx-swatch')) {
        const c = colours[Number(s.dataset.index)]?.[0] || [0, 0, 0];
        s.style.background = 'rgb(' + c.map((x) => Math.round(x)).join(',') + ')';
      }
    if (!v['dmx.enabled'] || !bridge.available || !bridge.lead || sending) {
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
      const universes = buildUniverses(fixtures, colours, v['dmx.master'], identify, aims);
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
    reload() {
      fixtures = sanitizeFixtures(read(FIXTURES_KEY, []));
      render();
    },
    dispose() {
      clearInterval(timer);
      release({ closing: true });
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
            port: Number.isInteger(p.port) && p.port > 0 && p.port < 65536 ? p.port : 4352,
            password: typeof p.password === 'string' ? p.password.slice(0, 32) : '',
          },
        ]
      : [],
  );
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
  const list = el('div', 'cx-projectors');
  content.append(toolbar, list);

  async function send(i, command, value) {
    const p = projectors[i];
    const out = list.querySelector('[data-out="' + i + '"]');
    if (!bridge.available) return notify(NOT_RUNNING);
    if (!p?.host) return notify('Enter the address of ' + (p?.name || 'the projector') + ' first.');
    if (out) out.textContent = 'Asking…';
    try {
      const r = await bridge.post('/api/pjlink', JSON.stringify({ host: p.host, port: p.port, password: p.password, command, value }));
      const result = await r.json();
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
      list.append(el('p', 'cx-note', 'Add a projector that supports PJ-Link (most network projectors from Epson, Panasonic, NEC, Sony, Optoma and others).'));
    projectors.forEach((p, i) => {
      const row = el('div', 'cx-projector');
      const input = (key, label, type = 'text', width) => {
        const f = el('input');
        Object.assign(f, { type, value: p[key], placeholder: label, spellcheck: false, autocomplete: 'off' });
        if (width) f.style.width = width;
        f.setAttribute('aria-label', label);
        f.onchange = () => {
          projectors[i] = { ...projectors[i], [key]: type === 'number' ? f.valueAsNumber : f.value };
          projectors = sanitizeProjectors(projectors);
          save();
        };
        return f;
      };
      const fields = el('div', 'cx-projector-fields');
      fields.append(
        input('name', 'Name'),
        input('host', 'IP address'),
        input('port', 'Port', 'number', '84px'),
        input('password', 'PJ-Link password (if set)', 'password'),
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
      Object.assign(inputSel, { type: 'text', placeholder: 'Input (31 = HDMI 1)', maxLength: 2, size: 14 });
      inputSel.setAttribute('aria-label', 'Input number');
      const setInput = button('Switch input');
      setInput.onclick = () => send(i, 'setInput', inputSel.value.trim());
      const remove = button('Remove', 'text-button');
      remove.onclick = () => {
        projectors.splice(i, 1);
        save();
        render();
      };
      actions.append(inputSel, setInput, remove);
      const out = el('output', 'cx-out');
      out.dataset.out = i;
      row.append(fields, actions, out);
      list.append(row);
    });
  }
  render();
  return { reload: () => ((projectors = sanitizeProjectors(read(PROJECTORS_KEY, []))), render()) };
}
