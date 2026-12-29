import assert from 'node:assert/strict';
import test from 'node:test';
import { sceneTakes } from '../ableton-scenes.js';
import { routeCommand } from '../bridge-client.js';

const cues = ['Opening', 'Refrão', 'Drop'];
test('a Live scene takes the cue with its name, or else its number', () => {
  assert.deepEqual(sceneTakes('both', { index: 0, name: 'DROP' }, cues), { cue: 2 });
  assert.deepEqual(sceneTakes('both', { index: 0, name: 'refrao 128 BPM' }, cues), { cue: 1 });
  assert.deepEqual(sceneTakes('both', { index: 1, name: 'Verse' }, cues), { cue: 1 });
  assert.deepEqual(sceneTakes('both', { index: 1, name: '' }, cues), { cue: 1 });
  assert.equal(sceneTakes('both', { index: 9, name: '' }, cues), null);
  assert.equal(sceneTakes('name', { index: 1, name: 'Verse' }, cues), null);
  assert.deepEqual(sceneTakes('number', { index: 0, name: 'Drop' }, cues), { cue: 0 });
  assert.deepEqual(sceneTakes('column', { index: 4, name: 'Drop' }, cues), { column: 4 });
  assert.equal(sceneTakes('off', { index: 0, name: 'Drop' }, cues), null);
});

test('the command reaches the studio', () => {
  const got = [];
  const api = { liveScene: (...a) => (got.push(a), '') };
  assert.equal(routeCommand({ type: 'liveScene', index: 2, name: 'Drop' }, api), '');
  assert.deepEqual(got, [[2, 'Drop']]);
  assert.match(routeCommand({ type: 'liveScene', index: 2 }, {}), /Unknown/);
});
