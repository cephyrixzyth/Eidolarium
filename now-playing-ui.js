// The Now playing panel on Live stage: the current track, where it is read
// from, the text a new track puts on screen and the cue or clip it starts.
import {
  DEFAULT_TEMPLATE,
  MAX_TRACK_RULES,
  RULE_ACTIONS,
  TRACK_ACTIONS,
  TRACK_SOURCES,
  cleanTrack,
  createTrackWatch,
  defaultTrackRule,
  matchWindow,
  parseTrackName,
  ruleCue,
  trackAction,
  trackKey,
  trackName,
  trackText,
  validateNowPlaying,
} from './now-playing.js';

const SOURCE_KEY = 'eidolarium.now-playing.v1';
const POLL_MS = 1500;

const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
};
const options = (list) => list.map(([v, label]) => new Option(label, v));

// getShow()/change(next) read and save the show's settings; cueNames() lists
// the cues; showText(text) drives the overlay and shownText() reads it back;
// act(action) runs a cue or clip.
export function mountNowPlaying({ host, getShow, change, cueNames, showText, shownText, act, notify, onTrack = () => {}, onPlayer = () => {}, onCover = () => {}, ear = null, fetchImpl = (...a) => fetch(...a) }) {
  const watch = createTrackWatch();
  let source = { source: 'off', app: '', pattern: '{artist} - {title}' };
  try {
    const saved = JSON.parse(localStorage.getItem(SOURCE_KEY) || '{}');
    if (TRACK_SOURCES.some(([v]) => v === saved.source)) source.source = saved.source;
    for (const k of ['app', 'pattern']) if (typeof saved[k] === 'string') source[k] = saved[k].slice(0, 200);
  } catch {
    /* start with the defaults */
  }

  const panel = el('section', { className: 'panel now-playing-panel', id: 'now-playing-panel' });
  const armed = el('input', { type: 'checkbox', id: 'now-playing-armed' });
  const add = el('button', { type: 'button', className: 'secondary', id: 'now-playing-add', textContent: 'Add rule' });
  const track = el('p', { className: 'np-track', id: 'now-playing-track' });
  const cover = el('div', { className: 'np-cover', id: 'now-playing-cover', hidden: true });
  const status = el('p', { className: 'notes-empty', id: 'now-playing-status' });
  status.setAttribute('role', 'status');
  const pick = el('select', { id: 'now-playing-source' }, ...options(TRACK_SOURCES));
  const app = el('input', { type: 'text', id: 'now-playing-app', maxLength: 64, placeholder: 'vlc', spellcheck: false });
  const pattern = el('input', { type: 'text', id: 'now-playing-pattern', maxLength: 200, placeholder: '{artist} - {title} - {any}', spellcheck: false });
  const appLabel = el('label', {}, 'Program name', app);
  const patternLabel = el('label', { title: 'Use {artist}, {title} and {album} for the parts to read and {any} for text to skip' }, 'Title pattern', pattern);
  const typed = el('input', { type: 'text', id: 'now-playing-typed', maxLength: 300, placeholder: 'Artist - Title', ariaLabel: 'Track to set, as Artist - Title' });
  const set = el('button', { type: 'submit', className: 'secondary', textContent: 'Set track' });
  const form = el('form', { className: 'np-row' }, typed, set);
  const show = el('input', { type: 'checkbox', id: 'now-playing-show' });
  const template = el('textarea', { id: 'now-playing-template', rows: 2, maxLength: 200, spellcheck: false });
  const seconds = el('input', { type: 'number', id: 'now-playing-seconds', min: 0, max: 600, step: 1, title: '0 keeps it until the next track' });
  const showNow = el('button', { type: 'button', className: 'secondary', id: 'now-playing-show-now', textContent: 'Show it now' });
  const action = el('select', { id: 'now-playing-action' }, ...options(TRACK_ACTIONS));
  const rules = el('div', { className: 'triggers-list', id: 'now-playing-rules' });
  const title = el('div', { className: 'panel-title' }, el('h2', { textContent: 'Now playing' }));
  title.append(el('div', { className: 'triggers-tools' }, el('label', { className: 'triggers-arm' }, armed, ' Armed'), add));
  panel.append(
    title,
    el(
      'div',
      { className: 'np-body' },
      el('div', { className: 'np-now' }, cover, track),
      el('div', { className: 'np-row' }, el('label', {}, 'Read from', pick), appLabel, patternLabel),
      form,
      status,
      ...(ear ? [ear.panel] : []),
      el('div', { className: 'np-row' }, el('label', { className: 'np-check' }, show, ' Show each new track on screen'), el('label', {}, 'For (seconds)', seconds), showNow),
      el('label', { title: 'Use {title}, {artist} and {album}. A line with nothing to show is left out.' }, 'Text', template),
      el('div', { className: 'np-row' }, el('label', {}, 'When armed, a new track', action)),
      el('p', { className: 'notes-empty', textContent: 'Rules come first, from the top: “daft punk” or “* remix” matches any part of the artist and title. Opening a show always leaves the panel disarmed.' }),
    ),
    rules,
  );
  host.append(panel);

  const save = (mutate) => {
    const next = structuredClone(getShow());
    mutate(next);
    const on = !!next.armed;
    const clean = validateNowPlaying(next);
    clean.armed = on;
    change(clean);
    render();
  };
  armed.onchange = () => save((s) => (s.armed = armed.checked));
  add.onclick = () => save((s) => s.rules.length < MAX_TRACK_RULES && s.rules.push({ ...defaultTrackRule(), match: trackName(watch.track), cueName: cueNames()[0] || '' }));
  show.onchange = () => save((s) => (s.show = show.checked));
  template.onchange = () => save((s) => (s.template = template.value));
  seconds.onchange = () => save((s) => (s.seconds = seconds.valueAsNumber));
  action.onchange = () => save((s) => (s.action = action.value));

  const saveSource = () => {
    source = { source: pick.value, app: app.value.trim(), pattern: pattern.value.trim() || '{artist} - {title}' };
    try {
      localStorage.setItem(SOURCE_KEY, JSON.stringify(source));
    } catch {
      /* optional */
    }
    status.textContent = '';
    renderSource();
    poll();
  };
  pick.onchange = app.onchange = pattern.onchange = saveSource;
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!typed.value.trim()) return;
    offer(parseTrackName(typed.value), 0);
    typed.value = '';
  };

  // ── On screen ──
  let hideTimer = 0,
    putUp = '';
  function display() {
    const s = getShow();
    const text = trackText(s.template, watch.track);
    if (!text) return notify('There is no track to show yet.');
    clearTimeout(hideTimer);
    showText((putUp = text));
    if (s.seconds > 0)
      hideTimer = setTimeout(() => {
        // Someone may have put another line up since.
        if (shownText() === putUp) showText('');
      }, s.seconds * 1000);
  }
  showNow.onclick = display;

  // ── A new track ──
  // A cover is the launcher's name for a picture, or the picture itself.
  let coverOn = null;
  function takeCover(from) {
    from ||= null;
    if (from === coverOn) return;
    coverOn = from;
    onCover(typeof from === 'string' ? '/api/now-playing/cover/' + encodeURIComponent(from) : from);
  }
  function offer(raw, wait) {
    const next = watch.offer(raw, performance.now(), wait);
    // Players often hand over the cover a moment after the title.
    if (next || (raw?.cover && trackKey(cleanTrack(raw)) === trackKey(watch.track))) takeCover(raw.cover);
    if (!next) return false;
    renderTrack();
    onTrack(next);
    const s = getShow();
    if (s.show) display();
    const todo = trackAction(s, next, cueNames());
    if (!todo) return true;
    flash(todo.rule);
    if (todo.action === 'cue' && todo.cue < 0) notify('Now playing: the cue “' + todo.rule.cueName + '” for this track is not in the show.');
    else act(todo);
    return true;
  }
  function flash(rule) {
    const row = rule && rules.children[getShow().rules.indexOf(rule)];
    if (!row) return;
    row.classList.remove('fired');
    void row.offsetWidth;
    row.classList.add('fired');
  }

  // ── Reading the player ──
  let timer = 0,
    asking = 0,
    taken = ''; // the player's last track, so it does not undo one typed or sent since
  function read(found) {
    if (trackKey(found) !== taken ? offer(found) : found.cover && trackKey(watch.track) === taken && offer(found)) taken = trackKey(watch.track);
  }
  async function poll() {
    clearTimeout(timer);
    const mine = ++asking;
    const { source: from, app: name, pattern: shape } = source;
    ear?.stop();
    if (from === 'off') return onPlayer(null);
    if (from === 'listen') {
      if (!ear) return onPlayer(null);
      let known = false;
      return ear.listen(
        (song) => {
          known = true;
          onPlayer(song);
          // A track typed or sent since stays until the next song.
          const name = trackKey(cleanTrack(song));
          if (name !== taken) offer(song, 0);
          taken = name;
        },
        (state) => {
          status.textContent = state;
          // The words of the last song stop when another one, or none, is on.
          if (state && known) onPlayer(null);
          known &&= !state;
        },
      );
    }
    if (from === 'window' && !name) {
      status.textContent = 'Enter the program’s name, such as vlc or foobar2000.';
      return;
    }
    let reading = null;
    try {
      const r = await fetchImpl('/api/now-playing' + (from === 'window' ? '?app=' + encodeURIComponent(name) : ''), { cache: 'no-store' });
      if (r.ok) reading = await r.json();
    } catch {
      /* reported below */
    }
    if (mine !== asking) return;
    onPlayer(from === 'system' && reading?.title ? reading : null);
    if (!reading) status.textContent = 'Reading the media player needs the Eidolarium launcher on this computer.';
    else if (reading.error) status.textContent = reading.error;
    else if (from === 'window') {
      const found = reading.window ? matchWindow(reading.window, shape) : null;
      status.textContent = !reading.window ? name + ' has no open window.' : found ? '' : 'The window title “' + reading.window + '” does not fit the pattern.';
      if (found) read(found);
    } else {
      status.textContent = reading.playing ? '' : reading.title ? 'The player is paused.' : 'Nothing is playing on this computer.';
      if (reading.playing) read({ ...(reading.artist ? cleanTrack(reading) : { ...parseTrackName(reading.title), album: reading.album }), cover: reading.cover });
    }
    timer = setTimeout(poll, POLL_MS);
  }

  function renderTrack() {
    track.textContent = trackName(watch.track) || 'No track yet';
    track.classList.toggle('np-none', !watch.track);
    showNow.disabled = !watch.track;
  }
  function renderSource() {
    pick.value = source.source;
    if (document.activeElement !== app) app.value = source.app;
    if (document.activeElement !== pattern) pattern.value = source.pattern;
    appLabel.hidden = patternLabel.hidden = source.source !== 'window';
    if (ear && source.source === 'listen') ear.panel.open = true;
  }
  function row(rule, i) {
    const label = (what) => 'Track rule ' + (i + 1) + ' ' + what;
    const match = el('input', { type: 'text', value: rule.match, maxLength: 200, placeholder: 'Artist or title', ariaLabel: label('text to match') });
    match.onchange = () => save((s) => (s.rules[i].match = match.value));
    const act = el('select', { ariaLabel: label('action') }, ...options(RULE_ACTIONS));
    act.value = rule.action;
    act.onchange = () => save((s) => (s.rules[i].action = act.value));
    const names = cueNames();
    const at = ruleCue(rule, names);
    const cue = el('select', { ariaLabel: label('cue'), hidden: rule.action !== 'cue' }, ...names.map((n, c) => new Option(c + 1 + '. ' + n, c)));
    if (at < 0) cue.prepend(new Option('Missing: ' + rule.cueName, -1));
    cue.value = at;
    cue.onchange = () => save((s) => Object.assign(s.rules[i], { cue: Number(cue.value), cueName: cueNames()[cue.value] || '' }));
    const number = (key, what) => {
      const n = el('input', { type: 'number', min: 1, max: 32, step: 1, value: rule[key] + 1, className: 'trigger-slot', title: what, ariaLabel: label(what), hidden: rule.action !== 'clip' });
      n.onchange = () => save((s) => (s.rules[i][key] = n.valueAsNumber - 1));
      return n;
    };
    const remove = el('button', { type: 'button', className: 'icon-button', textContent: '×', title: 'Remove track rule ' + (i + 1), ariaLabel: 'Remove track rule ' + (i + 1) });
    remove.onclick = () => save((s) => s.rules.splice(i, 1));
    return el('div', { className: 'trigger-row' }, match, act, cue, number('layer', 'layer'), number('slot', 'slot'), remove);
  }
  let drawn = '';
  function render() {
    const s = getShow();
    armed.checked = !!s.armed;
    panel.classList.toggle('armed', !!s.armed);
    show.checked = s.show;
    if (document.activeElement !== template) template.value = s.template || DEFAULT_TEMPLATE;
    if (document.activeElement !== seconds) seconds.value = s.seconds;
    action.value = s.action;
    add.disabled = s.rules.length >= MAX_TRACK_RULES;
    // The cue list is part of each row, so a renamed cue redraws them.
    const key = JSON.stringify([s.rules, cueNames()]);
    if (key === drawn) return;
    drawn = key;
    rules.replaceChildren(...s.rules.map(row));
  }
  render();
  renderSource();
  renderTrack();
  poll();
  return {
    render,
    /** The picture of the cover, shown beside the track. */
    showCover(picture) {
      cover.hidden = !picture;
      cover.replaceChildren(...(picture ? [picture] : []));
      if (picture) Object.assign(picture, { ariaLabel: 'Cover of the track', role: 'img' });
    },
    // A track announced by OSC, REST or the audio player: taken at once.
    announce: (raw) => offer(raw, 0),
    get track() {
      return watch.track;
    },
  };
}
