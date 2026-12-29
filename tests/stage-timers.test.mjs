import test from 'node:test';
import assert from 'node:assert/strict';
import { FRESH, cleanRuns, createStageTimers, lengthText, newTimer, nextTime, orderRun, readLength, readTimer, readTimerOrder, validateTimers } from '../stage-timers.js';
import { parseSendText, sendText } from '../show-control.js';
import { routeCommand } from '../bridge-client.js';
import { fillIn } from '../overlays.js';

const T = new Date(2026, 5, 1, 19, 50, 0).getTime();
const timer = (more) => validateTimers([{ ...newTimer(1), ...more }])[0];

test('lengths are minutes, or minutes and seconds', () => {
  assert.deepEqual(['5', '1.5', '5:30', '1:00:00', '90:00', '0', 'x', '5:75', '1:60:00', '25:00:00'].map(readLength), [300, 90, 330, 3600, 5400, null, null, null, null, null]);
  assert.deepEqual([0, 59, 600, 3661, -61].map(lengthText), ['0:00', '0:59', '10:00', '1:01:01', '1:01']);
});
test('a countdown warns, reaches zero and goes on below it', () => {
  const t = timer({ seconds: 120, warn: 60 });
  assert.deepEqual([readTimer(t, FRESH, T).text, readTimer(t, FRESH, T).tone, readTimer(t, FRESH, T).running], ['2:00', '', false]);
  const run = orderRun(t, FRESH, 'start', T),
    at = (s) => readTimer(t, run, T + s * 1000);
  assert.deepEqual([at(0.4).text, at(1.2).text, at(60).tone, at(59).tone], ['2:00', '1:59', 'warn', '']);
  assert.deepEqual([at(120).text, at(120).tone, at(121.5).text, at(200).text], ['0:00', 'over', '-0:01', '-1:20']);
  assert.equal(at(30).part, 0.75);
  assert.equal(readTimer({ ...t, end: 'stop' }, run, T + 200_000).text, '0:00');
  assert.equal(readTimer({ ...t, end: 'stop' }, run, T + 200_000).running, false);
});
test('pausing, going on and adding minutes', () => {
  const t = timer({ seconds: 120 });
  let run = orderRun(t, FRESH, 'run', T);
  run = orderRun(t, run, 'run', T + 30_000);
  assert.equal(readTimer(t, run, T + 90_000).text, '1:30');
  run = orderRun(t, run, 'add', T + 90_000, 60);
  run = orderRun(t, run, 'start', T + 90_000);
  assert.equal(readTimer(t, run, T + 100_000).text, '2:20');
  assert.equal(readTimer(t, orderRun(t, run, 'reset', T), T).text, '2:00');
});
test('a time of day, also past midnight, keeps its goal once started', () => {
  const t = timer({ mode: 'until', until: '20:00' });
  assert.equal(readTimer(t, FRESH, T).text, '10:00');
  const run = orderRun(t, FRESH, 'start', T);
  assert.equal(readTimer(t, run, T + 11 * 60_000).text, '-1:00');
  assert.equal(readTimer(t, run, T + 3 * 3600_000).text, '-2:50:00', 'still the same evening');
  assert.equal(nextTime('00:30', T) - T, 4 * 3600_000 + 40 * 60_000);
});
test('a stopwatch counts up', () => {
  const t = timer({ mode: 'up' }),
    run = orderRun(t, FRESH, 'start', T);
  assert.deepEqual([readTimer(t, run, T + 61_900).text, readTimer(t, run, T).part], ['1:01', null]);
});
test('orders in words, by name, by number and for the first timer', () => {
  assert.deepEqual(readTimerOrder('Main talk start'), { name: 'Main talk', what: 'start' });
  assert.deepEqual(readTimerOrder('Talk +1:30'), { name: 'Talk', what: 'add', seconds: 90 });
  assert.deepEqual(readTimerOrder('-2'), { name: '', what: 'add', seconds: -120 });
  assert.deepEqual(readTimerOrder('Talk 5:00'), { name: 'Talk', what: 'set', seconds: 300 });
  assert.equal(readTimerOrder('Talk'), null);
  let now = T,
    list = [timer({ name: 'Talk', seconds: 60, end: 'next' }), { ...timer({ name: 'Questions', seconds: 30 }), id: 'tzzzzzz2' }];
  const s = createStageTimers({ timers: () => list, clock: () => now, setLength: (id, seconds) => (list = list.map((t) => (t.id === id ? { ...t, seconds } : t))) });
  assert.equal(s.say('talk start'), '');
  assert.match(s.say('Nobody start'), /no timer called Nobody/);
  assert.deepEqual(s.words(), { timer: '1:00', timer1: '1:00', timer2: '0:30' });
  now += 61_000;
  s.tick();
  assert.deepEqual(s.state().map((x) => [x.name, x.text, x.running]), [['Talk', '0:00', false], ['Questions', '0:30', true]]);
  now += 10_000;
  assert.equal(s.words().timer, '0:20');
  assert.equal(s.say('2 5:00'), '');
  assert.equal(s.words().timer2, '5:00');
  assert.equal(fillIn('Back in {timer}', s.words()), 'Back in 5:00');
  assert.equal(fillIn('Back in {timer}', {}), 'Back in ');
});
test('what a show and this computer keep is checked', () => {
  const [t] = validateTimers([{ id: 'nope', name: '', mode: 'x', seconds: -4, until: '9:05', warn: 1e9, end: 7, stage: false }]);
  assert.match(t.id, /^t[a-z0-9]{6,12}$/);
  assert.deepEqual({ ...t, id: 0 }, { id: 0, name: 'Timer 1', mode: 'down', seconds: 1, until: '09:05', warn: 86400, end: 'over', stage: false });
  assert.equal(validateTimers(Array(20).fill({})).length, 8);
  assert.deepEqual(cleanRuns({ [t.id]: { at: 'x', spent: -2, more: 3 }, other: {} }, [t]), { [t.id]: { at: null, spent: 0, more: 3 } });
});
test('from a cue and from other programs', () => {
  assert.equal(sendText(parseSendText('timer Talk start')), 'timer Talk start');
  assert.throws(() => parseSendText('timer Talk'), /Type timer/);
  let said = '';
  assert.equal(routeCommand({ type: 'timer', text: 'Talk start' }, { timer: (x) => ((said = x), '') }), '');
  assert.equal(said, 'Talk start');
});
