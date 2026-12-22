import assert from 'node:assert/strict';
import test from 'node:test';
import { BLOCKS, EXAMPLES, MAX_NODES, hexToRgba, needs, newBlock, patchSource, rgbaToHex, validatePatch } from '../patch-graph.js';

const block = (id, type, links = {}, more = {}) => ({ ...newBlock(type, []), id, links, ...more });

test('a patch is cleaned: unknown blocks, wrong links and circles go', () => {
  const s = validatePatch({
    nodes: [
      block('b1', 'mix', { a: 'b2', b: 'b9', amount: 'b3', nope: 'b2' }),
      block('b2', 'turn', { in: 'b1', angle: 'b2' }, { x: -5, y: 1e9 }),
      { id: 'b3', type: 'number', values: { value: 1e9 } },
      { id: 'b4', type: 'constructor' },
      { id: '<b>', type: 'number' },
      block('b1', 'number'),
      block('b5', 'color', {}, { values: { color: 'red' }, shown: ['color', 'x'] }),
    ],
  });
  assert.deepEqual(s.nodes.map((b) => b.type), ['mix', 'turn', 'number', 'color', 'out']);
  assert.deepEqual(s.nodes[0].links, { a: 'b2', amount: 'b3' });
  assert.deepEqual(s.nodes[1].links, {});
  assert.deepEqual([s.nodes[1].x, s.nodes[1].y], [0, 6000]);
  assert.equal(s.nodes[2].values.value, 100);
  assert.deepEqual(s.nodes[3].shown, ['color']);
  assert.deepEqual(s.values, { b5_color: [0.275, 0.875, 0.722, 1] });
  assert.deepEqual(validatePatch(structuredClone(s)), s);
  assert.equal(validatePatch({ nodes: Array.from({ length: 80 }, (_, i) => block('b' + (i + 1), 'number')) }).nodes.length, MAX_NODES + 1);
  assert.throws(() => validatePatch(null));
  assert.equal(rgbaToHex(hexToRgba('#46dfb8')), '#46dfb8');
});

test('links turn into calls, and what is not linked into values', () => {
  const s = validatePatch({ nodes: [block('b1', 'stripes', {}, { shown: ['count'] }), block('b2', 'hue', { in: 'b1' }), block('b3', 'color'), block('b4', 'out', { in: 'b2' }), block('b5', 'push', { in: 'b2', by: 'b3' })], values: { b1_count: 12 } });
  assert.equal(s.values.b1_count, 12);
  const source = patchSource(s);
  assert.match(source, /vec4\(vec3\(pt_b1\(p\)\), 1\.0\)/);
  assert.match(source, /fract\(p\.x \* b1_count \+ \(0\.0\)\)/);
  assert.ok(!source.includes('pt_b3'), 'blocks that lead nowhere are left out');
  assert.ok(!source.includes('$'));
  const meta = JSON.parse(/\/\*(.*?)\*\//.exec(source)[1]);
  assert.deepEqual(meta.INPUTS, [{ NAME: 'b1_count', LABEL: 'Stripes: Count', TYPE: 'float', MIN: 1, MAX: 60, DEFAULT: 8 }]);
  assert.equal(meta.PASSES, undefined);
  assert.ok(needs(s.nodes, 'b4', 'b1') && !needs(s.nodes, 'b1', 'b4'));
});

test('feedback and the layers below are only asked for when used', () => {
  const source = patchSource(EXAMPLES.pulse.patch());
  assert.match(source, /"PASSES":\[\{"TARGET":"frameBefore"/);
  assert.ok(!source.includes('"layersBelow"'));
  assert.match(patchSource(EXAMPLES.glass.patch()), /"NAME":"layersBelow","TYPE":"image"/);
});

test('a patch too heavy for a graphics card is refused', () => {
  const chain = ['b1', 'b2', 'b3', 'b4', 'b5'].map((id, i) => block(id, 'blur', i ? { in: 'b' + i } : { in: 'b9' }));
  assert.throws(() => patchSource(validatePatch({ nodes: [block('b9', 'below'), ...chain, block('b10', 'out', { in: 'b5' })] })), /too heavy/);
});

test('every block uses all of its inputs', () => {
  for (const [type, b] of Object.entries(BLOCKS)) for (const i of b.inputs) assert.match(b.code, new RegExp('\\$' + i.id + '(?![a-z])'), type + ' ' + i.id);
});
