import test from 'node:test';
import assert from 'node:assert/strict';
import { canNest, innerBlocks, lengthOf, locateNested, looksIn, nestCues, nestedLanes, readNested, readTimelines, tangled, unpackCue, untangle, usesOf } from '../nested-timelines.js';
import { withOutputs } from '../cue-outputs.js';
import { blankShow } from '../starter-shows.js';
import { venueTemplate } from '../venue-templates.js';
import { readShow } from '../project.js';

const cue = (scene, seconds, more = {}) => ({ scene, seconds, controls: { intensity: 0.5, scale: 0.5, motion: 0.5, hue: 0 }, ...more });
const tl = (id, ...cues) => ({ id: 'tl-' + id, name: id, cues });
const play = (id, seconds, more) => cue('x', seconds, { nested: { id: 'tl-' + id }, ...more });
const at = (c, s, list) => {
  const hit = locateNested(c, s, list);
  return hit && [hit.cue.scene, Math.round(hit.elapsed * 100) / 100, hit.left];
};

test('the inner cue follows the clock of the cue around it, round after round', () => {
  const list = [tl('a', cue('one', 2), cue('called', 9, { skip: true }), cue('two', 3), cue('with', 9, { group: true }))];
  const parent = play('a', 12);
  assert.equal(lengthOf(list[0]), 5);
  assert.deepEqual(at(parent, 0, list), ['one', 0, 2]);
  assert.deepEqual(at(parent, 1.5, list), ['one', 1.5, 0.5]);
  assert.deepEqual(at(parent, 2, list), ['two', 0, 3]);
  assert.deepEqual(at(parent, 5, list), ['one', 0, 2]);
  assert.notEqual(locateNested(parent, 0, list).key, locateNested(parent, 5, list).key, 'a new round takes its cues again');
  parent.nested.end = 'hold';
  assert.deepEqual(at(parent, 11, list), ['two', 9, Infinity]);
  assert.equal(locateNested(parent, 4, list).key, locateNested(parent, 11, list).key);
  assert.equal(locateNested(cue('one', 2), 0, list), null);
  assert.equal(locateNested(parent, 1, [tl('a')]), null, 'an empty timeline shows the look of the cue itself');
});

test('timelines inside timelines', () => {
  const list = [tl('a', cue('one', 2), play('b', 4)), tl('b', cue('three', 1), cue('four', 1))];
  assert.deepEqual(at(play('a', 6), 2.5, list), ['three', 0.5, 0.5]);
  assert.deepEqual(at(play('a', 6), 5.5, list), ['four', 0.5, 0.5]);
  // What is around it can end first.
  list[0].cues[1].seconds = 1;
  list[1].cues[0].seconds = 8;
  assert.deepEqual(at(play('a', 3), 2.25, list), ['three', 0.25, 0.75]);
  assert.deepEqual(looksIn(play('a', 6), list).map((c) => c.scene), ['one', 'three', 'four']);
  assert.equal(usesOf('tl-b', [play('b', 1)], list), 2);
});

test('nothing plays inside itself, and nesting stops at four', () => {
  const list = [tl('a', play('b', 1)), tl('b', cue('x', 1)), tl('c', play('a', 1)), tl('d', play('c', 1)), tl('e', cue('x', 1))];
  assert.equal(canNest(list, 'tl-b', null), true);
  assert.equal(canNest(list, 'tl-a', 'tl-b'), false, 'b is in a');
  assert.equal(canNest(list, 'tl-a', 'tl-a'), false);
  assert.equal(canNest(list, 'tl-e', 'tl-c'), true);
  assert.equal(canNest(list, 'tl-d', 'tl-e'), false, 'five deep');
  assert.equal(canNest(list, 'tl-nope'), false);
  assert.equal(tangled([play('d', 1)], list), false);
  // Two people: one put a in b while the other put b in a.
  list[1].cues.push(play('a', 1), play('gone', 1));
  assert.equal(tangled([], list), true);
  untangle([play('gone', 1)], list);
  assert.equal(tangled([], list), false);
  assert.ok(locateNested(play('d', 1), 0.5, list));
});

