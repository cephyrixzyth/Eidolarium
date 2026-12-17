import assert from 'node:assert/strict';
import test from 'node:test';
import { BANKS, PRESETS, findPreset } from '../preset-catalog.js';
import { buildPresetModel, presetId } from '../preset-recipe.js';
import { prepareArtwork } from '../artwork.js';
import { HIVE_INPUTS } from '../preset-hive-shaders.js';

const hive = BANKS.filter((b) => b.section === 'hive');
const header = (source) => JSON.parse(/^\/\*([\s\S]*?)\*\//.exec(source)[1]);

test('Hive adds three collections, each with its own single-pass shader', async () => {
  assert.deepEqual(
    hive.map((b) => b.slug),
    ['hive-cells', 'hive-swarm', 'hive-beams'],
  );
  for (const bank of hive) assert.equal(bank.packed, false);
  const sources = await Promise.all(hive.map(async (b) => (await buildPresetModel(b, 0)).layers[0].settings.source));
  assert.equal(new Set(sources).size, 3);
  for (const s of sources) assert.equal(header(s).PASSES, undefined, 'no feedback history');
  assert.equal(PRESETS.filter((p) => p.section === 'hive').length, 384);
  assert.equal(findPreset('factory-v1-hive-cells-001').bank, 'hive-cells');
});

test('every Hive preset stays inside its control ranges and animates an editable control', async () => {
  for (const bank of hive) {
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

test('Hive inputs fit the ISF renderer limits', () => {
  for (const [kind, inputs] of Object.entries(HIVE_INPUTS)) assert.ok(inputs.length + 7 <= 24, kind);
});
