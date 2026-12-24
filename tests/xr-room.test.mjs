import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutConfig, unitQuad } from '../projection.js';
import { mappingTargets, movedPoint, tracedSurface } from '../mapping-points.js';
import { newSurface } from '../surfaces.js';
import { createGripPinch } from '../xr-hands.js';
import { boardPoint, boardUv, draggedPoint, mapStatus, mapTarget, stepShape, tracePoint } from '../xr-map-board.js';
import { createLatest, remoteWorkspace } from '../xr-remote.js';
import {
  apply, besidePanel, cleanRoom, clockwise, litWall, nearestHandle, panelFromAnchor, panelOnSurface, panelToAnchor,
  planeOfHit, planeOfPanel, rayOnPlane, readRoom, ROOM_KEY, unapply, writeRoom,
} from '../xr-room.js';

const close = (actual, expected, label = '', by = 1e-6) =>
  expected.forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < by, `${label}[${i}] ${actual[i]} ≠ ${value}`));
// Turned by yaw about +Y, at p.
const turned = (yaw, [x, y, z] = [0, 0, 0]) => [Math.cos(yaw), 0, -Math.sin(yaw), 0, 0, 1, 0, 0, Math.sin(yaw), 0, Math.cos(yaw), 0, x, y, z, 1];
// A ray from p along aim.
const ray = ([x, y, z], [a, b, c]) => {
  const n = Math.hypot(a, b, c);
  return [1, 0, 0, 0, 0, 1, 0, 0, -a / n, -b / n, -c / n, 0, x, y, z, 1];
};
const hit = ([x, y, z], [a, b, c]) => [0, 0, 1, 0, a, b, c, 0, 1, 0, 0, 0, x, y, z, 1];

test('a panel hangs flat on a wall and stands on a table', () => {
  const wall = panelOnSurface(hit([-3, 0.2, -1], [1, 0, 0]), [0, 0, 0], 0.4);
  close([wall.x, wall.y, wall.z, wall.yaw], [-2.99, 0.2, -1, Math.PI / 2]);
  const back = panelOnSurface(hit([-3, 0.2, -1], [-1, 0, 0]), [0, 0, 0], 0.4);
  close([back.x, back.yaw], [-2.99, Math.PI / 2], 'a normal pointing into the wall');
  const table = panelOnSurface(hit([0, -0.6, -1], [0, 1, 0]), [0, 0, 0], 0.4);
  close([table.x, table.y, table.z, table.yaw], [0, -0.19, -1, 0]);
  const beside = besidePanel(wall, 1, 0.5, 0);
  close([beside.x, beside.z], [-2.99, -2.5], 'to its right as seen from the room');
});

test('an anchored panel follows its anchor', () => {
  const anchor = turned(0.4, [1, 2, 3]);
  close(unapply(anchor, apply(anchor, [0.3, -0.2, 5])), [0.3, -0.2, 5]);
  const panel = { x: -1, y: 0.5, z: -2, yaw: 0.7 };
  const local = panelToAnchor(anchor, panel);
  close(Object.values(panelFromAnchor(anchor, local)), Object.values(panel), 'unchanged');
  const moved = panelFromAnchor(turned(0.5, [1, 2.1, 3]), local);
  close([moved.y, moved.yaw], [0.6, 0.8], 'the room was corrected by 0.1 rad and 10 cm');
});

test('the lit wall maps between real points and output positions', () => {
  // A keystoned picture on a wall 3 m ahead.
  const corners = [[-1, 1, -3], [1.2, 0.8, -3], [1, -0.6, -3], [-0.9, -0.5, -3]];
  const lit = litWall(corners);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach((uv, i) => {
    close(lit.worldOf(uv), corners[i], 'corner');
    close(lit.uvOf(corners[i]), uv, 'uv');
  });
  close(lit.uvOf(lit.worldOf([0.3, 0.8])), [0.3, 0.8]);
  close([lit.worldOf([0.5, 0.5])[2]], [-3]);
  assert.equal(litWall([corners[0], corners[2], corners[1], corners[3]]), null, 'crossed');
  assert.equal(litWall([[0, 0, -3], [1, 0, -3], [2, 0, -3], [3, 0, -3]]), null, 'in a line');
  assert.equal(clockwise(corners, [0, 0, 0]), true);
  assert.equal(clockwise([corners[1], corners[0], corners[3], corners[2]], [0, 0, 0]), false, 'mirrored');
});

