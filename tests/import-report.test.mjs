import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { importReport, reportSummary, shadertoyReport } from '../import-report.js';

const example = (name) => readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8');

test('a flame from another tool lists sampling and unused render settings', () => {
  const xml =
    '<flame name="x" size="640 480" center="0 0" scale="200" quality="50" filter="0.5" supersample="2"' +
    ' vibrancy="1" highlight_power="2" version="JWildfire" cam_yaw="20">' +
    '<xform weight="1" color="0" linear="1" coefs="1 0 0 1 0 0"/><xform weight="1" color="1" spherical="1" coefs="1 0 0 1 0 0"/>' +
    '<finalxform color="0" linear="1" coefs="1 0 0 1 0 0"/><palette count="2" format="RGB">ff0000 00ff00</palette></flame>';
  const r = importReport('flame', xml);
  assert.equal(r.format, 'Flame XML');
  assert.ok(r.kept.includes('2 transforms and 1 final transform'));
  assert.ok(r.kept.includes('Palette of 2 colours'));
  assert.ok(r.kept.some((line) => line.startsWith('3D camera (cam_yaw')));
  assert.match(r.changed[0], /quality, filter, supersample/);
  assert.deepEqual(r.dropped, ['Render settings not used by the studio: vibrancy, highlight_power.']);
  assert.equal(reportSummary(r), '1 change, 1 setting group not used.');
});

test("the studio's own flame examples come through whole", () => {
  for (const name of ['ember-arc.flame', 'tidal-helix.eidolarium.flame', 'folded-lantern.flame']) {
    const r = importReport('flame', example(name));
    assert.deepEqual([r.changed, r.dropped], [[], []], name);
    assert.equal(reportSummary(r), 'Everything in the file came through.');
  }
});

test('a flame without a palette says the fallback is used', () => {
  const r = importReport('flame', '<flame><xform weight="1" linear="1"/></flame>');
  assert.match(r.changed[0], /fallback palette/);
});

test('MilkDrop presets list their equations, shaders, waves and shapes', () => {
  const r = importReport('milk', example('chromatic-relay.milk'));
  assert.deepEqual(r.kept, ['3 per-frame equation lines', 'Composite shader (6 lines)']);
  const text = [
    '[preset00]', 'per_frame_1=a=1;', 'per_pixel_1=zoom=1;', 'wavecode_0_enabled=1', 'wavecode_1_enabled=0',
    'shapecode_2_enabled=1', 'warp_1=`shader_body {', 'warp_2=`ret = tex2D(sampler_clouds, uv).xyz;', 'warp_3=`}',
  ].join('\n');
  const m = importReport('milk', text);
  assert.deepEqual(m.kept, [
    '1 per-frame equation line', '1 per-pixel equation line', 'Warp shader (3 lines)', '1 custom wave', '1 custom shape',
  ]);
  assert.match(m.changed.join(' '), /clouds.*relinked/);
});

test('MilkDrop 2 double presets report each deck', () => {
  const r = importReport('milk2', example('beacon-bloom.milk2'));
  assert.equal(r.format, 'MilkDrop 2 double preset');
  assert.ok(r.kept.some((l) => l.startsWith('Deck 1:')) && r.kept.some((l) => l.startsWith('Deck 2:')));
});

test('ISF shaders show their credit, controls and what the studio connects', () => {
  const src =
    '/*{"ISFVSN":"2","CREDIT":"A. Artist, MIT","IMPORTED":{},"INPUTS":[{"NAME":"inputImage","TYPE":"image"},' +
    '{"NAME":"amt","LABEL":"Amount","TYPE":"float"},{"NAME":"fft","TYPE":"audioFFT"}],' +
    '"PASSES":[{"TARGET":"a","PERSISTENT":true},{}]}*/ void main(){}';
  const r = importReport('shader', src);
  assert.deepEqual(r.kept, ['1 control: Amount', '2 render passes, with feedback between frames', 'Credit: A. Artist, MIT']);
  assert.equal(r.changed.length, 2);
  assert.deepEqual(r.dropped, ['Header fields not used by the studio: IMPORTED.']);
  assert.match(importReport('shader', '/*{"INPUTS":[]}*/').changed[0], /no author or licence/);
});

test('Shadertoy code says which channels the studio connects and what is lost', () => {
  const r = shadertoyReport('void mainImage(out vec4 c, in vec2 p){ c = texture(iChannel2, p) + iMouse.x; }');
  assert.match(r.changed[0], /iChannel2 = the layer below/);
  assert.match(r.dropped[0], /iMouse/);
});

test('other kinds have no report', () => {
  assert.equal(importReport('artwork', '{}'), null);
  assert.equal(reportSummary(null), '');
});
