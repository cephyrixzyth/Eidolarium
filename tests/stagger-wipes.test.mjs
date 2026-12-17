import test from 'node:test';
import assert from 'node:assert/strict';
import { drawTransition, staggerAt } from '../transitions.js';
import { TRANSITIONS, readCueOptions } from '../cue-timing.js';

test('staggered bands start one after another and all finish together', () => {
  for (let i = 0; i < 10; i++) {
    assert.equal(staggerAt(0, i, 10), 0);
    assert.equal(staggerAt(1, i, 10), 1);
  }
  assert.ok(staggerAt(0.3, 0, 10) > staggerAt(0.3, 9, 10));
  assert.equal(staggerAt(0.3, 9, 10), 0, 'the last band waits');
});

test('blinds, bars and checker are cue transitions that draw', () => {
  for (const type of ['blinds', 'bars', 'checker']) {
    assert.ok(TRANSITIONS.some(([id]) => id === type));
    assert.equal(readCueOptions({ transition: type }).transition, type);
    const calls = [];
    const brush = new Proxy({}, { get: (_, k) => (k === 'rect' ? (...a) => calls.push(a) : () => {}), set: () => true });
    drawTransition(brush, {}, {}, 0.5, type, 'linear', 160, 90);
    assert.ok(calls.length >= 2, type);
  }
});
