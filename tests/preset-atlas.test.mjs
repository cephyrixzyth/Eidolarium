import assert from 'node:assert/strict';
import test from 'node:test';
import { BANKS, PRESETS } from '../preset-catalog.js';
import { PICKS } from '../preset-atlas-picks.js';
import { ATLAS_SECTIONS } from '../preset-atlas-fields.js';
import { FINISHES, SPACES } from '../preset-atlas-shader.js';
import { atlasSections, readPick, writePick } from '../preset-atlas.js';
import { PALETTES, buildPresetModel } from '../preset-recipe.js';
import { prepareArtwork } from '../artwork.js';

const banks = BANKS.filter((b) => b.slug.startsWith('atlas-'));

test('the Atlas has ten thousand looks, each its own subject, space and finish', () => {
  assert.equal(banks.length, 80);
  assert.equal(banks.reduce((n, b) => n + b.size, 0), 10000);
  assert.deepEqual(atlasSections.map((s) => s.banks.length), Array(8).fill(10));
  const drawings = new Set();
  for (const { slug } of ATLAS_SECTIONS.flatMap((s) => s.fields))
    for (let i = 0; i < PICKS[slug].length / 4; i++) {
      const pick = readPick(PICKS[slug], i);
      assert.ok(SPACES[pick.space] && FINISHES[pick.finish] && PALETTES[pick.palette]);
      assert.equal(writePick(pick), PICKS[slug].slice(i * 4, i * 4 + 4));
      drawings.add([slug, pick.space, pick.finish].join());
    }
  assert.equal(drawings.size, 10000);
});

test('every collection uses all the spaces, most finishes and many palettes', () => {
  for (const { slug } of ATLAS_SECTIONS.flatMap((s) => s.fields)) {
    const picks = Array.from({ length: 125 }, (_, i) => readPick(PICKS[slug], i));
    const kinds = (key) => new Set(picks.map((p) => p[key])).size;
    assert.ok(kinds('space') >= 14 && kinds('finish') >= 12 && kinds('palette') >= 40, slug);
  }
});

test('Atlas looks pass the shader checks, stay in range and move', async () => {
  for (const bank of banks)
    for (const i of [0, 1, 2, 31, 77, 124]) {
      const model = await buildPresetModel(bank, i);
      await prepareArtwork(model, new Map(), { prepareResources: false });
      const values = model.layers[0].tracks[0].keys.map((k) => k.v);
      assert.ok(Math.max(...values) > Math.min(...values), bank.slug + ' ' + i);
    }
});

test('Atlas names say what is in the picture, and search finds them', () => {
  const found = PRESETS.filter((p) => ['jellyfish', 'tunnel', 'neon'].every((w) => p.search.includes(w)));
  assert.ok(found.length >= 1);
  assert.match(found[0].name, /Jellyfish/);
});
