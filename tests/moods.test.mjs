import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMoods, createMoodFades, movedValues } from '../moods.js';
import { TARGET, defaultPerformance, sanitizePerformance } from '../performance-model.js';

test('only what was moved is kept', () => {
  assert.deepEqual(movedValues({ a: 1, b: 2, c: 3 }, { a: 1, b: 2.5, c: 3 + 1e-9, d: 4 }), { b: 2.5 });
});

test('saved moods are checked, and older rigs have none', () => {
  const [good, empty] = cleanMoods([{ name: ' Blur ', fade: 999, values: { 'look.blur': 99, 'perf.crossfader': 1, 'no.such': 1, 'look.hue': 'x' } }, { values: {} }], TARGET);
  assert.deepEqual(good, { name: 'Blur', fade: 60, values: { 'look.blur': 12 } });
  assert.equal(empty, null);
  assert.deepEqual(sanitizePerformance({}).moods, defaultPerformance().moods);
  assert.equal(sanitizePerformance({ moods: [{ values: { 'look.blur': 3 } }] }).moods[0].name, 'Mood 1');
});

test('moods fade over the present value, later slots on top', () => {
  const fades = createMoodFades();
  const list = cleanMoods([{ fade: 2, values: { 'look.blur': 10 } }, { fade: 0, values: { 'look.blur': 0, 'look.dimmer': 0.5 } }], TARGET);
  const read = (id) => ({ 'look.blur': 2, 'look.dimmer': 1 })[id];
  assert.equal(fades.tick(0, list), false);
  assert.deepEqual(fades.over(list, read), {});
  fades.set(0, true);
  assert.equal(fades.tick(1000, list), true);
  assert.deepEqual(fades.over(list, read), { 'look.blur': 6 });
  fades.tick(5000, list);
  assert.deepEqual(fades.over(list, read), { 'look.blur': 10 });
  assert.equal(fades.tick(5100, list), false, 'at rest');
  fades.set(1, true);
  fades.tick(5200, list);
  assert.deepEqual(fades.over(list, read), { 'look.blur': 0, 'look.dimmer': 0.5 });
  fades.set(0, false);
  fades.set(1, false);
  fades.tick(9000, list);
  assert.deepEqual(fades.over(list, read), {});
});
