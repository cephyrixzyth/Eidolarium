// The Cue list's Schedule panel: opening hours, calendar import, the projectors'
// warm-up, and the proof-of-play log. Whether the schedule runs is a choice of
// this computer, so opening a show elsewhere never switches projectors on.
import { uiLocale } from './languages.js';
import { ACTIONS, DAYS, MAX_ROWS, catchUp, createScheduleClock, occurrences, parseWhen, readIcs, whenText } from './schedule.js';
import { playCsv } from './play-log.js';

function make(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}
const label = (text, control, after = '') => make('label', {}, text ? text + ' ' : '', control, after ? ' ' + after : '');
const time = (at) => new Date(at).toLocaleString(uiLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ends = (action) => action === 'stop' || action === 'shutdown';
export function mountSchedule(host, { get, changed, names, armed, setArmed, logging, setLogging, playLog, ready, run, download, notify }) {
  const arm = make('input', { id: 'schedule-armed', type: 'checkbox' });
  const next = make('p', { id: 'schedule-next', className: 'cue-note' });
  next.setAttribute('role', 'status');
  const table = make('div', { className: 'schedule-rows' });
  const targets = make('datalist', { id: 'schedule-targets' });
  const add = make('button', { id: 'schedule-add', type: 'button', className: 'secondary', textContent: 'Add a time' });
  const file = make('input', { id: 'schedule-file', type: 'file', accept: '.ics,text/calendar', hidden: true });
  const load = make('button', { type: 'button', className: 'secondary', textContent: 'Import a calendar (ICS)' });
  const drop = make('button', { type: 'button', className: 'text-button', textContent: 'Remove the calendar' });
  const events = make('span', { id: 'schedule-events' });
  const number = (id, min, max, step, placeholder = '') => make('input', { id, type: 'number', min, max, step, placeholder });
  const lat = number('schedule-lat', -90, 90, 'any', 'Latitude'),
    lon = number('schedule-lon', -180, 180, 'any', 'Longitude'),
    warm = number('schedule-warmup', 0, 120, 1);
  lat.title = 'Degrees north; south is negative';
  lon.title = 'Degrees east; west is negative';
  const clock = createScheduleClock(Date.now());

  arm.onchange = () => {
    setArmed(arm.checked);
    clock.reset(Date.now());
    if (arm.checked) begin();
    render();
  };
  add.onclick = () => {
    if (get().rows.length >= MAX_ROWS) return notify('The schedule holds up to ' + MAX_ROWS + ' times.');
    get().rows.push({ days: [], when: '19:00', action: 'start' });
    done();
  };
  load.onclick = () => {
    file.value = '';
    file.click();
  };
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      const { events: found, skipped } = readIcs(await f.text());
      if (!found.length) throw new Error('no events with a time in this file.' + (skipped.length ? ' ' + skipped[0] + '.' : ''));
      get().events = found;
      done();
      notify('Imported ' + found.length + ' event' + (found.length === 1 ? '' : 's') + '.' + (skipped.length ? ' Not used: ' + skipped.slice(0, 3).join('; ') + (skipped.length > 3 ? '; and ' + (skipped.length - 3) + ' more' : '') + '.' : ''));
    } catch (e) {
      notify('Calendar: ' + e.message);
    }
  };
  drop.onclick = () => {
    get().events = [];
    done();
  };
  lat.onchange = lon.onchange = () => {
    const a = lat.valueAsNumber,
      b = lon.valueAsNumber;
    get().place = Math.abs(a) <= 90 && Math.abs(b) <= 180 ? { lat: a, lon: b } : null;
    done();
  };
  warm.onchange = () => {
    get().warmup = Math.min(120, Math.max(0, Math.round(Number(warm.value) || 0)));
    done();
  };
  function done() {
    changed();
    render(false);
  }

  // ── Proof of play ──
  const log = make('input', { id: 'play-log', type: 'checkbox' });
  log.onchange = () => setLogging(log.checked);
  const save = make('button', { id: 'play-log-csv', type: 'button', className: 'secondary', textContent: 'Save CSV' });
  save.onclick = async () => {
    try {
      const entries = await playLog.read();
      if (!entries.length) return notify('The play log is empty.');
      download(new Blob([playCsv(entries)], { type: 'text/csv' }), 'eidolarium play log.csv');
    } catch (e) {
      notify('Play log: ' + e.message);
    }
  };
  const clear = make('button', { type: 'button', className: 'text-button', textContent: 'Clear the log' });
  clear.onclick = async () => {
    // Two presses, because a cleared log cannot be brought back.
    if (clear.dataset.sure !== 'true') {
      clear.dataset.sure = 'true';
      clear.textContent = 'Press again to clear for good';
      setTimeout(() => {
        clear.dataset.sure = '';
        clear.textContent = 'Clear the log';
      }, 4000);
      return;
    }
    await playLog.clear();
    notify('The play log is empty now.');
  };

  host.append(
    make('details', { id: 'schedule', className: 'flow-section' }, make('summary', { textContent: 'Schedule' }),
      make('div', { className: 'cue-settings' }, label('', arm, 'Run the schedule on this computer'), add, load, file, drop, events),
      next, table, targets,
      make('div', { className: 'cue-settings' }, label('Place for sunrise and sunset', lat), lon, label('Projectors on', warm, 'minutes before the start'))),
    make('details', { id: 'play-log-panel', className: 'flow-section' }, make('summary', { textContent: 'Play log' }),
      make('p', { className: 'cue-note', textContent: 'A proof of play: every cue with its start and end, kept in this browser (the last 50,000).' }),
      make('div', { className: 'cue-settings' }, label('', log, 'Log what plays'), save, clear)),
  );

  function rowOf(row, i) {
    const where = 'Time ' + (i + 1);
    const on = make('input', { type: 'checkbox', checked: !row.off, title: 'Use this time' });
    on.setAttribute('aria-label', where + ': use it');
    on.onchange = () => {
      if (on.checked) delete row.off;
      else row.off = true;
      done();
    };
    const when = make('input', { type: 'text', value: row.when, maxLength: 12, title: '19:30, sunset, sunset+30 or sunrise-15 (minutes)' });
    when.setAttribute('aria-label', where + ': when');
    when.onchange = () => {
      if (!parseWhen(when.value)) {
        notify('Write a time like 19:30, sunset, sunset+30 or sunrise-15.');
        when.value = row.when;
        return;
      }
      row.when = whenText(when.value);
      done();
    };
    const action = make('select');
    action.setAttribute('aria-label', where + ': what happens');
    for (const [v, t] of ACTIONS) action.append(new Option(t, v));
    action.value = row.action;
    action.onchange = () => {
      row.action = action.value;
      if (ends(row.action)) delete row.target;
      done();
    };
    const target = make('input', { type: 'text', value: row.target || '', maxLength: 72, placeholder: row.action === 'cue' ? 'Cue 1' : 'The whole list', hidden: ends(row.action) });
    target.setAttribute('list', 'schedule-targets');
    target.setAttribute('aria-label', where + ': song or cue');
    target.onchange = () => {
      if (target.value.trim()) row.target = target.value.trim();
      else delete row.target;
      done();
    };
    const days = make('span', { className: 'schedule-days' });
    // Shown from Monday; none pressed means every day.
    for (const d of [1, 2, 3, 4, 5, 6, 0]) {
      const b = make('button', { type: 'button', textContent: DAYS[d] });
      b.setAttribute('aria-pressed', String(!row.days.length || row.days.includes(d)));
      b.setAttribute('aria-label', where + ': ' + DAYS[d]);
      b.onclick = () => {
        const all = row.days.length ? row.days : [0, 1, 2, 3, 4, 5, 6];
        const set = all.includes(d) ? all.filter((x) => x !== d) : [...all, d].sort();
        if (!set.length) return notify('Untick the time to switch it off on every day.');
        row.days = set.length === 7 ? [] : set;
        done();
      };
      days.append(b);
    }
    const remove = make('button', { type: 'button', className: 'text-button', textContent: 'Remove' });
    remove.setAttribute('aria-label', 'Remove time ' + (i + 1));
    remove.onclick = () => {
      get().rows.splice(i, 1);
      done();
    };
    return make('div', { className: 'cue-settings schedule-row' }, on, when, action, target, days, remove);
  }
  function upcoming() {
    const now = Date.now();
    const s = get();
    if (!s.rows.length && !s.events.length) return 'Nothing is planned yet.';
    if (s.rows.some((r) => !r.off && parseWhen(r.when).sun) && !s.place) return 'Enter the place, so sunrise and sunset can be worked out.';
    const list = occurrences(s, now, now + 8 * 86400000);
    if (!list.length) return 'Nothing in the next 8 days.';
    const verb = { warm: 'projectors on', start: 'start', stop: 'close', cue: 'take' };
    return (armed() ? 'Next: ' : 'Not running. It would be: ') + list.slice(0, 4).map((o) => time(o.at) + ' ' + verb[o.action] + (o.target ? ' ' + o.target : '')).join(' · ');
  }
  let shownRows = '';
  // fresh: another show may have been opened. After an edit a half-entered place stays.
  function render(fresh = true) {
    const s = get();
    arm.checked = armed();
    log.checked = logging();
    if (fresh || s.place) {
      lat.value = s.place?.lat ?? '';
      lon.value = s.place?.lon ?? '';
    }
    warm.value = s.warmup;
    drop.hidden = !s.events.length;
    events.textContent = s.events.length ? s.events.length + ' calendar event' + (s.events.length === 1 ? '' : 's') : '';
    next.textContent = upcoming();
    targets.replaceChildren(...[...new Set(names())].map((n) => new Option(n, n)));
    const key = JSON.stringify(s.rows);
    if (key !== shownRows) {
      shownRows = key;
      table.replaceChildren(...s.rows.map(rowOf));
    }
  }
  // Starting late, or switched on during opening hours: open at once.
  function begin() {
    const open = catchUp(get(), Date.now());
    if (open) run({ ...open, late: true });
  }
  let minute = 0,
    started = false;
  const timer = setInterval(() => {
    const now = Date.now();
    if (Math.floor(now / 60000) !== minute) {
      minute = Math.floor(now / 60000);
      next.textContent = upcoming();
    }
    // Only the studio tab in charge runs it, so two tabs do not both start the show.
    if (!armed() || !ready()) return clock.reset(now);
    if (!started) {
      started = true;
      begin();
    }
    for (const due of clock.tick(get(), now)) run(due);
  }, 1000);
  render();
  return { render, dispose: () => clearInterval(timer) };
}
