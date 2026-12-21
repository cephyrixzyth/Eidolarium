import assert from 'node:assert/strict';
import test from 'node:test';
import { fromShadertoy, isShadertoy } from '../shadertoy-import.js';
import { shaderLab } from '../shader-lab.js';

const toy = `void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord / iResolution.xy;
  float fft = texture(iChannel0, vec2(uv.x, 0.25)).x;
  fragColor = vec4(uv, 0.5 + 0.5 * sin(iTime) + fft, 1.0);
}`;

test('shadertoy code is detected and wrapped as valid ISF', () => {
  assert.equal(isShadertoy(toy), true);
  const isf = fromShadertoy(toy);
  assert.equal(isShadertoy(isf), false);
  const checked = shaderLab.validate({ source: isf, values: {} });
  assert.equal(checked.source, isf);
  assert.match(isf, /mainImage\(eidolariumColor, isf_FragNormCoord \* RENDERSIZE\)/);
});

test('code that defines main is refused', () => {
  assert.throws(() => fromShadertoy(toy + '\nvoid main() {}'));
});

test('a Shadertoy JSON export becomes a multipass ISF shader', async () => {
  const { multipass } = await import('./fixtures/shadertoy-multipass.mjs');
  const text = JSON.stringify(multipass);
  assert.equal(isShadertoy(text), true);
  assert.equal(isShadertoy(JSON.stringify([multipass.Shader])), true, 'the array form from the API');
  assert.equal(isShadertoy('{"name":"not a shader"}'), false);
  const isf = fromShadertoy(text);
  const checked = shaderLab.validate({ source: isf, values: {} });
  assert.equal(checked.source, isf);
  const meta = JSON.parse(/^\/\*([\s\S]*?)\*\//.exec(isf)[1]);
  assert.deepEqual(meta.PASSES, [
    { TARGET: 'bufferA', PERSISTENT: true, FLOAT: true },
    { TARGET: 'bufferB', PERSISTENT: true, FLOAT: true },
    {},
  ]);
  assert.equal(meta.DESCRIPTION, 'Counter trail');
  assert.match(meta.CREDIT, /By tester on Shadertoy \(tstABC\)/);
  // Each pass gets its own copy of a helper name and of its macros.
  assert.match(isf, /#define shade pA_shade[\s\S]*#undef shade[\s\S]*#define shade pB_shade/);
  assert.match(isf, /#undef STEP[\s\S]*#define STEP 2\.0/);
  // Buffer B: its channel 1 is Buffer A, and the keyboard on channel 0 reads black.
  assert.match(isf, /---- Buffer B\n#define iChannel0 eidolariumBlack\n#define iChannel1 bufferA/);
  assert.match(isf, /if \(PASSINDEX == 2\) pImage_mainImage/);
  // Common code is shared once, before the passes.
  assert.equal(isf.match(/float level\(/g).length, 1);
});

test('multipass exports that cannot run are refused with a reason', async () => {
  const { multipass } = await import('./fixtures/shadertoy-multipass.mjs');
  const without = (filter) => JSON.stringify({ Shader: { ...multipass.Shader, renderpass: multipass.Shader.renderpass.filter(filter) } });
  assert.throws(() => fromShadertoy(without((p) => p.type !== 'image')), /no Image pass/);
  assert.throws(() => fromShadertoy(without((p) => p.name !== 'Buffer A')), /buffer that is not in the export/);
  const cube = structuredClone(multipass);
  cube.Shader.renderpass[3].inputs.push({ id: 1, ctype: 'cubemap', channel: 3 });
  assert.throws(() => fromShadertoy(JSON.stringify(cube)), /Cubemap/);
});

test('the import report lists the passes and what the studio supplies', async () => {
  const { multipass } = await import('./fixtures/shadertoy-multipass.mjs');
  const { shadertoyReport } = await import('../import-report.js');
  const report = shadertoyReport(JSON.stringify(multipass));
  assert.equal(report.format, 'Shadertoy multipass shader');
  assert.deepEqual(report.kept, ['Passes: Common, Buffer A, Buffer B, Image']);
  assert.ok(report.changed.some((c) => /keyboard reads black/.test(c)));
  assert.ok(report.changed.some((c) => /not applied .* on Image iChannel0/.test(c)));
});
