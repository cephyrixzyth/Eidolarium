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
  // The Atlas adds these. The v1 collections use the first eight, so add only at the end.
  ['saffron', 'Saffron', ['#1a0f0a', '#6b2d0f', '#c4601a', '#f2a93b', '#fff1c9']],
  ['lagoon', 'Lagoon', ['#04161c', '#0b4a54', '#129a94', '#6fe3c4', '#f3ffe8']],
  ['peony', 'Peony', ['#1f0a18', '#6a1b45', '#c93a75', '#ff93a8', '#fff0ea']],
  ['absinthe', 'Absinthe', ['#0b140a', '#2c4a18', '#6fa01f', '#c6e24a', '#faffd8']],
  ['tidepool', 'Tidepool', ['#0a1020', '#1d3f5e', '#e0563f', '#f7b267', '#e9fff9']],
  ['bruise', 'Bruise', ['#0d0b1a', '#3b2a5a', '#6f5a2c', '#c7b23a', '#f4f0c8']],
  ['candyfloss', 'Candyfloss', ['#231436', '#7c3aa0', '#ff5fa8', '#6fd8ff', '#fff7fb']],
  ['acidrave', 'Acid Rave', ['#08080c', '#3a0ca3', '#f72585', '#b8ff1f', '#ffffe6']],
  ['oilslick', 'Oil Slick', ['#07090d', '#143d59', '#7b2d8b', '#e0a526', '#d9fff5']],
  ['sunbaked', 'Sunbaked', ['#2b1a12', '#7a3e23', '#c98a4b', '#e9c98f', '#fff8e6']],
  ['borealis', 'Borealis', ['#030d18', '#0a3d4a', '#1fbf8f', '#a46bff', '#eafff4']],
  ['embergold', 'Ember Gold', ['#0c0606', '#4a0f0a', '#b32410', '#ff8a1f', '#ffe9a3']],
  ['mint', 'Mint Chip', ['#1a120e', '#4a3426', '#4fb58f', '#a9f0cf', '#fafff6']],
  ['hibiscus', 'Hibiscus', ['#1a0614', '#7a0f3c', '#f03a47', '#ffb01f', '#f7ffe0']],
  ['indigo', 'Indigo Dye', ['#080b1c', '#1b2559', '#3c55a5', '#9db6e6', '#fbfaf0']],
  ['rust', 'Rust & Verdigris', ['#160d0a', '#6e2f17', '#b7602c', '#4fa79a', '#e6f4e4']],
  ['peacock', 'Peacock', ['#04121a', '#0a3a5c', '#00868b', '#8a3ffc', '#ffd166']],
  ['sherbet', 'Sherbet', ['#3a1f3d', '#b4467a', '#ff8c69', '#ffd580', '#fffbe8']],
  ['moss', 'Moss', ['#0c110b', '#28381f', '#5c6f35', '#a8a45c', '#f3efd2']],
  ['sakura', 'Sakura', ['#1d1420', '#5b3b55', '#b9738e', '#f5b8c4', '#fffaf6']],
  ['electric', 'Electric', ['#02030c', '#0716a8', '#0090ff', '#00ffd1', '#fbffff']],
  ['blood', 'Blood Moon', ['#090305', '#3d0610', '#8d0f1d', '#de4b32', '#ffd9b8']],
  ['vaporwave', 'Vaporwave', ['#140b2e', '#4b1d8f', '#ff4fb0', '#36e2ec', '#fff5d6']],
  ['mustard', 'Mustard', ['#14120f', '#4d3b16', '#a77f16', '#e8c22c', '#fdf6d3']],
  ['petrol', 'Petrol', ['#061014', '#12343b', '#2c6e6b', '#d98e4a', '#fff0dc']],
  ['lilac', 'Lilac', ['#171325', '#4f467f', '#9488cf', '#d6c3f2', '#fdfaff']],
  ['tangerine', 'Tangerine', ['#0d1220', '#1e3a5f', '#f26a1b', '#ffb347', '#fff6e0']],
  ['seaglass', 'Sea Glass', ['#0e1b1d', '#3a6463', '#7fb5a4', '#c7e0b9', '#fefff4']],
  ['cyber', 'Cyberpunk', ['#08040f', '#2a0a4a', '#e5007e', '#00d9ff', '#faff5c']],
  ['cocoa', 'Cocoa', ['#130b08', '#432818', '#99582a', '#dda15e', '#ffecd1']],
  ['mercury', 'Mercury', ['#08090b', '#2d3138', '#6c7480', '#b9c2cc', '#ffffff']],
  ['newsprint', 'Newsprint', ['#101010', '#3a3a38', '#d0342c', '#e8dcc4', '#fffdf5']],
  ['bluebottle', 'Blue Bottle', ['#030a1a', '#07306b', '#1668c9', '#f25f9a', '#fff3b8']],
  ['pistachio', 'Pistachio', ['#191512', '#54402f', '#9bb068', '#e9b7a0', '#fffbeb']],
  ['toxic', 'Toxic', ['#050a05', '#123b12', '#24b32b', '#e8ff00', '#fff0ff']],
  ['amethyst', 'Amethyst', ['#0d0717', '#341355', '#7a28b8', '#c98bff', '#e9fff9']],
  ['papaya', 'Papaya', ['#1b0f1e', '#5d2350', '#ee5f55', '#ffb86b', '#dcfff0']],
  ['arctic', 'Arctic Rose', ['#0d1b2a', '#355070', '#6d9dc5', '#f2a6a6', '#fffaf5']],
  ['harlequin', 'Harlequin', ['#120a1c', '#d62246', '#17a398', '#ffc42e', '#fbf7ff']],
  ['midnightsun', 'Midnight Sun', ['#05040f', '#1c1650', '#623cea', '#ff9f1c', '#fffde0']],
].map(([id, name, colors]) => ({ id, name, colors }));
// Louder paints for the Trips collections: poster inks, black light, woodblock and gold.
// The middle three are chosen to clash at similar brightness, so flat edges seem to vibrate.
export const TRIP_PALETTES = [
  ['dayglo', 'Day-glo', ['#1b0637', '#6a16c8', '#ff2f92', '#ffb000', '#f4ff61']],
  ['blacklight', 'Black light', ['#05020f', '#3412a8', '#00c2ff', '#ff2bd6', '#c8ff3d']],
  ['fillmore', 'Fillmore', ['#20103f', '#1f4fd8', '#ef3b2d', '#ff9d1c', '#ffe9a8']],
  ['woodblock', 'Woodblock', ['#14233d', '#24507c', '#4f97a3', '#e4572e', '#f6e7c4']],
  ['idol', 'Golden idol', ['#0b0608', '#5b1530', '#c8781b', '#19a7a0', '#ffe08a']],
  ['soapfilm', 'Soap film', ['#07131d', '#4a2d8f', '#1aa39a', '#f2579b', '#ffe3a3']],
  ['toadstool', 'Toadstool', ['#1f1023', '#1f7a4d', '#e02b3c', '#ff8fb8', '#fff3d6']],
  ['bluelagoon', 'Blue lagoon', ['#04122e', '#1557a6', '#12b886', '#ff6b4a', '#eafff2']],
].map(([id, name, colors]) => ({ id, name, colors }));
export const MOTIONS = [
  { name: 'Drift', duration: 24 },
  { name: 'Orbit', duration: 18 },
  { name: 'Pulse', duration: 12 },
  { name: 'Surge', duration: 8 },
];
export const BANK_SIZE = 128;
export const bankSize = (bank) => bank.works?.length ?? bank.size ?? BANK_SIZE;
export function presetDetails(bank, index) {
  if (!Number.isInteger(index) || index < 0 || index >= bankSize(bank))
    throw new Error('Unknown preset in ' + bank.title + '.');
  if (bank.works) {
    const work = bank.works[index];
    return { ...work, palette: PALETTES.find((p) => p.id === work.palette) };
  }
  if (bank.variant) {
    const look = bank.variant(index);
    const { name: motion, duration } = MOTIONS[look.motionIndex];
    return { engines: bank.engines, ...look, motion, duration };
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
export function seedFor(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
export function randomSource(seed) {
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
