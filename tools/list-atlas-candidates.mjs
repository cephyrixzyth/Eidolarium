// Step 1 of 3 in making the Atlas: writes 176 candidate looks for each subject to
// preset-atlas-picks.js, spread evenly over the spaces, finishes and palettes.
// Step 2 draws them, at high quality, into a folder of their own:
//   EIDOLARIUM_THUMBS=candidates EIDOLARIUM_THUMB_QUALITY=88 node tools/render-preset-thumbnails.cjs atlas-... (every Atlas collection)
// Step 3 keeps the best 125 of each: python tools/choose-atlas-presets.py candidates
// Changing a published selection changes what saved shows refer to, so only do this
// for looks that have not been released.
import { writeFileSync } from 'node:fs';
import { ATLAS_SECTIONS } from '../preset-atlas-fields.js';
import { writePick } from '../preset-atlas.js';
import { PALETTES, randomSource, seedFor } from '../preset-recipe.js';

const picks = {};
for (const { slug } of ATLAS_SECTIONS.flatMap((s) => s.fields)) {
  const random = randomSource(seedFor('atlas/' + slug));
  const below = (n) => Math.floor(random() * n);
  const shuffle = (list) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = below(i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const offset = below(16),
    step = 1 + 2 * below(8),
    pairs = [];
  for (let space = 0; space < 16; space++)
    for (let k = 0; k < 11; k++) pairs.push({ space, finish: (space * step + offset + k) % 16 });
  let deck = [];
  picks[slug] = shuffle(pairs)
    .map((pair) => {
      if (!deck.length) deck = shuffle(PALETTES.map((_, i) => i));
      return writePick({ ...pair, palette: deck.pop(), motion: below(4) });
    })
    .join('');
}
writeFileSync(new URL('../preset-atlas-picks.js', import.meta.url), 'export const PICKS = ' + JSON.stringify(picks, null, 1) + ';\n');
