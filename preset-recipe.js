// The v1 index, seed, palettes and bank builders define the saved preset identity.
import { newArt, newLayer } from './artwork.js';

export const PALETTES = [
  ['copper', 'Copper', ['#090e13', '#3e2932', '#ab5549', '#f4ad67', '#fff0c8']],
  ['fjord', 'Fjord', ['#071421', '#14475b', '#278b98', '#79dcb6', '#e0ffdb']],
  ['orchid', 'Orchid', ['#130a21', '#44265f', '#9e4aab', '#ee92c6', '#fff0e8']],
  ['cobalt', 'Cobalt', ['#070c22', '#1c3276', '#436bd2', '#68d6f3', '#e4fbff']],
  ['citrus', 'Citrus', ['#102017', '#345039', '#76a344', '#d3e758', '#fff5c1']],
  ['vermilion', 'Vermilion', ['#1d0c20', '#5b183c', '#be335c', '#fb785c', '#ffdfad']],
  ['glacier', 'Glacier', ['#0c1822', '#314855', '#668398', '#b4ccdc', '#f5fffc']],
  ['ultraviolet', 'Ultraviolet', ['#100c25', '#39245f', '#7455cf', '#db78ee', '#fff0b4']],
].map(([id, name, colors]) => ({ id, name, colors }));
// Louder paints for the Trips collections: poster inks, black light, woodblock and gold.
// The middle three are chosen to clash at similar brightness, so flat edges seem to vibrate.
export const TRIP_PALETTES = [
  ['dayglo', 'Day-glo', ['#1b0637', '#6a16c8', '#ff2f92', '#ffb000', '#f4ff61']],
  ['blacklight', 'Black light', ['#05020f', '#3412a8', '#00c2ff', '#ff2bd6', '#c8ff3d']],
  ['fillmore', 'Fillmore', ['#20103f', '#1f4fd8', '#ef3b2d', '#ff9d1c', '#ffe9a8']],
  ['woodblock', 'Woodblock', ['#14233d', '#24507c', '#4f97a3', '#e4572e', '#f6e7c4']],
  ['idol', 'Golden idol', ['#0b0608', '#5b1530', '#c8781b', '#19a7a0', '#ffe08a']],
  ['oilslick', 'Oil slick', ['#07131d', '#4a2d8f', '#1aa39a', '#f2579b', '#ffe3a3']],
  ['toadstool', 'Toadstool', ['#1f1023', '#1f7a4d', '#e02b3c', '#ff8fb8', '#fff3d6']],
  ['lagoon', 'Lagoon', ['#04122e', '#1557a6', '#12b886', '#ff6b4a', '#eafff2']],
].map(([id, name, colors]) => ({ id, name, colors }));
export const MOTIONS = [
  { name: 'Drift', duration: 24 },
  { name: 'Orbit', duration: 18 },
  { name: 'Pulse', duration: 12 },
  { name: 'Surge', duration: 8 },
];
export const BANK_SIZE = 128;
export const bankSize = (bank) => bank.works?.length ?? BANK_SIZE;
export function presetDetails(bank, index) {
  if (!Number.isInteger(index) || index < 0 || index >= bankSize(bank))
    throw new Error('Unknown preset in ' + bank.title + '.');
  if (bank.works) {
    const work = bank.works[index];
    return { ...work, palette: PALETTES.find((p) => p.id === work.palette) };
  }
  const { palette, form, motion } = variantOf(index, bank.palettes);
  return {
    palette,
    form,
    motionIndex: motion,
    motion: MOTIONS[motion].name,
    duration: MOTIONS[motion].duration,
    name: palette.name + ' ' + bank.forms[form] + ' · ' + MOTIONS[motion].name,
    description: bank.description,
    engines: bank.engines,
    build: bank.build,
  };
}
export function variantOf(index, palettes = PALETTES) {
  if (!Number.isInteger(index) || index < 0 || index >= BANK_SIZE)
    throw new Error('Unknown preset variant.');
  return {
    palette: palettes[index % 8],
    form: Math.floor(index / 8) % 4,
    motion: Math.floor(index / 32),
  };
}
export function presetId(bank, index) {
  return 'factory-v1-' + bank.slug + '-' + String(index + 1).padStart(3, '0');
}
function seedFor(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
function randomSource(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}
const templates = new Map();
function template(engine) {
  if (!templates.has(engine))
    templates.set(
      engine,
      newLayer(engine).catch((e) => {
        templates.delete(engine);
        throw e;
      }),
    );
  return templates.get(engine);
}
export async function buildPresetModel(bank, index) {
  const details = presetDetails(bank, index);
  const { palette, form, motionIndex: motion, duration } = details;
  const bases = new Map(await Promise.all(details.engines.map(async (e) => [e, await template(e)])));
  const id = presetId(bank, index),
    seed = seedFor(id);
  let serial = 0;
  function layer(engine, name) {
    if (!bases.has(engine)) throw new Error(bank.title + ' has an undeclared engine ' + engine + '.');
    const layer = structuredClone(bases.get(engine));
    layer.id = 'layer-' + bank.slug + '-' + index + '-' + ++serial;
    layer.name = name;
    return layer;
  }
  return {
    ...newArt(),
    duration,
    background: palette.colors[0],
    layers: details.build({
      index,
      form,
      palette,
      motion,
      duration,
      seed,
      rand: randomSource(seed),
      layer,
    }),
  };
}
