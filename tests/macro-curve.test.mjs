import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanCurve, compileCurve } from '../macro-curve.js';
import { macroValue, sanitizePerformance } from '../performance-model.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' ≠ ' + b);

test('curves shape the macro position and stay within 0 to 1', () => {
  near(compileCurve('x*x')(0.5), 0.25);
  near(compileCurve('1 - x')(0.2), 0.8);
  assert.equal(compileCurve('step(x, 0.5)')(0.49), 0);
  assert.equal(compileCurve('step(x, 0.5)')(0.5), 1);
  near(compileCurve('sin(x * pi)')(0.5), 1);
  near(compileCurve('smooth(x)')(0.5), 0.5);
  assert.equal(compileCurve('x * 4')(0.5), 1, 'clamped above');
  assert.equal(compileCurve('x - 2')(0.5), 0, 'clamped below');
  assert.equal(compileCurve('1 / (x - x)')(0.5), 0, 'division by zero is 0');
  assert.equal(compileCurve('pow(x, 0 - 2)')(0), 0, 'infinity is 0');
});

test('bad curves are refused and never stored', () => {
  assert.throws(() => compileCurve('alert(1)'));
  assert.throws(() => compileCurve('x +'));
  assert.throws(() => compileCurve('y'));
  assert.throws(() => compileCurve('x'.repeat(200)));
  assert.equal(cleanCurve(' x '), '', 'the straight line is not stored');
  assert.equal(cleanCurve('x*x '), 'x*x');
  assert.equal(cleanCurve('window'), '');
});

test('a macro target maps its curve across the from-to range, and shows keep it', () => {
  const target = { target: 'control.intensity', lo: 0.2, hi: 0.6, curve: 'x*x' };
  near(macroValue(target, 0.5), 0.2 + 0.4 * 0.25);
  near(macroValue({ ...target, curve: undefined }, 0.5), 0.4);
  const store = sanitizePerformance({ macros: [{ name: 'Ease', value: 0, targets: [target, { target: 'control.hue', lo: 0, hi: 1, curve: 'evil()' }] }] });
  assert.equal(store.macros[0].targets[0].curve, 'x*x');
  assert.equal('curve' in store.macros[0].targets[1], false);
});
