// What the studio sends out: MIDI from this browser, OSC from the launcher, and orders
// to devices. The panel "Signals sent" shows it, to see what a cue or a light really got.
import { uiLocale } from './languages.js';
import { describeMidi, midiKey } from './signal-monitor.js';
import { inSight } from './time-left.js';

/** Cue sends that leave the studio other than by OSC and MIDI. */
export const OUTWARD = new Set(['mqtt', 'camera', 'obs', 'device', 'projector']);
const MERGE = 1000; // ms in which repeats of the same message become one line

/** Entries { way, text, to, time, count, clock }, the newest first. */
export function createSentLog({ limit = 200, now = Date.now } = {}) {
  let entries = [],
    revision = 0;
  return {
    push({ way, text, to = '', key = text, clock = false, time = now() }) {
      const id = way + '\n' + to + '\n' + key,
        same = entries.findIndex((e) => e.id === id && time - e.time < MERGE);
      const count = same < 0 ? 1 : entries[same].count + 1;
      if (same >= 0) entries.splice(same, 1);
      entries.unshift({ id, way, text, to, time, count, clock });
      if (entries.length > limit) {
        // The clock runs all the time; it must not push out what matters.
        const old = entries.findLastIndex((e) => e.clock);
        entries.splice(old >= 0 ? old : entries.length - 1, 1);
      }
      revision++;
    },
    clear() {
      entries = [];
      revision++;
    },
    get entries() {
      return entries;
    },
    get revision() {
      return revision;
    },
  };
}
export const sentLog = createSentLog();

/** Notes everything that goes to the outputs of a MIDI access. Returns the access. */
export function watchMidiOut(access, log = sentLog) {
  const watched = new WeakSet();
  const watch = () => {
    for (const out of access.outputs?.values() || []) {
      if (watched.has(out)) continue;
      watched.add(out);
      const send = out.send;
      out.send = function (bytes, at) {
        send.call(out, bytes, at);
        // Real-time bytes and timecode are the clock; the rest is a message.
        log.push({ way: 'MIDI', text: bytes[0] === 0xf0 ? 'System exclusive, ' + bytes.length + ' bytes' : describeMidi(bytes), to: out.name || 'MIDI output', key: midiKey(bytes), clock: bytes[0] >= 0xf8 || bytes[0] === 0xf1 });
      };
    }
  };
  watch();
  access.addEventListener?.('statechange', watch);
  return access;
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const WAYS = [
  ['', 'Everything'],
  ['MIDI', 'MIDI'],
  ['OSC', 'OSC'],
  ['device', 'Devices'],
];
export function mountSent(host, { log, getSent }) {
  const way = el('select', { id: 'sent-way', ariaLabel: 'Which signals' }, ...WAYS.map(([v, l]) => new Option(l, v))),
    clock = el('input', { type: 'checkbox', id: 'sent-clock' }),
    hold = el('button', { type: 'button', className: 'secondary', textContent: 'Pause', id: 'sent-hold' }),
    clear = el('button', { type: 'button', className: 'text-button', textContent: 'Clear', id: 'sent-clear' });
  hold.setAttribute('aria-pressed', 'false');
  const none = el('p', { className: 'notes-empty', textContent: 'Nothing has been sent yet. MIDI, OSC and orders to devices show here as they leave.' }),
    list = el('ol', { className: 'sent-list', id: 'sent-list' });
  const panel = el('section', { className: 'panel seq-panel', id: 'sent-panel' },
    el('div', { className: 'panel-title' }, el('h2', { textContent: 'Signals sent' }), el('div', { className: 'seq-tools' }, way, el('label', {}, clock, ' Clock and timecode too'), hold, clear)), none, list);
  host.append(panel);
  let shown = -1,
    since = null,
    asking = false;
  const held = () => hold.getAttribute('aria-pressed') === 'true';
  function draw() {
    if (held() || shown === log.revision) return;
    shown = log.revision;
    const some = log.entries.filter((e) => (!way.value || e.way === way.value) && (clock.checked || !e.clock)).sort((a, b) => b.time - a.time).slice(0, 100);
    none.hidden = some.length > 0;
    list.replaceChildren(
      ...some.map((e) =>
        el('li', {}, el('time', { textContent: new Date(e.time).toLocaleTimeString(uiLocale(), { hour12: false }) }), el('span', { textContent: e.text + (e.count > 1 ? ' ×' + e.count : '') }), el('small', { textContent: (e.way === 'device' ? '' : e.way + ' to ') + e.to })),
      ),
    );
  }
  // The launcher sends the OSC, so it is asked for it, but only while somebody looks.
  async function ask() {
    if (asking || held()) return;
    asking = true;
    try {
      const r = await getSent(since ?? 0);
      if (r) {
        since = r.last;
        for (const m of r.sent) log.push({ way: 'OSC', text: [m.address, ...m.args].join(' '), to: m.to, key: m.address, time: m.time * 1000 });
      }
    } catch {
      /* Asked again soon. */
    }
    asking = false;
  }
  const again = () => {
    shown = -1;
    draw();
  };
  way.onchange = clock.onchange = again;
  hold.onclick = () => {
    hold.setAttribute('aria-pressed', String(!held()));
    hold.textContent = held() ? 'Go on' : 'Pause';
    again();
  };
  clear.onclick = () => {
    log.clear();
    again();
  };
  const timer = setInterval(async () => {
    if (!inSight(panel)) return;
    await ask();
    draw();
  }, 400);
  return { dispose: () => clearInterval(timer) };
}
