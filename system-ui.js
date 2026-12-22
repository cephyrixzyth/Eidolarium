// Settings › This computer: processor, memory and graphics load over the last
// two minutes, what the browser lets the studio use, the offline copy, and a
// test for the alerts.
import { formatBytes } from './storage-health.js';

const PERMISSIONS = [
  ['microphone', 'Microphone', 'Live sound'],
  ['camera', 'Camera', 'Live video, masks and tracking'],
  ['midi', 'MIDI', 'Controllers and note triggers'],
  ['window-management', 'Screens', 'Output windows on the right screen'],
  ['screen-wake-lock', 'Keep awake', 'Stops the screen going to sleep'],
  ['persistent-storage', 'Lasting storage', 'Shows and clips are not cleared by the browser'],
];
const STATES = { granted: 'Allowed', denied: 'Blocked in the browser', prompt: 'Asks when needed' };
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/** What each permission stands at: [label, use, state text]. */
export async function permissionRows(permissions = globalThis.navigator?.permissions) {
  return Promise.all(
    PERMISSIONS.map(async ([name, label, use]) => {
      const state = await permissions?.query({ name }).then((p) => p.state, () => '');
      return [label, use, STATES[state] || 'This browser does not say'];
    }),
  );
}
/** The rows of figures for one reading of /api/computer: [label, share 0-1, text]. */
export function computerRows(c) {
  const rows = [];
  if (Number.isFinite(c.cpu)) rows.push(['Processor', c.cpu / 100, Math.round(c.cpu) + '%']);
  if (c.memory?.total) rows.push(['Memory', c.memory.used / c.memory.total, formatBytes(c.memory.used) + ' of ' + formatBytes(c.memory.total)]);
  for (const g of c.graphics || []) {
    if (Number.isFinite(g.load)) rows.push([g.name, g.load / 100, Math.round(g.load) + '%' + (Number.isFinite(g.celsius) ? ', ' + g.celsius + ' °C' : '')]);
    if (g.total) rows.push([g.name + ' memory', g.used / g.total, formatBytes(g.used) + ' of ' + formatBytes(g.total)]);
  }
  if (c.disk?.total) rows.push(['Disk', 1 - c.disk.free / c.disk.total, formatBytes(c.disk.free) + ' free']);
  return rows;
}

export function mountSystem(host, { bridge, settings, frames, notify }) {
  const note = el('p', 'hint'),
    list = el('div', 'system-rows'),
    perms = el('ul', 'system-permissions'),
    row = el('div', 'ws-buttons'),
    test = el('button', 'secondary', 'Send a test alert'),
    offline = el('p', 'hint');
  test.type = 'button';
  row.append(test);
  host.append(note, list, el('h4', null, 'What the browser allows'), perms, offline, row);
  test.onclick = async () => {
    if (!settings.get('alerts.url')) return notify('Enter an address under Alerts first.');
    test.disabled = true;
    try {
      const r = await (await bridge.post('/api/alert-test', '{}')).json();
      notify(r.ok ? 'The test alert was sent.' : r.error);
    } catch {
      notify('The launcher did not answer.');
    }
    test.disabled = false;
  };
  const past = new Map(); // label -> shares, oldest first
  const items = new Map(); // label -> { box, text, canvas }
  function paint(rows) {
    for (const [label, share, text] of rows) {
      let it = items.get(label);
      if (!it) {
        it = { box: el('div', 'system-row'), text: el('span'), canvas: el('canvas') };
        Object.assign(it.canvas, { width: 240, height: 32 });
        it.canvas.setAttribute('aria-hidden', 'true');
        it.box.append(el('strong', null, label), it.canvas, it.text);
        items.set(label, it);
        list.append(it.box);
      }
      it.text.textContent = text;
      const line = past.get(label) || [];
      past.set(label, line);
      line.push(Math.min(1, Math.max(0, share)));
      if (line.length > 60) line.shift();
      const g = it.canvas.getContext('2d');
      g.clearRect(0, 0, 240, 32);
      g.fillStyle = getComputedStyle(it.box).getPropertyValue('--accent') || '#e8b870';
      line.forEach((v, i) => g.fillRect(240 - (line.length - i) * 4, 32 - v * 32, 3, Math.max(1, v * 32)));
    }
    for (const [label, it] of items)
      if (!rows.some((r) => r[0] === label)) {
        it.box.remove();
        items.delete(label);
      }
  }
  const visible = () => !document.hidden && host.getClientRects().length > 0;
  let busy = false;
  async function tick() {
    if (busy || !visible()) return;
    busy = true;
    const f = frames();
    const rows = [['Program', Math.min(1, f.fps / 60), Math.round(f.fps) + ' frames a second, longest gap ' + Math.round(f.worstMs) + ' ms']];
    if (bridge.available) {
      try {
        const c = await (await fetch('/api/computer', { cache: 'no-store' })).json();
        rows.push(...computerRows(c));
        note.textContent = 'The last two minutes. Graphics cards from NVIDIA only.' + (c.alerts ? ' The last alert failed: ' + c.alerts : '');
      } catch {
        note.textContent = 'The launcher did not answer.';
      }
    } else note.textContent = 'Processor and memory need the studio to run from launch.py.';
    paint(rows);
    busy = false;
  }
  async function permissions() {
    perms.replaceChildren(...(await permissionRows()).map(([label, use, state]) => el('li', null, label + ': ' + state + '. ' + use + '.')));
    const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
    offline.textContent = reg ? 'This browser keeps a copy of the studio, so it opens without the launcher.' : '';
  }
  new IntersectionObserver((e) => {
    if (e.at(-1).isIntersecting) {
      permissions();
      tick();
    }
  }).observe(host);
  setInterval(tick, 2000);
}
