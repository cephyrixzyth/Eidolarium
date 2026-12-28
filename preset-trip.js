// Trips: collections drawn from what people love in psychedelic film, light shows
// and posters. Each is one editable shader with no history, so it is sharp at any
// size, and each has a Place control for moving through it by hand.
import { flowBank } from './preset-flow.js';
import { TRIP_PALETTES } from './preset-recipe.js';
import { TRIP_INPUTS, scrolls, zooms, liquid, posters, inner, hyperspace, living } from './preset-trip-shaders.js';

const trip = (spec) => flowBank({ ...spec, inputs: TRIP_INPUTS[spec.kind], palettes: TRIP_PALETTES });

export const collections = [
  trip({
    slug: 'endless-scrolls',
    title: 'Endless Scrolls',
    description:
      'A painting that never ends: ink mountains in mist, a day-glo valley with a rainbow road, a woodblock sea and a reef garden roll past and never repeat. New land is painted in as it arrives.',
    tags: ['painting', 'scroll', 'landscape', 'endless', 'psychedelic', 'cartoon', 'audio reactive', 'ISF'],
    forms: ['Ink mountains', 'Day-glo valley', 'Woodblock sea', 'Reef garden'],
    kind: 'scrolls',
    source: scrolls,
    ranges: { place: [0, 100], lift: [0.5, 1.2], rainbow: [0, 0.35], outline: [0.7, 1.5], grow: [0.75, 1.35], sway: [0.3, 1.1], mist: [0.2, 0.9], bare: [0, 0.5], grain: [0.2, 0.7] },
    animate: [
      ['grow', 0.2, 'mid', 0.06],
      ['sway', 0.4, 'mid', 0.1],
      ['grow', 0.25, 'bass', 0.15],
      ['rainbow', 0.35, 'level', 0.15],
    ],
  }),
  trip({
    slug: 'deep-zooms',
    title: 'Deep Zooms',
    description:
      'Worlds inside worlds, without end: painted doorways, an eye in the pupil of every eye, a jungle that keeps parting and square windows wound into a spiral. Each world has its own colours.',
    tags: ['zoom', 'infinite', 'droste', 'spiral', 'eyes', 'jungle', 'psychedelic', 'cartoon', 'ISF'],
    forms: ['Doorways', 'Eye in eye', 'Jungle portal', 'Window spiral'],
    kind: 'zooms',
    source: zooms,
    ranges: { place: [0, 100], lift: [0.4, 1.1], rainbow: [0, 0.4], outline: [0.7, 1.5], ratio: [2, 2.9], turnby: [-0.2, 0.2], petals: [8, 18], sway: [0.2, 1] },
    fixed: { 1: { ratio: 2.8 }, 3: { turnby: 0, arms: 2 } },
    animate: [
      ['ratio', 0.15, 'mid', 0.04],
      ['sway', 0.4, 'mid', 0.1],
      ['lift', 0.3, 'bass', 0.2],
      ['rainbow', 0.35, 'level', 0.15],
    ],
  }),
  trip({
    slug: 'liquid-light',
    title: 'Liquid Light',
    description:
      'A 1960s light show in a glass dish: oil cells in coloured dye, combed marbling, ink drops that push each other aside and a slide boiling on the lamp. Press the glass by hand with Press here.',
    tags: ['liquid', 'oil', 'marbling', 'ink', 'light show', '1960s', 'psychedelic', 'audio reactive', 'ISF'],
    forms: ['Oil dish', 'Combed marbling', 'Ink drops', 'Boiling slide'],
    kind: 'liquid',
    source: liquid,
    ranges: { place: [0, 100], lift: [0.5, 1.2], rainbow: [0, 0.35], outline: [0.5, 1.4], scale: [0.7, 1.6], stir: [0.4, 1.3], rim: [0.5, 1.2], lamp: [0.95, 1.2] },
    animate: [
      ['stir', 0.25, 'mid', 0.05],
      ['squash', 0.35, 'mid', 0.1],
      ['squash', 0.3, 'bass', 0.25],
      ['rainbow', 0.35, 'level', 0.15],
    ],
  }),
  trip({
    slug: 'melting-posters',
    title: 'Melting Posters',
    description:
      'Flat colour and thick lines from 1960s posters and trippy cartoons: curtains of paint that never stop dripping, swelling hand-drawn bands, a wall of eyes that follow a point and a sea of holes.',
    tags: ['poster', 'cartoon', 'melting', 'eyes', 'op art', '1960s', 'psychedelic', 'flat', 'ISF'],
    forms: ['Dripping curtains', 'Swelling bands', 'Watching eyes', 'Sea of holes'],
    kind: 'posters',
    source: posters,
    ranges: { place: [0, 100], lift: [0.4, 1.1], rainbow: [0, 0.35], outline: [0.8, 1.6], scale: [0.8, 1.5], melt: [0.35, 1.1], bands: [4, 10], wander: [0.4, 0.9] },
    animate: [
      ['melt', 0.25, 'mid', 0.05],
      ['scale', 0.15, 'mid', 0.04],
      ['lift', 0.3, 'bass', 0.2],
      ['rainbow', 0.35, 'level', 0.15],
    ],
  }),
  trip({
    slug: 'inner-geometry',
    title: 'Inner Geometry',
    description:
      'Closed-eye patterns: tunnels, spirals, honeycombs and cobwebs turning into one another, a neon vine labyrinth growing from the light, a quasicrystal that never repeats and a hyperbolic tiling you glide across.',
    tags: ['geometry', 'mandala', 'form constants', 'labyrinth', 'quasicrystal', 'hyperbolic', 'psychedelic', 'ISF'],
    forms: ['Form constants', 'Vine labyrinth', 'Quasicrystal', 'Hyperbolic garden'],
    kind: 'inner',
    source: inner,
    ranges: { place: [0, 100], lift: [0.4, 1.1], rainbow: [0, 0.5], outline: [0.6, 1.5], folds: [4, 9], density: [4, 10], morph: [0, 1], breathe: [0.3, 1], glow: [0.4, 1.1] },
    animate: [
      ['morph', 0.3, 'mid', 0.05],
      ['breathe', 0.3, 'mid', 0.1],
      ['glow', 0.4, 'bass', 0.25],
      ['rainbow', 0.35, 'level', 0.15],
    ],
  }),
  trip({
    slug: 'hyperspace',
    title: 'Hyperspace',
    description:
      'Fast flight: a star gate of streaked light, neon portals along a bending road, jewelled halls folded out of themselves and a tunnel of scales where some of the scales are eyes.',
    tags: ['tunnel', 'flight', 'star gate', 'slit scan', 'fractal', 'neon', 'psychedelic', '3D', 'ISF'],
    forms: ['Star gate', 'Neon portals', 'Jewelled halls', 'Dragon tunnel'],
    kind: 'hyperspace',
    source: hyperspace,
    ranges: { place: [0, 100], lift: [0.5, 1.2], rainbow: [0, 0.5], outline: [0.6, 1.4], bend: [0.2, 1], density: [4, 10], sides: [3, 8], roll: [-0.3, 0.3], glow: [0.5, 1.2] },
    animate: [
      ['bend', 0.3, 'mid', 0.05],
      ['roll', 0.2, 'mid', 0.05],
      ['glow', 0.4, 'bass', 0.25],
      ['rainbow', 0.35, 'level', 0.15],
    ],
  }),
  trip({
    slug: 'living-canvas',
    title: 'Living Canvas',
    description:
      'Pictures that are alive: a night sky whose brush strokes crawl along the wind, chequered op-art hills rolling past, squares twisting inside squares and heads that sprout from heads for ever.',
    tags: ['painting', 'brush strokes', 'op art', 'checks', 'faces', 'cartoon', 'psychedelic', 'endless', 'ISF'],
    forms: ['Starry strokes', 'Chequered hills', 'Twisting squares', 'Sprouting heads'],
    kind: 'living',
    source: living,
    ranges: { place: [0, 100], lift: [0.4, 1.1], rainbow: [0, 0.45], outline: [0.7, 1.5], scale: [0.75, 1.4], twist: [0.35, 1.2], swell: [0.5, 1.1], count: [4, 8], sway: [0.3, 1.1] },
    animate: [
      ['twist', 0.25, 'mid', 0.06],
      ['sway', 0.35, 'mid', 0.1],
      ['swell', 0.25, 'bass', 0.15],
      ['rainbow', 0.35, 'level', 0.15],
    ],
  }),
];
