import test from 'node:test';
import assert from 'node:assert/strict';
import { FX_KEYS, FX_OFF, LOOK_LIMIT, STARTER_LOOKS, lookOf, readLooks, saveLook } from '../fx-looks.js';
import { ITEMS } from '../settings.js';

test('looks cover every master effect setting with values the settings accept', () => {
  const fxItems = [...ITEMS.values()].filter((i) => i.section === 'fx').map((i) => i.key);
  assert.deepEqual([...FX_KEYS].sort(), [...fxItems, 'fx.crt'].sort());
  for (const look of STARTER_LOOKS) {
    assert.deepEqual(Object.keys(look.fx).sort(), [...FX_KEYS].sort(), look.name);
    for (const [k, v] of Object.entries(look.fx)) {
      const item = ITEMS.get(k);
      if (item.type === 'range') assert.ok(v >= item.min && v <= item.max, look.name + ' ' + k);
      if (item.type === 'select') assert.ok(item.options.some(([id]) => id === v), look.name + ' ' + k);
    }
  }
  assert.equal(new Set(STARTER_LOOKS.map((l) => l.name)).size, STARTER_LOOKS.length);
});

test('saving a look replaces one of the same name and keeps the newest first', () => {
  let looks = saveLook([], 'Mine', { ...FX_OFF, 'fx.crt': 0.4, other: 1 });
  assert.deepEqual(looks[0], { name: 'Mine', fx: { ...FX_OFF, 'fx.crt': 0.4 } });
  looks = saveLook(looks, 'Second', FX_OFF);
  looks = saveLook(looks, 'Mine', { ...FX_OFF, 'fx.crt': 0.9 });
  assert.deepEqual(looks.map((l) => l.name), ['Mine', 'Second']);
  assert.equal(looks[0].fx['fx.crt'], 0.9);
  assert.equal(saveLook([], '   ', FX_OFF)[0].name, 'My look');
  for (let i = 0; i < LOOK_LIMIT + 5; i++) looks = saveLook(looks, 'L' + i, FX_OFF);
  assert.equal(looks.length, LOOK_LIMIT);
  assert.deepEqual(lookOf({}), FX_OFF);
});

test('stored looks are read defensively', () => {
  const store = (value) => ({ getItem: () => value });
  assert.deepEqual(readLooks(store('not json')), []);
  assert.deepEqual(readLooks(store('{"a":1}')), []);
  assert.deepEqual(readLooks(store(JSON.stringify([{ name: 'A', fx: { 'fx.crt': 1 } }, { name: 5 }]))), [{ name: 'A', fx: { ...FX_OFF, 'fx.crt': 1 } }]);
});

test('a pulsed look is on for the first half of every period', async () => {
  const { pulseOn, PULSE_RATES } = await import('../fx-looks.js');
  assert.equal(pulseOn(0, 4), true);
  assert.equal(pulseOn(1.9, 4), true);
  assert.equal(pulseOn(2, 4), false);
  assert.equal(pulseOn(5, 4), true);
  assert.equal(pulseOn(-1, 4), false);
  assert.equal(pulseOn(NaN, 4), false);
  assert.deepEqual(PULSE_RATES.map(([v]) => Number(v)), [1, 2, 4, 8]);
});