test('rays meet walls in front of them, and take only a handle they point at', () => {
  const plane = planeOfHit(hit([0, 0, -3], [0, 0, 1]));
  close(rayOnPlane(ray([0, 0, 0], [0.1, 0, -1]), plane).point, [0.3, 0, -3]);
  assert.equal(rayOnPlane(ray([0, 0, 0], [0, 0, 1]), plane), null, 'behind');
  assert.equal(rayOnPlane(ray([0, 0, 0], [1, 0, 0]), plane), null, 'along it');
  close(planeOfPanel({ x: 1, y: 2, z: 3, yaw: Math.PI / 2 }).normal, [1, 0, 0]);
  const points = [[-1, 0, -3], [1, 0, -3]];
  assert.equal(nearestHandle(ray([0, 0, 0], [0.98, 0, -3]), points).index, 1);
  assert.equal(nearestHandle(ray([0, 0, 0], [0, 0, -1]), points), null);
});

test('a remembered room is checked when it is read', () => {
  const at = { at: [0, 0, 0], face: [0, 0, 1] };
  const wall = { anchor: 'w', corners: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]] };
  const room = { stage: { anchor: 'a', program: at, controls: at, size: 2 }, walls: { 0: wall } };
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  writeRoom(storage, room);
  assert.deepEqual(readRoom(storage), room);
  store.set(ROOM_KEY, '{');
  assert.deepEqual(readRoom(storage), { stage: null, walls: {} });
  assert.deepEqual(cleanRoom({ stage: { anchor: 'a', program: at }, walls: { x: wall, 1: { ...wall, corners: [[0, 0]] } } }), { stage: null, walls: {} });
});

const tips = (index, middle) => ({ thumb: [0, 0, 0], index: [index, 0, 0], middle: [middle, 0, 0] });

test('a thumb and middle finger pinch grips; an ordinary pinch does not', () => {
  const grip = createGripPinch();
  assert.equal(grip.update(tips(0.08, 0.09), false), null);
  assert.equal(grip.update(tips(0.01, 0.012), false), null, 'all fingers closing is the index pinch');
  assert.equal(grip.update(tips(0.06, 0.012), false), 'start');
  assert.equal(grip.update(tips(0.06, 0.02), false), null, 'held through small shakes');
  assert.equal(grip.update(null, false), null, 'and while the hand is not seen');
  assert.equal(grip.held, true);
  assert.equal(grip.update(tips(0.06, 0.035), false), 'end');
});

test('during a pinch the grip counts only after the middle finger was well apart', () => {
  const grip = createGripPinch();
  grip.update(tips(0.08, 0.09), false);
  assert.equal(grip.update(tips(0.005, 0.02), true), null);
  assert.equal(grip.update(tips(0.005, 0.01), true), null, 'it drifted in with the pinch');
  assert.equal(grip.update(tips(0.005, 0.05), true), null);
  assert.equal(grip.update(tips(0.005, 0.01), true), 'start', 'a deliberate cancel');
});

test('the mapping panel finds its buttons and the point under a ray', () => {
  const points = [[0, 0], [1, 0], [1, 1], [0, 1]];
  points.forEach((p, index) => assert.deepEqual(mapTarget(boardUv(p), points), { drag: { kind: 'point', index } }));
  close(boardPoint(boardUv([0.3, 0.7])), [0.3, 0.7]);
  assert.deepEqual(mapTarget(boardUv([0.5, 0.5]), points), {});
  assert.deepEqual(mapTarget([0.1, 0.99], points), { tool: 'Previous output' });
  assert.deepEqual(mapTarget([0.9, 1 - 1.5 / 11], points), { tool: 'Next shape' });
  assert.deepEqual([0.1, 0.3, 0.5, 0.7, 0.9].map((u) => mapTarget([u, 1 - 8.5 / 11]).tool), ['Mark', 'Trace', 'Grid', 'Fine', 'Undo']);
  assert.deepEqual(mapTarget([0.5, 0.01]), { tool: 'Done' });
  assert.equal(stepShape(3, 0, -1), 2);
  close(draggedPoint([0.5, 0.5], [0.52, 0.5], [0.62, 0.4], false), [0.6, 0.4]);
  close(draggedPoint([0.5, 0.5], [0.52, 0.5], [0.62, 0.4], true), [0.52, 0.48], 'fine');
  assert.match(mapStatus({ marks: 1 }), /top right.*2 of 4/);
});

