// Show schedule for an unattended studio: rows by weekday and time (or around
// sunrise and sunset, worked out here from the place) and events from an ICS
// calendar. Pure logic, so it is unit tested in Node; schedule-ui.js runs it.

export const ACTIONS = [
  ['start', 'Start the show'],
  ['stop', 'Close the show'],
  ['cue', 'Take a cue'],
  ['shutdown', 'Close the show and shut this computer down'],
];
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MAX_ROWS = 60;
export const MAX_EVENTS = 500;
const DAY = 86400000;

export const defaultSchedule = () => ({ rows: [], events: [], place: null, warmup: 0 });

// ── Sunrise and sunset ──
const rad = Math.PI / 180;
// Minutes after midnight UTC on that date, or null in polar day and night. NOAA's
// sunrise equations with the usual 0.833° for refraction; within a minute or two.
export function sunMinutes(year, month, day, { lat, lon }, which) {
  const at = (minutes) => {
    const days = (Date.UTC(year, month - 1, day) + minutes * 60000 - Date.UTC(2000, 0, 1, 12)) / DAY;
    const t = days / 36525;
    const mean = 280.46646 + t * (36000.76983 + t * 0.0003032),
      anomaly = (357.52911 + t * (35999.05029 - 0.0001537 * t)) * rad,
      e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const centre =
      Math.sin(anomaly) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * anomaly) * (0.019993 - 0.000101 * t) + Math.sin(3 * anomaly) * 0.000289;
    const omega = (125.04 - 1934.136 * t) * rad;
    const long = (mean + centre - 0.00569 - 0.00478 * Math.sin(omega)) * rad;
    const tilt = (23.439291 - 0.0130042 * t + 0.00256 * Math.cos(omega)) * rad;
    const declination = Math.asin(Math.sin(tilt) * Math.sin(long));
    const y = Math.tan(tilt / 2) ** 2,
      l = mean * rad;
    const equation =
      (4 / rad) *
      (y * Math.sin(2 * l) - 2 * e * Math.sin(anomaly) + 4 * e * y * Math.sin(anomaly) * Math.cos(2 * l) - 0.5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * anomaly));
    const cos = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(declination)) - Math.tan(lat * rad) * Math.tan(declination);
    if (cos > 1 || cos < -1) return null;
    const angle = Math.acos(cos) / rad;
    return 720 - 4 * (lon + (which === 'sunrise' ? angle : -angle)) - equation;
  };
  const first = at(720 - 4 * lon);
  return first === null ? null : at(first);
}

// ── Times: "19:30", "sunset", "sunset+30", "sunrise-15" ──
export function parseWhen(text) {
  const t = String(text ?? '').trim().toLowerCase();
  const clock = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (clock && Number(clock[1]) < 24 && Number(clock[2]) < 60) return { minutes: Number(clock[1]) * 60 + Number(clock[2]) };
  const sun = /^(sunrise|sunset)\s*(?:([+-])\s*(\d{1,3}))?$/.exec(t);
  if (sun) return { sun: sun[1], offset: sun[3] ? Number(sun[2] + sun[3]) : 0 };
  return null;
}
export function whenText(text) {
  const w = parseWhen(text);
  if (!w) return '';
  if (w.sun) return w.sun + (w.offset ? (w.offset > 0 ? '+' : '') + w.offset : '');
  return String(Math.floor(w.minutes / 60)).padStart(2, '0') + ':' + String(w.minutes % 60).padStart(2, '0');
}

// ── Time zones, for calendar events that name one ──
const zones = new Map();
function zone(name) {
  if (!zones.has(name)) {
    let format = null;
    try {
      format = new Intl.DateTimeFormat('en-US', { timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    } catch {}
    zones.set(name, format);
  }
  return zones.get(name);
}
// The instant of a wall clock time in a zone; '' is this computer's own.
export function wallTime(y, mo, d, h, mi, s, tz) {
  if (tz === 'UTC') return Date.UTC(y, mo - 1, d, h, mi, s);
  const format = tz && zone(tz);
  if (!format) return new Date(y, mo - 1, d, h, mi, s).getTime();
  const wanted = Date.UTC(y, mo - 1, d, h, mi, s);
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)]));
    at += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  }
  return at;
}

