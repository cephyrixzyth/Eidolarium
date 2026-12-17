import test from 'node:test';
import assert from 'node:assert/strict';
import { faceRegions, trackFaces, FACE_EFFECTS } from '../face.js';
import { validateMedia, mediaDefaults } from '../media-model.js';

test('faces ease from where they were and new faces appear at once', () => {
  const old = [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }];
  const [moved, fresh] = trackFaces(old, [
    { x: 0.2, y: 0.1, w: 0.2, h: 0.2, score: 0.9 },
    { x: 0.7, y: 0.6, w: 0.1, h: 0.1, score: 0.8 },
  ], 0.5);
  assert.ok(Math.abs(moved.x - 0.15) < 1e-9);
  assert.equal(moved.score, 0.9);
  assert.deepEqual(fresh, { x: 0.7, y: 0.6, w: 0.1, h: 0.1, score: 0.8 });
  // A face that jumped further than its own size is treated as a new face.
  const [jumped] = trackFaces(old, [{ x: 0.8, y: 0.8, w: 0.1, h: 0.1 }], 0.5);
  assert.equal(jumped.x, 0.8);
  assert.deepEqual(trackFaces(old, []), []);
});

test('face regions grow around the centre of each face', () => {
  const [r] = faceRegions([{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }], 200, 100, 1);
  assert.equal(r.cx, 100);
  assert.equal(r.cy, 50);
  assert.equal(r.rx, 50);
  assert.ok(Math.abs(r.ry - 25 * 1.15) < 1e-9);
});

test('media layers save a face effect and its size', () => {
  assert.equal(mediaDefaults.faceEffect, 'none');
  for (const [value] of FACE_EFFECTS) assert.equal(validateMedia({ ...mediaDefaults, faceEffect: value }).faceEffect, value);
  assert.throws(() => validateMedia({ ...mediaDefaults, faceEffect: 'swap' }));
  assert.equal(validateMedia({ ...mediaDefaults, faceSize: 2 }).faceSize, 2);
});
