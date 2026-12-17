import assert from 'node:assert/strict';
import test from 'node:test';
import { stepValue, clampTo, fineDrag, bindingMap } from '../param-controls.js';

test('steps, clamps and fine drags follow the slider range', () => {
  const input = { min: '0', max: '100', step: '1', value: '50' };
  assert.equal(stepValue(input, 1, false), 51);
  assert.equal(stepValue(input, -1, true), 40);
  assert.equal(stepValue({ ...input, value: '97' }, 1, true), 100);
  assert.equal(stepValue({ min: '0', max: '1', step: 'any', value: '0.5' }, 1, true), 0.6);
  assert.equal(clampTo(0.1 + 0.2, 0, 1, 0.1), 0.3);
  assert.equal(clampTo(-5, 0, 10, 1), 0);
  // A full slider width of Shift-drag moves a tenth of the range.
  assert.equal(fineDrag(50, 200, 200, 0, 100), 60);
  assert.equal(fineDrag(99, 400, 200, 0, 100), 100);
});

test('binding map groups by control and flags a knob bound twice', () => {
  const map = bindingMap(
    [
      { source: 'cc:1:7', target: 'param-intensity' },
      { source: 'cc:1:7', target: 'param-scale' },
      { source: 'lfo:1', target: 'param-scale' },
      { source: 'lfo:1', target: 'param-hue' },
      { source: 'key:KeyQ', target: 'master-dimmer' },
    ],
    (s) => s.toUpperCase(),
  );
  assert.equal(map.get('param-intensity')[0].clash, true);
  assert.equal(map.get('param-hue')[0].clash, false);
  assert.equal(map.get('param-hue')[0].kind, 'lfo');
  assert.equal(map.get('master-dimmer')[0].kind, 'key');
  assert.equal(map.get('param-scale').length, 2);
  assert.equal(map.get('param-scale')[0].text, 'CC:1:7');
});

test('random values land on the step grid', async () => {
  const { randomValue } = await import('../param-controls.js');
  const input = { min: '0', max: '100', step: '5' };
  assert.equal(randomValue(input, () => 0), 0);
  assert.equal(randomValue(input, () => 0.999), 100);
  assert.equal(randomValue(input, () => 0.51) % 5, 0);
});
