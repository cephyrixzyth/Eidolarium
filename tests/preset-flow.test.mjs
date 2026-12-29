import assert from 'node:assert/strict';
import test from 'node:test';
import { BANKS, PRESETS, findPreset } from '../preset-catalog.js';
import { buildPresetModel, presetId } from '../preset-recipe.js';
import { prepareArtwork } from '../artwork.js';
import { FLOW_INPUTS } from '../preset-flow-shaders.js';

// The sixth, Living liquid, has an engine of its own (fluid-lab.test.mjs).
const flow = BANKS.filter((b) => b.section === 'flow' && b.slug !== 'living-liquid');
const header = (source) => JSON.parse(/^\/\*([\s\S]*?)\*\//.exec(source)[1]);

test('Flow & form adds five collections with their own shader programs', async () => {
  assert.deepEqual(
    flow.map((b) => b.slug),
    ['ink-currents', 'feedback-halls', 'lathe-forms', 'resonant-knots', 'cells-and-grain'],
  );
  for (const bank of flow) assert.equal(bank.packed, false);
  const sources = await Promise.all(
    flow.map(async (bank) => (await buildPresetModel(bank, 0)).layers[0].settings.source),
  );
  assert.equal(new Set(sources).size, 5);
});

test('feedback collections keep a persistent history pass and the others draw in one pass', async () => {
  const passes = {};
  for (const bank of flow) {
    const meta = header((await buildPresetModel(bank, 0)).layers[0].settings.source);
    passes[bank.slug] = (meta.PASSES || [{}]).map((p) => !!p.PERSISTENT);
  }
  assert.deepEqual(passes, {
    'ink-currents': [true, false],
    'feedback-halls': [true, false],
    'lathe-forms': [false],
    'resonant-knots': [false],
    'cells-and-grain': [false],
  });
});

test('every flow preset stays inside its declared control ranges and animates an editable control', async () => {
  for (const bank of flow) {
    for (let i = 0; i < 128; i++) {
      const model = await buildPresetModel(bank, i);
      const [layer] = model.layers;
      const meta = header(layer.settings.source);
      const inputs = new Map(meta.INPUTS.map((input) => [input.NAME, input]));
      const { values } = layer.settings;
      assert.equal(values.form, Math.floor(i / 8) % 4);
      for (const [name, v] of Object.entries(values)) {
        const input = inputs.get(name);
        assert.ok(input, bank.slug + ' sets unknown input ' + name);
        if (input.TYPE === 'float') assert.ok(v >= input.MIN && v <= input.MAX, name + '=' + v);
      }
      // The same validator the studio runs before it plays or saves an artwork.
      await prepareArtwork(model, new Map(), { prepareResources: false });
      assert.equal(layer.tracks.length, 1);
      const [track] = layer.tracks;
      const control = inputs.get(track.target.replace(/^engine\./, ''));
      assert.equal(control?.TYPE, 'float');
      const keys = track.keys.map((k) => k.v);
      assert.ok(Math.max(...keys) > Math.min(...keys), presetId(bank, i) + ' does not move');
      for (const v of keys) assert.ok(v >= control.MIN && v <= control.MAX);
    }
  }
});

test('flow inputs fit the ISF renderer limits', () => {
  for (const [kind, inputs] of Object.entries(FLOW_INPUTS)) {
    // spectrum + structure + controls + five palette colours
    assert.ok(inputs.length + 7 <= 24, kind);
  }
});

test('adding Flow & form leaves every published preset ID in place', () => {
  assert.equal(findPreset('factory-v1-iris-machines-001').bank, 'iris-machines');
  assert.equal(findPreset('factory-v1-spectral-traverse-128').bank, 'spectral-traverse');
  assert.equal(findPreset('factory-v1-ink-currents-001').name, 'Copper Twin vortices · Drift');
  assert.equal(PRESETS.filter((p) => p.section === 'flow' && p.bank !== 'living-liquid').length, 640);
});
