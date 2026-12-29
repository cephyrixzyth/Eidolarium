import test from 'node:test';
import assert from 'node:assert/strict';
import { cueChoices, gridFor, readDeed, shares, validateVote, watchVotes, winner, wrapText } from '../guests.js';
import { defaultOverlay, validateOverlays } from '../overlays.js';
import { bridgeConfig } from '../bridge-client.js';
import { createSettings } from '../settings.js';

test('what a choice does when it wins', () => {
  assert.deepEqual(readDeed(' Cue 3 '), { kind: 'cue', index: 2 });
  assert.deepEqual(readDeed('column 12'), { kind: 'column', index: 11 });
  assert.deepEqual(readDeed('scene Night city'), { kind: 'scene', name: 'Night city' });
  assert.deepEqual(readDeed('text 5 more minutes'), { kind: 'text', name: '5 more minutes' });
  for (const no of ['', 'cue', 'cue 0', 'cue x', 'explode', null]) assert.equal(readDeed(no), null);
});

test('a vote in a show is cleaned and stays the same after that', () => {
  const v = validateVote({ question: ' Next?\n ', choices: [{ label: 'A', does: 'cue 1' }, null, ...Array(20).fill({ label: 'x' })], seconds: 9999, results: false, repeat: true });
  assert.equal(v.question, 'Next?');
  assert.equal(v.choices.length, 8);
  assert.deepEqual(v.choices[1], { label: '', does: '' });
  assert.equal(v.seconds, 0);
  assert.deepEqual([v.results, v.act, v.repeat], [false, true, true]);
  assert.deepEqual(validateVote(v), v);
  assert.deepEqual(cueChoices(['One', 'Two', 'Three'], 1), [{ label: 'Two', does: 'cue 2' }, { label: 'Three', does: 'cue 3' }]);
});

test('the winner, a draw and nobody', () => {
  assert.equal(winner([1, 5, 2]), 1);
  assert.equal(winner([0, 0]), -1);
  assert.equal(winner([3, 1, 3], () => 0), 0);
  assert.equal(winner([3, 1, 3], () => 0.99), 2);
});

test('the end of a vote is told once, and not for a vote that was over before', () => {
  const ends = [];
  const see = watchVotes((p) => ends.push(p.id));
  see({ id: 'a', open: false });
  see({ id: 'b', open: true });
  see({ id: 'b', open: true });
  see({ id: 'b', open: false });
  see({ id: 'b', open: false });
  see({ id: 'c', open: true });
  see(null);
  see({ id: 'c', open: false });
  assert.deepEqual(ends, ['b']);
});

test('shares add up to 100', () => {
  assert.deepEqual(shares([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(shares([0, 0]), [0, 0]);
  for (const counts of [[1, 2, 4], [7, 7, 7, 7, 7, 7], [999, 1]]) assert.equal(shares(counts).reduce((a, b) => a + b), 100);
});

test('cards fill the space and long words are broken', () => {
  assert.deepEqual(gridFor(6, 300, 200), { columns: 3, rows: 2, size: 100 });
  assert.equal(gridFor(1, 1600, 900).size, 900);
  const lines = (s, width, most = 9) => wrapText(s, width, most, (t) => t.length);
  assert.deepEqual(lines('the quick brown fox', 9), ['the quick', 'brown fox']);
  assert.deepEqual(lines('aaaaaaaaaaaa b', 5), ['aaaaa', 'aaaaa', 'aa b']);
  assert.deepEqual(lines('one two three four', 5, 2), ['one', 'two…']);
});

test('the two overlays are kept, and the settings reach the launcher', () => {
  for (const kind of ['vote', 'wall']) {
    const [o] = validateOverlays([defaultOverlay(kind)]);
    assert.equal(o.kind, kind);
    assert.deepEqual(validateOverlays([o]), [o]);
  }
  assert.equal(validateOverlays([{ ...defaultOverlay('wall'), layout: 'pile' }])[0].layout, 'grid');
  const { guests } = bridgeConfig(createSettings({ storage: null }).values());
  assert.deepEqual(guests, { enabled: false, port: 4866, title: '', photos: true, messages: true, songs: false, cheer: false, lights: false, captions: false, perAddress: 10 });
});
