import test from 'node:test';
import assert from 'node:assert/strict';
import { applyLabelColor, cleanLabelName, validLabelColor } from '../labels.js';
import { readCueOptions } from '../cue-timing.js';
import { validateClipGrid } from '../clip-layers.js';

test('label colours are the scene-card colours', () => {
  assert.equal(validLabelColor('red'), true);
  assert.equal(validLabelColor(''), false);
  assert.equal(validLabelColor('pink'), false);
  assert.deepEqual(applyLabelColor({ color: 'red' }, ''), {});
  assert.deepEqual(applyLabelColor({}, 'blue'), { color: 'blue' });
  assert.equal(cleanLabelName('  Big   drop \n', 72), 'Big drop');
  assert.equal(cleanLabelName('x'.repeat(90), 48).length, 48);
});

test('cues keep a valid colour label and refuse a bad one', () => {
  assert.equal(readCueOptions({ color: 'green' }).color, 'green');
  assert.equal(readCueOptions({ color: '' }).color, undefined);
  assert.throws(() => readCueOptions({ color: '#f00' }), /colour/);
});

test('clip grid keeps layer and clip colours', () => {
  const hash = 'a'.repeat(64);
  const grid = validateClipGrid({
    layers: [{ name: 'Leads', color: 'purple', slots: [{ name: 'Loop', hash, color: 'orange' }, { name: 'Bad', hash, color: 'nope' }] }],
  });
  assert.equal(grid.layers[0].color, 'purple');
  assert.equal(grid.layers[0].slots[0].color, 'orange');
  assert.equal(grid.layers[0].slots[1].color, undefined);
});
