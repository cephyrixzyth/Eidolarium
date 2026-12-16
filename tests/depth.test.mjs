import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEPTH_EFFECTS, depthKey, inputSize } from '../depth.js';
import { mediaDefaults, validateMedia } from '../media-model.js';

const values = { width: 3, height: 1, data: new Float32Array([0, 0.5, 1]) };
const alpha = (px) => [px[3], px[7], px[11]];

test('model input sides are multiples of the 14 px patch, long side 280', () => {
  assert.deepEqual(inputSize(1920, 1080), [280, 154]);
  assert.deepEqual(inputSize(720, 1280), [154, 280]);
  assert.deepEqual(inputSize(400, 10), [280, 14], 'never below one patch');
});

test('near and far keys split at the depth cut', () => {
  const s = { depthCut: 0.5, depthSoftness: 0 };
  const near = alpha(depthKey(values, { ...s, depthEffect: 'near' }));
  assert.equal(near[0], 0);
  assert.equal(near[2], 255);
  assert.ok(near[1] > 100 && near[1] < 155, 'the cut itself is half way');
  const far = alpha(depthKey(values, { ...s, depthEffect: 'far' }));
  far.forEach((a, i) => assert.ok(Math.abs(a - (255 - near[i])) <= 1, 'far is the inverse of near'));
  assert.deepEqual(alpha(depthKey(values, { ...s, depthCut: 0.1, depthEffect: 'near' })).slice(1), [255, 255]);
});

test('fog covers the far part in the fill colour; the depth picture blends fill to outline', () => {
  const fog = depthKey(values, { depthEffect: 'fog', depthCut: 0.5, depthSoftness: 0, fill: '#102030' });
  assert.deepEqual([...fog.slice(0, 4)], [16, 32, 48, 255]);
  assert.equal(fog[11], 0, 'the nearest point is clear');
  const map = depthKey(values, { depthEffect: 'map', fill: '#0000ff', stroke: '#ff0000' });
  assert.deepEqual([...map.slice(0, 4)], [0, 0, 255, 255]);
  assert.deepEqual([...map.slice(8, 12)], [255, 0, 0, 255]);
});

test('media layers keep depth settings and refuse unknown effects', () => {
  assert.equal(mediaDefaults.depthEffect, 'none');
  for (const [effect] of DEPTH_EFFECTS) assert.equal(validateMedia({ ...mediaDefaults, depthEffect: effect }).depthEffect, effect);
  const s = validateMedia({ ...mediaDefaults, depthEffect: 'fog', depthCut: 0.7, depthSoftness: 0.4 });
  assert.deepEqual([s.depthCut, s.depthSoftness], [0.7, 0.4]);
  assert.throws(() => validateMedia({ ...mediaDefaults, depthEffect: 'blur' }));
});