// ── Validation ──
const text = (x, max) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
export function validateSchedule(raw) {
  const out = defaultSchedule();
  if (raw === undefined || raw === null) return out;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid schedule.');
  if (raw.place) {
    const { lat, lon } = raw.place;
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new Error('Invalid place for sunrise and sunset.');
    out.place = { lat: Number(lat), lon: Number(lon) };
  }
  if (raw.warmup !== undefined) {
    if (!(raw.warmup >= 0 && raw.warmup <= 120)) throw new Error('Invalid projector warm-up.');
    out.warmup = Math.round(raw.warmup);
  }
  const rows = raw.rows ?? [],
    events = raw.events ?? [];
  if (!Array.isArray(rows) || rows.length > MAX_ROWS || !Array.isArray(events) || events.length > MAX_EVENTS) throw new Error('Invalid schedule.');
  out.rows = rows.map((r) => {
    if (!r || !parseWhen(r.when) || !ACTIONS.some(([id]) => id === r.action) || !Array.isArray(r.days) || r.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
      throw new Error('Invalid schedule row.');
    const row = { days: [...new Set(r.days)].sort(), when: whenText(r.when), action: r.action };
    if (text(r.target, 72)) row.target = text(r.target, 72);
    if (r.off === true) row.off = true;
    return row;
  });
  out.events = events.map((e) => {
    if (!e || !validParts(e.start) || !(e.minutes >= 0 && e.minutes <= 44640)) throw new Error('Invalid calendar event.');
    const event = { name: text(e.name, 120), start: e.start.map(Number), minutes: e.minutes };
    if (text(e.tz, 60)) event.tz = text(e.tz, 60);
    if (e.repeat) {
      const { every, step, days, until, count, except } = e.repeat;
      if (!['day', 'week', 'month', 'year'].includes(every) || !(Number.isInteger(step) && step >= 1 && step <= 999)) throw new Error('Invalid calendar event.');
      event.repeat = { every, step };
      if (Array.isArray(days) && days.length) event.repeat.days = days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
      if (Number.isFinite(until)) event.repeat.until = until;
      if (Number.isInteger(count) && count > 0) event.repeat.count = count;
      if (Array.isArray(except) && except.length) event.repeat.except = except.filter((x) => typeof x === 'string').slice(0, 366);
    }
    return event;
  });
  return out;
}
const validParts = (p) =>
  Array.isArray(p) && p.length === 6 && p.every((n) => Number.isInteger(n)) && p[0] > 1970 && p[0] < 2200 && p[1] >= 1 && p[1] <= 12 && p[2] >= 1 && p[2] <= 31 && p[3] >= 0 && p[3] < 24 && p[4] >= 0 && p[4] < 60 && p[5] >= 0 && p[5] < 61;
export function packSchedule(s) {
  const out = {};
  if (s.rows.length) out.rows = s.rows;
  if (s.events.length) out.events = s.events;
  if (s.place) out.place = s.place;
  if (s.warmup) out.warmup = s.warmup;
  return Object.keys(out).length ? out : undefined;
}

// ── ICS calendars ──
const WEEK = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const unescape = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
function icsTime(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(value.trim());
  if (!m) return null;
  const tz = m[7] ? 'UTC' : (/TZID="?([^";:]+)"?/i.exec(params) || [])[1] || '';
  return { parts: [m[1], m[2], m[3], m[4] || 0, m[5] || 0, m[6] || 0].map(Number), tz, wholeDay: !m[4] };
}
const instant = (t) => wallTime(...t.parts, t.tz);
const dayKey = (p) => p.slice(0, 3).join('-');