test('tracing: corners on the picture, closing on the first, and a surface of them', () => {
  close(mapTarget(boardUv([0.4, 0.6]), null).trace, [0.4, 0.6]);
  const all = [[0.2, 0.2], [0.6, 0.2], [0.6, 0.5]].reduce((points, p) => tracePoint(points, p).points, []);
  assert.equal(all.length, 3);
  assert.equal(tracePoint(all, [0.21, 0.19]).closed, true);
  assert.equal(tracePoint(all, [1.4, 0.5]).points, all, 'off the output is no corner');
  assert.deepEqual(tracePoint([], [1.02, 0.5]).points, [[1, 0.5]]);
  const output = layoutConfig().outputs[0];
  output.corners = [[0.1, 0.1], [0.9, 0], [1, 1], [0, 0.8]];
  // Four corners in any order round, from any corner.
  const quad = [[0.6, 0.6], [0.6, 0.3], [0.3, 0.3], [0.3, 0.6]], next = { ...output, ...tracedSurface(output, quad) };
  assert.equal(next.surfaces[0].shape, 'quad');
  mappingTargets(next)[1].points.forEach((p, i) => close(p, [[0.3, 0.3], [0.6, 0.3], [0.6, 0.6], [0.3, 0.6]][i]));
  const five = tracedSurface(next, [[0.3, 0.3], [0.5, 0.2], [0.6, 0.4], [0.5, 0.35], [0.4, 0.6]]).surfaces;
  assert.deepEqual([five.length, five[1].shape, five[1].path.length], [2, 'path', 5]);
  assert.equal(tracedSurface(output, [[0.3, 0.3], [0.4, 0.4], [0.5, 0.5]]), null, 'a line is no surface');
  assert.equal(tracedSurface({ ...output, model: {} }, quad), null);
});

test('output corners and surface points move by number, in output positions', () => {
  const output = layoutConfig().outputs[0];
  output.corners = [[0.1, 0.1], [0.9, 0], [1, 1], [0, 0.8]];
  output.surfaces = [newSurface('quad'), newSurface('path'), { ...newSurface(), locked: true }];
  const targets = mappingTargets(output);
  assert.deepEqual(targets.map((t) => [t.name, t.points.length, Boolean(t.locked)]), [['Output corners', 4, false], ['Surface 1', 4, false], ['Surface 1', 4, false], ['Surface 1', 4, true]]);
  assert.deepEqual(movedPoint(output, 0, 0, [-0.2, 0.05], unitQuad).corners[0], [0, 0.05], 'kept on the output');
  assert.equal(movedPoint(output, 0, 0, [0.95, 0.95], unitQuad), null, 'would fold');
  for (const shape of [1, 2]) {
    const to = [targets[shape].points[1][0] + 0.05, targets[shape].points[1][1] - 0.04];
    const next = { ...output, ...movedPoint(output, shape, 1, to, unitQuad) };
    close(mappingTargets(next)[shape].points[1], to, 'through the warp');
    close(mappingTargets(next)[shape].points[0], targets[shape].points[0], 'the others stay');
  }
  assert.equal(movedPoint(output, 3, 0, [0.5, 0.5], unitQuad), null, 'locked');
  assert.equal(movedPoint(output, 9, 0, [0.5, 0.5], unitQuad), null);
  assert.equal(movedPoint(output, 0, 7, [0.5, 0.5], unitQuad), null);
});

test('the remote sends one command at a time and only the newest position', async () => {
  const sent = [], free = [];
  const send = (cmd) => (sent.push(cmd), new Promise((done) => free.push(done)));
  const latest = createLatest(send);
  latest('a', 1);
  latest('a', 2);
  latest('a', 3);
  assert.deepEqual(sent, [1]);
  free.shift()();
  await new Promise((r) => setTimeout(r));
  assert.deepEqual(sent, [1, 3]);
  sent.length = free.length = 0;
  const api = remoteWorkspace({ getState: () => ({ controls: { 'control.scale': 0.4 } }), send });
  api.mapping.move(0, 2, [0.5, 0.6]);
  api.mapping.move(0, 2, [0.5, 0.7]);
  api.mapping.commit();
  free.shift()();
  await new Promise((r) => setTimeout(r));
  assert.deepEqual(sent.at(-1), { type: 'mapping', op: 'move', shape: 0, index: 2, x: 0.5, y: 0.7, done: true });
  assert.equal(api.cues.params()[1].text, '40%');
  api.cues.setParam(1, 0.9);
  assert.equal(api.cues.params()[1].value, 0.9, 'shown before the studio answers');
});
