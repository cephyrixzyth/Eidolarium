import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GL_TRANSITION_NAMES } from '../gl-transition-names.js';
import { isGlTransition, hasGlTransition, fragmentSource } from '../gl-transition.js';
import { readCueOptions } from '../cue-timing.js';
import library from '../vendor/gl-transitions-3.7.0.js';

test('the bundled library and its menu list agree, and every shader is MIT', () => {
  assert.equal(GL_TRANSITION_NAMES.length, library.length);
  assert.ok(library.length > 400);
  for (const [i, t] of library.entries()) {
    assert.equal(t.name, GL_TRANSITION_NAMES[i][0]);
    assert.match(t.glsl, /License:\s*MIT/i, t.name);
    assert.match(t.glsl, /vec4\s+transition\s*\(/, t.name);
  }
  assert.match(readFileSync(new URL('../vendor/gl-transitions.LICENSE', import.meta.url), 'utf8'), /MIT License/);
});

test('cue transitions accept gl: names and luma wipes', () => {
  assert.ok(isGlTransition('gl:Cube') && hasGlTransition('gl:Cube'));
  assert.ok(isGlTransition('gl:Nope') && !hasGlTransition('gl:Nope'));
  assert.ok(!isGlTransition('gl:../x'));
  assert.equal(readCueOptions({ transition: 'gl:Cube' }).transition, 'gl:Cube');
  assert.equal(readCueOptions({ transition: 'luma-in' }).transition, 'luma-in');
  assert.throws(() => readCueOptions({ transition: 'gl:bad name' }));
  assert.match(fragmentSource('vec4 transition(vec2 uv) { return getToColor(uv); }'), /gl_FragColor = transition\(_uv\)/);
});
