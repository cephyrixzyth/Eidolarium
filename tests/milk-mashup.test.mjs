import assert from 'node:assert/strict';
import test from 'node:test';
import { hueRows, mashUp, partOf, PARTS, randomParts, turnColours } from '../milk-mashup.js';
import { codeBlock, param, putCode, putParam, starter, defaults, validate } from '../milk-lab-format.js';

const a = putCode(putCode(putParam(starter(0).source, 'zoom', 1.05), 'warp_', 'shader_body { ret = 0.9; }'), 'per_frame_', 'zoom=1.1;');
const b = putCode(putParam(putParam(starter(1).source, 'zoom', 0.95), 'wave_r', 0.25), 'comp_', 'shader_body\n{\nret = tex2D(sampler_main, uv).xyz;\n}');

test('every kind of line belongs to one part', () => {
  const want = { zoom: 'motion', per_frame_1: 'motion', per_pixel_2: 'motion', nWaveMode: 'waves', wave_r: 'waves', wavecode_1_r: 'waves', wave_2_per_point1: 'waves', shapecode_0_x: 'shapes', shape_1_init1: 'shapes', warp_3: 'warp', warp: 'motion', comp_2: 'comp', fGammaAdj: 'comp', PSVERSION: '' };
  for (const [key, part] of Object.entries(want)) assert.equal(partOf(key), part, key);
});

test('a mash-up takes each part from the preset it was asked to', () => {
  const made = mashUp({ motion: a, warp: a, comp: b, waves: b, shapes: a });
  assert.equal(param(made, 'zoom'), '1.05');
  assert.equal(codeBlock(made, 'per_frame_'), 'zoom=1.1;');
  assert.equal(param(made, 'wave_r'), '0.25');
  assert.match(codeBlock(made, 'warp_'), /0\.9/);
  assert.match(codeBlock(made, 'comp_'), /sampler_main/);
  assert.equal(param(made, 'PSVERSION_WARP'), '2');
  assert.equal(param(made, 'PSVERSION_COMP'), '2');
  assert.equal((made.match(/^PSVERSION_COMP=/gim) ?? []).length, 1);
  const conf = defaults();
  conf.decks[0] = { name: 'Mix', source: made };
  assert.equal(validate(conf).decks[0].source, made);
  // Without shaders the versions go back to zero.
  assert.equal(param(mashUp({ motion: a, warp: b, comp: a, waves: b, shapes: a }), 'PSVERSION'), '0');
});

test('random parts always come from both decks', () => {
  for (const v of [0, 0.99]) assert.equal(new Set(Object.values(randomParts(() => v))).size, 2);
  assert.equal(Object.keys(randomParts()).length, PARTS.length);
});

test('turning colours keeps grey, goes round, and turns a shader once', () => {
  for (const row of hueRows(0.3)) assert.ok(Math.abs(row[0] + row[1] + row[2] - 1) < 1e-9);
  const red = putParam(putParam(putParam(starter(0).source, 'wave_r', 1), 'wave_g', 0), 'wave_b', 0);
  const third = turnColours(red, 1 / 3);
  assert.deepEqual(['wave_r', 'wave_g', 'wave_b'].map((k) => Number(param(third, k))), [0, 1, 0]);
  const once = turnColours(b, 0.25),
    twice = turnColours(once, 0.25);
  assert.match(codeBlock(once, 'comp_'), /0\.2500/);
  assert.match(codeBlock(twice, 'comp_'), /turned colours 0\.5000/);
  assert.equal(codeBlock(twice, 'comp_').match(/turned colours/g).length, 1);
  assert.match(codeBlock(twice, 'comp_'), /\}\s*$/);
});
