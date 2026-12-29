// Subtitle files as timed lines: SubRip (.srt), WebVTT (.vtt), Advanced SubStation (.ass,
// .ssa), YouTube (.sbv), MicroDVD (.sub) and TTML (.ttml, .dfxp). Pure and unit tested.
import { unescapeXml, within, xmlTree } from './xml-tree.js';

const TIME = '(?:(\\d{1,3}):)?(\\d{1,2}):(\\d{1,2})(?:[.,](\\d{1,3}))?';
const seconds = (h, m, s, f = '') => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + (f ? Number(f) / 10 ** f.length : 0);
const clean = (t) =>
  unescapeXml(t.replace(/<\/?[a-z][^>]*>|<\d[\d:.]*>/gi, '').replace(/\{\\[^}]*\}/g, ''))
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

function arrows(text) {
  const out = [],
    line = new RegExp('^\\s*' + TIME + '\\s*(?:-->|,)\\s*' + TIME + '(?:\\s.*)?$');
  let now = null;
  const rows = text.split('\n');
  rows.forEach((row, i) => {
    const m = line.exec(row);
    if (m) {
      now = { start: seconds(m[1], m[2], m[3], m[4]), end: seconds(m[5], m[6], m[7], m[8]), raw: [] };
      out.push(now);
    } else if (!row.trim()) now = null;
    // The number of the next subtitle, when the empty line before it is missing.
    else if (now && !(/^\s*\d+\s*$/.test(row) && line.test(rows[i + 1] || ''))) now.raw.push(row);
  });
  return out.map((c) => {
    const words = [...c.raw.join(' ').matchAll(new RegExp('<' + TIME + '>', 'g'))].length ? wordStamps(c) : null;
    return { start: c.start, end: c.end, text: clean(c.raw.join('\n')), ...(words && { words }) };
  });
}
// WebVTT can say when each word is spoken: Never <00:01.200>gonna <00:01.500>give
function wordStamps(c) {
  const out = [];
  let now = c.start;
  for (const [, h, m, s, f, words] of c.raw.join(' ').matchAll(new RegExp('<' + TIME + '>|([^<]+)|<[^>]*>', 'g')))
    if (words !== undefined) words.split(/\s+/).filter(Boolean).forEach(() => out.push(now));
    else if (s !== undefined) now = seconds(h, m, s, f);
  return out;
}
function substation(text) {
  const out = [];
  let fields = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'],
    events = false;
  for (const row of text.split('\n')) {
    if (/^\s*\[/.test(row)) events = /^\s*\[events\]/i.test(row);
    if (!events) continue;
    const format = /^\s*Format:\s*(.*)$/i.exec(row);
    if (format) fields = format[1].split(',').map((f) => f.trim().toLowerCase());
    const said = /^\s*Dialogue:\s*(.*)$/i.exec(row);
    if (!said) continue;
    const parts = said[1].split(','),
      last = fields.length - 1,
      at = (name) => parts[fields.indexOf(name)] || '',
      start = new RegExp('^\\s*' + TIME).exec(at('start')),
      end = new RegExp('^\\s*' + TIME).exec(at('end'));
    if (!start || !end) continue;
    const raw = parts.slice(last).join(',');
    // Drawings are not words.
    if (/\{[^}]*\\p[1-9]/.test(raw)) continue;
    const from = seconds(...start.slice(1)),
      words = sung(raw, from),
      shown = raw.replace(/\{[^}]*\}/g, '').replace(/\\h/g, ' ').split(/\\N|\\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
    out.push({ start: from, end: seconds(...end.slice(1)), text: shown, ...(words && { words }) });
  }
  return out;
}
// Karaoke marks in hundredths of a second: {\k20}Nev{\k30}er {\k40}gonna. A word starts with its first part.
function sung(raw, from) {
  if (!/\\k[fo]?\d/i.test(raw)) return null;
  const out = [];
  let now = from,
    long = 0,
    inWord = false;
  for (const [, tags, words] of raw.replace(/\\[Nnh]/g, ' ').matchAll(/\{([^}]*)\}|([^{]+)/g)) {
    if (words === undefined) {
      const k = /\\k[fo]?(\d+)/i.exec(tags);
      if (k) (now += long), (long = Number(k[1]) / 100);
      continue;
    }
    for (const c of words) {
      const space = /\s/.test(c);
      if (!space && !inWord) out.push(now);
      inWord = !space;
    }
  }
  return out;
}
function microDvd(text) {
  const rows = [...text.matchAll(/^\{(\d+)\}\{(\d+)\}(.*)$/gm)];
  // The first line may name the frame rate.
  const rate = rows[0]?.[1] === rows[0]?.[2] ? Number(rows[0][3]) : NaN,
    fps = rate > 1 && rate < 200 ? rate : 25;
  return rows.slice(rate > 1 ? 1 : 0).map((m) => ({ start: m[1] / fps, end: m[2] / fps, text: clean(m[3].replace(/\{[^}]*\}/g, '').replaceAll('|', '\n')) }));
}
function ttml(text) {
  const tree = xmlTree(text),
    tt = within(tree, 'tt')[0],
    fps = Number(tt?.attrs.frameRate) || 30,
    ticks = Number(tt?.attrs.tickRate) || 1;
  const at = (v) => {
    const clock = /^(\d+):(\d+):(\d+)(?:\.(\d+)|:(\d+))?$/.exec(v || '');
    if (clock) return seconds(clock[1], clock[2], clock[3], clock[4]) + (clock[5] ? clock[5] / fps : 0);
    const m = /^([\d.]+)(h|m|s|ms|f|t)$/.exec(v || '');
    return m ? Number(m[1]) * { h: 3600, m: 60, s: 1, ms: 0.001, f: 1 / fps, t: 1 / ticks }[m[2]] : NaN;
  };
  const words = (n) => (typeof n === 'string' ? n.replace(/\s+/g, ' ') : n.name === 'br' ? '\n' : n.nodes.map(words).join(''));
  return within(tree, 'p').map((p) => {
    const start = at(p.attrs.begin);
    return { start, end: p.attrs.end ? at(p.attrs.end) : start + at(p.attrs.dur), text: words(p).split('\n').map((l) => l.trim()).filter(Boolean).join('\n') };
  });
}

