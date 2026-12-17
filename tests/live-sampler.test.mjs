import test from 'node:test';
import assert from 'node:assert/strict';
import { firstEmptySlot, sampleSeconds } from '../live-sampler.js';

test('sample length follows the tempo', () => {
  assert.equal(sampleSeconds(1, 120), 2);
  assert.equal(sampleSeconds(2, 240, 3), 1.5);
  assert.equal(sampleSeconds(8, 20), 96);
  assert.equal(sampleSeconds(8, 1), 96, 'tempo clamped to 20 BPM');
  assert.equal(sampleSeconds(64, 20), 120, 'two-minute cap');
});

test('the next empty slot is found layer by layer', () => {
  const a = { hash: 'x' };
  assert.deepEqual(firstEmptySlot({ layers: [{ slots: [a, null] }, { slots: [null] }] }), [0, 1]);
  assert.deepEqual(firstEmptySlot({ layers: [{ slots: [a, a] }, { slots: [a, null] }] }), [1, 1]);
  assert.equal(firstEmptySlot({ layers: [{ slots: [a] }] }), null);
});
