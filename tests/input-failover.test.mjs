import test from 'node:test';
import assert from 'node:assert/strict';
import { createSilenceWatch } from '../input-failover.js';
import { backupFor } from '../media-camera.js';

test('a live input silent for the set time fails over once', () => {
  const w = createSilenceWatch();
  assert.equal(w.observe('mic', 0, 0, 10, 'pulse'), false);
  assert.equal(w.observe('mic', 0, 9000, 10, 'pulse'), false);
  assert.equal(w.observe('mic', 0, 10001, 10, 'pulse'), true);
  assert.equal(w.observe('mic', 0, 12000, 10, 'pulse'), false);
  // Sound resets the clock.
  const v = createSilenceWatch();
  v.observe('system', 0, 0, 10, 'pulse');
  v.observe('system', 0.5, 8000, 10, 'pulse');
  assert.equal(v.observe('system', 0, 15000, 10, 'pulse'), false);
  assert.equal(v.observe('system', 0, 18001, 10, 'pulse'), true);
});

test('no failover without a backup, for non-live inputs, or onto itself', () => {
  for (const [mode, backup] of [['mic', 'off'], ['pulse', 'mic'], ['track', 'pulse'], ['off', 'pulse'], ['mic', 'mic']]) {
    const w = createSilenceWatch();
    w.observe(mode, 0, 0, 2, backup);
    assert.equal(w.observe(mode, 0, 5000, 2, backup), false, mode + '→' + backup);
  }
});

test('video backup is never the same input or a screen capture', () => {
  assert.equal(backupFor('cam1', 'none'), null);
  assert.equal(backupFor('cam1', 'cam1'), null);
  assert.equal(backupFor('ndi:Stage', 'screen'), null);
  assert.equal(backupFor('ndi:Stage', ''), '');
  assert.equal(backupFor('', 'cam2'), 'cam2');
});