/** [{ start, end, text, words? }] in seconds and in order; empty when it is not a subtitle file. */
export function readSubtitles(source) {
  const text = String(source ?? '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const kind = /^\s*\[(script info|events|v4\+? styles)\]/im.test(text) ? substation : /<tt[\s:>]/.test(text.slice(0, 5000)) ? ttml : /^\{\d+\}\{\d+\}/m.test(text.slice(0, 2000)) ? microDvd : arrows;
  return kind(text)
    .filter((c) => c.text && c.start >= 0 && c.end > c.start)
    .sort((a, b) => a.start - b.start);
}
/** The same as timed lines for the text overlay: an empty line takes each subtitle away again. */
export function subtitleLines(cues) {
  const out = [];
  cues.forEach((c, i) => {
    const whole = c.words?.length === c.text.split(/\s+/).length;
    out.push({ time: c.start, text: c.text, words: whole ? c.words : null });
    if (!(cues[i + 1]?.start < c.end + 0.08)) out.push({ time: c.end, text: '', words: null });
  });
  return out;
}

const stamp = (t, dot) => {
  const ms = Math.max(0, Math.round(t * 1000)),
    two = (n) => String(n).padStart(2, '0');
  return two(Math.floor(ms / 3600000)) + ':' + two(Math.floor(ms / 60000) % 60) + ':' + two(Math.floor(ms / 1000) % 60) + dot + String(ms % 1000).padStart(3, '0');
};
/** Timed lines as .srt or .vtt. A line lasts until the next one, and at most `longest` seconds. */
export function writeSubtitles(lines, kind = 'srt', longest = 7) {
  const vtt = kind === 'vtt',
    out = [];
  lines.forEach((l, i) => {
    if (!l.text) return;
    const next = lines[i + 1];
    // An empty line is an end that was meant; without one a line does not stand for ever.
    const end = next ? (next.text ? Math.min(next.time, l.time + longest) : next.time) : l.time + Math.min(4, longest);
    const words = vtt ? l.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;') : l.text;
    out.push((vtt ? '' : out.length + 1 + '\n') + stamp(l.time, vtt ? '.' : ',') + ' --> ' + stamp(Math.max(end, l.time + 0.1), vtt ? '.' : ',') + '\n' + words);
  });
  return (vtt ? 'WEBVTT\n\n' : '') + out.join('\n\n') + '\n';
}
