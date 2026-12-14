import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newArt, newLayer, prepareArtwork, valuesFor } from '../artwork.js';

test('saved artwork binds a named layer parameter to a live macro without changing defaults', async () => {
  const layer = await newLayer('library');
  layer.liveBindings = [{ target: 'opacity', macro: 2, lo: 0.8, hi: 0.2 }];
  const { model, runtimes } = await prepareArtwork({ ...newArt(), layers: [layer] }, undefined, { prepareResources: false });
  assert.deepEqual(model.layers[0].liveBindings, layer.liveBindings);
  assert.equal(valuesFor(model.layers[0], runtimes[0].supported, 0, {}).surface.opacity, 1);
  assert.equal(valuesFor(model.layers[0], runtimes[0].supported, 0, {}, [0, 1]).surface.opacity.toFixed(2), '0.20');
  assert.equal(model.layers[0].opacity, 1);
  layer.liveBindings.push({ target: 'opacity', macro: 3, lo: 0, hi: 1 });
  await assert.rejects(prepareArtwork({ ...newArt(), layers: [layer] }), /duplicate live binding/i);
});
