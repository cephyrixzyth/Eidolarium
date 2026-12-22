// Scripts: small programs in the show that react to cues, beats, sounds, live
// data and time, and work the studio through the same checked commands a remote
// uses. Each runs in a frame without network or storage (script-sandbox.js) and
// is stopped when it hangs. A script of a show from elsewhere never starts
// by itself: only code you ran on this computer before may start with the show.

export const MAX_SCRIPTS = 16;
export const MAX_CODE = 20_000;
const TRUST_KEY = 'eidolarium.trusted-scripts.v1';
const HANG_MS = 2500;
// Commands one script may send in a second; the rest are dropped.
const MOST_COMMANDS = 240;
const ID = /^s[a-z0-9]{6,16}$/;

export const EXAMPLES = [
  ['blank', 'Empty', "// Press Run. The words you can use are under Help.\nlog('Hello');\n"],
  ['drop', 'Cut to a cue on the drop', "// Goes to the cue called Drop when the music drops, at most every 20 seconds.\nlet last = -20;\non('drop', () => {\n  if (show.seconds - last < 20) return;\n  last = show.seconds;\n  cue('Drop');\n});\n"],
  ['bars', 'New look every 16 bars', "// Counts bars and moves on.\nlet bars = 0;\non('bar', () => {\n  bars++;\n  if (bars % 16 === 0) go();\n});\n"],
  ['ramp', 'Slow swell on a macro', "// Moves macro 1 up and down once a minute.\nevery(0.05, () => {\n  macro(1, 0.5 - 0.5 * Math.cos((show.seconds / 60) * 2 * Math.PI));\n});\n"],
  ['door', 'React to a sensor', "// Add an MQTT or OSC source called door in Live data first.\non('data', 'door', (value) => {\n  if (value === 'open' || value === 1) scene(choose(show.scenes));\n});\n"],
  ['lines', 'Lines one by one', "// Add a text overlay called Title first.\nconst lines = ['Good evening', 'Welcome', 'Enjoy the show'];\nfor (const line of lines) {\n  overlay('Title', { on: true, text: line });\n  await wait(4);\n  overlay('Title', false);\n  await wait(1);\n}\n"],
];
export const HELP = [
  ["on('cue', (n, name) => …)", 'When a cue is taken. Also on scene, beat, bar, kick, snare, hat, hit, drop, build, section.'],
  ["on('data', 'name', (value) => …)", 'When live data called name changes.'],
  ['every(seconds, fn), after(seconds, fn), stop(timer)', 'Timers. await wait(seconds) also works.'],
  ['go(), back(), cue(3), cue(\'Name\'), scene(\'Name\')', 'Cues and scenes.'],
  ['clip(layer, slot), clip(layer), column(n), stopClips()', 'Clips, counted from 1. Without a slot the layer stops.'],
  ['macro(n, 0…1), param(n, 0…1), set(\'control.hue\', value)', 'Controls. show.controls lists the names for set with their ranges.'],
  ['tempo(bpm), text(\'words\'), stage(\'message\'), action(\'blackout\')', 'Tempo, text overlay, stage display, and any action that has a key.'],
  ["overlay('Name', true), overlay('Name', { text: 'Hi' })", 'Overlays: on, text, title, subtitle, home, away, homeScore, awayScore.'],
  ["osc('/address', 1, 0.5), mqtt('topic', 'ON'), send('note 1 60 127')", 'Messages. send takes the lines cues can send.'],
  ["put('name', value)", 'Sets a live data source of the kind Set by a script, which can drive controls and overlays.'],
  ['show, audio, data', 'show.cue, show.cues, show.scene, show.bpm, show.beat, show.seconds… audio.bass, audio.level… data.name.'],
  ['random(a, b), choose(list), log(…)', 'Handy extras.'],
];

const newId = () => 's' + Math.random().toString(36).slice(2, 12).padEnd(8, '0');
export function validateScripts(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_SCRIPTS).flatMap((s) => {
    if (!s || typeof s !== 'object' || !ID.test(s.id) || seen.has(s.id) || typeof s.code !== 'string') return [];
    seen.add(s.id);
    const out = { id: s.id, name: (typeof s.name === 'string' && s.name.trim().slice(0, 40)) || 'Script', code: s.code.slice(0, MAX_CODE) };
    if (s.auto === true) out.auto = true;
    return [out];
  });
}

