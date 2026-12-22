import assert from 'node:assert/strict';
import test from 'node:test';
import { recentLooks } from '../recent-looks.js';

test('recent looks keep the last use of each scene, newest first', () => {
  const r = recentLooks(3);
  const controls = { hue: 1 };
  r.left('a', controls);
  controls.hue = 2;
  r.left('b', controls);
  assert.deepEqual(r.list(), [{ scene: 'b', controls: { hue: 2 } }, { scene: 'a', controls: { hue: 1 } }]);
  r.left('a', { hue: 3 });
  assert.deepEqual(r.list().map((l) => [l.scene, l.controls.hue]), [['a', 3], ['b', 2]]);
  r.left('c', {});
  r.left('d', {});
  assert.deepEqual(r.list().map((l) => l.scene), ['d', 'c', 'a']);
});
