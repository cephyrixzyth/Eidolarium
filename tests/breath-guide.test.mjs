import test from 'node:test';
import assert from 'node:assert/strict';
import { BREATHS, breathAt, cleanBreath, stepsOf } from '../breath-guide.js';
import { validateOverlays } from '../overlays.js';
import { MOD_SOURCES } from '../modulation.js';

test('a breath fills, holds, empties and rests, without jumps', () => {
  for (const [, steps] of Object.values(BREATHS)) {
    const all = steps.reduce((a, b) => a + b, 0);
    let before = breathAt(steps, 0).level;
    assert.equal(before, 0);
    for (let t = 0; t < all * 2; t += 0.01) {
      const { level } = breathAt(steps, t);
      assert.ok(Math.abs(level - before) < 0.02, steps + ' at ' + t);
      before = level;
    }
    assert.ok(Math.abs(breathAt(steps, steps[0] - 1e-9).level - 1) < 1e-6);
  }
  assert.deepEqual(breathAt([4, 4, 4, 4], 5), { phase: 1, left: 3, level: 1, round: 0 });
  assert.equal(breathAt([4, 0, 6, 0], 4).phase, 2, 'a pause of no length is left out');
  assert.deepEqual([breathAt([4, 0, 6, 0], 21).phase, breathAt([4, 0, 6, 0], 21).round], [0, 2]);
});
test('a guide is checked', () => {
  assert.deepEqual(cleanBreath({}), { pace: 'calm', style: 'circle' });
  assert.deepEqual(cleanBreath({ pace: 'own', steps: [0, 99, 'x', -4], style: 'odd' }).steps, [1, 30, 6, 0]);
  assert.deepEqual(stepsOf(cleanBreath({ pace: 'box' })), [4, 4, 4, 4]);
  const o = validateOverlays([{ id: 'oabcdef12', kind: 'breath', words: ['Einatmen', 7], silent: true }])[0];
  assert.deepEqual(o.words, ['Einatmen', 'Hold', 'Breathe out', 'Hold']);
  assert.ok(MOD_SOURCES.some(([k]) => k === 'audio:breath'));
});
