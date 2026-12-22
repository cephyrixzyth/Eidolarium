// Control recorder: keeps the moves that come in from MIDI, OSC, a phone or a
// lighting desk, and plays them back in time. Takes are saved with the show, and
// a take can start with a cue.

export const MAX_TAKES = 12;
export const MAX_EVENTS = 6000; // All takes together, so a show stays small enough to save.
export const MAX_MS = 60 * 60 * 1000;
const THIN_MS = 25;
const TYPES = new Set(['action', 'cue', 'song', 'stage', 'scene', 'macro', 'set', 'text', 'param', 'color', 'overlay', 'tempo', 'clip', 'beat', 'midi']);
export const TAKE_ID = /^m[a-z0-9]{6,16}$/;

function cleanCommand(cmd) {
  if (!cmd || typeof cmd !== 'object' || !TYPES.has(cmd.type)) return null;
  const out = { type: cmd.type };
  for (const [k, v] of Object.entries(cmd).slice(0, 12)) {
    if (k === 'type' || k === 'source' || k === 'kind') continue;
    if (k === 'bytes') {
      if (!Array.isArray(v) || v.length > 3 || !v.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) return null;
      out.bytes = [...v];
    } else if (v === null || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 400)) out[k] = v;
    else if (Number.isFinite(v)) out[k] = Math.round(v * 10000) / 10000;
  }
  return out.type === 'midi' && !out.bytes ? null : out;
}

export function validateMoves(raw) {
  let room = MAX_EVENTS;
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_TAKES).flatMap((t) => {
    if (!t || typeof t !== 'object' || !TAKE_ID.test(t.id) || seen.has(t.id) || !Array.isArray(t.events)) return [];
    seen.add(t.id);
    let last = 0;
    const events = t.events.slice(0, room).flatMap((e) => {
      const cmd = Array.isArray(e) && Number.isFinite(e[0]) ? cleanCommand(e[1]) : null;
      if (!cmd) return [];
      last = Math.min(MAX_MS, Math.max(last, Math.round(e[0])));
      return [[last, cmd]];
    });
    room -= events.length;
    return [{
      id: t.id,
      name: String(t.name || 'Take').trim().slice(0, 60) || 'Take',
      length: Math.min(MAX_MS, Math.max(last, Number(t.length) || 0, 100)),
      ...(t.loop === true && { loop: true }),
      events,
    }];
  });
}

/** What a command moves, so fast moves of one control can be thinned; '' for things that must all be kept. */
const moves = (c) =>
  c.type === 'set' ? 'set ' + c.target
  : c.type === 'macro' ? 'macro ' + c.index
  : c.type === 'param' ? 'param ' + c.index + (c.axis || '')
  : c.type === 'midi' && (c.bytes[0] & 0xf0) === 0xb0 ? 'cc ' + c.bytes[0] + ' ' + c.bytes[1]
  : '';