test('cues go into a timeline and come back', () => {
  const cues = [cue('a', 5, { jump: 3 }), cue('b', 4, { song: 'Chorus', fade: 2, jump: 2, sound: { hash: 'h' } }), cue('c', 6, { advance: 'manual', jump: 0 }), cue('d', 9, { group: true }), cue('e', 7, { jump: 1 })];
  cues[0].jump = 4;
  const { cues: now, timeline, order } = nestCues(cues, 1, 2, { id: 'tl-n' });
  assert.deepEqual(order, [0, 1, 4]);
  assert.equal(now[1].seconds, 10);
  assert.deepEqual([now[1].label, now[1].song, now[1].fade, now[1].advance, now[1].scene], ['Chorus', 'Chorus', 2, 'manual', 'b']);
  assert.equal(now[1].sound, undefined);
  assert.equal(timeline.cues.length, 3, 'what runs with the last cue comes along');
  assert.equal(timeline.cues[0].song, undefined);
  assert.equal(timeline.cues[0].jump, 1);
  assert.equal(timeline.cues[1].jump, undefined, 'a jump out of the timeline is dropped');
  assert.equal(cues[1].song, 'Chorus', 'the old list is as it was');
  const back = unpackCue([{ ...now[0], jump: 2 }, now[1], { ...now[2], jump: 1 }], 1, [timeline]);
  assert.deepEqual(back.cues.map((c) => c.scene), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(back.cues[1].song, 'Chorus');
  assert.equal(back.cues[1].jump, 2);
  assert.equal(back.cues[4].jump, 1);
  assert.equal(back.cues[0].jump, 4, 'a jump past it moves along');
  assert.throws(() => nestCues(cues, 3, 4), /runs with the cue above/);
  assert.throws(() => nestCues(cues, 2, 9), /in the list/);
  assert.throws(() => nestCues([cue('a', 3600), cue('b', 2)], 0, 1), /an hour/);
});

test('automation inside, and the strip on the timeline', () => {
  const list = [tl('a', cue('one', 2, { auto: { 'fx.blur': [{ t: 0, v: 0 }] } }), cue('two', 2))];
  const parent = play('a', 7);
  assert.deepEqual(nestedLanes(locateNested(parent, 3, list)).map(([id, , t]) => [id, t]), [['fx.blur', 3]]);
  assert.deepEqual(nestedLanes(null), []);
  assert.deepEqual(innerBlocks(parent, list).map((b) => [b.t, b.seconds, b.index]), [[0, 2, 0], [2, 2, 1], [4, 2, 0], [6, 1, 1]]);
  parent.nested.end = 'hold';
  assert.deepEqual(innerBlocks(parent, list).map((b) => [b.t, b.seconds]), [[0, 2], [2, 5]]);
});

test('single outputs: the innermost cue counts', () => {
  const list = [tl('a', cue('one', 2, { outputs: [{ n: 1, show: 'black' }] }), cue('two', 2))];
  const parent = play('a', 4, { outputs: [{ n: 0, show: 'hold' }, { n: 1, show: 'hold' }] });
  const shows = (s) => withOutputs(parent, locateNested(parent, s, list).path).outputs.map((o) => [o.n, o.show]);
  assert.deepEqual(shows(0), [[0, 'hold'], [1, 'black']]);
  assert.deepEqual(shows(3), [[0, 'hold'], [1, 'hold']]);
  assert.equal(withOutputs(list[0].cues[1]), list[0].cues[1]);
  const { cues } = unpackCue([parent], 0, list);
  assert.deepEqual(cues.map((c) => c.outputs.map((o) => o.show).sort()), [['black', 'hold'], ['hold', 'hold']]);
});

test('stored timelines are checked', async () => {
  assert.deepEqual(readNested({ nested: { id: 'tl-a', end: 'loop', extra: 1 } }), { nested: { id: 'tl-a' } });
  assert.throws(() => readNested({ nested: { id: '../x' } }));
  assert.throws(() => readTimelines([tl('a'), tl('a')], (c) => c));
  const known = (id) => ({ ...play(id, 4), scene: 'orbital-loom' });
  const text = JSON.stringify({ ...blankShow({ projection: venueTemplate('club') }), cues: [known('a'), known('zz')], timelines: [tl('a', cue('orbital-loom', 4))] });
  const show = await readShow(text);
  assert.equal(show.timelines[0].cues[0].scene, 'orbital-loom');
  assert.deepEqual(show.cues[0].nested, { id: 'tl-a' });
  assert.equal(show.cues[1].nested, undefined, 'a timeline that is not in the show is left out');
  assert.deepEqual((await readShow(JSON.stringify({ ...JSON.parse(text), timelines: undefined }))).timelines, []);
});
