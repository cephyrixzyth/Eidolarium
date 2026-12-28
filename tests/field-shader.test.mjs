import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldSource, fieldVariant } from '../field-shader.js';

const formula = { glsl: '(length(p)-0.8)' };
const has = (source) => [...source.matchAll(/#define HAS_(\d) 1/g)].map((m) => Number(m[1]));

test('only the shapes in use are compiled, and a new shape or formula makes a new shader', () => {
  const bulb = fieldVariant(0, [], formula);
  assert.deepEqual(has(fieldSource(bulb)), [0]);
  assert.match(fieldSource(bulb), /#define OPERANDS 0/);
  assert.doesNotMatch(fieldSource(bulb), /length\(p\)-0\.8\)/);
  const cut = fieldVariant(0, [{ kind: 3 }, { kind: 6 }, { kind: 3 }], formula);
  assert.deepEqual(has(fieldSource(cut)), [0, 3, 6]);
  assert.match(fieldSource(cut), /#define OPERANDS 4/);
  assert.ok(fieldSource(cut).includes(formula.glsl));
  // An unused formula does not matter; a used one does.
  assert.equal(fieldVariant(0, [], { glsl: 'other' }).key, bulb.key);
  assert.notEqual(fieldVariant(6, [], { glsl: 'other' }).key, fieldVariant(6, [], formula).key);
  // Combining a shape with itself still needs the code that combines.
  assert.notEqual(fieldVariant(0, [{ kind: 0 }], formula).key, bulb.key);
});

test('no loop reads a texture or shades, which Direct3D would unroll for minutes', () => {
  const source = fieldSource(fieldVariant(0, [{ kind: 1 }], formula));
  let at = 0;
  while ((at = source.indexOf('for(int', at)) >= 0) {
    let depth = 0,
      end = source.indexOf('{', at);
    do {
      if (source[end] === '{') depth++;
      if (source[end] === '}') depth--;
      end++;
    } while (depth);
    assert.doesNotMatch(source.slice(at, end), /texture2D|tint\(|sky\(|normalAt\(|shadow\(|reflection\(/);
    at++;
  }
});
