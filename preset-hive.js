// Hive: three collections of honeycombs, swarms and stage light, written for
// Prism Stage in the spirit of festival LED content. Each draws procedurally in
// one pass, so it scales to any output, including wide strips such as 3200x1080.
import { flowBank } from './preset-flow.js';
import { cells, swarm, beams, HIVE_INPUTS } from './preset-hive-shaders.js';

export const collections = [
  flowBank({
    slug: 'hive-cells',
    title: 'Hive Cells',
    description:
      'Honeycomb light: a hex tunnel rushing past, a strip of hex frames lit by the spectrum, a dot lattice rippling from the centre and cells flashing on the bass.',
    tags: ['hexagon', 'honeycomb', 'tunnel', 'LED', 'audio reactive', 'ISF'],
    forms: ['Hex tunnel', 'Frame strip', 'Dot ripple', 'Cell pulse'],
    kind: 'cells',
    inputs: HIVE_INPUTS.cells,
    source: cells,
    ranges: {
      density: [5, 12],
      rush: [0.2, 1.2],
      edge: [0.4, 0.95],
      lift: [0.4, 1.2],
      glow: [0.3, 1.1],
    },
    animate: [
      ['density', 1.5, 'mid', 0.05],
      ['rush', 0.4, 'bass', 0.2],
      ['lift', 0.3, 'bass', 0.25],
      ['glow', 0.4, 'level', 0.2],
    ],
  }),
  flowBank({
    slug: 'hive-swarm',
    title: 'Hive Swarm',
    description:
      'Living forms: tube worms winding across the frame, bubbles blooming outward along rays, particles rising in colour-fringed columns and drifting embers.',
    tags: ['organic', 'particles', 'worms', 'bubbles', 'audio reactive', 'ISF'],
    forms: ['Tube worms', 'Blooming bubbles', 'Rising particles', 'Ember drift'],
    kind: 'swarm',
    inputs: HIVE_INPUTS.swarm,
    source: swarm,
    ranges: {
      count: [3, 7],
      size: [0.5, 1.1],
      wobble: [0.3, 1.1],
      lift: [0.4, 1.2],
      glow: [0.3, 1.1],
    },
    animate: [
      ['wobble', 0.3, 'mid', 0.08],
      ['size', 0.25, 'bass', 0.2],
      ['lift', 0.3, 'bass', 0.25],
      ['glow', 0.4, 'level', 0.2],
    ],
  }),
  flowBank({
    slug: 'hive-beams',
    title: 'Hive Beams',
    description:
      'Stage light without fixtures: spot beams sweeping from above, scanner bars with fading tails, broad colour washes and rows of dashes sliding past each other.',
    tags: ['light', 'beams', 'scanner', 'wash', 'LED', 'audio reactive', 'ISF'],
    forms: ['Spot sweeps', 'Scanner bars', 'Colour wash', 'Offset rows'],
    kind: 'beams',
    inputs: HIVE_INPUTS.beams,
    source: beams,
    ranges: {
      count: [3, 7],
      spread: [0.4, 1.2],
      sharp: [0.4, 0.95],
      lift: [0.4, 1.2],
      glow: [0.3, 1.1],
    },
    animate: [
      ['spread', 0.3, 'mid', 0.08],
      ['sharp', 0.2, 'bass', 0.15],
      ['lift', 0.3, 'bass', 0.25],
      ['glow', 0.4, 'level', 0.2],
    ],
  }),
];
