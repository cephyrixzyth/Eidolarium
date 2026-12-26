// The Atlas: ten thousand looks in eighty collections. Every look has its own
// subject, space and finish, so no two are the same drawing in other colours. Which
// ones exist, and their palettes, is fixed in preset-atlas-picks.js, chosen by
// tools/choose-atlas-presets.cjs from the rendered pictures: dull, empty and
// look-alike candidates were dropped.
import { ATLAS_SECTIONS } from './preset-atlas-fields.js';
import { ATLAS_INPUTS, FINISHES, SPACES, atlasSource } from './preset-atlas-shader.js';
import { PICKS } from './preset-atlas-picks.js';
import { motionTrack, round } from './preset-native-tools.js';
import { PALETTES, randomSource, seedFor } from './preset-recipe.js';

const digit = (c) => parseInt(c, 36);
// Four signs for each look: space, finish, and palette and motion together.
export function readPick(text, index) {
  const at = index * 4,
    rest = parseInt(text.slice(at + 2, at + 4), 36);
  return { space: digit(text[at]), finish: digit(text[at + 1]), palette: rest >> 2, motion: rest & 3 };
}
export const writePick = ({ space, finish, palette, motion }) =>
  space.toString(36) + finish.toString(36) + ((palette << 2) | motion).toString(36).padStart(2, '0');

const limits = new Map(ATLAS_INPUTS.map((i) => [i.NAME, [i.MIN, i.MAX]]));
const colours = (palette) =>
  Object.fromEntries(
    ['ground', 'shade', 'bodyInk', 'signalInk', 'highlight'].map((name, i) => [
      name,
      [...[1, 3, 5].map((k) => parseInt(palette.colors[i].slice(k, k + 2), 16) / 255), 1],
    ]),
  );
// What each motion moves, how far, and the sound that pushes it further.
const MOVES = [
  ['shape', 0.22, 'mid', 0.08],
  ['zoom', 0.14, 'level', 0.03],
  ['glow', 0.4, 'bass', 0.25],
  ['detail', 0.18, 'bass', 0.08],
];

function atlasBank(field, text) {
  const looks = Array.from({ length: text.length / 4 }, (_, i) => readPick(text, i));
  return {
    slug: 'atlas-' + field.slug,
    title: field.title,
    description: field.description,
    tags: field.tags,
    engines: ['shader'],
    size: looks.length,
    variant(index) {
      const look = looks[index],
        space = SPACES[look.space],
        finish = FINISHES[look.finish],
        palette = PALETTES[look.palette];
      return {
        palette,
        motionIndex: look.motion,
        name: palette.name + ' ' + field.noun + ' ' + space.phrase + ' · ' + finish.word,
        description: field.description + ' ' + space.description + ' ' + finish.description,
        tags: [...space.tags, ...finish.tags],
        build: (c) => [layer(c, field, space, finish)],
      };
    },
  };
}
function layer(c, field, space, finish) {
  // The numbers follow from the drawing, not from its place in the list.
  const rand = randomSource(seedFor([field.slug, space.id, finish.id].join('/')));
  const pick = (lo, hi) => round(lo + (hi - lo) * rand());
  const values = {
    zoom: round(field.zoom[0] * (field.zoom[1] / field.zoom[0]) ** rand() * 1.6),
    shape: pick(0.05, 0.95),
    warp: pick(0.05, 0.95),
    detail: pick(0.1, 0.9),
    lift: pick(0.4, 1),
    glow: pick(0.5, 1.1),
    travel: round([0.35, 0.55, 0.8, 1.2][c.motion] * pick(0.85, 1.15)),
  };
  const plate = c.layer('shader', field.title);
  plate.settings = { source: atlasSource(field, space, finish), values: { ...values, ...colours(c.palette) } };
  const [target, swing, band, amount] = MOVES[c.motion];
  const [lo, hi] = limits.get(target),
    by = target === 'zoom' ? values.zoom * swing : swing;
  const clamp = (v) => round(Math.min(hi, Math.max(lo, v)));
  plate.tracks = [motionTrack(c, 'engine.' + target, clamp(values[target] - by), clamp(values[target] + by), band, amount)];
  return plate;
}

export const atlasSections = ATLAS_SECTIONS.map(({ id, name, fields }) => ({
  id,
  name,
  packed: false,
  banks: fields.filter((f) => PICKS[f.slug]).map((f) => atlasBank(f, PICKS[f.slug])),
}));