/** Turns what a script asks into studio calls. Returns an error text or ''. */
export function runScriptCommand(cmd, api) {
  const find = (list, which) => {
    const n = Number(which);
    if (typeof which === 'number' || /^\d+$/.test(which)) return Number.isInteger(n) && n >= 1 && n <= list.length ? n - 1 : -1;
    const key = String(which).trim().toLowerCase();
    return list.findIndex((x) => x.trim().toLowerCase() === key);
  };
  switch (cmd?.type) {
    case 'cue': {
      const i = find(api.cues(), cmd.which);
      return i < 0 ? 'There is no cue ' + cmd.which + '.' : api.command({ type: 'cue', index: i });
    }
    case 'scene': {
      const scenes = api.scenes();
      const s = scenes.find((x) => x.id === cmd.which) || scenes.find((x) => x.name.toLowerCase() === cmd.which.trim().toLowerCase());
      return s ? api.command({ type: 'scene', id: s.id }) : 'There is no scene ' + cmd.which + '.';
    }
    case 'overlay': {
      const i = find(api.overlays(), cmd.name);
      if (i < 0) return 'There is no overlay ' + cmd.name + '.';
      const change = typeof cmd.change === 'object' ? cmd.change : { on: cmd.change };
      for (const [k, v] of Object.entries(change)) {
        if (k === 'on') api.command({ type: 'overlay', index: i, on: v === true });
        else if (['text', 'title', 'subtitle', 'home', 'away'].includes(k)) api.command({ type: 'overlay', index: i, field: k, value: String(v).slice(0, 4000) });
        else if (['homeScore', 'awayScore'].includes(k) && Number.isFinite(v)) api.command({ type: 'overlay', index: i, field: k, value: Math.round(v) });
        else return 'An overlay has no ' + k + '.';
      }
      return '';
    }
    case 'osc':
      return api.osc(cmd.address, (Array.isArray(cmd.args) ? cmd.args : []).slice(0, 8));
    case 'mqtt':
      return api.mqtt(cmd.topic, cmd.value, cmd.keep);
    case 'send':
      return api.send(cmd.line);
    case 'put':
      return api.put(cmd.name, cmd.value) ? '' : 'Add ' + cmd.name + ' to Live data first, as Set by a script.';
    case 'macro':
    case 'set':
    case 'param':
      if (!Number.isFinite(cmd.value)) return 'A value must be a number.';
      return api.command(cmd);
    case 'action':
    case 'clip':
    case 'tempo':
    case 'text':
    case 'stage':
      return api.command(cmd);
    default:
      return 'Unknown command.';
  }
}

/** Finds the moments scripts wait for in the state of each frame. */
export function createEventFinder() {
  let last = null;
  const up = new Map();
  return (s) => {
    const events = [];
    if (last) {
      if (s.cueTakes !== last.cueTakes && s.cue) events.push({ event: 'cue', value: s.cue, name: s.cueName });
      if (s.scene !== last.scene) events.push({ event: 'scene', value: s.scene, name: s.scene });
      const beat = Math.floor(s.beats),
        was = Math.floor(last.beats),
        per = s.beatsPerBar || 4;
      if (beat !== was && Number.isFinite(beat) && beat > was) {
        events.push({ event: 'beat', value: beat });
        if (Math.floor(beat / per) !== Math.floor(was / per)) events.push({ event: 'bar', value: Math.floor(beat / per) });
      }
    }
    for (const name of ['kick', 'snare', 'hat', 'hit', 'drop', 'build', 'section']) {
      const v = Number(s.audio?.[name]) || 0;
      if (v > 0.5 && !up.get(name)) {
        up.set(name, true);
        if (last) events.push({ event: name, value: v });
      } else if (v < 0.35) up.set(name, false);
    }
    last = { cueTakes: s.cueTakes, scene: s.scene, beats: s.beats };
    return events;
  };
}

