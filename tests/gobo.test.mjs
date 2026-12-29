import test from 'node:test';
import assert from 'node:assert/strict';
import { MOST_POINTS, PATTERNS, patternNames, validateStrokes } from '../gobo-patterns.js';
import { goboDefaults, goboLab, lightAt, validateGobo } from '../gobo-lab.js';

test('settings are kept, and lines that cannot be drawn are left out', () => {
  const s = validateGobo(goboDefaults());
  assert.deepEqual(validateGobo(s), s);
  assert.throws(() => validateGobo({ ...s, pattern: 'toString' }));
  assert.throws(() => validateGobo({ ...s, lights: 40 }));
  assert.throws(() => validateGobo({ ...s, picture: { name: 'x', data: 'https://example.com/a.png', width: 4, height: 4 } }));
  const strokes = validateStrokes([{ wide: 0.1, at: [0, 0, 0.12345, 1] }, { wide: 0.1, at: [0] }, { wide: 9, at: [0, 0] }, { wide: 0.1, at: [0, 'x'] }, null, { wide: 0.2, off: true, at: [0.5, 0.5] }]);
  assert.deepEqual(strokes, [{ wide: 0.1, off: false, at: [0, 0, 0.123, 1] }, { wide: 0.2, off: true, at: [0.5, 0.5] }]);
  assert.equal(validateStrokes([{ wide: 0.1, at: Array(MOST_POINTS * 2 + 2).fill(0) }]).length, 0);
});

test('every pattern has a name and starts with a number it can take', () => {
  assert.ok(Object.keys(PATTERNS).length >= 30);
  for (const [k, [name, count, low, high]] of Object.entries(PATTERNS)) {
    assert.equal(patternNames[k], name);
    assert.ok(low <= count && count <= high, k);
  }
  assert.equal(new Set(Object.values(patternNames)).size, Object.keys(PATTERNS).length);
});

test('lights stand where they are told and swing one after the other', () => {
  const s = { ...goboDefaults(), move: 'still' };
  assert.deepEqual([0, 1, 2].map((i) => lightAt(s, i, 3, 5)[0].toFixed(2)), ['-0.70', '0.00', '0.70']);
  assert.deepEqual(lightAt({ ...s, place: 'middle' }, 2, 3, 5), [0, 0]);
  const grid = Array.from({ length: 6 }, (_, i) => lightAt({ ...s, place: 'grid' }, i, 6, 0).map((v) => v.toFixed(2)).join());
  assert.equal(new Set(grid).size, 6);
  const sweep = { ...s, place: 'middle', move: 'sweep', fan: 0 };
  assert.deepEqual(lightAt(sweep, 0, 3, 0.7), lightAt(sweep, 2, 3, 0.7), 'together');
  assert.notDeepEqual(lightAt({ ...sweep, fan: 1 }, 0, 3, 0.7), lightAt({ ...sweep, fan: 1 }, 2, 3, 0.7));
  const jump = { ...s, move: 'jump' };
  assert.deepEqual(lightAt(jump, 1, 3, 1, 4), lightAt(jump, 1, 3, 9, 4), 'it waits for the beat');
  assert.notDeepEqual(lightAt(jump, 1, 3, 1, 4), lightAt(jump, 1, 3, 1, 5));
  assert.ok(goboLab.motionTargets.some((t) => t.id === 'iris'));
});
