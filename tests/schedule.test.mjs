import test from 'node:test';
import assert from 'node:assert/strict';
import { catchUp, createScheduleClock, findTarget, occurrences, packSchedule, readIcs, sunMinutes, validateSchedule, wallTime, whenText } from '../schedule.js';
import { createProjectorRun } from '../projector-run.js';
import { playCsv } from '../play-log.js';

const local = (...p) => new Date(p[0], p[1] - 1, ...p.slice(2)).getTime();
const list = (s, from, to) => occurrences(s, from, to).map((o) => [o.action, new Date(o.at).toISOString(), o.target]);

test('sunrise and sunset match published times to a minute or two', () => {
  const near = (got, h, m) => assert.ok(Math.abs(got - (h * 60 + m)) <= 2, got + ' for ' + h + ':' + m);
  const berlin = { lat: 52.52, lon: 13.405 };
  near(sunMinutes(2026, 6, 21, berlin, 'sunrise'), 2, 43);
  near(sunMinutes(2026, 6, 21, berlin, 'sunset'), 19, 33);
  near(sunMinutes(2026, 12, 21, berlin, 'sunset'), 14, 54);
  // Sydney: sunset on 21 December is 20:05 local, 09:05 UTC.
  near(sunMinutes(2026, 12, 21, { lat: -33.87, lon: 151.21 }, 'sunset'), 9, 5);
  assert.equal(sunMinutes(2026, 6, 21, { lat: 78.2, lon: 15.6 }, 'sunset'), null);
});

test('rows by weekday, time and sun, with the projector warm-up ahead', () => {
  assert.equal(whenText('Sunset + 30'), 'sunset+30');
  assert.equal(whenText('7:05'), '07:05');
  assert.equal(whenText('25:00'), '');
  const s = validateSchedule({ warmup: 10, rows: [{ days: [1], when: '19:30', action: 'start', target: 'Opening' }, { days: [], when: '23:00', action: 'stop' }, { days: [], when: '12:00', action: 'cue', off: true }] });
  // 5 January 2026 is a Monday.
  const got = occurrences(s, local(2026, 1, 5), local(2026, 1, 7));
  assert.deepEqual(got.map((o) => [o.action, o.at]), [
    ['warm', local(2026, 1, 5, 19, 20)], ['start', local(2026, 1, 5, 19, 30)], ['stop', local(2026, 1, 5, 23)], ['stop', local(2026, 1, 6, 23)],
  ]);
  assert.equal(got[1].target, 'Opening');
  // Without a place a sun row never fires; with one it does.
  const sun = { rows: [{ days: [], when: 'sunset+30', action: 'start' }] };
  assert.equal(occurrences(validateSchedule(sun), local(2026, 6, 21), local(2026, 6, 22)).length, 0);
  assert.ok(occurrences(validateSchedule({ ...sun, place: { lat: 52.52, lon: 13.4 } }), Date.UTC(2026, 5, 21, 12), Date.UTC(2026, 5, 22, 12)).some((o) => Math.abs(o.at - Date.UTC(2026, 5, 21, 20, 3)) < 180000));
  assert.throws(() => validateSchedule({ rows: [{ days: [9], when: '10:00', action: 'start' }] }));
  assert.equal(packSchedule(validateSchedule(null)), undefined);
  assert.deepEqual(packSchedule(validateSchedule(packSchedule(s))), packSchedule(s));
});

