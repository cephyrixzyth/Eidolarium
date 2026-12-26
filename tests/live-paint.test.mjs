import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_POINTS, cleanPoints, usesLivePaint, validateLivePaint } from '../live-paint.js';

test('the paint settings of a show', () => {
  const plain = validateLivePaint(null);
  assert.deepEqual([plain.armed, plain.look, plain.colours.length, usesLivePaint(plain), usesLivePaint({ ...plain, armed: true })], [false, 'marbling', 5, false, false]);
  const odd = validateLivePaint({ look: 'oil', blend: 'screen', size: 9, dry: -4, music: 'loud', colours: ['#FF0000', 'red'] });
  assert.deepEqual([odd.look, odd.blend, odd.size, odd.dry, odd.music, odd.colours[0], odd.colours[1]], ['marbling', 'screen', 0.2, 0, 0.3, '#ff0000', plain.colours[1]]);
  assert.equal(usesLivePaint(odd), true);
});
test('points from outside are cleaned', () => {
  assert.deepEqual(cleanPoints([[1, 0.5, 2, 0.4, 9, true], [1, 'a', 0, 0, 0, 0], [1.5, 0, 0, 0, 0, 0], null, [2, 0, 0]]), [
    [1, 0.5, 1, 0.4, 4, 1],
    [2, 0, 0, 0.5, 0, 0],
  ]);
  assert.equal(cleanPoints(Array(200).fill([1, 0, 0, 0, 0, 0])).length, MAX_POINTS);
  assert.deepEqual(cleanPoints('x'), []);
});
