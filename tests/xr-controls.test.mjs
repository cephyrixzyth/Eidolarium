import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createXrIntents } from '../xr-intents.js';
import {
  CONTROLS_SIZE, CUE_ROWS, controlsTarget, cueSlotAt, moved, scrollTo, sliderValue,
} from '../xr-controls.js';
import { homeControls, homePanel, panelHit, panelPoint } from '../xr-stage.js';

const UNITS = CONTROLS_SIZE[1] / 60;
// uv for a row counted in layout units from the top of the control panel.
const at = (u, rowUnits) => [u, 1 - rowUnits / UNITS];
const CUE = (row) => at(0.5, 1.5 + row);
const SLIDER = (row, u = 0.5) => at(u, 1 + CUE_ROWS + 0.7 + row + 0.5);

test('the control panel header holds Up, Down and Take', () => {
  assert.deepEqual(controlsTarget(at(0.1, 0.5)), { tool: 'Up' });
  assert.deepEqual(controlsTarget(at(0.3, 0.5)), { tool: 'Down' });
  assert.deepEqual(controlsTarget(at(0.9, 0.5)), { tool: 'Take' });
});

test('cue rows follow the scroll position and empty rows are inert', () => {
  assert.deepEqual(controlsTarget(CUE(0), { count: 3 }), { drag: { kind: 'cue', index: 0 } });
  assert.deepEqual(controlsTarget(CUE(2), { count: 9, top: 3 }), { drag: { kind: 'cue', index: 5 } });
  assert.deepEqual(controlsTarget(CUE(4), { count: 3 }), {});
  assert.deepEqual(controlsTarget(at(0.5, 1 + CUE_ROWS + 0.3), { count: 9 }), {}, 'the heading does nothing');
});

test('slider rows map across their inset track', () => {
  assert.deepEqual(controlsTarget(SLIDER(3)), { drag: { kind: 'param', index: 3 } });
  assert.deepEqual(controlsTarget(SLIDER(2), { params: 2 }), {});
  assert.equal(sliderValue([0.5, 0]), 0.5);
  assert.equal(sliderValue([0, 0]), 0);
  assert.equal(sliderValue([1, 0]), 1);
});

test('a dragged cue lands on the row under the ray, clamped to the strip', () => {
  assert.equal(cueSlotAt(CUE(3), { count: 9, top: 2 }), 5);
  assert.equal(cueSlotAt(at(0.5, 0.2), { count: 9, top: 2 }), 2, 'above the strip is its first row');
  assert.equal(cueSlotAt(SLIDER(0), { count: 4, top: 0 }), 3, 'below is the last cue');
  assert.deepEqual(moved(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moved(['a', 'b', 'c', 'd'], 3, 1), ['a', 'd', 'b', 'c']);
});

test('the strip scrolls to keep a cue in view', () => {
  assert.equal(scrollTo(0, 8, 12), 8 - CUE_ROWS + 1);
  assert.equal(scrollTo(5, 2, 12), 2);
  assert.equal(scrollTo(10, null, 12), 12 - CUE_ROWS);
  assert.equal(scrollTo(3, null, 2), 0);
});

test('the control panel sits beside the program, faces the viewer, and panelPoint inverts panelHit', () => {
  const side = homeControls();
  assert.ok(side.x > 1.2 && side.yaw < 0);
  for (const panel of [homePanel(), side]) {
    const point = panelPoint(panel, 0.45, 0.6, [0.25, 0.7]);
    const ray = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, point[0], point[1], point[2] + 1, 1];
    const hit = panelHit(ray, panel, 0.45, 0.6);
    assert.ok(Math.abs(hit.uv[0] - 0.25) < 1e-9 && Math.abs(hit.uv[1] - 0.7) < 1e-9);
  }
});

test('control drags take the pointer like the pad, move with any hit, and squeeze cancels them', () => {
  const target = (uv, hit) => (hit?.panel === 'controls' ? controlsTarget(uv, { count: 4 }) : {});
  const xr = createXrIntents(target);
  const row = { uv: CUE(1), panel: 'controls' };
  const [begin] = xr.start(1, 'select', 'right', row);
  assert.deepEqual(begin, { type: 'drag-begin', drag: { kind: 'cue', index: 1 }, hit: row, hand: 'right' });
  assert.deepEqual(xr.start(2, 'select', 'left', row), [], 'the other hand waits');
  const elsewhere = { uv: [0.5, 0.5], panel: 'program' };
  const { intents, cursors } = xr.frame([{ id: 1, hand: 'right', hit: elsewhere, ray: [] }]);
  assert.deepEqual(intents, [{ type: 'drag-move', drag: { kind: 'cue', index: 1 }, hit: elsewhere, hand: 'right' }]);
  assert.deepEqual(cursors[0].panel, 'program');
  assert.deepEqual(xr.end(1, 'select').map((i) => i.type), ['drag-end']);
  xr.start(1, 'select', 'right', { uv: SLIDER(0), panel: 'controls' });
  assert.deepEqual(xr.start(1, 'squeeze', 'right', row), [{ type: 'drag-cancel', drag: { kind: 'param', index: 0 }, hand: 'right' }]);
  assert.equal(xr.held, null);
  assert.deepEqual(xr.end(1, 'select'), []);
});
