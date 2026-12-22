import assert from 'node:assert/strict';
import test from 'node:test';
import { createEventFinder, EXAMPLES, runScriptCommand, validateScripts } from '../user-scripts.js';

test('scripts are cleaned', () => {
  const [s, ...rest] = validateScripts([{ id: 'sabcdef1', name: ' Mine ', code: 'go()', auto: 1 }, { id: 'sabcdef1', code: '' }, { id: 'x', code: '' }, { id: 'sabcdef2' }]);
  assert.deepEqual(s, { id: 'sabcdef1', name: 'Mine', code: 'go()' });
  assert.equal(rest.length, 0);
  for (const [, , code] of EXAMPLES) assert.doesNotThrow(() => new Function('return (async () => {' + code + '\n})'));
});

test('commands find cues, scenes and overlays by name or number', () => {
  const sent = [];
  const api = {
    cues: () => ['Intro', 'Drop'],
    scenes: () => [{ id: 'a', name: 'Tide' }],
    overlays: () => ['Title'],
    command: (c) => (sent.push(c), ''),
    put: () => false,
  };
  const run = (c) => runScriptCommand(c, api);
  assert.equal(run({ type: 'cue', which: 'drop' }), '');
  assert.equal(run({ type: 'cue', which: 1 }), '');
  assert.equal(run({ type: 'cue', which: 3 }), 'There is no cue 3.');
  assert.equal(run({ type: 'scene', which: 'tide' }), '');
  assert.equal(run({ type: 'overlay', name: 'title', change: { on: true, text: 'Hi', homeScore: 2 } }), '');
  assert.match(run({ type: 'overlay', name: 'title', change: { image: 'x' } }), /no image/);
  assert.match(run({ type: 'macro', index: 0, value: NaN }), /number/);
  assert.match(run({ type: 'put', name: 'x', value: 1 }), /Live data/);
  assert.match(run({ type: 'media', id: 'x' }), /Unknown/);
  assert.deepEqual(sent, [
    { type: 'cue', index: 1 },
    { type: 'cue', index: 0 },
    { type: 'scene', id: 'a' },
    { type: 'overlay', index: 0, on: true },
    { type: 'overlay', index: 0, field: 'text', value: 'Hi' },
    { type: 'overlay', index: 0, field: 'homeScore', value: 2 },
  ]);
});

test('events come once, on the beat and the bar', () => {
  const find = createEventFinder();
  const at = (beats, more = {}) => find({ beats, beatsPerBar: 4, cueTakes: 0, scene: 'A', ...more }).map((e) => e.event);
  assert.deepEqual(at(3.2), []);
  assert.deepEqual(at(3.9), []);
  assert.deepEqual(at(4.1), ['beat', 'bar']);
  assert.deepEqual(at(5.1, { audio: { kick: 0.9 } }), ['beat', 'kick']);
  assert.deepEqual(at(5.2, { audio: { kick: 0.8 } }), []);
  assert.deepEqual(at(5.3, { audio: { kick: 0.1 }, scene: 'B' }), ['scene']);
  assert.deepEqual(at(5.4, { scene: 'B', cueTakes: 1, cue: 2, audio: { kick: 1 } }), ['cue', 'kick']);
  assert.deepEqual(at(0.4, { scene: 'B', cueTakes: 1 }), []);
});
