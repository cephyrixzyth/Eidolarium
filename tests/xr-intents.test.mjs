import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createXrIntents, handOf } from '../xr-intents.js';
import { panelTarget } from '../xr-stage.js';

const types = (list) => list.map((intent) => intent.type);
const PAD = [0.5, 0.5];
const TOOLBAR_GO = [0.25, 0.03];

test('handedness falls back to right for touch and gaze rays', () => {
  assert.equal(handOf({ handedness: 'left' }), 'left');
  assert.equal(handOf({ handedness: 'right' }), 'right');
  assert.equal(handOf({ handedness: 'none' }), 'right');
  assert.equal(handOf(undefined), 'right');
});

test('select on the toolbar is a tool intent and never takes the pad', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  assert.deepEqual(xr.start(1, 'select', 'right', TOOLBAR_GO), [{ type: 'tool', name: 'Go', hand: 'right' }]);
  assert.equal(xr.padOwner, null);
  assert.deepEqual(xr.start(2, 'select', 'left', null), []);
});

test('one hand owns the macro pad until it lets go', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  assert.deepEqual(types(xr.start(1, 'select', 'right', PAD)), ['macro-begin', 'macro']);
  assert.deepEqual(xr.start(2, 'select', 'left', [0.1, 0.9]), [], 'the other hand is ignored');
  const { intents, cursors } = xr.frame([
    { id: 1, hand: 'right', hit: [0.2, 0.6], ray: [] },
    { id: 2, hand: 'left', hit: [0.9, 0.9], ray: [] },
  ]);
  assert.equal(intents.length, 1);
  assert.equal(intents[0].hand, 'right');
  assert.deepEqual(cursors.map((c) => [c.hand, c.active]), [['right', true], ['left', false]]);
  assert.deepEqual(types(xr.end(1, 'select')), ['macro-end']);
  assert.deepEqual(types(xr.start(2, 'select', 'left', PAD)), ['macro-begin', 'macro']);
});

test('lost tracking or an off-panel ray holds the last value', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  xr.start(1, 'select', 'right', PAD);
  assert.deepEqual(xr.frame([{ id: 1, hit: null, ray: null }]).intents, []);
  assert.deepEqual(xr.frame([{ id: 1, hit: null, ray: [] }]).intents, []);
  assert.equal(xr.padOwner, 1, 'still held, so it resumes when tracking returns');
  assert.equal(xr.frame([{ id: 1, hit: [0.3, 0.6], ray: [] }]).intents[0].type, 'macro');
});

test('squeeze during a pad drag cancels it, and the pad stays released', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  xr.start(1, 'select', 'right', PAD);
  assert.deepEqual(xr.start(1, 'squeeze', 'right', PAD), [{ type: 'macro-cancel', hand: 'right' }]);
  assert.equal(xr.grabOwner, null, 'the cancelling squeeze does not also grab');
  assert.deepEqual(xr.frame([{ id: 1, hit: [0.9, 0.9], ray: [] }]).intents, []);
  assert.deepEqual(xr.end(1, 'select'), []);
});

test('squeeze on the panel grabs it and moves with the ray', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  const hit = { uv: PAD, local: [0, 0], distance: 2 };
  assert.deepEqual(xr.start(1, 'squeeze', 'left', hit), [{ type: 'grab-start', hand: 'left', hit }]);
  assert.deepEqual(xr.start(2, 'squeeze', 'right', { ...hit, panel: 'controls' }), [], 'only one panel at a time');
  assert.deepEqual(xr.start(1, 'select', 'left', hit), [], 'select while grabbing does nothing');
  const ray = [1];
  assert.deepEqual(xr.frame([{ id: 1, hand: 'left', hit: null, ray }]).intents, [{ type: 'grab-move', hand: 'left', ray }]);
  assert.deepEqual(xr.frame([{ id: 1, hand: 'left', hit: null, ray: null }]).intents, [], 'no move while lost');
  assert.deepEqual(types(xr.end(1, 'squeeze')), ['grab-end']);
  assert.deepEqual(xr.start(1, 'squeeze', 'left', null), [], 'squeeze off the panel grabs nothing');
});

test('a second grip on the carried panel resizes it until either hand lets go', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  const hit = { uv: PAD, local: [0, 0], distance: 2, panel: 'program' };
  xr.start(1, 'squeeze', 'left', hit);
  assert.deepEqual(types(xr.start(2, 'squeeze', 'right', hit)), ['resize-start']);
  assert.deepEqual(xr.start(2, 'select', 'right', hit), [], 'the resizing hand presses nothing');
  const both = [{ id: 2, hand: 'right', hit, ray: [2] }, { id: 1, hand: 'left', hit, ray: [1] }];
  assert.deepEqual(xr.frame(both).intents.at(-1), { type: 'resize-move', rays: [[1], [2]] }, 'carrier first');
  assert.deepEqual(types(xr.frame([both[1], { id: 2, hit: null, ray: null }]).intents), ['grab-move'], 'one hand lost: no resize');
  assert.deepEqual(types(xr.end(2, 'squeeze')), ['resize-end']);
  assert.equal(xr.grabOwner, 1, 'the first hand still carries it');
  xr.start(2, 'squeeze', 'right', hit);
  assert.deepEqual(types(xr.end(1, 'squeeze')), ['resize-end', 'grab-end']);
});

test('a controller that disappears releases what it held', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  xr.start(1, 'select', 'right', PAD);
  xr.start(2, 'squeeze', 'left', { uv: PAD, local: [0, 0], distance: 1 });
  assert.deepEqual(types(xr.remove(1)), ['macro-end']);
  assert.deepEqual(types(xr.remove(2)), ['grab-end']);
  assert.equal(xr.padOwner, null);
  assert.equal(xr.grabOwner, null);
  assert.deepEqual(xr.remove(3), []);
});

test('cursors report the hovered toolbar button', () => {
  const xr = createXrIntents((uv) => panelTarget(uv));
  const { cursors } = xr.frame([{ id: 1, hand: 'left', hit: TOOLBAR_GO, ray: [] }]);
  assert.deepEqual(cursors, [{ hand: 'left', at: TOOLBAR_GO, tool: 'Go', active: false }]);
});
