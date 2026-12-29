import assert from 'node:assert/strict';
import test from 'node:test';
import { BANKS, PRESETS, findPreset } from '../preset-catalog.js';
import { buildPresetModel, presetId } from '../preset-recipe.js';
import { prepareArtwork } from '../artwork.js';
import { TRIP_INPUTS } from '../preset-trip-shaders.js';

const trips = BANKS.filter((b) => b.section === 'trips');
const header = (source) => JSON.parse(/^\/\*([\s\S]*?)\*\//.exec(source)[1]);

test('Trips adds seven collections, each with its own single-pass shader', async () => {
  assert.deepEqual(
    trips.map((b) => b.slug),
    ['endless-scrolls', 'deep-zooms', 'liquid-light', 'melting-posters', 'inner-geometry', 'hyperspace', 'living-canvas'],
  );
  for (const bank of trips) assert.equal(bank.packed, false);
  const sources = await Promise.all(trips.map(async (b) => (await buildPresetModel(b, 0)).layers[0].settings.source));
  assert.equal(new Set(sources).size, 7);
  for (const s of sources) assert.equal(header(s).PASSES, undefined, 'no feedback history');
  assert.equal(PRESETS.filter((p) => p.section === 'trips').length, 896);
  assert.equal(findPreset('factory-v1-endless-scrolls-001').bank, 'endless-scrolls');
});

test('every Trips preset stays inside its control ranges and animates an editable control', async () => {
  for (const bank of trips) {
    for (let i = 0; i < 128; i++) {
      const model = await buildPresetModel(bank, i);
      const [layer] = model.layers;
      const inputs = new Map(header(layer.settings.source).INPUTS.map((input) => [input.NAME, input]));
      const { values } = layer.settings;
      assert.equal(values.form, Math.floor(i / 8) % 4);
      for (const [name, v] of Object.entries(values)) {
        const input = inputs.get(name);
        assert.ok(input, bank.slug + ' sets unknown input ' + name);
        if (input.TYPE === 'float') assert.ok(v >= input.MIN && v <= input.MAX, name + '=' + v);
      }
      await prepareArtwork(model, new Map(), { prepareResources: false });
      const [track] = layer.tracks;
      const control = inputs.get(track.target.replace(/^engine\./, ''));
      assert.equal(control?.TYPE, 'float');
      const keys = track.keys.map((k) => k.v);
      assert.ok(Math.max(...keys) > Math.min(...keys), presetId(bank, i) + ' does not move');
      for (const v of keys) assert.ok(v >= control.MIN && v <= control.MAX);
    }
  }
});

test('every collection can be moved through by hand and run backwards', () => {
  for (const [kind, inputs] of Object.entries(TRIP_INPUTS)) {
    const travel = inputs.find((i) => i.NAME === 'travel');
    assert.ok(travel.SPEED && travel.MIN < 0 && travel.MAX > 0, kind);
    assert.ok(inputs.some((i) => i.NAME === 'place'), kind);
  }
});

test('Trips inputs fit the ISF renderer limits', () => {
  for (const [kind, inputs] of Object.entries(TRIP_INPUTS)) assert.ok(inputs.length + 7 <= 24, kind);
});
