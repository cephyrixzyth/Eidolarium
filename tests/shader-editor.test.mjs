import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorAt, completions, hexToGlsl, lineRange, nudged, numberAt, problems } from '../shader-editor.js';
import { shaderOrigin, toIsf } from '../shader-import.js';
import { SNIPPETS, helperPlace, snippetText } from '../shader-snippets.js';
import { codeWindow } from '../code-view.js';

test('compiler errors point at lines', () => {
  assert.deepEqual(problems("ERROR: 0:12: 'x' : undeclared identifier\nWARNING: 0:2: hm\nERROR: 0:14: bad\0"), [{ line: 12, text: "'x' : undeclared identifier" }, { line: 14, text: 'bad' }]);
  assert.deepEqual(problems('Invalid JSON in shader header.'), [{ line: 0, text: 'Invalid JSON in shader header.' }]);
  assert.deepEqual(problems(''), []);
  assert.deepEqual(lineRange('ab\ncde\nf', 2), [3, 6]);
  assert.deepEqual(lineRange('ab', 9), [0, 2]);
});

test('numbers and colours at the caret', () => {
  const src = 'x = vec2(p1, 0.25) * 3;\ny = vec3(1.0, 0.5, 0.);';
  assert.equal(numberAt(src, src.indexOf('p1') + 1), null);
  const n = numberAt(src, src.indexOf('0.25') + 2);
  assert.equal(nudged(n, 1), '0.26');
  assert.equal(nudged(n, -30), '0.00');
  assert.equal(nudged(numberAt(src, src.indexOf('3;')), 2), '5');
  assert.equal(nudged(numberAt('a = 2.;', 5), 1), '3.0');
  const c = colorAt(src, src.indexOf('0.5'));
  assert.equal(c.hex, '#ff8000');
  assert.equal(src.slice(0, c.start).endsWith('vec3('), true);
  assert.equal(src[c.end], ')');
  assert.equal(colorAt('vec3(4.0, 0.0, 0.0)', 6), null);
  assert.equal(hexToGlsl('#ff8000'), '1.000, 0.502, 0.000');
});

test('completion offers the shader’s own names first and nothing after a dot', () => {
  const src = 'float smokeLevel = 1.0; smo';
  assert.deepEqual(completions(src, src.length).list, ['smokeLevel', 'smoothstep']);
  assert.deepEqual(completions('p.xy', 4).list, []);
  assert.deepEqual(completions('s', 1).list, []);
});

test('helpers bring what they need, once', () => {
  const all = snippetText('fbm');
  for (const name of ['hash', 'noise', 'turn', 'clouds']) assert.equal(all.match(new RegExp('^(float|mat2) ' + name + '\\(', 'gm')).length, 1, name);
  assert.ok(all.indexOf('hash(') < all.indexOf('noise('));
  assert.doesNotMatch(snippetText('noise', snippetText('hash')), /float hash\(/);
  assert.equal(snippetText('hash', all), '');
  assert.equal(helperPlace('a\nvoid main() {}'), 2);
  assert.equal(new Set(SNIPPETS.map((s) => s.id)).size, SNIPPETS.length);
});

test('shaders from other places become ISF', () => {
  const sandbox = '#ifdef GL_ES\nprecision mediump float;\n#endif\nuniform float time;\nuniform vec2 mouse;\nuniform vec2 resolution;\nuniform sampler2D backbuffer;\nvoid main( void ) {\n vec2 p = gl_FragCoord.xy / resolution.xy;\n gl_FragColor = texture2D(backbuffer, p) + vec4(sin(time) * mouse.x);\n}';
  assert.equal(shaderOrigin(sandbox), 'GLSL Sandbox');
  const isf = toIsf(sandbox);
  const head = JSON.parse(isf.slice(2, isf.indexOf('*/')));
  assert.deepEqual(head.PASSES, [{ TARGET: 'backbuffer', PERSISTENT: true }, {}]);
  assert.equal(head.INPUTS[0].NAME, 'mousePoint');
  assert.doesNotMatch(isf, /uniform|precision/);
  const bonzo = '#version 410 core\nuniform float fGlobalTime; // in seconds\nuniform vec2 v2Resolution;\nuniform sampler1D texFFT;\nuniform sampler2D texNoise;\nin vec2 out_texcoord;\nlayout(location = 0) out vec4 out_color;\nvoid main(void) {\n vec2 uv = out_texcoord;\n float f = texture( texFFT, uv.x ).r * 100.;\n out_color = texture(texNoise, uv) + f;\n}';
  assert.equal(shaderOrigin(bonzo), 'Bonzomatic');
  assert.match(toIsf(bonzo), /importedSpectrum\( uv\.x \)/);
  assert.match(toIsf(bonzo), /#define out_color gl_FragColor/);
  assert.doesNotMatch(toIsf(bonzo), /uniform|#version/);
  assert.equal(shaderOrigin('/*{"ISFVSN":"2"}*/ void main(){ gl_FragCoord; }'), '');
  assert.equal(shaderOrigin('void mainImage(out vec4 c, in vec2 p) {}'), 'Shadertoy');
});

test('the code on the output follows the caret', () => {
  const text = Array.from({ length: 30 }, (_, i) => 'line ' + i).join('\n');
  const w = codeWindow({ text, caret: text.indexOf('line 20') + 3 }, 10);
  assert.deepEqual([w.first, w.lines.length, w.lines[w.caretLine], w.caretColumn], [15, 10, 'line 20', 3]);
  assert.equal(codeWindow({ text: 'a', caret: 1 }, 10).first, 0);
});
