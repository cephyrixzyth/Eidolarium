// Settings and timing of the Animated 3D model layer (figure-lab.js draws it).
// Pure functions.
import { targets, validateOptions } from './lab-form.js';

export const figureDefaults = {
  file: null, sky: null, skyShown: false, move: '', pace: 'clock', beats: 4, speed: 1, change: 0, blend: 1, pingpong: false, still: false,
  puppet: 'none', puppetBody: true, puppetLegs: false, puppetMirror: true, puppetTalk: 1, puppetSteady: 0.35,
  look: 'own', colorA: '#e8edf0', colorB: '#58d6c9', lightColor: '#ffffff', light: 1, lightTurn: 35, room: 0.6,
  view: 'fit', size: 0.9, lens: 35, turnX: 0, turnY: 0, turnZ: 0, spinY: 0, swing: false,
  arrange: 'one', copies: 5, spacing: 1.2, response: 0.2, morph: '', morphBand: 'mid', morphAmount: 1,
};
export const figureLimits = {
  beats: [1, 64, 1], speed: [-4, 4, 0.01], change: [0, 128, 1], blend: [0, 8, 0.1], light: [0, 4, 0.01], lightTurn: [-180, 180, 1], room: [0, 2, 0.01],
  size: [0.1, 4, 0.01], lens: [10, 100, 1], turnX: [-180, 180, 1], turnY: [-180, 180, 1], turnZ: [-180, 180, 1], spinY: [-360, 360, 1],
  copies: [2, 24, 1], spacing: [0.2, 4, 0.05], response: [0, 1, 0.01], morphAmount: [0, 1, 0.01],
  puppetTalk: [0, 3, 0.01], puppetSteady: [0, 1, 0.01],
};
export const PUPPETS = { none: 'The animations in the file', camera: 'You, through the camera', voice: 'You, the mouth by the sound', sound: 'Itself: it looks about and speaks with the sound' };
export const FIGURE_LOOKS = { own: 'The model’s own', clay: 'Matte', metal: 'Metal', wire: 'Glowing wires', picture: 'The layers below' };
export const MORPH_BANDS = { none: 'Nothing', level: 'Loudness', bass: 'Bass', mid: 'Middle', treble: 'Treble' };
const choices = {
  pace: ['clock', 'beat'], look: Object.keys(FIGURE_LOOKS), view: ['fit', 'bust', 'file'], puppet: ['none', 'camera', 'voice', 'sound'], arrange: ['one', 'ring', 'row', 'grid', 'tunnel'], morphBand: Object.keys(MORPH_BANDS),
};
export const figureMotion = targets(
  { size: 'Size', turnX: 'Tilt', turnY: 'Turn', turnZ: 'Roll', speed: 'Speed', light: 'Light', lightTurn: 'Light direction', spacing: 'Spacing', morphAmount: 'Shape amount' },
  figureLimits,
  figureDefaults,
);
const COLOR = /^#[0-9a-f]{6}$/i;
const names = (list, most) => {
  if (!Array.isArray(list) || list.length > most || list.some((n) => typeof n !== 'string' || !n || n.length > 100)) throw new Error('Damaged 3D model details.');
  return [...list];
};
/** A stored file as a layer keeps it: { name, hash, bytes }. */
export function cleanFile(file) {
  if (!file) return null;
  if (typeof file.name !== 'string' || !file.name.trim() || file.name.length > 128 || !/^[0-9a-f]{64}$/.test(file.hash) || !Number.isSafeInteger(file.bytes) || file.bytes < 1) throw new Error('Damaged file details.');
  return { name: file.name, hash: file.hash, bytes: file.bytes };
}
export function validateFigure(value) {
  const s = validateOptions(value, figureDefaults, figureLimits, choices, ['pingpong', 'still', 'swing', 'skyShown', 'puppetBody', 'puppetLegs', 'puppetMirror']);
  for (const k of ['colorA', 'colorB', 'lightColor']) if (!COLOR.test((s[k] = value[k] ?? figureDefaults[k]))) throw new Error('Choose a colour.');
  // moves and shapes: the names of its animations and of its morph targets.
  s.file = value.file ? { ...cleanFile(value.file), moves: names(value.file.moves ?? [], 400), shapes: names(value.file.shapes ?? [], 400) } : null;
  s.sky = cleanFile(value.sky);
  // A choice the file does not have (another file was opened) falls back.
  s.move = s.file?.moves.includes(value.move) || value.move === '-' ? value.move : '';
  s.morph = s.file?.shapes.includes(value.morph) ? value.morph : '';
  return s;
}

/** Runs the animation clock: steady at any speed, and right after a jump. */
export function createPace() {
  let last = null,
    phase = 0;
  return (t, speed) => {
    const dt = last === null ? Infinity : t - last;
    phase = dt < 0 || dt > 1 ? t * speed : phase + dt * speed;
    last = t;
    return phase;
  };
}
/** Where in an animation of `length` seconds to be. */
export function moveTime(length, { pace, beats, pingpong }, phase, beat) {
  if (!(length > 0)) return 0;
  // On the beat, one pass takes a whole number of beats, whatever its length.
  const turns = pace === 'beat' ? beat / beats : phase / length;
  const f = turns - Math.floor(turns);
  if (!pingpong) return f * length;
  return (Math.floor(turns) % 2 ? 1 - f : f) * length;
}
/** Which animations play, and how strongly: [{ move, weight }]. */
export function moveMix(s, beat) {
  const { moves } = s.file || { moves: [] };
  if (!moves.length || s.move === '-') return [];
  const first = Math.max(0, moves.indexOf(s.move));
  if (!s.change || moves.length < 2) return [{ move: moves[first], weight: 1 }];
  const turn = Math.floor(beat / s.change),
    into = beat - turn * s.change,
    at = (k) => moves[(((first + k) % moves.length) + moves.length) % moves.length],
    blend = Math.min(s.blend, s.change);
  const k = blend && turn > 0 ? Math.min(1, into / blend) : 1,
    weight = k * k * (3 - 2 * k);
  return [...(weight < 1 ? [{ move: at(turn - 1), weight: 1 - weight }] : []), { move: at(turn), weight }];
}
