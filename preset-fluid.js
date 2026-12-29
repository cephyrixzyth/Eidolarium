// Living Liquid: a simulated fluid that jets, drops and the spectrum push around.
import { between, integer, motionTrack, stops } from './preset-native-tools.js';

const NAMES = ['Meeting jets', 'Oil ring', 'Rising smoke', 'Spectrum fire'];
const FORMS = [
  { source: 'crossing', look: 'ink', swirl: [0.5, 1.1], thickness: [0, 0.12], fade: [0.22, 0.38], force: [0.8, 1.2], size: [0.04, 0.065], amount: [0.7, 1.1] },
  { source: 'ring', look: 'oil', swirl: [0.2, 0.6], thickness: [0.15, 0.4], fade: [0.3, 0.45], force: [0.7, 1.1], size: [0.03, 0.05], amount: [0.7, 1.1] },
  { source: 'fountain', look: 'smoke', swirl: [0.9, 1.6], thickness: [0, 0.05], fade: [0.32, 0.48], force: [0.6, 1], size: [0.035, 0.06], amount: [0.5, 0.9], lift: [0.15, 0.4] },
  { source: 'spectrum', look: 'fire', swirl: [0.9, 1.5], thickness: [0, 0.05], fade: [0.55, 0.75], force: [0.7, 1.1], size: [0.035, 0.055], amount: [0.7, 1.1], lift: [0.3, 0.55], open: true },
];
// What each motion moves: the control, how far each way, and how hard which band pushes it.
const MOVES = [
  ['drift', 0.3, 'level', 0.1],
  ['swirl', 0.5, 'mid', 0.15],
  ['force', 0.3, 'bass', 0.3],
  ['rate', 0.35, 'level', 0.2],
];
export const collections = [
  {
    slug: 'living-liquid',
    title: 'Living Liquid',
    description: 'A simulated fluid carries colour in swirls. Jets, a turning ring, smoke and fire each answer the music, and a hand or a camera can push them.',
    tags: ['fluid', 'liquid', 'smoke', 'fire', 'simulation', 'audio reactive'],
    forms: NAMES,
    engines: ['fluid'],
    warmup: 12,
    build(c) {
      const form = FORMS[c.form],
        layer = c.layer('fluid', NAMES[c.form]),
        s = layer.settings;
      for (const [key, v] of Object.entries(form)) s[key] = Array.isArray(v) ? between(c, ...v) : v;
      Object.assign(s, {
        seed: integer(c, 1, 65535),
        rate: between(c, ...[[0.6, 0.8], [0.8, 1], [0.9, 1.1], [1.2, 1.5]][c.motion]),
        drift: between(c, 0.1, 0.5),
        colours: between(c, 0.1, 0.6),
        response: between(c, 0.7, 1.2),
        palette: stops(c),
      });
      const [target, swing, band, amount] = MOVES[c.motion],
        top = { drift: 1, swirl: 2, force: 2, rate: 3 }[target];
      layer.tracks = [motionTrack(c, 'engine.' + target, Math.max(0.05, s[target] - swing), Math.min(top, s[target] + swing), band, amount)];
      return [layer];
    },
  },
];
