// Stage timers: several clocks for speakers and crew, on the stage display and, when
// wanted, in the picture. A timer counts down a length, counts down to a time of day,
// or counts up. They go by the clock of this computer, so closing the studio for a
// moment does not lose them. Pure: `now` is always given, in milliseconds.
export const MAX_TIMERS = 8;
export const TIMER_MODES = [
  ['down', 'Counts down'],
  ['until', 'Ends at a time of day'],
  ['up', 'Stopwatch, counts up'],
];
export const TIMER_ENDS = [
  ['over', 'Goes on in red'],
  ['stop', 'Stops at zero'],
  ['next', 'Starts the next timer'],
];
const LONGEST = 24 * 3600;
const whole = (v, a, b, or) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(b, Math.max(a, v))) : or);
const DAYTIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export const newTimer = (n = 1) => ({ id: 't' + Math.random().toString(36).slice(2, 10).padEnd(6, '0'), name: 'Timer ' + n, mode: 'down', seconds: 600, until: '20:00', warn: 60, end: 'over', stage: true });

export function validateTimers(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_TIMERS).flatMap((t, i) => {
    if (!t || typeof t !== 'object') return [];
    const base = newTimer(i + 1),
      id = /^t[a-z0-9]{6,12}$/.test(t.id) && !seen.has(t.id) ? t.id : base.id;
    seen.add(id);
    return [{
      id,
      name: String(t.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || base.name,
      mode: TIMER_MODES.some(([v]) => v === t.mode) ? t.mode : 'down',
      seconds: whole(t.seconds, 1, LONGEST, 600),
      until: DAYTIME.test(t.until) ? t.until.padStart(5, '0') : '20:00',
      warn: whole(t.warn, 0, LONGEST, 60),
      end: TIMER_ENDS.some(([v]) => v === t.end) ? t.end : 'over',
      stage: t.stage !== false,
    }];
  });
}

