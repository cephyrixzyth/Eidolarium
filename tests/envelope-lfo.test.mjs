import test from 'node:test';
import assert from 'node:assert/strict';
import { lfoValue, modulation, isAudioShape, followName, pictureStats, SHAPES } from '../performance-model.js';
import { sourceValue, MOD_SOURCES } from '../modulation.js';

test('envelope, swell and bounce stay in range', () => {
  for (const shape of ['envelope', 'swell', 'bounce'])
    for (let c = 0; c < 4; c += 0.013) {
      const v = lfoValue(shape, c);
      assert.ok(v >= -1 - 1e-9 && v <= 1 + 1e-9, shape + ' ' + c + ' ' + v);
    }
});

test('envelope hits fast then fades', () => {
  assert.equal(lfoValue('envelope', 0), -1);
  assert.ok(Math.abs(lfoValue('envelope', 0.05) - 1) < 1e-9);
  assert.ok(lfoValue('envelope', 0.3) < lfoValue('envelope', 0.1));
  assert.ok(lfoValue('envelope', 0.99) < -0.9);
});

test('swell builds slowly then drops', () => {
  assert.ok(lfoValue('swell', 0.45) < 0);
  assert.ok(Math.abs(lfoValue('swell', 0.8999) - 1) < 0.01);
  assert.ok(lfoValue('swell', 0.99) < -0.7);
});

test('bounce touches the floor at each cycle start', () => {
  assert.equal(lfoValue('bounce', 0), -1);
  assert.ok(Math.abs(lfoValue('bounce', 0.5) - 1) < 1e-9);
});

test('picture follow shapes are follow shapes', () => {
  assert.ok(isAudioShape('follow-picture'));
  assert.ok(isAudioShape('audio-bass'));
  assert.ok(!isAudioShape('envelope'));
  assert.equal(followName('follow-motion'), 'motion');
  assert.equal(followName('audio-lowMid'), 'lowMid');
  for (const id of ['envelope', 'swell', 'bounce', 'follow-picture', 'follow-motion']) assert.ok(SHAPES.some(([s]) => s === id), id);
});

test('picture stats measure brightness and change', () => {
  const dark = new Float32Array(8),
    bright = new Float32Array(8).fill(1);
  assert.deepEqual(pictureStats(dark), { picture: 0, motion: 0 });
  assert.equal(pictureStats(bright, dark).picture, 1);
  assert.equal(pictureStats(bright, dark).motion, 1);
  assert.equal(pictureStats(bright, bright).motion, 0);
  const half = new Float32Array(8).fill(0.1);
  assert.ok(Math.abs(pictureStats(half, dark).motion - 0.4) < 1e-6);
  assert.deepEqual(pictureStats(new Float32Array(0)), { picture: 0, motion: 0 });
});

test('a picture LFO pushes its target with brightness', () => {
  const lfo = { on: true, shape: 'follow-picture', target: 'control.intensity', depth: 0.5, rate: 1, sync: '0' };
  const none = modulation([lfo], 1, 120, null);
  const lit = modulation([lfo], 1, 120, { picture: 1 });
  const [id] = lit.keys();
  assert.ok(lit.get(id) > 0);
  assert.equal(none.get(id) || 0, 0);
});

test('bindings can follow the picture', () => {
  assert.ok(MOD_SOURCES.some(([id]) => id === 'audio:picture'));
  assert.equal(sourceValue('audio:motion', { audio: { motion: 0.25 } }), 0.25);
  assert.equal(sourceValue('lfo:1', { lfos: [{ shape: 'follow-picture' }], audio: { picture: 0.5 } }), 0.5);
});
