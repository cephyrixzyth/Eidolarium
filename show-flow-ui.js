// The Cue list panels for how a show runs: the setlist, what happens at the end,
// the interlude and attract cues, the stage display and the run-through check.
import { SHOW_ENDS, songAt, songsOf } from './show-flow.js';
import { reportText, runThrough } from './run-report.js';

function make(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
const label = (text, control, after = '') => make('label', {}, text + ' ', control, after ? ' ' + after : '');

export function mountShowFlow(host, setlist, { cues, flow, cueName, current, changed, takeSong, stageAddress, sendMessage, message, check, notify, download, showName }) {
  // ── Running order ──
  const end = make('select', { id: 'flow-end' });
  for (const [v, t] of SHOW_ENDS) end.append(new Option(t, v));
  end.onchange = () => {
    flow().end = end.value;
    changed();
  };
  const startup = make('input', { id: 'flow-startup', type: 'checkbox' });
  startup.onchange = () => {
    flow().startup = startup.checked;
    changed();
  };
  function timed(key, minutesLabel, title) {
    const minutes = make('input', { id: 'flow-' + key + '-minutes', type: 'number', min: 0, max: 1440, step: 0.5, title });
    const pick = make('select', { id: 'flow-' + key + '-cue', title });
    pick.setAttribute('aria-label', minutesLabel + ': cue');
    const save = () => {
      const n = Number(minutes.value);
      flow()[key] = { minutes: Number.isFinite(n) ? Math.min(1440, Math.max(0, n)) : 0, cue: Math.max(0, pick.selectedIndex) };
      render();
      changed();
    };
    minutes.onchange = pick.onchange = save;
    return { key, minutes, pick, row: make('div', { className: 'cue-settings' }, label(minutesLabel, minutes, 'minutes (0 is off), take'), pick) };
  }
  const interlude = timed('interlude', 'Interlude every', 'Plays this cue once every so many minutes of a running list, then goes back to the interrupted cue where it was');
  const idle = timed('idle', 'Attract cue after', 'Takes this cue when nobody touched the studio and no sound came in for so long. The next key, click, note or sound brings back what was on. A list that is running on its own is left alone.');
  const order = make('details', { id: 'flow-order', className: 'flow-section' }, make('summary', { textContent: 'Running order' }),
    make('div', { className: 'cue-settings' }, label('After the last cue', end), label('', startup, 'Start the list when the studio opens')),
    interlude.row, idle.row);

  // ── Stage display ──
  const address = make('p', { id: 'stage-address', className: 'cue-note' });
  const text = make('input', { id: 'stage-message', className: 'stage-message', type: 'text', maxLength: 200, placeholder: 'Message to the stage' });
  text.setAttribute('aria-label', 'Message to the stage');
  const send = make('button', { id: 'stage-send', type: 'submit', className: 'secondary', textContent: 'Show on stage' });
  const clear = make('button', { type: 'button', className: 'text-button', textContent: 'Take it down' });
  const form = make('form', { className: 'cue-settings' }, text, send, clear);
  form.onsubmit = (e) => {
    e.preventDefault();
    sendMessage(text.value.trim());
    render();
  };
  clear.onclick = () => {
    sendMessage('');
    text.value = '';
    render();
  };
  const stage = make('details', { id: 'stage-display', className: 'flow-section' }, make('summary', { textContent: 'Stage display' }), address, form);
  stage.ontoggle = () => render();

  // ── Run-through check ──
  const run = make('button', { id: 'run-check', type: 'button', className: 'secondary', textContent: 'Check every cue' });
  const copy = make('button', { type: 'button', className: 'secondary', textContent: 'Copy report', disabled: true });
  const json = make('button', { type: 'button', className: 'secondary', textContent: 'Save JSON', disabled: true });
  const state = make('span', { id: 'run-check-state' });
  state.setAttribute('role', 'status');
  const out = make('pre', { id: 'run-report', className: 'run-report', hidden: true, tabIndex: 0 });
  let report = null,
    stop = null;
  run.onclick = async () => {
    if (stop) return stop.abort();
    if (!cues().length) return notify('Add cues first.');
    stop = new AbortController();
    run.textContent = 'Stop';
    delete out.dataset.done;
    try {
      const ready = await check.begin();
      report = await runThrough(structuredClone(cues()), {
        ...ready,
        name: showName(),
        label: (_, i) => cueName(i),
        signal: stop.signal,
        onProgress: (i, n) => (state.textContent = 'Loading cue ' + (i + 1) + ' of ' + n + '…'),
      });
      out.textContent = reportText(report);
      out.dataset.report = JSON.stringify(report);
      out.hidden = copy.disabled = json.disabled = false;
      out.hidden = false;
      state.textContent = report.ok ? 'Every cue is ready.' : report.failed + ' to look at.';
    } catch (e) {
      state.textContent = e.message;
      out.dataset.report = JSON.stringify({ ok: false, error: e.message });
    } finally {
      out.dataset.done = 'true';
      stop = null;
      run.textContent = 'Check every cue';
    }
  };
  copy.onclick = () => navigator.clipboard.writeText(out.textContent).then(() => notify('Report copied.'), () => notify('The browser did not allow copying. Select the report text instead.'));
  json.onclick = () => download(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), (showName() || 'show').replace(/[^\w -]+/g, '') + ' run-through.json');
  const through = make('details', { id: 'run-through', className: 'flow-section' }, make('summary', { textContent: 'Run-through check' }),
    make('p', { className: 'cue-note', textContent: 'Loads every cue out of sight and reports how long each takes to its first picture, how many frames came late, and clips that are missing on this computer. The program stays as it is, but may stutter while this runs.' }),
    make('div', { className: 'cue-settings' }, run, copy, json, state), out);
  host.replaceChildren(order, stage, through);

  function render() {
    const f = flow(),
      list = cues();
    end.value = f.end;
    startup.checked = f.startup;
    for (const part of [interlude, idle]) {
      part.pick.replaceChildren(...list.map((_, i) => new Option('cue ' + (i + 1) + ', ' + cueName(i))));
      part.minutes.value = f[part.key].minutes;
      part.pick.selectedIndex = Math.min(f[part.key].cue, list.length - 1);
      part.pick.disabled = !list.length;
    }
    if (stage.open) {
      const url = stageAddress();
      address.replaceChildren(
        ...(url
          ? ['Open ', make('a', { href: url + 'stage.html', target: '_blank', rel: 'noopener', textContent: url + 'stage.html' }), ' on a screen the performers or crew can see. It asks for the remote’s PIN or sign-in once.']
          : ['Turn on Phone and tablet remote in Settings to open the stage display on another screen.']),
      );
    }
    if (document.activeElement !== text) text.value = message();
    renderSongs();
  }
  let shown = '';
  function renderSongs() {
    const songs = songsOf(cues());
    const at = songAt(songs, current());
    const key = JSON.stringify([songs.map((s) => s.name), at]);
    if (key === shown) return;
    shown = key;
    setlist.hidden = !songs.length;
    setlist.replaceChildren(
      ...songs.map((s, i) => {
        const b = make('button', { type: 'button', className: 'secondary', textContent: i + 1 + '. ' + s.name, onclick: () => takeSong(i) });
        b.title = 'Start ' + s.name + ' (cue ' + (s.start + 1) + ')';
        if (i === at) b.setAttribute('aria-current', 'true');
        return b;
      }),
    );
  }
  return { render, renderSongs };
}
