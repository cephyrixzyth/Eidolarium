import test from 'node:test';
import assert from 'node:assert/strict';
import { layerFromTemplate, readTemplates, saveTemplate, TEMPLATE_LIMIT, TEMPLATE_MAX_BYTES } from '../layer-templates.js';

const layer = { id: 'layer-1', name: 'Copper rings', engine: 'shader', blend: 'screen', opacity: 0.8, settings: { a: 1 }, tracks: [{ target: 'opacity', keys: [] }] };

test('a template keeps everything but the layer id and replaces one of the same name', () => {
  let list = saveTemplate([], 'Rings', layer);
  const { id: _id, ...rest } = layer;
  assert.deepEqual(list[0], { name: 'Rings', engine: 'shader', layer: rest });
  list = saveTemplate(list, 'Other', layer);
  list = saveTemplate(list, 'Rings', { ...layer, opacity: 0.2 });
  assert.deepEqual(list.map((t) => t.name), ['Rings', 'Other']);
  assert.equal(list[0].layer.opacity, 0.2);
  assert.equal(saveTemplate([], ' ', layer)[0].name, 'Copper rings');
  for (let i = 0; i < TEMPLATE_LIMIT + 3; i++) list = saveTemplate(list, 'T' + i, layer);
  assert.equal(list.length, TEMPLATE_LIMIT);
});

test('a layer made from a template is a separate copy with a new id', () => {
  const [t] = saveTemplate([], 'Rings', layer);
  const made = layerFromTemplate(t, 'layer-9');
  assert.equal(made.id, 'layer-9');
  assert.equal(made.name, 'Rings');
  made.settings.a = 5;
  assert.equal(t.layer.settings.a, 1);
});

test('oversized layers are refused and stored lists are read defensively', () => {
  assert.throws(() => saveTemplate([], 'Big', { ...layer, settings: { image: 'x'.repeat(TEMPLATE_MAX_BYTES) } }), /too large/);
  assert.deepEqual(readTemplates({ getItem: () => '{' }), []);
  assert.deepEqual(readTemplates({ getItem: () => JSON.stringify([{ name: 'A', layer: {} }, { name: 'B' }]) }), [{ name: 'A', layer: {} }]);
});
