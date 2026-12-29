import assert from 'node:assert/strict';
import { test } from 'node:test';
import { grabbedPanel, homePanel, panelHit, panelTarget, ribbons, stageCoordinates, toolsFor } from '../xr-stage.js';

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

const close = (actual, expected, label) =>
  expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < 1e-9, `${label}[${i}] ${actual[i]} ≠ ${value}`));

// A ray from (x, y, z) pointing along -Z after turning by yaw about +Y.
const turned = (x, y, z, yaw) => [
  Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, x, y, z, 1,
];

test('panelHit works on a moved and turned panel', () => {
  const home = homePanel();
  const hit = panelHit(ray(0.5, 0.25, 0), home, 1, 0.5);
  close(hit.uv, [0.75, 0.75], 'uv');
  close(hit.local, [0.5, 0.25], 'local');
  assert.ok(Math.abs(hit.distance - 2.2) < 1e-9);
  // Panel 2 m to the viewer's left, turned to face them.
  const side = { x: -2, y: 0, z: 0, yaw: Math.PI / 2 };
  close(panelHit(turned(0, 0, 0, Math.PI / 2), side, 1, 0.5).uv, [0.5, 0.5], 'side');
  assert.equal(panelHit(ray(0, 0, 0), side, 1, 0.5), null, 'looking ahead misses it');
});

test('a grabbed panel keeps the grabbed point under the ray and faces the viewer', () => {
  const grab = { ...panelHit(ray(0.3, 0.1, 0), homePanel(), 1, 0.5), yaw: 0 };
  close(Object.values(grabbedPanel(ray(0.3, 0.1, 0), grab)), [0, 0, -2.2, 0], 'unchanged');
  // Turn 90° left: the panel swings round to the left and turns to face the viewer.
  const moved = grabbedPanel(turned(0, 0, 0, Math.PI / 2), grab);
  assert.ok(Math.abs(moved.yaw - Math.PI / 2) < 1e-9);
  const back = panelHit(turned(0, 0, 0, Math.PI / 2), moved, 1, 0.5);
  close(back.local, [0.3, 0.1], 'the same point is still under the ray');
});

test('the toolbar offers Place in AR and Map with projection mapping', () => {
  assert.deepEqual(toolsFor(false, null), ['Back', 'Go', 'Size', 'Center', 'Exit']);
  const all = toolsFor(true, {});
  assert.deepEqual(all, ['Back', 'Go', 'Size', 'Center', 'Place', 'Map', 'Exit']);
  assert.deepEqual(panelTarget([5.5 / 7, 0.03], all), { tool: 'Map' });
});

test('lines in the room are strips as wide as asked, turned to the viewer', () => {
  const strip = ribbons([[0, 0, -2], [1, 0, -2]], false, 0.01, [0, 0, 0]);
  assert.equal(strip.length, 6);
  assert.ok(strip.every(([, y, z]) => Math.abs(Math.abs(y) - 0.005) < 1e-9 && Math.abs(z + 2) < 1e-9));
  assert.equal(ribbons([[0, 0, -2], [1, 0, -2], [1, 1, -2]], true, 0.01, [0, 0, 0]).length, 18);
});
