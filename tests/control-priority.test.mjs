import test from 'node:test';
import assert from 'node:assert/strict';
import { PRIORITY_ORDERS, PRIORITY_OPTIONS, controlKey, createArbiter } from '../control-priority.js';

test('control keys name the same control from every path', () => {
  assert.equal(controlKey('macro-3'), 'macro.3');
  assert.equal(controlKey('param-intensity'), 'control.intensity');
  assert.equal(controlKey('setting-look-dimmer'), 'look.dimmer');
  assert.equal(controlKey('crossfader'), 'perf.crossfader');
  assert.equal(controlKey('control.hue'), 'control.hue');
  for (const [id] of PRIORITY_OPTIONS) assert.ok(PRIORITY_ORDERS[id]);
});

test('the higher source keeps a control until it has been still for the hold time', () => {
  let t = 0,
    order = PRIORITY_ORDERS['studio-midi'];
  const a = createArbiter({ order: () => order, holdSeconds: () => 2, now: () => t });
  assert.equal(a.claim('midi', 'macro.1'), true);
  t = 500;
  assert.equal(a.claim('remote', 'macro.1'), false, 'phone is below MIDI');
  assert.deepEqual(a.lastHeld, { key: 'macro.1', source: 'remote', owner: 'midi', at: 500 });
  assert.equal(a.claim('remote', 'macro.2'), true, 'other controls are free');
  assert.equal(a.claim('studio', 'macro.1'), true, 'a higher source takes over');
  t = 1000;
  assert.equal(a.claim('midi', 'macro.1'), false);
  t = 3100;
  assert.equal(a.claim('midi', 'macro.1'), true, 'still for the hold time');
  assert.deepEqual(a.held().map((h) => h.key), ['macro.1']);
  a.take('osc', 'macro.1');
  assert.equal(a.held()[0].source, 'osc');
  order = [];
  assert.equal(a.claim('api', 'macro.1'), true, 'off: the last change wins');
});