// Reads the events of a calendar file. Returns { events, skipped } where skipped
// names what could not be used and why.
export function readIcs(source) {
  const lines = String(source).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  if (!lines.some((l) => /^BEGIN:VCALENDAR/i.test(l))) throw new Error('This is not an ICS calendar file.');
  const events = [],
    skipped = [],
    moved = [];
  let item = null,
    depth = 0;
  for (const line of lines) {
    if (/^BEGIN:VEVENT/i.test(line)) {
      item = { except: [] };
      depth = 0;
      continue;
    }
    if (!item) continue;
    if (/^BEGIN:/i.test(line)) depth++; // A reminder inside the event has times of its own.
    else if (/^END:VEVENT/i.test(line)) {
      add(item);
      item = null;
    } else if (/^END:/i.test(line)) depth--;
    else if (!depth) {
      const m = /^([A-Z-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/i.exec(line);
      if (!m) continue;
      const key = m[1].toUpperCase();
      if (key === 'SUMMARY') item.name = unescape(m[3]);
      else if (key === 'UID') item.uid = m[3].trim();
      else if (key === 'STATUS') item.status = m[3].trim().toUpperCase();
      else if (key === 'DTSTART') item.start = icsTime(m[3], m[2]);
      else if (key === 'DTEND') item.end = icsTime(m[3], m[2]);
      else if (key === 'DURATION') item.duration = duration(m[3]);
      else if (key === 'RRULE') item.rule = m[3].trim();
      else if (key === 'RECURRENCE-ID') item.instance = icsTime(m[3], m[2]);
      else if (key === 'EXDATE') for (const v of m[3].split(',')) item.except.push(icsTime(v, m[2]));
    }
  }
  function add(e) {
    const name = e.name || 'Untitled event';
    // One changed or cancelled date of a repeating event replaces that date.
    if (e.instance && e.uid) moved.push([e.uid, dayKey(e.instance.parts)]);
    if (!e.start) return skipped.push(name + ': no start time');
    if (e.status === 'CANCELLED') return;
    if (e.start.wholeDay) return skipped.push(name + ': an all-day event has no time to start at');
    const minutes = Math.round(e.end ? (instant(e.end) - instant(e.start)) / 60000 : e.duration || 0);
    if (!(minutes >= 0 && minutes <= 44640)) return skipped.push(name + ': its end is before its start, or over a month later');
    const event = { name: name.slice(0, 120), start: e.start.parts, minutes, uid: e.uid };
    if (e.start.tz) event.tz = e.start.tz;
    if (e.start.tz && e.start.tz !== 'UTC' && !zone(e.start.tz)) skipped.push(name + ': time zone "' + e.start.tz + '" is not known here, so this computer’s zone is used');
    if (e.rule) {
      const rule = Object.fromEntries(e.rule.split(';').map((p) => p.split('=')).map(([k, v]) => [k.toUpperCase(), v]));
      const every = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[rule.FREQ];
      const byDay = rule.BYDAY?.split(',') || [];
      const odd = Object.keys(rule).filter((k) => !['FREQ', 'INTERVAL', 'UNTIL', 'COUNT', 'BYDAY', 'WKST'].includes(k) && !(k === 'BYMONTHDAY' && Number(rule[k]) === e.start.parts[2]) && !(k === 'BYMONTH' && Number(rule[k]) === e.start.parts[1]));
      if (!every || odd.length || (byDay.length && (every === 'month' || every === 'year' || byDay.some((d) => !WEEK.includes(d)))))
        return skipped.push(name + ': repeats in a way that is not supported (' + e.rule + ')');
      event.repeat = { every, step: Math.max(1, Number(rule.INTERVAL) || 1) };
      if (byDay.length) event.repeat.days = byDay.map((d) => WEEK.indexOf(d));
      if (rule.COUNT) event.repeat.count = Number(rule.COUNT);
      if (rule.UNTIL) {
        const until = icsTime(rule.UNTIL, e.start.tz ? 'TZID=' + e.start.tz : '');
        if (until) event.repeat.until = until.wholeDay ? wallTime(...until.parts.slice(0, 3), 23, 59, 59, until.tz) : instant(until);
      }
      if (e.except.length) event.repeat.except = e.except.filter(Boolean).map((t) => dayKey(t.parts));
    }
    events.push(event);
  }
  for (const [uid, key] of moved) {
    const series = events.find((e) => e.uid === uid && e.repeat);
    if (series) (series.repeat.except ||= []).push(key);
  }
  for (const e of events) delete e.uid;
  if (events.length > MAX_EVENTS) throw new Error('This calendar has ' + events.length + ' events; the schedule holds ' + MAX_EVENTS + '.');
  return { events, skipped };
}
function duration(value) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  return m ? ((Number(m[1] || 0) * 7 + Number(m[2] || 0)) * 24 + Number(m[3] || 0)) * 60 + Number(m[4] || 0) + Number(m[5] || 0) / 60 : 0;
}

// Start times of an event in [from, to).
function eventStarts(e, from, to) {
  const [y, mo, d, h, mi, s] = e.start;
  const tz = e.tz || '';
  const first = wallTime(y, mo, d, h, mi, s, tz);
  if (!e.repeat) return first >= from && first < to ? [first] : [];
  const { every, step, until = Infinity, count = Infinity, except = [] } = e.repeat;
  const out = [];
  const startDay = Date.UTC(y, mo - 1, d);
  let seen = 0;
  // Without a count, jump close to the wanted dates instead of walking every one.
  const skip = count === Infinity && from > first;
  if (every === 'day' || every === 'week') {
    const days = every === 'week' ? (e.repeat.days || [new Date(startDay).getUTCDay()]) : e.repeat.days;
    const weekOf = (t) => Math.floor((t / DAY + 3) / 7); // Weeks begin on Monday.
    let i = skip ? Math.max(0, Math.floor((from - first) / DAY) - 1) : 0;
    for (; i < 40000; i++) {
      const date = new Date(startDay + i * DAY);
      if (every === 'day' ? i % step : (weekOf(date.getTime()) - weekOf(startDay)) % step) continue;
      if (days && !days.includes(date.getUTCDay())) continue;
      if (!push([date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()])) break;
    }
  } else {
    const months = every === 'year' ? 12 * step : step;
    for (let i = 0; i < 5000; i++) {
      const month = mo - 1 + i * months;
      const date = new Date(Date.UTC(y, month, d));
      if (date.getUTCDate() !== d) continue; // No 31st in this month.
      if (!push([date.getUTCFullYear(), date.getUTCMonth() + 1, d])) break;
    }
  }
  function push(p) {
    const at = wallTime(...p, h, mi, s, tz);
    if (at > until || at >= to || ++seen > count) return false;
    if (at >= from && !except.includes(p.join('-'))) out.push(at);
    return true;
  }
  return out;
}

// Everything due in [from, to), in order: { at, action, target, name }. Projector
// warm-up comes before each start as an action of its own.
export function occurrences(schedule, from, to) {
  const out = [];
  const lead = schedule.warmup * 60000;
  const add = (at, action, target, name) => {
    if (at >= from && at < to) out.push({ at, action, target, name });
    if (action === 'start' && lead && at - lead >= from && at - lead < to) out.push({ at: at - lead, action: 'warm', target: '', name, for: at });
  };
  const first = new Date(from);
  const days = Math.ceil((to + lead - from) / DAY) + 2;
  for (const row of schedule.rows) {
    if (row.off) continue;
    const w = parseWhen(row.when);
    for (let i = -1; i < days; i++) {
      const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
      if (row.days.length && !row.days.includes(day.getDay())) continue;
      let at;
      if (!w.sun) at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, w.minutes).getTime();
      else {
        const m = schedule.place && sunMinutes(day.getFullYear(), day.getMonth() + 1, day.getDate(), schedule.place, w.sun);
        if (m === null || m === undefined || !schedule.place) continue;
        at = Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) + Math.round(m + w.offset) * 60000;
      }
      add(at, row.action, row.target || '', '');
    }
  }
  for (const e of schedule.events)
    for (const at of eventStarts(e, from - e.minutes * 60000, to + lead)) {
      add(at, 'start', e.name, e.name);
      if (e.minutes) add(at + e.minutes * 60000, 'stop', '', e.name);
    }
  // One event ending as the next begins is a change of show, not a closed house.
  const rank = { stop: 0, warm: 1, start: 2, cue: 3 };
  return out.sort((a, b) => a.at - b.at || rank[a.action] - rank[b.action]);
}

