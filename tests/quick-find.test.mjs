import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankEntries } from '../quick-find.js';

const entries = [
  { kind: 'page', label: 'Cue list', weight: 2 },
  { kind: 'action', label: 'Blackout', weight: 1 },
  { kind: 'action', label: 'Fade to black and back', weight: 1 },
  { kind: 'setting', label: 'Listen for OSC', search: 'Remote control and OSC' },
  { kind: 'setting', label: 'OSC input port', search: 'Remote control and OSC' },
  { kind: 'scene', label: 'Black Hole Bloom', search: 'Cosmic', weight: -1.5 },
  { kind: 'cue', label: 'Cue 2: Verse tunnel' },
];
const labels = (list) => list.map((e) => e.label);

test('every query word must match, word starts rank first', () => {
  assert.deepEqual(labels(rankEntries(entries, 'black')), ['Blackout', 'Black Hole Bloom', 'Fade to black and back']);
  assert.deepEqual(labels(rankEntries(entries, 'osc port')), ['OSC input port']);
  assert.deepEqual(labels(rankEntries(entries, 'remote')), ['Listen for OSC', 'OSC input port'], 'section text matches too');
  assert.deepEqual(labels(rankEntries(entries, 'tunnel')), ['Cue 2: Verse tunnel']);
  assert.deepEqual(rankEntries(entries, 'zzz'), []);
});

test('an empty query lists entries in order, up to the limit', () => {
  assert.deepEqual(labels(rankEntries(entries, '  ', 2)), ['Cue list', 'Blackout']);
  assert.equal(rankEntries(entries, 'o', 3).length, 3);
});
