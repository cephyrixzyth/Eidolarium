import assert from 'node:assert/strict';
import test from 'node:test';
import { lookThrough, placeOn } from '../sphere-view.js';

const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, a + ' is not ' + b));
const MIDDLE = [0.5, 0.5];

test('pan, tilt and roll look the way they say', () => {
  near(lookThrough(MIDDLE, {}, 2), [0, 0, 1]);
  near(lookThrough(MIDDLE, { lookPan: 90 }, 2), [1, 0, 0]);
  near(lookThrough(MIDDLE, { lookTilt: 90 }, 2), [0, 1, 0]);
  const [x, , z] = lookThrough([1, 0.5], { lookAngle: 90 }, 2);
  near([x, z], [Math.SQRT1_2, Math.SQRT1_2]);
});

test('directions land in the right place of each all-round picture', () => {
  near(placeOn('equirect', [0, 0, 1]), [0.5, 0.5]);
  near(placeOn('equirect', [1, 0, 0]), [0.75, 0.5]);
  near(placeOn('equirect', [0, 1, 0]), [0.5, 0]);
  near(placeOn('fisheye', [1, 0, 0]), [1, 0.5]);
  assert.equal(placeOn('fisheye', [0, 0, -1]), null);
  near(placeOn('domemaster', [0, 1, 0]), [0.5, 0.5]);
  near(placeOn('domemaster', [0, 0, 1]), [0.5, 1]);
});
