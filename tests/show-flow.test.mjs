import test from 'node:test';
import assert from 'node:assert/strict';
import { createIdleWatch, createInterval, followMoves, createJumpCounter, endOfCue, groupOf, locateSong, packFlow, readCueFlow, runDelay, skipper, songAt, songsOf, validateFlow } from '../show-flow.js';
import { nextNavigation, startNavigation } from '../cue-navigation.js';
import { clockFromAddress, locateCue } from '../show-clock.js';
import { cueCsv, cuesFromCsv, isCueSheet } from '../cue-csv.js';
import { reportText, runThrough } from '../run-report.js';

const controls = { intensity: 0.7, scale: 0.5, motion: 0.5, hue: 0 };
const cue = (more = {}) => ({ scene: 'a', controls, seconds: 10, ...more });

test('flow settings: defaults are not saved, bad ones are refused', () => {
  assert.equal(packFlow(validateFlow(undefined)), undefined);
  const flow = { end: 'black', startup: true, idle: { minutes: 5, cue: 2 } };
  assert.deepEqual(packFlow(validateFlow(flow)), flow);
  assert.throws(() => validateFlow({ end: 'explode' }));
  assert.throws(() => validateFlow({ idle: { minutes: -1, cue: 0 } }));
  assert.throws(() => readCueFlow({ song: 'A', songNote: 200 }));
  assert.throws(() => readCueFlow({ song: 'A', songClock: '99:00:00:00' }));
  // Song settings mean nothing without a song.
  assert.deepEqual(readCueFlow({ songNote: 5, group: false }), {});
  assert.deepEqual(readCueFlow({ song: ' Intro ', songEnd: 'wait', songNote: 60, songClock: '01:00:00:00', bpm: 128, jumpTimes: 3, skip: true }),
    { skip: true, jumpTimes: 3, bpm: 128, song: 'Intro', songEnd: 'wait', songNote: 60, songClock: '01:00:00:00' });
});

test('grouped and called-only cues take no turn and no time', () => {
  const cues = [cue({ group: true }), cue({ group: true }), cue(), cue({ skip: true }), cue({ group: true })];
  const skip = skipper(cues);
  assert.deepEqual(cues.map((_, i) => skip(i)), [false, true, false, true, true]);
  assert.deepEqual(groupOf(cues, 0), [1]);
  const nav = (from) => nextNavigation(startNavigation(from), cues.length, 'ordered', 1, Math.random, skip).current;
  assert.equal(nav(-1), 0);
  assert.equal(nav(0), 2);
  assert.equal(nav(2), 0);
  // Two playable cues: shuffle alternates between them.
  let at = nextNavigation(startNavigation(), cues.length, 'shuffle', 1, () => 0, skip);
  const seen = [at.current];
  for (let i = 0; i < 3; i++) seen.push((at = nextNavigation(at, cues.length, 'shuffle', 1, () => 0, skip)).current);
  assert.deepEqual(seen, [0, 2, 0, 2]);
  assert.deepEqual(locateCue(cues, 12), { index: 2, elapsed: 2 });
  assert.equal(locateCue(cues, 20), null);
  // A list of nothing but called-only cues still plays.
  assert.equal(skipper([cue({ skip: true })])(0), false);
});

test('what happens at the end of a cue, a song and the list', () => {
  const cues = [cue({ song: 'One', songEnd: 'loop' }), cue(), cue({ song: 'Two', songEnd: 'wait' }), cue(), cue({ skip: true })];
  const kind = (i, o) => endOfCue(cues, i, o);
  assert.deepEqual(kind(0), { kind: 'next' });
  assert.deepEqual(kind(1), { kind: 'cue', index: 0 });
  assert.deepEqual(kind(1, { manual: true }), { kind: 'next' });
  assert.deepEqual(kind(3), { kind: 'hold' });
  assert.deepEqual(kind(3, { manual: true, end: 'black' }), { kind: 'finish', black: true });
  assert.deepEqual(kind(3, { manual: true }), { kind: 'next' });
  assert.deepEqual(kind(0, { end: 'one' }), { kind: 'repeat' });
  assert.deepEqual(kind(0, { end: 'one', manual: true }), { kind: 'next' });
  const plain = [cue(), cue()];
  assert.deepEqual(endOfCue(plain, 1, { end: 'hold' }), { kind: 'finish', black: false });
  assert.deepEqual(endOfCue(plain, 1, { end: 'hold', jumping: true }), { kind: 'next' });
  assert.deepEqual(endOfCue(plain, 0, { end: 'hold', order: 'shuffle', visited: [1, 0] }), { kind: 'finish', black: false });
  assert.deepEqual(endOfCue(plain, 1, { end: 'hold', order: 'shuffle', visited: [1] }), { kind: 'next' });
});

test('songs, and finding one by its own timecode', () => {
  const cues = [cue(), cue({ song: 'One', songClock: '01:00:00:00', songNote: 60 }), cue(), cue({ song: 'Two', songClock: '02:00:00:00' })];
  const songs = songsOf(cues);
  assert.deepEqual(songs.map((s) => [s.name, s.start, s.end, s.seconds, s.note]), [['One', 1, 2, 20, 60], ['Two', 3, 3, 10, null]]);
  assert.equal(songAt(songs, 0), -1);
  assert.equal(songAt(songs, 2), 0);
  const at = (hours, seconds) => clockFromAddress({ hours, minutes: 0, seconds, frames: 0 }, 25);
  assert.deepEqual(locateSong(cues, at(1, 12)), { index: 2, elapsed: 2 });
  assert.deepEqual(locateSong(cues, at(2, 3)), { index: 3, elapsed: 3 });
  assert.equal(locateSong(cues, at(1, 45)), null);
  assert.equal(locateSong([cue()], at(1, 0)), undefined);
});

