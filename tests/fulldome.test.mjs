import test from 'node:test';
import assert from 'node:assert/strict';
import { domeMode, fxActive } from '../master-fx.js';
import { FORMATS } from '../project.js';
import { FX_KEYS, FX_OFF } from '../fx-looks.js';

const off = { 'fx.mirror': 'off', 'fx.kaleido': 0, 'fx.split': 0, 'fx.splitAudio': 0, 'fx.pixel': 1, 'fx.trails': 0, 'fx.zoom': 1, 'fx.crt': 0, 'fx.slice': 0, 'fx.blocks': 0, 'fx.glitchHit': 0, 'fx.theme': 'off', 'fx.themeMix': 1, 'fx.dome': 'off' };

test('fulldome modes map to shader numbers and switch the effect pass on', () => {
  assert.equal(domeMode('off'), 0);
  assert.equal(domeMode(undefined), 0);
  assert.equal(domeMode('wrap'), 1);
  assert.equal(domeMode('front'), 2);
  assert.equal(fxActive(off), false);
  assert.equal(fxActive({ ...off, 'fx.dome': 'wrap' }), true);
  assert.equal(fxActive({ ...off, 'fx.dome': 'front' }), true);
});

test('dome resolutions are square and effect looks cover the dome keys', () => {
  assert.deepEqual(FORMATS.dome, [2048, 2048]);
  assert.deepEqual(FORMATS.dome4k, [4096, 4096]);
  for (const k of ['fx.dome', 'fx.domeTilt', 'fx.domeTurn']) {
    assert.ok(FX_KEYS.includes(k), k);
    assert.ok(k in FX_OFF, k);
  }
  assert.equal(FX_OFF['fx.dome'], 'off');
});