/** "5" is minutes, "1:30" minutes and seconds, "1:00:00" with hours; null when it is none of these. */
export function readLength(text) {
  const m = /^(?:(\d{1,2}):)?(\d{1,3}):([0-5]\d)$/.exec(String(text).trim());
  if (m) {
    if (m[1] && Number(m[2]) > 59) return null;
    const s = Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    return s > 0 && s <= LONGEST ? s : null;
  }
  const minutes = /^\d{1,4}(?:[.,]\d+)?$/.test(String(text).trim()) ? Number(String(text).trim().replace(',', '.')) : NaN;
  const s = Math.round(minutes * 60);
  return s > 0 && s <= LONGEST ? s : null;
}
export function lengthText(seconds) {
  const s = Math.abs(Math.trunc(seconds)),
    two = (n) => String(n).padStart(2, '0'),
    h = Math.floor(s / 3600);
  return (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60);
}
/** The next time the clock shows `until`, or the one that just passed (up to an hour ago), in ms. */
export function nextTime(until, now) {
  const [, h, m] = DAYTIME.exec(until),
    d = new Date(now);
  d.setHours(Number(h), Number(m), 0, 0);
  if (d - now < -3600_000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

// A run is { at, spent, more }: `at` when it was started (null while it stands), the seconds
// spent before that, and the seconds the operator added. A timer to a time of day has `to`.
export const FRESH = { at: null, spent: 0, more: 0 };
export function cleanRuns(raw, timers) {
  const out = {};
  for (const { id } of timers) {
    const r = raw?.[id];
    if (!r || typeof r !== 'object') continue;
    const n = (v, or) => (typeof v === 'number' && Number.isFinite(v) ? v : or);
    out[id] = { at: n(r.at, null), spent: Math.max(0, n(r.spent, 0)), more: n(r.more, 0), ...(n(r.to, null) !== null && { to: r.to }) };
  }
  return out;
}
const spentOf = (run, now) => run.spent + (run.at === null ? 0 : Math.max(0, (now - run.at) / 1000));

/** What a timer shows: { seconds, text, running, started, tone, part }. `seconds` below zero is overtime;
 *  `part` is the share that is left, 0 to 1, or null for a stopwatch. */
export function readTimer(t, run = FRESH, now = Date.now()) {
  const spent = spentOf(run, now),
    started = run.at !== null || spent > 0;
  if (t.mode === 'up') {
    const s = Math.max(0, Math.floor(spent + run.more));
    return { seconds: s, text: lengthText(s), running: run.at !== null, started, tone: '', part: null };
  }
  let left, total;
  if (t.mode === 'until') {
    const to = run.to ?? nextTime(t.until, now);
    // While it is held the time still runs out: the end does not move.
    left = (to - now) / 1000 + run.more;
    total = run.at === null ? 0 : (to - run.at) / 1000 + run.more;
  } else {
    total = t.seconds + run.more;
    left = total - spent;
  }
  // Full seconds: 5:00 stays for a second, 0:00 shows when the time is up, then -0:01.
  let s = Math.ceil(left - 1e-6);
  if (t.end !== 'over' || !started) s = Math.max(0, s);
  return {
    seconds: s + 0,
    text: (s < 0 ? '-' : '') + lengthText(s),
    running: run.at !== null && (left > 0 || t.end === 'over'),
    started,
    tone: !started ? '' : left <= 0 ? 'over' : left <= t.warn ? 'warn' : '',
    part: total > 0 ? Math.min(1, Math.max(0, left / total)) : started ? 0 : 1,
    done: started && left <= 0,
  };
}

/** The next run after an order: start, pause, run (starts or pauses), reset, restart, add. */
export function orderRun(t, run = FRESH, what, now, seconds = 0) {
  const going = run.at !== null;
  if (what === 'run') what = going ? 'pause' : 'start';
  if (what === 'restart') return orderRun(t, FRESH, 'start', now);
  if (what === 'reset') return { ...FRESH };
  if (what === 'add') return { ...run, more: run.more + seconds };
  if (what === 'start') return going ? run : { ...run, at: now, ...(t.mode === 'until' && { to: run.to ?? nextTime(t.until, now) }) };
  if (what === 'pause') return going && t.mode !== 'until' ? { ...run, at: null, spent: spentOf(run, now) } : t.mode === 'until' ? { ...FRESH } : run;
  return run;
}

/** Reads "Talk start", "Talk +1:00", "Talk 5:00" or "start" (the first timer): { name, what, seconds } or null. */
export function readTimerOrder(text) {
  const t = String(text || '').trim();
  const m = /^(?:(.*\S)\s+)?(start|pause|stop|run|reset|restart|[+-]?\d[\d:.,]*)$/i.exec(t);
  if (!m) return null;
  const word = m[2].toLowerCase(),
    name = m[1] || '';
  if (/^[+-]/.test(word)) {
    const s = readLength(word.slice(1));
    return s ? { name, what: 'add', seconds: word[0] === '-' ? -s : s } : null;
  }
  if (/^\d/.test(word)) {
    const s = readLength(word);
    return s ? { name, what: 'set', seconds: s } : null;
  }
  return { name, what: word === 'stop' ? 'pause' : word };
}

/** The timers with their runs. `timers()` gives the list; `save(runs)` keeps the runs on this computer. */
export function createStageTimers({ timers, runs = {}, save = () => {}, setLength = () => {}, onChange = () => {}, clock = Date.now }) {
  const put = (id, run) => {
    runs = { ...runs, [id]: run };
    save(runs);
    onChange();
  };
  const find = (name) => {
    const list = timers();
    return !name ? list[0] : list.find((t) => t.id === name || t.name.toLowerCase() === name.toLowerCase()) || list[Number(/^#?(\d)$/.exec(name)?.[1]) - 1];
  };
  function order(id, what, seconds) {
    const t = timers().find((x) => x.id === id);
    if (t) put(id, orderRun(t, runs[id], what, clock(), seconds));
  }
  return {
    order,
    read: (t) => readTimer(t, runs[t.id], clock()),
    /** An order as text, from a cue or another program. Gives '' or what is wrong. */
    say(text) {
      const o = readTimerOrder(text);
      if (!o) return 'Type a timer and start, pause, reset, restart, +1:00, -1:00 or a new length such as 5:00.';
      const t = find(o.name);
      if (!t) return o.name ? 'There is no timer called ' + o.name + '.' : 'There are no stage timers yet.';
      if (o.what === 'set') {
        setLength(t.id, o.seconds);
        put(t.id, orderRun(t, FRESH, 'start', clock()));
      } else order(t.id, o.what, o.seconds);
      return '';
    },
    /** Starts the next timer where one has ended and asks for that. Call often. */
    tick() {
      const list = timers();
      for (const [i, t] of list.entries()) {
        if (t.end !== 'next' || t.mode === 'up' || runs[t.id]?.at == null || !readTimer(t, runs[t.id], clock()).done) continue;
        put(t.id, { ...FRESH, spent: t.seconds });
        const next = list[i + 1];
        if (next && runs[next.id]?.at == null) put(next.id, orderRun(next, FRESH, 'start', clock()));
      }
    },
    /** For the stage display: only what changes once a second. */
    state: () => {
      const out = timers().filter((t) => t.stage).map((t) => {
        const r = readTimer(t, runs[t.id], clock());
        return { name: t.name, text: r.text, tone: r.tone, running: r.running, part: r.part === null ? undefined : Math.round(r.part * 200) / 200 };
      });
      return out.length ? out : undefined;
    },
    /** {timer} is the first one that runs, {timer1} to {timer8} go by number. */
    words() {
      const out = {};
      for (const [i, t] of timers().entries()) {
        const r = readTimer(t, runs[t.id], clock());
        out['timer' + (i + 1)] = r.text;
        if (r.running && out.timer === undefined) out.timer = r.text;
      }
      if (out.timer === undefined && out.timer1 !== undefined) out.timer = out.timer1;
      return out;
    },
    forget() {
      runs = cleanRuns(runs, timers());
      save(runs);
    },
  };
}
