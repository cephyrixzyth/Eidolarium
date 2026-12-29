import test from 'node:test';
import assert from 'node:assert/strict';
import { DROPS, DROP_CHOICES, createDrops } from '../drops.js';

const values = (more) => ({ 'drops.kind': 'wave', 'drops.when': 'off', 'drops.strength': 0.8, 'drops.length': 1, ...more });

test('a drop runs once from its start to its end', () => {
  const d = createDrops(),
    v = values({ 'drops.length': 2 });
  assert.equal(d.step(0, v), null);
  d.fire(1000, v);
  assert.equal(d.step(1000, v).at, 0);
  assert.ok(Math.abs(d.step(2100, v).at - 0.5) < 1e-9);
  assert.equal(d.step(3300, v), null);
});

test('the drop of the music throws it once for each drop', () => {
  const d = createDrops(),
    v = values({ 'drops.when': 'drop' }),
    ids = [];
  for (const [t, drop] of [[0, 0], [100, 1], [130, 0.95], [160, 0.7], [3000, 0], [3100, 1]]) ids.push(d.step(t, v, { drop })?.id);
  assert.deepEqual(ids, [undefined, 1, 1, 1, undefined, 2]);
  assert.equal(createDrops().step(0, v, { section: 1 }), null);
  assert.ok(createDrops().step(0, values({ 'drops.when': 'section' }), { section: 1 }));
});

test('every so many beats, but not when the count starts or jumps', () => {
  const d = createDrops(),
    v = values({ 'drops.when': '16' });
  assert.equal(d.step(0, v, null, 14), null);
  assert.equal(d.step(500, v, null, 15.9), null);
  assert.ok(d.step(1000, v, null, 16.1));
  assert.equal(d.step(9000, v, null, 80), null, 'a jump');
  assert.equal(d.step(9100, v, null, 2), null);
});

test('a different one each time never repeats', () => {
  const d = createDrops();
  let last = '';
  for (let i = 0; i < 60; i++) {
    const { kind } = d.fire(i * 5000, values({ 'drops.kind': 'mix' }));
    assert.notEqual(kind, last);
    last = kind;
  }
  assert.equal(DROP_CHOICES.length, DROPS.length + 1);
});
