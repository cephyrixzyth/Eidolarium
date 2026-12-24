import test from 'node:test';
import assert from 'node:assert/strict';
import { addSlots, declareManyQ, extraSlotSources, manyQUse, withManyQ } from '../milk-more.js';

test('waves and shapes after the fourth are numbered from zero for the converter', () => {
  const groups = extraSlotSources('wavecode_3_enabled=1\nwavecode_5_enabled=1\nwave_5_per_point1=x=q40;\nshapecode_15_sides=5\nshapecode_16_sides=6');
  assert.deepEqual(groups.map((g) => g.first), [4, 12]);
  assert.match(groups[0].source, /^wavecode_1_enabled=1\nwave_1_per_point1=x=q40;$/m);
  assert.match(groups[1].source, /^shapecode_3_sides=5$/m);
  assert.doesNotMatch(groups[1].source, /sides=6/);
  assert.deepEqual(extraSlotSources('wavecode_0_enabled=1'), []);
});
test('extra slots go behind the first four, and groups that are off are left out', () => {
  const slot = (enabled, name) => ({ baseVals: { enabled }, name });
  const preset = addSlots({ waves: [slot(1, 'a')], shapes: [] }, [{ first: 4, preset: { waves: [slot(1, 'b')], shapes: [slot(0, 'c')] } }]);
  assert.equal(preset.waves.length, 5);
  assert.equal(preset.waves[4].name, 'b');
  assert.equal(preset.waves[2].baseVals.enabled, 0);
  assert.deepEqual(preset.shapes, []);
});
test('q33 to q64 reach only the shaders that read them', () => {
  const source = 'per_frame_1=q64=1;\nwarp_1=`shader_body {\nwarp_2=`ret = q32;\ncomp_1=`shader_body {\ncomp_2=`ret = q33;';
  const use = manyQUse(source);
  assert.deepEqual(use, { warp: false, comp: true, any: true });
  const declared = declareManyQ(source, use);
  assert.equal(declared.match(/float q33;/g).length, 1);
  assert.ok(declared.indexOf('float q33;') < declared.indexOf('comp_1=`shader_body'));
  assert.equal(manyQUse('per_frame_1=q32=q65;').any, false);
  const glsl = withManyQ('float q33;\nvoid main() { float a = q33; }');
  assert.doesNotMatch(glsl, /^float q33;$/m);
  assert.match(glsl, /#define q64 stageManyQ\[7\]\.w/);
  assert.equal(withManyQ(''), '');
});
