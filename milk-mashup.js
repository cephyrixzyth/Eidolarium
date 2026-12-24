// MilkDrop mash-ups: a new preset with its motion from one preset, its shaders
// and its waves from others, and a turn of all its colours. Works on the .milk
// text, so the result opens, edits and exports like any preset. Pure.
import { codeBlock, param, putCode, putParam } from './milk-lab-format.js';
import { SLOTS } from './milk-more.js';

export const PARTS = [
  ['motion', 'Motion'],
  ['warp', 'Warp shader'],
  ['comp', 'Colour shader'],
  ['waves', 'Waves'],
  ['shapes', 'Shapes'],
];
const WAVE = /^(nWaveMode|bAdditiveWaves|bWaveDots|bWaveThick|bModWaveAlphaByVolume|bMaximizeWaveColor|fWaveAlpha|fWaveScale|fWaveSmoothing|fWaveParam|fModWaveAlpha(Start|End)|wave_[a-z]+|wavecode_\d+_\w+|wave_\d+_\w+)$/i;
const SHAPE = /^(shapecode_\d+_\w+|shape_\d+_\w+)$/i;
const WARP = /^(warp_\d+|PSVERSION_WARP)$/i;
const COMP = /^(comp_\d+|PSVERSION_COMP|fGammaAdj|fVideoEcho\w+|nVideoEcho\w+|bBrighten|bDarken|bSolarize|bInvert)$/i;
const HEAD = /^(MILKDROP_PRESET_VERSION|PSVERSION)$/i;

/** The part of a preset a line belongs to, or '' for the file's own lines. */
export function partOf(key) {
  return HEAD.test(key) ? '' : WAVE.test(key) ? 'waves' : SHAPE.test(key) ? 'shapes' : WARP.test(key) ? 'warp' : COMP.test(key) ? 'comp' : 'motion';
}
const lines = (source) => source.split(/\r?\n/).flatMap((line) => {
  const at = line.indexOf('=');
  return at > 0 && !/^\s*\[/.test(line) ? [[line.slice(0, at).trim(), line.slice(at + 1)]] : [];
});

/** sources: { motion, warp, comp, waves, shapes }, each a preset's text. */
export function mashUp(sources) {
  const body = PARTS.flatMap(([part]) => lines(sources[part]).filter(([key]) => partOf(key) === part));
  const version = (key, part) => {
    const v = Number(param(sources[part], key) ?? param(sources[part], 'PSVERSION') ?? 0);
    return Number.isFinite(v) ? v : 0;
  };
  // Without its own version line, a shader's version is that of the preset it came from.
  const warp = codeBlock(sources.warp, 'warp_') ? version('PSVERSION_WARP', 'warp') || 2 : 0,
    comp = codeBlock(sources.comp, 'comp_') ? version('PSVERSION_COMP', 'comp') || 2 : 0;
  const text = 'MILKDROP_PRESET_VERSION=201\nPSVERSION=' + Math.max(warp, comp) + '\nPSVERSION_WARP=' + warp + '\nPSVERSION_COMP=' + comp + '\n[preset00]\n' +
    body.filter(([key]) => !/^PSVERSION_/i.test(key)).map(([k, v]) => k + '=' + v).join('\n') + '\n';
  return text;
}

/** Which deck gives which part: random, but never all from the same one. */
export function randomParts(random = Math.random) {
  const pick = PARTS.map(() => (random() < 0.5 ? 0 : 1));
  if (pick.every((p) => p === pick[0])) pick[Math.floor(random() * pick.length)] ^= 1;
  return Object.fromEntries(PARTS.map(([id], i) => [id, pick[i]]));
}

// The turn of the hues as three rows of a matrix, keeping greys grey.
export function hueRows(turn) {
  const c = Math.cos(turn * 2 * Math.PI),
    s = Math.sin(turn * 2 * Math.PI) / Math.sqrt(3),
    k = (1 - c) / 3;
  return [[c + k, k - s, k + s], [k + s, c + k, k - s], [k - s, k + s, c + k]];
}
const SLOT_LIST = Array.from({ length: SLOTS }, (_, i) => i);
const COLOURS = [
  ['wave_r', 'wave_g', 'wave_b'],
  ['ob_r', 'ob_g', 'ob_b'],
  ['ib_r', 'ib_g', 'ib_b'],
  ['mv_r', 'mv_g', 'mv_b'],
  ...SLOT_LIST.map((i) => ['r', 'g', 'b'].map((c) => 'wavecode_' + i + '_' + c)),
  ...SLOT_LIST.flatMap((i) => [['r', 'g', 'b'], ['r2', 'g2', 'b2'], ['border_r', 'border_g', 'border_b']].map((set) => set.map((c) => 'shapecode_' + i + '_' + c))),
];
const MARK = '// turned colours';

/** Turns every colour of a preset by a share of the circle. */
export function turnColours(source, turn) {
  const comp = codeBlock(source, 'comp_');
  if (comp.trim()) {
    const end = comp.lastIndexOf('}');
    if (end > 0) {
      // The whole picture is turned at the end of the colour shader, on top of an earlier turn.
      const was = new RegExp('\\n?[^\\n]*' + MARK + ' ([0-9.]+)[^\\n]*\\n?').exec(comp);
      const total = ((was ? Number(was[1]) : 0) + turn) % 1;
      const plain = was ? comp.replace(was[0], '\n') : comp;
      const at = plain.lastIndexOf('}');
      const rows = hueRows(total).map((r) => 'dot(ret, float3(' + r.map((v) => v.toFixed(4)).join(', ') + '))');
      return putCode(source, 'comp_', plain.slice(0, at).trimEnd() + '\nret = float3(' + rows.join(', ') + '); ' + MARK + ' ' + total.toFixed(4) + '\n' + plain.slice(at));
    }
  }
  const rows = hueRows(turn);
  for (const keys of COLOURS) {
    const rgb = keys.map((k) => param(source, k));
    if (rgb.some((v) => v === undefined || !Number.isFinite(Number(v)))) continue;
    rows.forEach((r, i) => (source = putParam(source, keys[i], Math.min(1, Math.max(0, r[0] * rgb[0] + r[1] * rgb[1] + r[2] * rgb[2])).toFixed(5))));
  }
  return source;
}
