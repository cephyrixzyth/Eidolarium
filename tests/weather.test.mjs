import test from 'node:test';
import assert from 'node:assert/strict';
import { WEATHERS, WEATHER_SHADERS, boltAt, validateWeather, weatherDefaults } from '../weather-lab.js';

test('every weather starts with settings that are kept', () => {
  for (const kind of Object.keys(WEATHERS)) {
    const s = weatherDefaults(kind);
    assert.deepEqual(validateWeather(s), s, kind);
  }
  assert.throws(() => validateWeather({ ...weatherDefaults(), kind: 'frogs' }));
});

test('a bolt runs from the sky to the ground, the same for the same number', () => {
  const [main, ...branches] = boltAt(12, 0.1);
  assert.equal(main[0][0][1], 1.02);
  assert.equal(main[0].at(-1)[1], 0.1);
  assert.equal(main[0].length, 65);
  assert.ok(branches.length >= 2 && branches.every(([, wide]) => wide < 1));
  assert.deepEqual(boltAt(12, 0.1), boltAt(12, 0.1));
  assert.notDeepEqual(boltAt(12, 0.1), boltAt(13, 0.1));
});

test('the pictures read no texture, so that every computer starts them quickly', () => {
  for (const [name, source] of Object.entries(WEATHER_SHADERS)) assert.doesNotMatch(source, /texture/, name);
});
