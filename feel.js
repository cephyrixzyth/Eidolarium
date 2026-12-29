// What presets are like to watch, as measured by tools/measure-presets.cjs, and
// picking the ones that suit how loud and busy the music is now.
import { FEEL } from './preset-feel.js';

const MEASURES = ['bright', 'colour', 'detail', 'motion', 'react', 'flicker'];

/** The measures of a preset, 0 to 9 each, or null for anything that was not measured. */
export function feelOf(scene) {
  const at = scene?.index * MEASURES.length,
    digits = FEEL[scene?.bank]?.slice(at, at + MEASURES.length);
  if (digits?.length !== MEASURES.length) return null;
  return Object.fromEntries(MEASURES.map((name, i) => [name, Number(digits[i])]));
}

// The filters of the preset library: [id, label, test].
export const FEELS = [
  ['calm', 'Calm', (f) => f.motion <= 2],
  ['steady', 'Some movement', (f) => f.motion > 2 && f.motion < 7],
  ['busy', 'Busy', (f) => f.motion >= 7],
  ['dark', 'Dark', (f) => f.bright <= 2],
  ['bright', 'Bright', (f) => f.bright >= 7],
  ['muted', 'Muted colours', (f) => f.colour <= 2],
  ['vivid', 'Vivid colours', (f) => f.colour >= 7],
  ['plain', 'Large, plain shapes', (f) => f.detail <= 2],
  ['fine', 'Fine detail', (f) => f.detail >= 7],
  ['reacts', 'Answers strongly to sound', (f) => f.react >= 7],
  ['even', 'Even light, little flicker', (f) => f.flicker <= 2],
];
const tests = new Map(FEELS.map(([id, , test]) => [id, test]));
export function hasFeel(scene, id) {
  const f = tests.has(id) && feelOf(scene);
  return !!f && tests.get(id)(f);
}
/** A few words for a preset: "calm, dark, vivid". */
export function feelWords(scene) {
  const f = feelOf(scene);
  if (!f) return '';
  return [f.motion <= 2 ? 'calm' : f.motion >= 7 ? 'busy' : '', f.bright <= 2 ? 'dark' : f.bright >= 7 ? 'bright' : '',
    f.colour <= 2 ? 'muted' : f.colour >= 7 ? 'vivid' : '', f.react >= 7 ? 'answers strongly to sound' : ''].filter(Boolean).join(', ');
}

/** How much energy a preset shows, 0 to 1. */
export function sceneEnergy(scene) {
  const f = feelOf(scene);
  return f && (f.motion * 0.55 + f.react * 0.25 + f.bright * 0.2) / 9;
}

// The scenes of a pool that suit this much energy (0 to 1): the nearest fifth, and at
// least 12 while there are that many. The rank within the pool counts, so a pool of
// calm scenes still puts its liveliest on the loud parts. Scenes that were not
// measured sit in the middle.
export function suited(pool, energy) {
  if (pool.length < 3) return pool;
  const ranked = pool.map((scene) => ({ scene, e: sceneEnergy(scene) ?? 0.5 })).sort((a, b) => a.e - b.e);
  const count = Math.min(pool.length - 1, Math.max(Math.min(12, Math.ceil(pool.length / 3)), Math.round(pool.length / 5)));
  const from = Math.round(Math.min(1, Math.max(0, energy)) * (pool.length - count));
  const chosen = new Set(ranked.slice(from, from + count).map((r) => r.scene));
  return pool.filter((scene) => chosen.has(scene));
}

// How energetic the music is now, 0 to 1, against the last few minutes of it: the
// loudness of the last seconds, and how much the beat and the highs move in it.
export function createEnergy({ seconds = 4, memory = 180 } = {}) {
  let now = 0,
    low = null,
    high = null,
    before = null,
    last = null;
  return {
    push(audio, time) {
      const level = audio.level || 0;
      const dt = before === null ? 0 : Math.min(0.25, Math.max(0, time - before));
      before = time;
      const move = last === null || !dt ? 0 : Math.min(1, (Math.abs(audio.bass - last.bass) + Math.abs(audio.treble - last.treble)) / dt / 4);
      last = { bass: audio.bass || 0, treble: audio.treble || 0 };
      const raw = level * (0.7 + 0.3 * move);
      if (low === null) {
        now = low = high = raw;
        return;
      }
      now += (raw - now) * (1 - Math.exp(-dt / seconds));
      const slow = 1 - Math.exp(-dt / memory),
        fast = 1 - Math.exp(-dt / 2);
      low += (now - low) * (now < low ? fast : slow);
      high += (now - high) * (now > high ? fast : slow);
    },
    get value() {
      if (low === null || now < 0.01) return 0;
      // Music that has hardly changed so far is neither calm nor wild.
      const range = high - low,
        sure = Math.min(1, range / Math.max(0.04, high * 0.3));
      return 0.5 + (Math.min(1, Math.max(0, (now - low) / (range || 1))) - 0.5) * sure;
    },
  };
}
