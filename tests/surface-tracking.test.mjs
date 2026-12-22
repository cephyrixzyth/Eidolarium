import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraMatrix, DOTS, ease, follow, personQuad } from '../surface-tracking.js';
import { project } from '../output-depth.js';
import { cleanSurface, newSurface } from '../surfaces.js';

const near = (a, b, e = 1e-6) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, a + ' is not ' + b));
const full = [[0, 0], [1, 0], [1, 1], [0, 1]];
const box = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];

test('the lined-up dots turn camera positions into output positions', () => {
  const m = cameraMatrix({ corners: full, cameraDots: [[0.3, 0.3], [0.7, 0.3], [0.7, 0.7], [0.3, 0.7]] });
  near(project(m, [0.3, 0.3]), DOTS[0]);
  near(project(m, [0.5, 0.5]), [0.5, 0.5]);
  // With the corners pulled in, surfaces live on the pulled-in plane.
  const pinned = cameraMatrix({ corners: [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]], cameraDots: DOTS });
  near(project(pinned, [0.1, 0.1]), [0, 0]);
  assert.equal(cameraMatrix({ corners: full }), null);
});

test('a surface moves, or turns and grows, with its target', () => {
  const s = { ...newSurface(), corners: box(0.2, 0.2, 0.2) };
  const from = box(0.4, 0.4, 0.1), to = box(0.5, 0.3, 0.2);
  const moved = follow({ ...s, track: { to: 'marker:1', from } }, to);
  near(moved.corners[0], [0.3 + 0.05, 0.2 - 0.1 + 0.05]);
  near(moved.corners[2], [0.55, 0.35]);
  const grown = follow({ ...s, track: { to: 'marker:1', whole: true, from } }, to);
  near(grown.corners[0], [0.1, -0.1]);
  near(grown.corners[2], [0.5, 0.3]);
  assert.deepEqual(follow({ ...s, track: { to: 'marker:1' } }, to).corners, s.corners);
});

test('easing takes the same time at any frame rate', () => {
  const a = [[0, 0]], b = [[1, 1]];
  let slow = ease(a, b, 0.6, 66), fast = a;
  for (let i = 0; i < 4; i++) fast = ease(fast, b, 0.6, 16.5);
  near(slow[0], fast[0]);
  near(ease(null, b, 0.9, 0)[0], [1, 1]);
});

test('people give a head, two hands and a body', () => {
  const p = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }));
  p[0] = p[7] = p[8] = { x: 0.5, y: 0.2 };
  p[11] = { x: 0.6, y: 0.3 };
  p[12] = { x: 0.4, y: 0.3 };
  p[23] = { x: 0.55, y: 0.7 };
  p[24] = { x: 0.45, y: 0.7 };
  p[15] = p[19] = { x: 0.8, y: 0.4 };
  const mid = (q) => [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
  near(mid(personQuad(p, 'head')), [0.5, 0.2]);
  near(mid(personQuad(p, 'left')), [0.8, 0.4]);
  near(personQuad(p, 'body')[0], [0.4, 0.3]);
  assert.equal(personQuad(null, 'head'), null);
});

test('shows keep what a surface follows and refuse a broken target', () => {
  const s = { ...newSurface(), track: { to: 'person:left', smooth: 0.3, from: box(0.1, 0.1, 0.1) } };
  assert.deepEqual(cleanSurface(s).track, s.track);
  assert.throws(() => cleanSurface({ ...s, track: { to: 'person:tail' } }));
  assert.equal('from' in cleanSurface({ ...s, track: { to: 'marker:3', from: [[0, 0]] } }).track, false);
});