export function createMoves({ play, now = () => performance.now(), room = () => MAX_EVENTS, onChange = () => {} }) {
  let recording = null;
  const running = new Map(); // take id -> { take, from, next }
  return {
    get recording() {
      return !!recording;
    },
    get full() {
      return !!recording && recording.events.length >= recording.room;
    },
    isRunning: (id) => running.has(id),
    record() {
      recording = { from: now(), events: [], last: new Map(), room: room() };
      onChange();
    },
    /** Every incoming command goes through here; it is only kept while recording. */
    hear(cmd) {
      if (!recording || this.full) return;
      const clean = cleanCommand(cmd);
      if (!clean) return;
      const at = Math.round(now() - recording.from);
      const key = moves(clean);
      const before = key && recording.last.get(key);
      if (before && at - before[0] < THIN_MS) before[1] = clean;
      else {
        const event = [at, clean];
        recording.events.push(event);
        if (key) recording.last.set(key, event);
      }
    },
    /** Ends the recording: a new take, or null when nothing came in. */
    stop(name) {
      const r = recording;
      recording = null;
      onChange();
      if (!r?.events.length) return null;
      const id = 'm' + Math.random().toString(36).slice(2, 12).padEnd(8, '0');
      return validateMoves([{ id, name, length: now() - r.from, events: r.events }])[0];
    },
    start(take) {
      running.set(take.id, { take, from: now(), next: 0 });
      onChange();
    },
    halt(id) {
      if (id === undefined ? running.size : running.has(id)) {
        if (id === undefined) running.clear();
        else running.delete(id);
        onChange();
      }
    },
    tick() {
      for (const [id, r] of running) {
        const at = now() - r.from;
        while (r.next < r.take.events.length && r.take.events[r.next][0] <= at) play(r.take.events[r.next++][1]);
        if (at < r.take.length) continue;
        if (r.take.loop) {
          // Keep the loop's own length, but never replay a long pause at once.
          r.from = at < 2 * r.take.length ? r.from + r.take.length : now();
          r.next = 0;
        } else {
          running.delete(id);
          onChange();
        }
      }
    },
  };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

/** `getCues()` lists [{ name, moves }]; `linkCue(index or -1, take id)` ties a take to a cue. */
export function mountMoves({ host, moves: engine, getTakes, change, getCues, linkCue, notify = () => {} }) {
  const recordBtn = el('button', { type: 'button', className: 'secondary', id: 'moves-record', textContent: 'Record' });
  const list = el('div', { className: 'seq-tracks', id: 'moves-list' });
  host.append(
    el('section', { className: 'panel seq-panel', id: 'moves-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Control recorder' }), el('div', { className: 'seq-tools' }, recordBtn)),
      el('p', { className: 'notes-empty', textContent: 'Records what MIDI controllers, OSC, phones and a lighting desk do, and plays it back by hand or with a cue.' }),
      list),
  );
  recordBtn.onclick = () => {
    if (!engine.recording) {
      if (getTakes().length >= MAX_TAKES) return notify('A show holds ' + MAX_TAKES + ' takes. Delete one first.');
      if (getTakes().reduce((n, t) => n + t.events.length, 0) >= MAX_EVENTS) return notify('The takes in this show are full. Delete one first.');
      engine.halt();
      return engine.record();
    }
    const full = engine.full;
    const take = engine.stop('Take ' + (getTakes().length + 1));
    if (!take) return notify('Nothing came in from a controller, so there is no take.');
    if (full) notify('The takes in this show are full, so the end of this one is missing.');
    change([...getTakes(), take]);
    render();
  };
  function render() {
    recordBtn.textContent = engine.recording ? 'Stop recording' : 'Record';
    recordBtn.setAttribute('aria-pressed', String(engine.recording));
    list.replaceChildren(
      ...getTakes().map((take, i) => {
        const edit = (patch) => {
          change(getTakes().map((t, k) => (k === i ? { ...t, ...patch } : t)));
          render();
        };
        const on = engine.isRunning(take.id);
        const play = el('button', { type: 'button', className: 'secondary', textContent: on ? 'Stop' : 'Play' });
        play.setAttribute('aria-label', (on ? 'Stop ' : 'Play ') + take.name);
        play.onclick = () => (on ? engine.halt(take.id) : engine.start(take));
        const name = el('input', { type: 'text', value: take.name, maxLength: 60, ariaLabel: 'Take name' });
        name.onchange = () => edit({ name: name.value.trim() || take.name });
        const loop = el('input', { type: 'checkbox', checked: !!take.loop });
        loop.onchange = () => edit({ loop: loop.checked || undefined });
        const cue = el('select', { ariaLabel: take.name + ' starts with' });
        const cues = getCues();
        cue.append(new Option('Start by hand', '-1'), ...cues.map((c, k) => new Option('With cue ' + (k + 1) + (c.name ? ': ' + c.name : ''), k)));
        cue.value = String(cues.findIndex((c) => c.moves === take.id));
        cue.onchange = () => linkCue(Number(cue.value), take.id);
        const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Delete' });
        remove.setAttribute('aria-label', 'Delete ' + take.name);
        remove.onclick = () => {
          engine.halt(take.id);
          linkCue(-1, take.id);
          change(getTakes().filter((_, k) => k !== i));
          render();
        };
        return el('div', { className: 'seq-head' }, play, name, el('span', { className: 'cx-note', textContent: (take.length / 1000).toFixed(1) + ' s, ' + take.events.length + (take.events.length === 1 ? ' move' : ' moves') }),
          el('label', { className: 'seq-glide' }, loop, ' Loop'), cue, remove);
      }),
    );
  }
  render();
  return { render };
}
