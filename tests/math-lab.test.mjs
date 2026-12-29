import test from 'node:test';
import assert from 'node:assert/strict';
import { ATTRACTORS, GROUPS, SHAPES, mathDefaults, stateOf, stepOf, validateMath, wavesOf } from '../math-lab.js';

test('settings of every shape are kept', () => {
  for (const shape of Object.keys(SHAPES)) assert.deepEqual(validateMath(mathDefaults(shape)), mathDefaults(shape), shape);
  assert.throws(() => validateMath({ ...mathDefaults(), group: 'p7' }));
});

test('the attractors stay in their picture, whatever their number', () => {
  for (const [name, [, , , fit, off]] of Object.entries(ATTRACTORS))
    for (const k of [-1, 0, 1]) {
      let p = [0.11, 0.07, 0.13],
        far = 0,
        seen = new Set();
      for (let i = 0; i < 40000; i++) {
        const q = stepOf(name, p, k);
        p = q;
        if (i > 2000) seen.add(p.map((v, j) => Math.round((v + off[j]) * fit * 24)).join());
        if (i > 2000) far = Math.max(far, Math.hypot(...p.map((v, j) => v + off[j])) * fit);
      }
      assert.ok(far > 0.4 && far < 2.2, name + ' ' + k + ' reaches ' + far);
      assert.ok(seen.size > 250, name + ' ' + k + ' fills its shape: ' + seen.size);
    }
});

test('there are 17 wallpaper patterns, and each is a whole group', () => {
  assert.equal(Object.keys(GROUPS).length, 17);
  const wrap = (v) => ((((v % 1) + 1) % 1) + 1e-6) % 1,
    key = ([a, b, c, d, e, f]) => [a, b, d, e].map((v) => v + 0).join() + ' ' + [c, f].map((v) => Math.round(wrap(v) * 12)).join(),
    then = (m, n) => [m[0] * n[0] + m[1] * n[3], m[0] * n[1] + m[1] * n[4], m[0] * n[2] + m[1] * n[5] + m[2], m[3] * n[0] + m[4] * n[3], m[3] * n[1] + m[4] * n[4], m[3] * n[2] + m[4] * n[5] + m[5]];
  const seen = new Set();
  for (const [name, [, , ops]] of Object.entries(GROUPS)) {
    const all = new Set(ops.map(key));
    assert.equal(all.size, ops.length, name + ' has no double');
    for (const m of ops) for (const n of ops) assert.ok(all.has(key(then(m, n))), name + ' is closed');
    seen.add([...all].sort().join(';') + GROUPS[name][1]);
  }
  assert.equal(seen.size, 17, 'no two are the same');
});

test('waves and electron states are the same for the same number', () => {
  assert.deepEqual(wavesOf(9), wavesOf(9));
  assert.equal(wavesOf(9).length, 16);
  for (let i = 1; i < 200; i++) {
    const [n, l, m] = stateOf(i);
    assert.ok(n >= 2 && n <= 6 && l < n && m <= l);
  }
});
