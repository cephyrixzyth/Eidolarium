import test from 'node:test';
import assert from 'node:assert/strict';
import { addMark, carryLanes, createMarkWatch, findMark, laneValue, layoutLanes, readCueLanes, removeMark, reshape, soundAt, writeLane } from '../show-lanes.js';

const cue = (seconds, more = {}) => ({ scene: 'a', seconds, ...more });
const HASH = 'a'.repeat(64);

test('cue automation, markers and sounds are checked', () => {
  assert.deepEqual(readCueLanes({}), {});
  assert.deepEqual(readCueLanes({ auto: { 'look.hue': [{ t: 4, v: 500, ease: 'smooth' }, { t: 1, v: 0, ease: 'linear' }] }, marks: [{ t: 2, name: ' Drop ' }] }),
    { auto: { 'look.hue': [{ t: 1, v: 0 }, { t: 4, v: 180, ease: 'smooth' }] }, marks: [{ t: 2, name: 'Drop' }] });
  assert.deepEqual(readCueLanes({ auto: {}, marks: [] }), {});
  for (const bad of [{ auto: { nope: [{ t: 0, v: 0 }] } }, { auto: { 'look.hue': [{ t: -1, v: 0 }] } }, { auto: [] }, { marks: [{ t: 1, action: 'explode' }] }, { marks: [{ t: 1, action: 'jump', times: 0 }] },
    { sound: { hash: 'x', duration: 3 } }, { sound: { hash: HASH, duration: 0 } }, { sound: { hash: HASH, duration: 3, level: 9 } }])
    assert.throws(() => readCueLanes(bad), JSON.stringify(bad));
  assert.deepEqual(readCueLanes({ sound: { hash: HASH, name: 'Song', duration: 3, level: 1, fadeOut: 0.5, loop: false } }).sound, { hash: HASH, name: 'Song', duration: 3 });
});

test('a lane runs across cues, and points move with their cue', () => {
  const cues = [cue(10), cue(5, { skip: true }), cue(20)];
  writeLane(cues, 'look.dimmer', [{ t: 0, v: 0 }, { t: 15, v: 1, ease: 'hold' }, { t: 25, v: 0.5 }]);
  assert.deepEqual(cues.map((c) => c.auto?.['look.dimmer']?.map((p) => p.t)), [[0], undefined, [5, 15]]);
  let lane = layoutLanes(cues).lanes.get('look.dimmer');
  assert.equal(laneValue(lane, -1), 0);
  assert.equal(laneValue(lane, 7.5), 0.5);
  assert.equal(laneValue(lane, 20), 1);
  assert.equal(laneValue(lane, 99), 0.5);
  cues.reverse();
  lane = layoutLanes(cues).lanes.get('look.dimmer');
  assert.deepEqual(lane.map((p) => p.t), [5, 15, 20]);
  // A shorter hold hides points and does not lose them, also when the lane is edited.
  cues[0].seconds = 10;
  assert.deepEqual(layoutLanes(cues).lanes.get('look.dimmer').map((p) => p.t), [5, 10]);
  writeLane(cues, 'look.dimmer', []);
  assert.deepEqual(cues[0].auto['look.dimmer'].map((p) => p.t), [15]);
  assert.equal(cues[2].auto, undefined);
});

test('two points at one moment make a jump, and eases bend the way', () => {
  const at = (ease, t) => laneValue([{ t: 0, v: 0, ease }, { t: 4, v: 1 }], t);
  assert.deepEqual(['linear', 'smooth', 'in', 'out', 'hold'].map((e) => at(e, 1)), [0.25, 0.15625, 0.0625, 0.4375, 0]);
  assert.equal(laneValue([{ t: 0, v: 0 }, { t: 2, v: 0 }, { t: 2, v: 1 }, { t: 4, v: 1 }], 2), 1);
  assert.equal(laneValue([], 1), null);
});

test('reshaping keeps to the range of the control', () => {
  const pts = [{ t: 1, v: 0.2 }, { t: 3, v: 0.8 }];
  assert.deepEqual(reshape(pts, 'reverse', 'control.hue').map((p) => [p.t, p.v]), [[1, 0.8], [3, 0.2]]);
  assert.deepEqual(reshape(pts, 'flip', 'control.hue').map((p) => p.v), [0.8, 0.2]);
  assert.equal(reshape([{ t: 0, v: 0 }, { t: 1, v: 1 }], 'louder', 'control.hue')[1].v, 1);
});

test('markers are passed once while playing, not on a jump', () => {
  const cues = [cue(10), cue(10)];
  const a = addMark(cues, 12, { name: 'Drop', action: 'hold' });
  addMark(cues, 3, { name: 'Verse' });
  assert.deepEqual(a, { cue: 1, index: 0 });
  const { marks } = layoutLanes(cues);
  assert.deepEqual(marks.map((m) => [m.t, m.name]), [[3, 'Verse'], [12, 'Drop']]);
  const watch = createMarkWatch();
  watch.reset(0);
  assert.deepEqual(watch.pass(3.5, marks), []); // Longer than a second: a jump.
  watch.reset(2.9);
  assert.deepEqual(watch.pass(3.1, marks).map((m) => m.name), ['Verse']);
  assert.deepEqual(watch.pass(3.2, marks), []);
  assert.deepEqual(watch.pass(12, marks), []);
  watch.reset(12);
  assert.deepEqual(watch.pass(12.01, marks).map((m) => m.name), ['Drop']);
  assert.equal(findMark(marks, ' drop ').t, 12);
  assert.equal(findMark(marks, ''), null);
  removeMark(cues, a);
  assert.equal(cues[1].marks, undefined);
});

test('cutting the list anew keeps everything at its time in the show', () => {
  const old = [cue(30, { sound: { hash: HASH, name: 'Song', duration: 30 } })];
  writeLane(old, 'look.hue', [{ t: 2, v: 10 }, { t: 25, v: 90 }]);
  addMark(old, 21, { name: 'Drop' });
  const next = carryLanes(old, [cue(20, structuredClone(old[0])), cue(10, structuredClone(old[0]))].map((c, i) => ({ ...c, seconds: [20, 10][i] })));
  assert.deepEqual(layoutLanes(next).lanes.get('look.hue').map((p) => [p.t, p.v]), [[2, 10], [25, 90]]);
  assert.deepEqual(next[1].marks, [{ t: 1, name: 'Drop' }]);
  assert.equal(next[0].sound.name, 'Song');
  assert.equal(next[1].sound, undefined);
});

test('a sound knows where it is, with fades, a late start and repeats', () => {
  const s = { hash: HASH, name: 'x', duration: 10, fadeIn: 2, fadeOut: 4 };
  assert.deepEqual(soundAt(s, 1), { at: 1, level: 0.5 });
  assert.deepEqual(soundAt(s, 8), { at: 8, level: 0.5 });
  assert.equal(soundAt(s, 10), null);
  assert.deepEqual(soundAt({ ...s, from: 6, loop: true, fadeIn: 0, level: 0.7 }, 9), { at: 7, level: 0.7 });
});
