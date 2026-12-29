// Flow and form: five collections that each use a different rendering rule.
// Ink Currents advects dye, Feedback Halls recurses its previous frame,
// Lathe Forms raymarches solids, Resonant Knots projects audio-displaced 3D curves
// and Cells & Grain evaluates procedural noise fields per pixel.
import { currents, halls, lathe, knots, grain, FLOW_INPUTS } from './preset-flow-shaders.js';
import { motionTrack, round } from './preset-native-tools.js';

function colorInputs(palette) {
  const labels = ['ground', 'shade', 'bodyInk', 'signalInk', 'highlight'];
  return Object.fromEntries(
    palette.colors.map((value, i) => [
      labels[i],
      [...[1, 3, 5].map((k) => parseInt(value.slice(k, k + 2), 16) / 255), 1],
    ]),
  );
}

// ranges: starting value bounds per control. animate: for each motion (Drift,
// Orbit, Pulse, Surge), the control that moves, its swing and the audio band
// that can push it further, as a fraction of the control's full range.
// palettes: eight palettes to use instead of the shared ones.
// fixed: values a structure always starts with, by structure number.
// warmup: contact-sheet frames needed before a feedback history looks like the live piece.
// inputs: the collection's controls (default: Flow and form's for its kind).
export function flowBank({ slug, title, description, tags, forms, kind, inputs = FLOW_INPUTS[kind], source, ranges, animate, warmup, palettes, fixed }) {
  const limits = new Map(inputs.map((i) => [i.NAME, [i.MIN, i.MAX]]));
  for (const name of [...Object.keys(ranges), ...animate.map((a) => a[0])])
    if (!limits.has(name)) throw new Error(title + ' names an unknown control ' + name + '.');
  const clamp = (name, v) => {
    const [lo, hi] = limits.get(name);
    return round(Math.min(hi, Math.max(lo, v)));
  };
  return {
    slug,
    title,
    description,
    tags,
    forms,
    engines: ['shader'],
    ...(warmup ? { warmup } : {}),
    ...(palettes ? { palettes } : {}),
    build(c) {
      const plate = c.layer('shader', forms[c.form]);
      const values = {};
      for (const [name, [lo, hi]] of Object.entries(ranges))
        values[name] = clamp(name, lo + (hi - lo) * c.rand());
      values.travel = clamp('travel', [0.25, 0.5, 0.8, 1.3][c.motion] * (0.85 + 0.3 * c.rand()));
      plate.settings = { source, values: { form: c.form, ...values, ...fixed?.[c.form], ...colorInputs(c.palette) } };
      const [target, swing, band, amount] = animate[c.motion];
      const base = values[target] ?? inputs.find((i) => i.NAME === target).DEFAULT;
      plate.tracks = [
        motionTrack(
          c,
          'engine.' + target,
          clamp(target, base - swing),
          clamp(target, base + swing),
          band,
          amount,
        ),
      ];
      return [plate];
    },
  };
}

export const collections = [
  flowBank({
    slug: 'ink-currents',
    title: 'Ink Currents',
    description:
      'Coloured dye is carried through a divergence-free stream field. Vortex pairs, shear layers, rising plumes and stirred basins each move it differently.',
    tags: ['fluid', 'advection', 'feedback', 'audio reactive', 'ISF'],
    forms: ['Twin vortices', 'Shear layer', 'Rising plume', 'Stirred basin'],
    kind: 'currents',
    source: currents,
    warmup: 48,
    ranges: {
      swirl: [0.6, 1.8],
      scale: [1.4, 4.2],
      inject: [0.35, 0.95],
      decay: [0.955, 0.99],
      origin: [0, 6.28],
    },
    animate: [
      ['swirl', 0.35, 'bass', 0.1],
      ['scale', 0.9, 'mid', 0.06],
      ['inject', 0.3, 'bass', 0.25],
      ['decay', 0.012, 'level', 0.08],
    ],
  }),
  flowBank({
    slug: 'feedback-halls',
    title: 'Feedback Halls',
    description:
      'A single outline is folded back into the previous frame until it recedes into corridors, spiralling naves, mirrored transepts and opening irises.',
    tags: ['feedback', 'tunnel', 'recursive', 'audio reactive', 'ISF'],
    forms: ['Square corridor', 'Spiral nave', 'Mirrored transept', 'Iris tunnel'],
    kind: 'halls',
    source: halls,
    warmup: 48,
    ranges: {
      zoom: [0.9, 0.97],
      twist: [-0.06, 0.06],
      decay: [0.84, 0.94],
      frame: [0.26, 0.42],
      weight: [0.6, 1.6],
    },
    animate: [
      ['frame', 0.05, 'bass', 0.1],
      ['twist', 0.05, 'mid', 0.06],
      ['zoom', 0.035, 'bass', 0.06],
      ['weight', 0.6, 'level', 0.2],
    ],
  }),
  flowBank({
    slug: 'lathe-forms',
    title: 'Lathe Forms',
    description:
      'Raymarched vessels, twisted prisms, linked rings and metaball clusters turn under a moving key light.',
    tags: ['3D', 'raymarching', 'sculpture', 'ISF'],
    forms: ['Turned vessel', 'Twisted prism', 'Linked rings', 'Metaball cluster'],
    kind: 'lathe',
    source: lathe,
    ranges: {
      twist: [-1.6, 1.6],
      swell: [0.2, 0.8],
      ridges: [3, 11],
      orbit: [0.1, 0.9],
      gloss: [0.2, 0.9],
    },
    animate: [
      ['swell', 0.18, 'bass', 0.2],
      ['orbit', 0.35, 'mid', 0.1],
      ['twist', 0.9, 'bass', 0.08],
      ['ridges', 3, 'level', 0.08],
    ],
  }),
  flowBank({
    slug: 'resonant-knots',
    title: 'Resonant Knots',
    description:
      'Torus knots, three-lobed windings, spherical roses and Lissajous loops are drawn in perspective. Every point bulges with its own spectrum band.',
    tags: ['audio reactive', 'spectrum', '3D', 'geometry', 'ISF'],
    forms: ['Torus knot', 'Trefoil winding', 'Spherical rose', 'Lissajous loop'],
    kind: 'knots',
    source: knots,
    ranges: {
      turns: [2, 6],
      reach: [0.25, 0.75],
      tilt: [-0.9, 0.9],
      weight: [0.7, 1.8],
      glow: [0.3, 1.1],
    },
    animate: [
      ['reach', 0.2, 'bass', 0.25],
      ['tilt', 0.4, 'mid', 0.06],
      ['glow', 0.35, 'bass', 0.2],
      ['weight', 0.6, 'treble', 0.15],
    ],
  }),
  flowBank({
    slug: 'cells-and-grain',
    title: 'Cells & Grain',
    description:
      'Procedural fields with no history: drifting Worley cells, layered simplex noise with contour lines, stacked ridgelines lifted by the spectrum and a shifting triangle mosaic.',
    tags: ['noise', 'cells', 'procedural', 'audio reactive', 'ISF'],
    forms: ['Worley cells', 'Simplex flow', 'Ridgelines', 'Triangle mosaic'],
    kind: 'grain',
    source: grain,
    ranges: {
      density: [4, 14],
      warp: [0.1, 0.9],
      edge: [0.3, 0.9],
      lift: [0.3, 1.1],
      glow: [0.2, 0.9],
    },
    animate: [
      ['warp', 0.25, 'bass', 0.15],
      ['density', 2.5, 'mid', 0.05],
      ['lift', 0.3, 'bass', 0.25],
      ['glow', 0.35, 'level', 0.2],
    ],
  }),
];
