import test from 'node:test';
import assert from 'node:assert/strict';
import { clipCue, splitCue } from '../montage.js';
import { readCueOptions, readSeconds } from '../cue-timing.js';
import { laneValue } from '../show-lanes.js';
import { innerBlocks, locateNested } from '../nested-timelines.js';

const cue = (scene, seconds, more = {}) => ({ scene, seconds, controls: {}, ...more });

test('cutting a cue in two leaves the picture and the automation as they were', () => {
  const points = [{ t: 0, v: 0 }, { t: 8, v: 80 }, { t: 9, v: 10 }];
  const cues = [
    cue('a', 5, { jump: 2 }),
    cue('b', 10, { from: 3, fade: 1.5, transition: 'iris', song: 'One', advance: 'manual', jump: 0, sends: [1], sound: { hash: 'h' }, marks: [{ t: 1, name: 'x' }, { t: 7, name: 'y' }], auto: { 'fx.blur': points } }),
    cue('c', 5),
  ];
  const { cues: out, move } = splitCue(cues, 1, 4.256);
  const [, a, b] = out;
  assert.deepEqual([a.seconds, b.seconds], [4.26, 5.74]);
  assert.deepEqual([a.from, b.from], [3, 7.26]);
  assert.deepEqual([a.fade, b.fade, b.transition, b.song, b.sends, b.sound], [1.5, 0, undefined, undefined, undefined, undefined]);
  assert.deepEqual([a.advance, b.advance, a.jump, b.jump], [undefined, 'manual', undefined, 0]);
  assert.equal(a.sound.carry, true, 'its sound plays on under the second half');
  assert.deepEqual([a.marks[0].name, b.marks[0].name, b.marks[0].t], ['x', 'y', 2.74]);
  assert.equal(out[0].jump, 3, 'a jump past the cut follows its cue');
  assert.deepEqual([move(0), move(1), move(2)], [0, 1, 3]);
  for (const t of [0, 2, 4, 5, 8, 8.5, 9.5]) {
    const now = t < 4.26 ? laneValue(a.auto['fx.blur'], t) : laneValue(b.auto['fx.blur'], t - 4.26);
    assert.ok(Math.abs(now - laneValue(points, t)) < 0.01, 'at ' + t);
  }
  assert.equal(cues[1].seconds, 10);
  assert.throws(() => splitCue(cues, 1, 0), /playhead/);
  assert.throws(() => splitCue(cues, undefined, undefined), /playhead/);
});

test('hold times are kept to the hundredth, and a look can start part of the way in', () => {
  assert.equal(readSeconds(2.345), 2.35);
  assert.equal(readSeconds(20), 20);
  for (const bad of [0, 0.01, 3601, '4', NaN, null, undefined]) assert.equal(readSeconds(bad), null);
  assert.deepEqual(readCueOptions({ from: 1.23456 }), { from: 1.235 });
  assert.deepEqual(readCueOptions({ from: 0 }), {});
  assert.throws(() => readCueOptions({ from: -1 }));
  const c = clipCue('s', { name: 'Drone shot.mp4', duration: 4.789 }, { hue: 0 });
  assert.deepEqual([c.seconds, c.label, c.fade], [4.78, 'Drone shot', 0]);
});

test('a cut nested timeline goes on where it was', () => {
  const timelines = [{ id: 'tl-a', name: 'a', cues: [cue('one', 2), cue('two', 3)] }];
  const [, b] = splitCue([cue('x', 5, { nested: { id: 'tl-a' } })], 0, 1.5).cues;
  assert.equal(b.from, 1.5);
  assert.equal(locateNested(b, 0, timelines).cue.scene, 'one');
  assert.equal(locateNested(b, 0.6, timelines).cue.scene, 'two');
  assert.deepEqual(innerBlocks(b, timelines).map((x) => [x.t, x.seconds]), [[0, 0.5], [0.5, 3]]);
});