/** Runs scripts. api.state() gives { show, audio, data }; see runScriptCommand for the rest. */
export function createScriptRunner({ api, onChange = () => {}, onLog = () => {}, storage = globalThis.localStorage }) {
  const running = new Map();
  const trusted = () => {
    try {
      const list = JSON.parse(storage.getItem(TRUST_KEY));
      return Array.isArray(list) ? list.filter((c) => typeof c === 'string') : [];
    } catch {
      return [];
    }
  };
  function trust(code) {
    try {
      storage.setItem(TRUST_KEY, JSON.stringify([code, ...trusted().filter((c) => c !== code)].slice(0, 40)));
    } catch {}
  }
  function stop(id, why = '') {
    const r = running.get(id);
    if (!r) return;
    running.delete(id);
    r.port?.close();
    removeEventListener('message', r.listen);
    r.frame.remove();
    if (why) onLog(id, why, true);
    onChange();
  }
  function start(script) {
    stop(script.id);
    trust(script.code);
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.title = 'Script ' + script.name;
    frame.src = new URL('script-sandbox.html', document.baseURI).href;
    const r = { frame, port: null, events: [], waiting: performance.now(), busy: true, second: 0, count: 0, data: {} };
    r.listen = (e) => {
      if (e.source !== frame.contentWindow) return;
      if (e.data?.failed) return stop(script.id, String(e.data.failed));
      if (!e.data?.loaded || r.port) return;
      const { port1, port2 } = new MessageChannel();
      r.port = port1;
      port1.onmessage = (m) => hear(script.id, r, m.data);
      r.waiting = performance.now();
      const state = api.state();
      r.data = state.data;
      frame.contentWindow.postMessage({ code: script.code, state }, '*', [port2]);
    };
    addEventListener('message', r.listen);
    running.set(script.id, r);
    document.body.append(frame);
    onLog(script.id, null);
    onChange();
  }
  function hear(id, r, m) {
    if (running.get(id) !== r || !m || typeof m !== 'object') return;
    if (m.ready) r.busy = false;
    for (const item of Array.isArray(m.out) ? m.out.slice(0, 500) : []) {
      if (running.get(id) !== r) return;
      if (typeof item?.log === 'string') onLog(id, item.log.slice(0, 500));
      else if (typeof item?.error === 'string') onLog(id, (item.line > 0 ? 'Line ' + item.line + ': ' : '') + item.error.slice(0, 500), true);
      else if (item?.do && typeof item.do === 'object') {
        const second = Math.floor(performance.now() / 1000);
        if (second !== r.second) Object.assign(r, { second, count: 0 });
        if (++r.count > MOST_COMMANDS) {
          if (r.count === MOST_COMMANDS + 1) onLog(id, 'Too many commands in one second; some were skipped.', true);
          continue;
        }
        let error;
        try {
          error = runScriptCommand(item.do, api);
        } catch (e) {
          error = e.message;
        }
        if (error) onLog(id, error, true);
      }
    }
  }
  return {
    start,
    stop,
    stopAll() {
      for (const id of [...running.keys()]) stop(id);
    },
    isRunning: (id) => running.has(id),
    get any() {
      return running.size > 0;
    },
    /** Starts the scripts meant to start with the show. Returns those you have not run here before. */
    startShow(scripts) {
      const known = trusted(),
        held = [];
      for (const s of scripts)
        if (s.auto) {
          if (known.includes(s.code)) start(s);
          else held.push(s);
        }
      return held;
    },
    /** Every frame: events since the last one, and the state for scripts that are ready for it. */
    tick(events, state) {
      const now = performance.now();
      for (const [id, r] of [...running]) {
        r.events.push(...events);
        if (r.events.length > 200) r.events.splice(0, r.events.length - 200);
        if (!r.port) {
          if (now - r.waiting > 15000) stop(id, 'The script could not start.');
          continue;
        }
        if (r.busy) {
          // A hidden window runs nothing here, so only time spent in front counts.
          r.asked = (r.asked || 0) + Math.min(100, now - (r.seen ?? now));
          r.seen = now;
          if (r.asked > HANG_MS) stop(id, 'Stopped: the script was busy for too long. A loop needs await wait(…) in it.');
          continue;
        }
        r.busy = true;
        r.asked = 0;
        r.seen = now;
        const gone = Object.keys(r.data).filter((k) => !(k in state.data));
        r.data = state.data;
        r.port.postMessage({ ...state, gone, events: r.events.splice(0) });
      }
    },
  };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
/** The panel on the Live stage. */
export function mountScripts({ host, runner, getScripts, change, notify = () => {} }) {
  let editing = null;
  const logs = new Map(); // id: [{ text, bad }]
  const kind = el('select', { id: 'script-example', ariaLabel: 'Start from' });
  kind.append(...EXAMPLES.map(([v, l]) => new Option(l, v)));
  const add = el('button', { type: 'button', className: 'secondary', id: 'script-add', textContent: 'Add' });
  const list = el('div', { className: 'seq-tracks', id: 'script-list' });
  const help = el('details', { className: 'script-help' }, el('summary', { textContent: 'Help: what a script can do' }),
    el('dl', {}, ...HELP.flatMap(([code, words]) => [el('dt', {}, el('code', { textContent: code })), el('dd', { textContent: words })])));
  host.append(el('section', { className: 'panel seq-panel', id: 'scripts-panel' },
    el('div', { className: 'panel-title' }, el('h2', { textContent: 'Scripts' }), el('div', { className: 'seq-tools' }, kind, add)),
    el('p', { className: 'notes-empty', textContent: 'Small JavaScript programs that react to cues, beats and live data. They cannot reach the network or your files.' }),
    list, help));
  const set = (id, patch) => change(getScripts().map((s) => (s.id === id ? { ...s, ...patch } : s)));
  add.onclick = () => {
    if (getScripts().length >= MAX_SCRIPTS) return notify('A show holds ' + MAX_SCRIPTS + ' scripts.');
    const [, label, code] = EXAMPLES.find(([v]) => v === kind.value);
    const s = { id: newId(), name: kind.value === 'blank' ? 'Script ' + (getScripts().length + 1) : label, code };
    editing = s.id;
    change([...getScripts(), s]);
    render();
  };
  const lines = new Map();
  function showLog(id) {
    const box = lines.get(id);
    if (!box) return;
    const all = logs.get(id) || [];
    box.last.textContent = all.at(-1)?.text || '';
    box.last.classList.toggle('bad', !!all.at(-1)?.bad);
    if (box.all) {
      box.all.replaceChildren(...all.map((l) => el('div', { textContent: l.text, className: l.bad ? 'bad' : '' })));
      box.all.scrollTop = box.all.scrollHeight;
    }
  }
  let due = 0;
  /** text null clears the log. */
  function log(id, text, bad = false) {
    if (text === null) logs.delete(id);
    else logs.set(id, [...(logs.get(id) || []), { text, bad }].slice(-100));
    due ||= setTimeout(() => {
      due = 0;
      for (const k of lines.keys()) showLog(k);
    }, 100);
  }
  function render() {
    lines.clear();
    list.replaceChildren(...getScripts().map((s) => {
      const open = editing === s.id,
        on = runner.isRunning(s.id);
      const run = el('button', { type: 'button', className: 'secondary', textContent: on ? 'Stop' : 'Run', ariaLabel: (on ? 'Stop ' : 'Run ') + s.name }),
        edit = el('button', { type: 'button', className: 'text-button', textContent: open ? 'Close' : 'Edit', ariaLabel: (open ? 'Close ' : 'Edit ') + s.name }),
        remove = el('button', { type: 'button', className: 'icon-button', textContent: '×', title: 'Remove ' + s.name, ariaLabel: 'Remove ' + s.name }),
        last = el('span', { className: 'script-last' });
      run.onclick = () => (on ? runner.stop(s.id) : runner.start(getScripts().find((x) => x.id === s.id)));
      edit.setAttribute('aria-expanded', String(open));
      edit.onclick = () => ((editing = open ? null : s.id), render());
      remove.onclick = () => (runner.stop(s.id), logs.delete(s.id), change(getScripts().filter((x) => x.id !== s.id)), render());
      const row = el('div', { className: 'data-row' + (on ? ' running' : '') }, el('b', { textContent: s.name }), last, run, edit, remove);
      row.dataset.id = s.id;
      const box = { last };
      lines.set(s.id, box);
      const parts = [row];
      if (open) {
        const name = el('input', { type: 'text', value: s.name, maxLength: 40, ariaLabel: 'Name' }),
          auto = el('input', { type: 'checkbox', checked: !!s.auto }),
          code = el('textarea', { value: s.code, rows: 14, spellcheck: false, maxLength: MAX_CODE, className: 'script-code', ariaLabel: 'Code of ' + s.name });
        name.onchange = () => (set(s.id, { name: name.value.trim() || 'Script' }), render());
        auto.onchange = () => set(s.id, { auto: auto.checked });
        code.oninput = () => set(s.id, { code: code.value });
        code.onkeydown = (e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            runner.start(getScripts().find((x) => x.id === s.id));
          }
          e.stopPropagation();
        };
        box.all = el('div', { className: 'script-log', role: 'log', tabIndex: 0, ariaLabel: 'Messages of ' + s.name });
        parts.push(el('div', { className: 'overlay-edit script-edit' }, el('label', { className: 'cx-field' }, el('span', { textContent: 'Name' }), name),
          el('label', { className: 'cx-field' }, el('span', { textContent: 'Start with the show' }), auto), code,
          el('p', { className: 'notes-empty', textContent: 'Ctrl+Enter runs it again. On another computer it waits until someone there has pressed Run once.' }), box.all));
      }
      return el('div', {}, ...parts);
    }));
    add.disabled = getScripts().length >= MAX_SCRIPTS;
    for (const id of lines.keys()) showLog(id);
  }
  render();
  return { render, log };
}
