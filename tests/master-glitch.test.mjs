import test from 'node:test';
import assert from 'node:assert/strict';
import { fxActive, glitchAmount, scopePoints, themeColors, THEMES } from '../master-fx.js';

const off = { 'fx.mirror': 'off', 'fx.kaleido': 0, 'fx.split': 0, 'fx.splitAudio': 0, 'fx.pixel': 1, 'fx.trails': 0, 'fx.zoom': 1, 'fx.crt': 0, 'fx.slice': 0, 'fx.blocks': 0, 'fx.glitchHit': 0, 'fx.theme': 'off', 'fx.themeMix': 1 };

test('glitch and colour theme switch the master effect pass on', () => {
  assert.equal(fxActive(off), false);
  assert.equal(fxActive({ ...off, 'fx.slice': 0.2 }), true);
  assert.equal(fxActive({ ...off, 'fx.blocks': 0.2 }), true);
  assert.equal(fxActive({ ...off, 'fx.vhs': 0.2 }), true);
  assert.equal(fxActive({ ...off, 'fx.glitchHit': 0.5 }), true);
  assert.equal(fxActive({ ...off, 'fx.theme': 'ice' }), true);
  assert.equal(fxActive({ ...off, 'fx.theme': 'ice', 'fx.themeMix': 0 }), false);
});

test('glitch amount adds the audio hit and stays between 0 and 1', () => {
  assert.equal(glitchAmount(0.2, 0.5, 0), 0.2);
  assert.equal(glitchAmount(0.2, 0.5, 1), 0.7);
  assert.equal(glitchAmount(0.8, 1, 1), 1);
  assert.equal(glitchAmount(undefined, 0.5, undefined), 0);
});

test('every theme is three colour stops from dark to light', () => {
  for (const name of Object.keys(THEMES)) {
    const c = themeColors(name);
    assert.equal(c.length, 9, name);
    const lum = (i) => 0.299 * c[i] + 0.587 * c[i + 1] + 0.114 * c[i + 2];
    assert.ok(lum(0) < lum(3) && lum(3) < lum(6), name + ' runs dark to light');
  }
  assert.equal(themeColors('off'), null);
  assert.deepEqual(themeColors('mono'), [0, 0, 0, 122 / 255, 122 / 255, 122 / 255, 1, 1, 1]);
});

test('oscilloscope points follow the waveform as a line or a ring', () => {
  const wave = new Uint8Array(1024).fill(128);
  wave[0] = 255;
  const line = scopePoints(wave, 'line', 1000, 500, 0.4);
  assert.equal(line.length, 1024);
  assert.equal(line[0], 0);
  assert.ok(line[1] < 250, 'a peak rises');
  assert.equal(line[3], 250, 'silence sits on the middle');
  assert.equal(line[1022], 1000);
  const ring = scopePoints(new Uint8Array(512).fill(128), 'circle', 1000, 500, 0.4);
  assert.equal(Math.round(ring[0]), 500);
  assert.equal(Math.round(ring[1]), 150, 'radius 100 above the centre');
});