test('counted jumps, interludes and idle', () => {
  const jumps = createJumpCounter();
  const c = cue({ jump: 0, jumpTimes: 2 });
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 2; i++) {
      assert.equal(jumps.ready(c, 3), true);
      jumps.leave(c, 3, true);
    }
    assert.equal(jumps.ready(c, 3), false);
    jumps.leave(c, 3, false);
  }
  const interval = createInterval();
  assert.equal(interval.tick(59, 1), false);
  assert.equal(interval.tick(1, 1), true);
  assert.equal(interval.tick(1, 1), false);
  assert.equal(interval.tick(1000, 0), false);
  const idle = createIdleWatch(0);
  assert.equal(idle.tick(59000, 1), false);
  assert.equal(idle.active(59000), false);
  assert.equal(idle.tick(60000, 1), false);
  assert.equal(idle.tick(119000, 1), true);
  assert.equal(idle.tick(120000, 1), false);
  assert.equal(idle.active(121000), true);
});

test('run delay grows only once a cue outstays its hold', () => {
  const cues = [cue(), cue({ skip: true }), cue()];
  assert.equal(runDelay(cues, 0, 0, 8, 8), 0);
  assert.equal(runDelay(cues, 0, 0, 25, 25), 15);
  assert.equal(runDelay(cues, 0, 2, 1, 26), 15);
  assert.equal(runDelay(cues, 0, 2, 1, 6), -5);
});

test('a cue sheet goes out and comes back, and keeps what it has no column for', () => {
  const cues = [
    cue({ label: 'House, "open"', notes: 'Line one\nline two', sends: [{ kind: 'osc', address: '/a' }] }),
    cue({ scene: 'b', seconds: 7, fade: 2, advance: 'manual', label: '=SUM(1)', song: 'Encore', bpm: 128, jump: 0 }),
  ];
  const scenes = [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }];
  const csv = cueCsv(cues, { sceneName: (id) => scenes.find((s) => s.id === id).name, starts: [0, 10] });
  assert.ok(isCueSheet(csv));
  assert.ok(!isCueSheet('time,name\n1,Intro'));
  assert.ok(csv.includes("'=SUM(1)"));
  assert.deepEqual(cuesFromCsv(csv, cues, { scenes, fallback: 'a' }), { cues, problems: [], order: [0, 1] });
  // Moved rows keep their cue; the jump follows cue 1 to its new place.
  const back = cuesFromCsv('cue,scene,seconds,transition\n2,Alpha,30,\n1,Nowhere,900000,sparkle\n,Beta,5,iris\n', cues, { scenes, fallback: 'a' });
  assert.deepEqual(back.cues.map((c) => [c.scene, c.seconds, c.transition]), [['a', 30, undefined], ['a', 10, undefined], ['b', 5, 'iris']]);
  assert.equal(back.cues[0].jump, 1);
  assert.equal(back.cues[1].sends.length, 1);
  assert.equal(back.problems.length, 3);
  assert.throws(() => cuesFromCsv('time,name\n1,Intro', cues, { scenes, fallback: 'a' }));
});

test('run-through report', async () => {
  const cues = [cue(), cue(), cue()];
  const report = await runThrough(cues, {
    name: 'Test',
    label: (_, i) => 'Look ' + (i + 1),
    measure: async (_, i) => {
      if (i === 2) throw new Error('shader failed');
      return { readyMs: i ? 1500 : 40, times: i ? [10, 30, 30] : [5, 5, 5] };
    },
    missing: async (c) => (c === cues[0] ? ['loop.mp4'] : []),
    now: () => new Date('2026-01-01T00:00:00Z'),
  });
  assert.equal(report.ok, false);
  assert.equal(report.failed, 3);
  assert.deepEqual(report.rows[0].problems, ['missing clip: loop.mp4']);
  assert.equal(report.rows[1].problems.length, 2);
  assert.match(reportText(report), /3 of 3 cues need a look/);
  const good = await runThrough(cues, { measure: async () => ({ readyMs: 5, times: [5] }) });
  assert.equal(good.ok, true);
  assert.match(reportText(good), /All 3 cues are ready/);
});

test('jumps and flow cues follow a cue that moves, and end with one that is removed', () => {
  const cues = [cue({ jump: 1, jumpTimes: 2 }), cue({ jump: 2 }), cue()];
  const flow = validateFlow({ idle: { minutes: 1, cue: 2 }, interlude: { minutes: 1, cue: 1 } });
  const moved = [cues[1], cues[0]];
  followMoves(moved, flow, [1, 0]);
  assert.equal(moved[1].jump, 0);
  assert.equal('jump' in moved[0], false);
  assert.deepEqual([flow.idle, flow.interlude], [{ minutes: 0, cue: 0 }, { minutes: 1, cue: 0 }]);
});