const ics = (...events) => ['BEGIN:VCALENDAR', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');

test('calendar events: time zones, repeats, exceptions and moved dates', () => {
  assert.equal(wallTime(2026, 7, 1, 20, 0, 0, 'Europe/Berlin'), Date.UTC(2026, 6, 1, 18));
  assert.equal(wallTime(2026, 1, 1, 20, 0, 0, 'America/New_York'), Date.UTC(2026, 0, 2, 1));
  const { events, skipped } = readIcs(
    ics(
      ['SUMMARY:Evening\\, long', ' er show', 'UID:a', 'DTSTART;TZID=Europe/Berlin:20260327T200000', 'DTEND;TZID=Europe/Berlin:20260327T213000', 'RRULE:FREQ=WEEKLY;BYDAY=FR,SA;UNTIL=20260405T000000Z', 'EXDATE;TZID=Europe/Berlin:20260328T200000',
        'BEGIN:VALARM', 'DTSTART:20200101T000000Z', 'END:VALARM'],
      ['SUMMARY:Evening\\, longer show', 'UID:a', 'RECURRENCE-ID;TZID=Europe/Berlin:20260403T200000', 'DTSTART;TZID=Europe/Berlin:20260403T220000', 'DURATION:PT1H'],
      ['SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20260401'],
      ['SUMMARY:Odd', 'DTSTART:20260401T100000Z', 'RRULE:FREQ=MONTHLY;BYDAY=1MO'],
      ['SUMMARY:Off', 'DTSTART:20260401T100000Z', 'STATUS:CANCELLED'],
    ),
  );
  assert.equal(events.length, 2);
  assert.equal(events[0].name, 'Evening, longer show');
  assert.equal(skipped.length, 2);
  const s = validateSchedule({ events });
  // The clocks change on 29 March: 20:00 is 19:00 UTC before and 18:00 after.
  assert.deepEqual(list(s, Date.UTC(2026, 2, 27), Date.UTC(2026, 3, 10)).map((x) => x.slice(0, 2)), [
    ['start', '2026-03-27T19:00:00.000Z'], ['stop', '2026-03-27T20:30:00.000Z'],
    ['start', '2026-04-03T20:00:00.000Z'], ['stop', '2026-04-03T21:00:00.000Z'],
    ['start', '2026-04-04T18:00:00.000Z'], ['stop', '2026-04-04T19:30:00.000Z'],
  ]);
  assert.throws(() => readIcs('hello'));
});

test('daily, counted, monthly and back-to-back events', () => {
  const make = (rule, minutes = 60) => validateSchedule({ events: readIcs(ics(['SUMMARY:A', 'DTSTART:20260131T100000Z', 'DURATION:PT' + minutes + 'M', ...(rule ? ['RRULE:' + rule] : [])])).events });
  const starts = (s, from, to) => list(s, from, to).filter((x) => x[0] === 'start').map((x) => x[1].slice(5, 10));
  assert.deepEqual(starts(make('FREQ=DAILY;INTERVAL=2;COUNT=3'), 0, Date.UTC(2027, 0)), ['01-31', '02-02', '02-04']);
  assert.deepEqual(starts(make('FREQ=DAILY;COUNT=3'), Date.UTC(2026, 1, 2), Date.UTC(2027, 0)), ['02-02']);
  assert.deepEqual(starts(make('FREQ=MONTHLY'), 0, Date.UTC(2026, 6, 1)), ['01-31', '03-31', '05-31']);
  assert.deepEqual(starts(make('FREQ=DAILY'), Date.UTC(2040, 0, 1), Date.UTC(2040, 0, 3)), ['01-01', '01-02']);
  // A stop and a start at the same moment: the start comes last and wins.
  const day = make('FREQ=DAILY', 1440);
  assert.deepEqual(list(day, Date.UTC(2026, 1, 1, 10), Date.UTC(2026, 1, 1, 11)).map((x) => x[0]), ['stop', 'start']);
});

test('the clock fires once, and a late start or a long sleep catches up', () => {
  const s = validateSchedule({ rows: [{ days: [], when: '10:00', action: 'start' }, { days: [], when: '11:00', action: 'cue' }, { days: [], when: '18:00', action: 'stop' }] });
  const clock = createScheduleClock(local(2026, 1, 5, 9, 59, 59));
  assert.deepEqual(clock.tick(s, local(2026, 1, 5, 10)).map((o) => o.action), ['start']);
  assert.deepEqual(clock.tick(s, local(2026, 1, 5, 10, 0, 1)), []);
  assert.deepEqual(clock.tick(s, local(2026, 1, 6, 9)).map((o) => o.action), ['stop']);
  assert.equal(catchUp(s, local(2026, 1, 5, 12)).at, local(2026, 1, 5, 10));
  assert.equal(catchUp(s, local(2026, 1, 5, 20)), null);
});

test('a target is a song, a cue name or a cue number', () => {
  const cues = [{ label: 'Doors' }, { label: 'Encore' }, {}];
  const songs = [{ name: 'Encore', start: 2 }];
  const find = (t) => findTarget(t, cues, songs, (i) => cues[i].label || 'Tidal Knot');
  assert.deepEqual(find('encore'), { index: 2 });
  assert.deepEqual(find('Doors'), { index: 0 });
  assert.deepEqual(find('tidal knot'), { index: 2 });
  assert.deepEqual(find('cue 2'), { index: 1 });
  assert.equal(find('').whole, true);
  assert.equal(find('Nothing').missing, true);
});

test('projectors warm up with the shutter closed, and a newer order wins', async () => {
  const sent = [];
  let lamp = 0;
  const run = createProjectorRun({
    projectors: () => [{ name: 'A', host: '10.0.0.1' }, { name: 'B', host: '' }],
    wait: async () => {},
    ask: async (p, c) => {
      sent.push(c);
      if (c === 'shutterClose' && lamp++ < 2) return { ok: false, message: 'busy' };
      return { ok: true, reply: c === 'power' ? '1' : 'OK' };
    },
  });
  await run.warm();
  assert.deepEqual(sent, ['powerOn', 'shutterClose', 'shutterClose', 'shutterClose']);
  sent.length = 0;
  await run.open();
  assert.deepEqual(sent, ['power', 'shutterOpen']);
  sent.length = 0;
  await run.close();
  assert.deepEqual(sent, ['shutterClose', 'powerOff']);
});

test('proof of play as CSV', () => {
  const csv = playCsv([{ start: Date.UTC(2026, 0, 5, 10), end: Date.UTC(2026, 0, 5, 10, 1), show: 'A, B', cue: 1, name: '=1+1', scene: 'Tidal' }]);
  const [head, row] = csv.split('\r\n');
  assert.equal(head.split(',').length, 10);
  assert.match(row, /,60,"A, B",,1,'=1\+1,Tidal,,/);
  assert.match(row, /^2026-01-0\dT\d\d:[03]0:00[+-]\d\d:\d\d/);
});

test('a shutdown closes the day, and one that was slept through only closes the show', () => {
  const schedule = validateSchedule({ rows: [{ days: [], when: '18:00', action: 'start' }, { days: [], when: '23:00', action: 'shutdown' }] });
  const at = (h, m = 0) => new Date(2026, 5, 10, h, m).getTime();
  assert.equal(catchUp(schedule, at(20)).action, 'start');
  assert.equal(catchUp(schedule, at(23, 30)), null);
  const clock = createScheduleClock(at(22, 59));
  assert.deepEqual(clock.tick(schedule, at(23, 0)).map((o) => o.action), ['shutdown']);
  assert.deepEqual(createScheduleClock(at(22)).tick(schedule, at(23, 30)).map((o) => o.action), ['stop']);
});
