import test from 'node:test';
import assert from 'node:assert/strict';
import { depthLabel, depthPicture, isDepthChoice, learnRoom, listDepthSensors, sanitizeDepth } from '../depth-sensor.js';

const s = (more) => sanitizeDepth({ near: 1, far: 3, smooth: 0, mirror: false, ...more });
const grey = (p) => [...p.pixels].filter((_, i) => i % 4 === 0);

test('settings keep the far end behind the near one', () => {
  assert.deepEqual([s({ near: 5, far: 2 }).far > 5, s({ far: NaN }).far, s({ look: 'x' }).look], [true, 4, 'depth']);
});

test('near is bright, far is dark, and out of range or unread is black', () => {
  const raw = Uint16Array.from([0, 500, 1000, 2000, 3000, 3500]);
  assert.deepEqual(grey(depthPicture(raw, 6, 1, 1, s())), [0, 0, 255, 148, 40, 0]);
  assert.deepEqual(grey(depthPicture(raw, 6, 1, 1, s({ look: 'shape', mirror: true }))), [0, 255, 255, 255, 0, 0]);
  assert.equal(grey(depthPicture(Uint16Array.of(10000), 1, 1, 0.1, s()))[0], 255);
  assert.equal(depthPicture(raw, 6, 1, 1, s()).pixels[3], 255);
});

test('the learned room disappears and what stands before it stays', () => {
  let room = learnRoom(null, Uint16Array.from([2000, 2500, 0, 2500]), 4, 1, 1);
  room = learnRoom(room, Uint16Array.from([2050, 2400, 0, 2500]), 4, 1, 1);
  assert.deepEqual([...room.cells], [2000, 2400, 0, 2500]);
  assert.deepEqual(grey(depthPicture(Uint16Array.from([1950, 1500, 1500, 2500]), 4, 1, 1, s({ look: 'shape' }), room)), [0, 255, 255, 0]);
});

test('smoothing mixes with the picture before', () => {
  const last = Float32Array.of(0);
  assert.equal(grey(depthPicture(Uint16Array.of(1000), 1, 1, 1, s({ smooth: 0.5 }), null, last))[0], 128);
});

test('sensors are named and bad answers are left out', async () => {
  assert.equal(isDepthChoice('depth:openni:usb/1'), true);
  assert.equal(isDepthChoice('depth:openni:'), false);
  assert.equal(depthLabel('depth:zed:12'), 'Depth: ZED');
  const got = await listDepthSensors(async () => ({ ok: true, json: async () => ({ sources: [{ source: 'zed:1', name: 'ZED 2' }, { source: '' }], makers: [] }) }));
  assert.deepEqual(got.sources, [{ choice: 'depth:zed:1', name: 'Depth: ZED 2' }]);
  assert.deepEqual((await listDepthSensors(async () => { throw new Error('x'); })).sources, []);
});
