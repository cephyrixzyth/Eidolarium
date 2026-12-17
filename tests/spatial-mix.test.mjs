import test from 'node:test';
import assert from 'node:assert/strict';
import { dotAt, opacityAt } from '../spatial-mix.js';

test('the centre is full, the rim is silent, and dots sit where their opacity puts them', () => {
  assert.equal(opacityAt(0, 0, 100), 1);
  assert.equal(opacityAt(60, 80, 100), 0);
  assert.equal(opacityAt(10, 0, 100), 1, 'the inner ring is full');
  assert.equal(opacityAt(0, 59, 100), 0.5);
  assert.equal(opacityAt(500, 0, 100), 0);
  const [x, y] = dotAt(0, 3, 0.5, 100);
  assert.ok(Math.abs(x) < 1e-9);
  assert.equal(Math.round(y), -59, 'layer 1 sits straight up');
  const [x2, y2] = dotAt(1, 4, 0.25, 100);
  assert.equal(Math.round(x2), 80);
  assert.equal(Math.round(y2), 0);
  assert.equal(opacityAt(...dotAt(2, 3, 0.3, 120), 120), 0.3, 'round trip');
});
