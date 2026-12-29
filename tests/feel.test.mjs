import assert from 'node:assert/strict';
import test from 'node:test';
import { FEELS, createEnergy, feelOf, hasFeel, sceneEnergy, suited } from '../feel.js';
import { FEEL } from '../preset-feel.js';
import { BANKS, PRESETS } from '../preset-catalog.js';
import { bankSize } from '../preset-recipe.js';

test('every preset has its measures (run tools/measure-presets.cjs after adding a collection)', () => {
  assert.deepEqual(Object.keys(FEEL).sort(), BANKS.map((b) => b.slug).sort());
  for (const bank of BANKS) assert.equal(FEEL[bank.slug].length, bankSize(bank) * 6, bank.slug);
  assert.equal(feelOf({ id: 'mine' }), null);
  for (const [id] of FEELS) {
    const share = PRESETS.filter((p) => hasFeel(p, id)).length / PRESETS.length;
    assert.ok(share > 0.25 && share < 0.45, id + ' fits ' + share);
  }
});

test('the energy picks calm scenes for quiet music and busy ones for loud music', () => {
  const mean = (list) => list.reduce((sum, p) => sum + sceneEnergy(p), 0) / list.length;
  const quiet = suited(PRESETS, 0),
    middle = suited(PRESETS, 0.5),
    loud = suited(PRESETS, 1);
  assert.ok(mean(quiet) < mean(middle) - 0.15 && mean(middle) < mean(loud) - 0.15);
  assert.equal(quiet.length, Math.round(PRESETS.length / 5));
  // A small pool still leaves a choice, and scenes without measures are allowed.
  const few = [...PRESETS.slice(0, 4), { id: 'mine' }];
  assert.equal(suited(few, 1).length, 2);
  assert.deepEqual(suited(few.slice(0, 2), 1), few.slice(0, 2));
});

test('energy follows the parts of a song, and silence is calm', () => {
  const energy = createEnergy();
  let time = 0;
  const play = (level, seconds) => {
    for (let i = 0; i < seconds * 30; i++) energy.push({ level, bass: level, treble: level / 2 }, (time += 1 / 30));
    return energy.value;
  };
  const start = play(0.4, 20);
  assert.ok(start > 0.3 && start < 0.7, 'steady music is medium: ' + start);
  assert.ok(play(0.12, 20) < 0.25);
  assert.ok(play(0.7, 20) > 0.8);
  assert.ok(play(0.4, 20) > 0.3 && energy.value < 0.8);
  assert.equal(play(0, 60), 0);
});
