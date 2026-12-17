import test from 'node:test';
import assert from 'node:assert/strict';
import { createTriggerWatch, defaultTrigger, validateTriggers, MAX_TRIGGERS } from '../audio-triggers.js';

test('triggers are cleaned and never armed on open', () => {
  const t = validateTriggers({
    armed: true,
    list: [{ source: 'snare', threshold: 7, holdOff: 0, action: 'clip', layer: 2.4, slot: 99, on: false }, null, { source: 'x', action: 'y' }],
  });
  assert.equal(t.armed, false);
  assert.deepEqual(t.list[0], { source: 'snare', threshold: 1, holdOff: 0.1, action: 'clip', layer: 2, slot: 31, on: false });
  assert.equal(t.list[1].source, 'kick');
  assert.equal(t.list.length, 2);
  assert.equal(validateTriggers({ list: Array(40).fill(defaultTrigger()) }).list.length, MAX_TRIGGERS);
  assert.deepEqual(validateTriggers(null), { armed: false, list: [] });
});

test('a trigger fires on the rising edge, once per hold-off, only when armed', () => {
  const watch = createTriggerWatch();
  const triggers = { armed: true, list: [{ ...defaultTrigger(), threshold: 0.5, holdOff: 1 }] };
  assert.equal(watch(triggers, { kick: 0.2 }, 0).length, 0);
  assert.equal(watch(triggers, { kick: 0.8 }, 0.1).length, 1);
  assert.equal(watch(triggers, { kick: 0.9 }, 0.2).length, 0, 'still above: no new edge');
  assert.equal(watch(triggers, { kick: 0.1 }, 0.3).length, 0);
  assert.equal(watch(triggers, { kick: 0.8 }, 0.5).length, 0, 'inside hold-off');
  watch(triggers, { kick: 0.1 }, 1.2);
  assert.equal(watch(triggers, { kick: 0.8 }, 1.3).length, 1);
  watch(triggers, { kick: 0.1 }, 3);
  assert.equal(watch({ ...triggers, armed: false }, { kick: 0.8 }, 4).length, 0);
});
