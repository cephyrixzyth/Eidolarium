// Which word is sung right now, and what a mouth does to say it. The words come
// from timed lyrics, a karaoke song, or lines written in a face itself.

import { linesFromLrc } from './karaoke.js';

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const clamp = (v) => Math.max(0, Math.min(1, v));

/** The mouths that animators use: how far open, how wide, how round, teeth and tongue. */
export const MOUTHS = {
  rest: { open: 0, wide: 0.5, round: 0, teeth: 0, tongue: 0 },
  MBP: { open: 0, wide: 0.42, round: 0.1, teeth: 0, tongue: 0 },
  AI: { open: 1, wide: 0.72, round: 0.1, teeth: 0.8, tongue: 0.5 },
  E: { open: 0.5, wide: 1, round: 0, teeth: 1, tongue: 0.4 },
  O: { open: 0.8, wide: 0.3, round: 1, teeth: 0.2, tongue: 0.2 },
  U: { open: 0.42, wide: 0.12, round: 1, teeth: 0, tongue: 0.1 },
  WQ: { open: 0.2, wide: 0.02, round: 1, teeth: 0, tongue: 0 },
  FV: { open: 0.14, wide: 0.6, round: 0, teeth: 1, tongue: 0 },
  L: { open: 0.5, wide: 0.62, round: 0, teeth: 0.8, tongue: 1 },
  ETC: { open: 0.26, wide: 0.72, round: 0, teeth: 1, tongue: 0.2 },
};
const VOWELS = new Set(['AI', 'E', 'O', 'U']);
// By how it is written: right most of the time in most languages with these letters.
const SOUNDS = [
  [/^(oo|ou|ue|ui|uh|u|у|ю|ω|う|う)/, 'U'],
  [/^(oa|ow|oe|oi|oy|oh|o|au|aw|о|ё|ο|お)/, 'O'],
  [/^(ee|ea|ei|ey|ie|ij|e|i|y|е|э|и|ы|і|ї|й|ε|η|ι|い|え)/, 'E'],
  [/^(ai|ay|aa|ah|a|а|я|α|あ)/, 'AI'],
  [/^(ph|ff|f|vv|v|в|ф|φ|β)/, 'FV'],
  [/^(wh|w|qu|q)/, 'WQ'],
  [/^(sch|sh|tch|ch|zh|j|ш|щ|ж|ч)/, 'ETC'],
  [/^(th|ll|l|л|λ)/, 'L'],
  [/^(mm|m|bb|b|pp|p|б|п|м|μ|π)/, 'MBP'],
];
/** The mouths of one word or syllable, in order. */
export function mouthsOf(word) {
  let s = plain(word).replace(/[^\p{L}~]/gu, '');
  // An e at the end of a longer word is mostly silent.
  if (/[aiou][^aeiou\W]+e$/.test(s)) s = s.slice(0, -1);
  const out = [];
  while (s) {
    const rule = SOUNDS.find(([r]) => r.test(s)),
      size = rule ? rule[0].exec(s)[0].length : 1,
      // Other scripts: an open mouth for every sign, not always the same one.
      kind = rule ? rule[1] : s[0] === '~' ? 'AI' : /[a-zа-яα-ω]/.test(s[0]) ? 'ETC' : ['AI', 'O', 'E'][s.codePointAt(0) % 3];
    if (out.at(-1) !== kind) out.push(kind);
    s = s.slice(size);
  }
  return out.length ? out : ['rest'];
}
/** The mouth `into` (0 to 1) a word that takes `seconds`: { kind, and its numbers, on their way to the next }. */
export function mouthAt(word, into, seconds = 0.4) {
  const kinds = mouthsOf(word),
    vowels = kinds.filter((k) => VOWELS.has(k)).length,
    // Consonants are quick; a long note stays on its vowels.
    quick = Math.min(0.09, seconds / (kinds.length + vowels)),
    rest = seconds - quick * (kinds.length - vowels),
    times = kinds.map((k) => (vowels ? (VOWELS.has(k) ? rest / vowels : quick) : seconds / kinds.length));
  let at = clamp(into) * seconds,
    i = 0;
  while (i < kinds.length - 1 && at > times[i]) at -= times[i++];
  const a = MOUTHS[kinds[i]],
    next = MOUTHS[kinds[i + 1] || kinds[i]],
    room = Math.min(0.06, times[i] / 2),
    k = clamp((at - (times[i] - room)) / (room || 1));
  return { kind: kinds[i], ...Object.fromEntries(Object.keys(a).map((n) => [n, a[n] + (next[n] - a[n]) * k])) };
}

/** What is sung at `t` seconds: { word, into, seconds, line } or { word: '', line }. Lines as karaoke has them. */
export function sungAt(lines, t) {
  const line = lines.findLastIndex((l) => l.start <= t);
  if (line < 0) return { word: '', line };
  const p = lines[line].parts.find((x) => t >= x.t && t < x.t + x.d);
  return p ? { word: p.text.trim() || '~', into: (t - p.t) / p.d, seconds: p.d, line } : { word: '', line };
}

/** Lines written in a face: with times as in .lrc, or without, one after another. */
export function readLines(text) {
  if (!String(text).trim()) return [];
  try {
    return linesFromLrc(text).voices[0].lines;
  } catch {
    let at = 0.3;
    const stamped = [];
    for (const raw of String(text).split('\n')) {
      const words = raw.trim();
      if (!words) {
        at += 1; // an empty line is a pause
        continue;
      }
      stamped.push('[' + Math.floor(at / 60) + ':' + (at % 60).toFixed(2).padStart(5, '0') + ']' + words);
      at += spoken(words) + 0.7;
    }
    stamped.push('[' + Math.floor(at / 60) + ':' + (at % 60).toFixed(2).padStart(5, '0') + ']');
    return linesFromLrc(stamped.join('\n')).voices[0].lines;
  }
}
/** About how long it takes to say something, in seconds. */
export const spoken = (words) => Math.max(0.4, words.length * 0.075);
/** One line without times, said from `start`. */
export function sayLine(words, start, seconds = spoken(words)) {
  const list = words.split(/\s+/).filter(Boolean),
    total = list.reduce((n, w) => n + w.length + 1, 0);
  let at = start;
  const parts = list.map((w) => {
    const d = ((w.length + 1) / total) * seconds,
      p = { t: at, d, text: w };
    at += d;
    return p;
  });
  return { start, end: at, parts, text: words };
}
