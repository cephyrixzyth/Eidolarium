import assert from 'node:assert/strict';
import { test } from 'node:test';
import { panelTarget, stageCoordinates } from '../xr-stage.js';

const ray = (x, y, z, backward = 1) => [
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, backward, 0, x, y, z, 1,
];

test('intersects a tracked or touch ray with the XR panel in macro space', () => {
  assert.deepEqual(stageCoordinates(ray(0, 0, 0), 1, 0.5), [0.5, 0.5]);
  assert.deepEqual(stageCoordinates(ray(-1, 0.5, 0), 1, 0.5), [0, 1]);
  assert.equal(stageCoordinates(ray(1.1, 0, 0), 1, 0.5), null);
  assert.equal(stageCoordinates(ray(0, 0, 0, -1), 1, 0.5), null);
  assert.equal(stageCoordinates(ray(0, 0, -3), 1, 0.5), null);
});

test('XR toolbar consumes its own row and leaves the program with a full macro range', () => {
  assert.deepEqual(panelTarget([0.25, 0.03]), { tool: 'Go' });
  assert.deepEqual(panelTarget([1, 0.12]), { tool: 'Exit' });
  assert.deepEqual(panelTarget([0, 0.13]), { macros: [0, 0] });
  assert.deepEqual(panelTarget([1, 1]), { macros: [1, 1] });
});
