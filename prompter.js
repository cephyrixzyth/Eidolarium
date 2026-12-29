// The teleprompter: a script on the stage display that moves along with the speaker
// (speech.js), at a steady pace, or by hand. Pure; the panel is in prompter-ui.js.
import { validateLang } from './languages.js';

export const MAX_SCRIPT = 60_000;
export const PROMPTER_MODES = [
  ['listen', 'Follows the speaker'],
  ['steady', 'Steady pace'],
  ['hand', 'By hand'],
];
const within = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function validatePrompter(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    script: typeof p.script === 'string' ? p.script.replace(/\r\n?/g, '\n').slice(0, MAX_SCRIPT) : '',
    mode: PROMPTER_MODES.some(([v]) => v === p.mode) ? p.mode : 'listen',
    pace: Math.round(within(p.pace, 40, 300, 130)),
    size: Math.round(within(p.size, 4, 20, 9) * 10) / 10,
    mirror: p.mirror === true,
    lang: validateLang(p.lang),
  };
}
export const usesPrompter = (p) => !!p.script.trim();

// Scripts without spaces between words are followed letter by letter.
const WORD = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]|[\p{L}\p{N}](?:[\p{L}\p{N}\p{M}'’]*[\p{L}\p{N}\p{M}])?/gu;
const plain = (w) => w.normalize('NFKD').replace(/[\p{M}'’]/gu, '').toLowerCase();
export const wordsOf = (text) => (String(text).match(WORD) || []).map(plain);

/** The script as lines, with the spoken words in one row. Lines that start with # are
 *  headings, and what stands in [square brackets] is a note: neither is spoken. */
export function readScript(text) {
  const words = [],
    lines = [],
    headings = [];
  for (const raw of String(text).split('\n')) {
    const heading = /^\s*#+\s*(.*)$/.exec(raw);
    if (heading) {
      headings.push({ name: heading[1].trim(), at: words.length });
      lines.push({ heading: heading[1].trim(), at: words.length, parts: [] });
      continue;
    }
    const parts = [];
    const at = words.length;
    for (const piece of raw.split(/(\[[^\]]*\])/)) {
      if (!piece) continue;
      if (/^\[[^\]]*\]$/.test(piece)) {
        parts.push({ text: piece.slice(1, -1), note: true });
        continue;
      }
      // A part is a word with the spaces and marks around it, so the text stays whole.
      let from = 0;
      const found = [...piece.matchAll(WORD)];
      found.forEach((m, i) => {
        const to = i + 1 < found.length ? m.index + m[0].length + /^\S*\s*/.exec(piece.slice(m.index + m[0].length, found[i + 1].index))[0].length : piece.length;
        parts.push({ text: piece.slice(from, to), word: words.length });
        words.push(plain(m[0]));
        from = to;
      });
      if (!found.length) parts.push({ text: piece });
    }
    lines.push({ at, parts });
  }
  return { words, lines, headings };
}

/** How alike two words are, 0 to 1: recognisers get endings and spelling wrong. */
function alike(a, b) {
  if (a === b) return 1;
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 2) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  const off = row[b.length] / Math.max(a.length, b.length);
  return off <= 0.34 ? 1 - off : 0;
}
const TAIL = 7; // the words last heard that are looked for

/** Where the speaker is after `heard`: the number of words said, starting from `at`.
 *  Small steps need little proof, a jump to another part of the script needs much. */
export function placeInScript(words, at, heard) {
  const tail = heard.slice(-TAIL);
  if (!tail.length || !words.length) return at;
  let best = at,
    bestScore = 0;
  for (let end = 1; end <= words.length; end++) {
    const far = end - at;
    // The last word heard has to be here, or the one before it when the last was misheard.
    let k = tail.length - 1;
    if (!alike(tail[k], words[end - 1])) {
      if (k < 2 || far < -10 || far > 30 || !alike(tail[--k], words[end - 1])) continue;
    }
    let sum = 0,
      count = 0,
      w = end - 1;
    for (; k >= 0 && w >= 0; k--) {
      // Up to two words of the script may have been skipped or misheard.
      let hit = -1;
      for (let s = 0; s <= 2 && w - s >= 0; s++)
        if (alike(tail[k], words[w - s])) {
          hit = w - s;
          break;
        }
      if (hit < 0) continue;
      sum += alike(tail[k], words[hit]) - (w - hit) * 0.15;
      count++;
      w = hit - 1;
    }
    const need = far === 0 ? 1 : far > 0 && far <= 2 ? 1 : far > 0 && far <= 12 ? 2 : far >= -10 && far <= 40 ? 3 : 5;
    if (count < Math.min(need, words.length) || (count < need && far > 12)) continue;
    const score = sum - Math.min(3, Math.abs(far) / 25) - (far < 0 ? 0.6 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = end;
    }
  }
  return best;
}

/** The running teleprompter. `at` counts the words that were said. */
export function createPrompter({ now = () => performance.now(), onChange = () => {} } = {}) {
  let p = validatePrompter(null),
    script = readScript(''),
    at = 0,
    on = false,
    last = 0,
    moved = 0;
  const go = (to) => {
    const next = Math.min(script.words.length, Math.max(0, to));
    if (next === at) return;
    at = next;
    moved = now();
    onChange();
  };
  const api = {
    set(next) {
      if (next.script !== p.script) {
        // Keeps the place when something before or after it was changed.
        const old = script.words,
          fresh = readScript(next.script);
        let same = 0;
        while (same < old.length && same < fresh.words.length && old[same] === fresh.words[same]) same++;
        if (same < Math.floor(at)) at = Math.max(same, fresh.words.length - (old.length - Math.floor(at)));
        script = fresh;
        at = Math.min(at, script.words.length);
      }
      p = next;
      onChange();
    },
    get script() {
      return script;
    },
    get at() {
      return Math.floor(at);
    },
    get on() {
      return on;
    },
    /** Nothing was recognised for a while although it listens. */
    get waiting() {
      return on && p.mode === 'listen' && now() - moved > 4000;
    },
    run(next = !on) {
      if (next === on) return;
      if (next && at >= script.words.length) at = 0;
      on = next;
      last = moved = now();
      onChange();
    },
    go,
    /** By lines (of the script, as typed), for a pedal or a key. */
    step(by) {
      const starts = [...new Set(script.lines.filter((l) => l.parts.some((x) => x.word !== undefined)).map((l) => l.at))];
      const here = starts.findLastIndex((s) => s <= at);
      go(by < 0 && at > starts[here] ? starts[here] : (starts[here + by] ?? (by > 0 ? script.words.length : 0)));
    },
    /** To a heading by its name or number. */
    section(name) {
      const wanted = name.trim().toLowerCase(),
        found = script.headings.find((h) => h.name.toLowerCase() === wanted) || script.headings.find((h) => h.name.toLowerCase().startsWith(wanted)) || (/^\d+$/.test(wanted) && script.headings[wanted - 1]);
      if (!found) return false;
      go(found.at);
      return true;
    },
    hear(text) {
      if (on && p.mode === 'listen') go(placeInScript(script.words, Math.floor(at), wordsOf(text)));
    },
    tick() {
      const t = now(),
        dt = Math.min(1, (t - last) / 1000);
      last = t;
      if (!on || p.mode !== 'steady') return;
      const before = Math.floor(at);
      at = Math.min(script.words.length, at + (p.pace / 60) * dt);
      if (at >= script.words.length) api.run(false);
      else if (Math.floor(at) !== before) onChange();
    },
    /** What a cue can ask: start, stop, top, next, back, or the name of a heading. */
    order(command) {
      const c = command.trim().toLowerCase();
      if (c === 'start') api.run(true);
      else if (c === 'stop') api.run(false);
      else if (c === 'top') go(0);
      else if (c === 'next' || c === 'back') api.step(c === 'next' ? 1 : -1);
      else if (!api.section(command)) return 'The script has no part called ' + command + '.';
      return '';
    },
    /** What the stage display needs. */
    state: () => (usesPrompter(p) ? { at: Math.floor(at), on, waits: api.waiting || undefined, pace: p.mode === 'steady' && on ? p.pace : 0, size: p.size, mirror: p.mirror || undefined } : null),
  };
  return api;
}