// Whether the house should be open now, for a studio that starts late: the last
// start or stop of the past day, when it is a start.
export function catchUp(schedule, now) {
  const last = occurrences(schedule, now - DAY, now + 1).filter((o) => ['start', 'stop', 'shutdown'].includes(o.action)).at(-1);
  return last?.action === 'start' ? last : null;
}

// Runs the schedule: tick(now) returns what came due since the last call. After a
// long sleep of the computer only the newest start or stop counts.
export function createScheduleClock(now) {
  let last = now;
  return {
    reset(at) {
      last = at;
    },
    tick(schedule, at) {
      const from = last + 1;
      if (at < last) {
        last = at; // The computer's clock was set back.
        return [];
      }
      last = at;
      const due = occurrences(schedule, from, at + 1);
      if (at - from < 120000) return due;
      const main = due.filter((o) => o.action !== 'cue' && o.action !== 'warm').at(-1);
      // Somebody just woke this computer: too late to shut it down, but the show stays closed.
      if (main?.action === 'shutdown') return [{ ...main, action: 'stop' }];
      return main ? [main] : [];
    },
  };
}

// What a target names: a song first, then a cue. '' or an unknown name is the whole list.
export function findTarget(target, cues, songs, cueName) {
  const t = String(target || '').trim().toLowerCase();
  if (!t) return { index: 0, whole: true };
  const song = songs.find((s) => s.name.toLowerCase() === t);
  if (song) return { index: song.start };
  const cue = cues.findIndex((c, i) => (c.label || '').toLowerCase() === t || cueName(i).toLowerCase() === t);
  if (cue >= 0) return { index: cue };
  const number = /^(?:cue\s*)?(\d+)$/.exec(t);
  if (number && cues[Number(number[1]) - 1]) return { index: Number(number[1]) - 1 };
  return { index: 0, whole: true, missing: true };
}
