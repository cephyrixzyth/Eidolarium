import test from 'node:test';
import assert from 'node:assert/strict';
import { clockText, leftOf, rowOf } from '../time-left.js';
import { createSentLog, watchMidiOut } from '../sent-log.js';

test('the time left of a clip counts its ends, its speed and its direction', () => {
  assert.equal(leftOf({ time: 4, start: 2, end: 10 }), 6);
  assert.equal(leftOf({ time: 4, start: 2, end: 10, rate: 2 }), 3);
  assert.equal(leftOf({ time: 4, start: 2, end: 10, backward: true }), 2);
  assert.equal(leftOf({ time: 4, start: 0, end: Infinity }), null);
  assert.equal(leftOf({ time: 12, start: 0, end: 10 }), 0);
});
test('a clock is written as people read it', () => {
  assert.deepEqual([0, 3.21, 9.99, 10, 59.2, 60, 125, 3723].map(clockText), ['0.0', '3.3', '10.0', '0:10', '1:00', '1:00', '2:05', '1:02:03']);
});
test('the last seconds stand out, but not of what comes round again', () => {
  assert.deepEqual(rowOf({ time: 15, start: 10, end: 20, ends: 'next' }), { text: '5.0', part: 0.5, near: true, then: 'then the next' });
  assert.equal(rowOf({ time: 15, start: 10, end: 20, ends: 'loop' }).near, false);
  assert.equal(rowOf({ time: 1, end: NaN }).text, '–');
});
test('sent MIDI is noted with its port, repeats become one line, and the clock pushes nothing out', () => {
  const log = createSentLog({ limit: 4, now: () => at });
  let at = 0;
  const went = [];
  const access = { outputs: new Map([['a', { name: 'Desk', send: (...a) => went.push(a) }]]), addEventListener: (_, f) => (access.changed = f) };
  assert.equal(watchMidiOut(access, log), access);
  const out = access.outputs.get('a');
  out.send([0x90, 60, 100], 5);
  for (let i = 0; i < 10; i++) out.send([0xb0, 7, i]);
  assert.deepEqual(went[0], [[0x90, 60, 100], 5], 'it still goes out as it was');
  assert.deepEqual(log.entries.map((e) => [e.text, e.count, e.to]), [['CC 7 = 9 · ch 1', 10, 'Desk'], ['Note 60 (C4) on, velocity 100 · ch 1', 1, 'Desk']]);
  for (let i = 0; i < 20; i++) (at += 2000), out.send([0xf8]);
  assert.deepEqual(log.entries.map((e) => e.clock), [true, true, false, false]);
  access.outputs.set('b', { name: 'Late', send() {} });
  access.changed();
  access.changed();
  access.outputs.get('b').send([0xc0, 3]);
  assert.equal(log.entries[0].to, 'Late');
  assert.equal(log.entries[0].count, 1);
});
