import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAIN_STARTERS, chainToIsf, isChain } from '../chain-code.js';
import { isfOf, shaderLab } from '../shader-lab.js';

const header = (code) => JSON.parse(/\/\*([\s\S]*?)\*\//.exec(chainToIsf(code))[1]);
const wrong = (code, line, words) => assert.throws(() => chainToIsf(code), (e) => e.message.startsWith('ERROR: 0:' + line + ': ') && words.test(e.message) || assert.fail(e.message));

test('chained code is told from shaders', () => {
  for (const { source } of Object.values(CHAIN_STARTERS)) assert.ok(isChain(source));
  assert.ok(isChain('osc(10)'));
  assert.ok(isChain('let a = noise(3)\na.out()'));
  assert.ok(!isChain('/*{"ISFVSN":"2"}*/ void main(){}'));
  assert.ok(!isChain('float noise(vec2 p){return 0.;}\nvoid mainImage(out vec4 c, in vec2 p){}'));
  assert.ok(!isChain('noise words'));
  assert.ok(!isChain(null));
});

test('order, values and sound', () => {
  const code = chainToIsf('osc(10, () => Math.sin(time) * 2, 0).rotate(.5).color(1, bass, [1, 2, 3]).out()');
  assert.match(code, /ch_osc\(uv,10\.0,\(sin\(TIME\)\*2\.0\),0\.0\)/);
  assert.match(code, /chStep1\(vec2 uv\)\{return chStep0\(ch_rotate\(uv,0?\.5,0\.0\)\);\}/);
  assert.match(code, /eidolariumAudio\.x,float\[\]\(1\.0,2\.0,3\.0\)\[int\(mod\(chBeat\(\),3\.0\)\)\]/);
  assert.match(chainToIsf('osc().add(noise(2), -(1 + 2) % 4)'), /mod\(\(-\(\(1\.0\+2\.0\)\)\),4\.0\)/);
  assert.match(chainToIsf('osc()\nnoise()\n'), /c=chStep1\(isf_FragNormCoord\)/, 'the last picture is shown');
});

test('feedback, the layer below and knobs become passes and inputs', () => {
  assert.equal(header('osc()').PASSES, undefined);
  assert.deepEqual(header('src(last).out()').PASSES, [{ TARGET: 'chainLast', PERSISTENT: true, FLOAT: true }, {}]);
  assert.deepEqual(header('src(below).add(osc(), knob("Glow */ more", 1, -2, 3))').INPUTS, [
    { NAME: 'knob_Glow_more', LABEL: 'Glow */ more'.replace('*/', '* /'), TYPE: 'float', MIN: -2, MAX: 3, DEFAULT: 1 },
    { NAME: 'chainBelow', TYPE: 'image' },
  ]);
  const layer = shaderLab.validate({ source: 'osc(knob("Bands", 5, 1, 9))', values: { knob_Bands: 7 } });
  assert.deepEqual(layer, { source: 'osc(knob("Bands", 5, 1, 9))', values: { knob_Bands: 7 } });
  assert.deepEqual(shaderLab.motionTargets(layer).map((t) => t.label), ['Bands']);
  assert.match(isfOf(layer.source), /^\/\*\{"ISFVSN":"2"/);
});

test('mistakes name their line', () => {
  wrong('osc()\n  .spin(2)', 2, /no step called spin/);
  wrong('osc(1,2,3,4)', 1, /at most 3/);
  wrong('osc().modulate(', 1, /Expected a number or a picture/);
  wrong('osc().modulate()', 1, /needs a picture/);
  wrong('osc(noise())', 1, /must be a number/);
  wrong('osc() + noise()', 1, /Combine pictures/);
  wrong('osc(\n10', 2, /Expected '\)'/);
  wrong('osc(alert)', 1, /nothing called alert/);
  wrong('osc(constructor)', 1, /nothing called constructor/);
  wrong('osc().toString()', 1, /no step called toString/);
  wrong('osc().out(o0)', 1, /one output/);
  wrong('osc() osc()', 1, /Unexpected/);
  wrong('let osc = 3\nosc()', 1, /already has a meaning/);
  wrong('let a = 3', 1, /Nothing to show/);
  wrong('osc(' + '('.repeat(200), 1, /Too many brackets/);
  wrong('let a = osc()\n' + 'let b = a.add(a).add(a)\n'.repeat(1) + 'let c = b.mult(b).mult(b).mult(b)\nlet d = c.add(c).add(c).add(c)\nlet e = d.add(d).add(d).add(d)\ne.add(e).add(e).add(e)', 6, /too often/);
  wrong('osc({})', 1, /no meaning/);
});
