import test from 'node:test';
import assert from 'node:assert/strict';
import { fitInside } from '../multiview.js';

test('sources are letterboxed inside their tile', () => {
  assert.deepEqual(fitInside(1920, 1080, 320, 180), [0, 0, 320, 180]);
  assert.deepEqual(fitInside(1080, 1080, 320, 180), [70, 0, 180, 180]);
  assert.deepEqual(fitInside(0, 0, 320, 180), [0, 0, 320, 180]);
});
