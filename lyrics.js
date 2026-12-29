// Timed lyrics: .lrc files, the line and word for a moment, lookup on LRCLIB
// and the lyrics kept on this computer. Pure logic; the panel is in
// text-overlay-ui.js.
import { trackKey } from './now-playing.js';

export const MAX_LYRIC_LINES = 6000;
export const MAX_LYRICS = 400000; // characters of one song, or of the subtitles of a film
export const LYRIC_CLOCKS = [
  ['off', 'By hand'],
  ['track', 'The audio file that plays'],
  ['player', 'This computer’s media player'],
  ['cues', 'The cue list or its song'],
  ['watch', 'A stopwatch, started by hand'],
];
const STAMP = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const seconds = (m, s, f = '') => Number(m) * 60 + Number(s) + (f ? Number(f) / 10 ** f.length : 0);
const wordsOf = (text) => text.split(/\s+/).filter(Boolean);

// Reads .lrc text: several stamps before one line, [offset:] in ms, and word
// stamps such as <00:12.50>. \N starts a second row, as in subtitle files.
// Returns { lines, title, artist }. A line is
// { time, text, words } where words holds the start of each word, or is null.
export function parseLrc(source) {
  const out = { lines: [], title: '', artist: '' };
  let offset = 0;
  for (const raw of String(source ?? '').slice(0, MAX_LYRICS).split(/\r\n|\r|\n/)) {
    const line = raw.replace(/^\ufeff/, '').trim();
    const tag = /^\[(ti|ar|offset):(.*)\]$/i.exec(line);
    if (tag) {
      const value = tag[2].trim();
      if (/^ti$/i.test(tag[1])) out.title = value.slice(0, 300);
      else if (/^ar$/i.test(tag[1])) out.artist = value.slice(0, 300);
      else offset = Number(value) / 1000 || 0;
      continue;
    }
    const times = [];
    let at = 0;
    for (const m of line.matchAll(STAMP)) {
      if (line.slice(at, m.index).trim()) break;
      times.push(seconds(m[1], m[2], m[3]));
      at = m.index + m[0].length;
    }
    if (!times.length) continue;
    const rest = line.slice(at);
    const text = rest.replace(WORD, ' ').replace(/\s+/g, ' ').replace(/ ?\\N ?/g, '\n').trim().slice(0, 400);
    const words = wordTimes(rest.replaceAll('\\N', ' '), times[0]);
    for (const time of times) {
      if (out.lines.length >= MAX_LYRIC_LINES) break;
      // Word stamps are absolute, so a repeated line moves them along with it.
      out.lines.push({ time, text, words: words && words.map((w) => w + time - times[0]) });
    }
  }
  // A positive offset shows the words sooner.
  for (const l of out.lines) {
    l.time = Math.max(0, l.time - offset);
    l.words = l.words && l.words.map((w) => Math.max(0, w - offset));
  }
  out.lines.sort((a, b) => a.time - b.time);
  return out;
}
function wordTimes(rest, start) {
  const times = [];
  let at = 0,
    now = start,
    stamped = false;
  const add = (part) => wordsOf(part).forEach(() => times.push(now));
  for (const m of rest.matchAll(WORD)) {
    add(rest.slice(at, m.index));
    now = seconds(m[1], m[2], m[3]);
    at = m.index + m[0].length;
    stamped = true;
  }
  add(rest.slice(at));
  return stamped && times.length ? times : null;
}
export const isTimed = (source) => parseLrc(source).lines.length > 0;

const stamp = (t) => {
  const hundredths = Math.max(0, Math.round(t * 100));
  const pad = (n) => String(n).padStart(2, '0');
  return pad(Math.floor(hundredths / 6000)) + ':' + pad(Math.floor(hundredths / 100) % 60) + '.' + pad(hundredths % 100);
};
export function writeLrc(lines, { title = '', artist = '' } = {}) {
  const head = [title && '[ti:' + title + ']', artist && '[ar:' + artist + ']'].filter(Boolean);
  return [
    ...head,
    ...lines.map((l) => {
      const parts = wordsOf(l.text);
      const text = l.words?.length === parts.length ? parts.map((w, i) => '<' + stamp(l.words[i]) + '>' + w).join(' ') : l.text;
      return '[' + stamp(l.time) + ']' + text.replaceAll('\n', '\\N');
    }),
  ].join('\n');
}

// The line being sung at `t` seconds, or -1 before the first one.
export function lineAt(lines, t) {
  let lo = 0,
    hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
// How many words of line i have been reached. Without word stamps the words are
// spread by their length over the line, at a singing pace of at most 0.6 s each.
export function wordsLit(lines, i, t) {
  const line = lines[i];
  if (!line?.text) return 0;
  if (line.words) return line.words.filter((w) => w <= t).length;
  const words = wordsOf(line.text);
  const room = (lines[i + 1]?.time ?? Infinity) - line.time;
  const span = Math.min(room * 0.9, words.length * 0.6);
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  let before = 0,
    lit = 0;
  for (const w of words) {
    if (line.time + (before / total) * span > t) break;
    lit++;
    before += w.length + 1;
  }
  return lit;
}
// The next line with words in it after line i.
export const nextLine = (lines, i) => lines.slice(i + 1).find((l) => l.text)?.text || '';

// ── Lookup ──
export const LRCLIB = 'https://lrclib.net/api/search';
const plain = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
// "Song - Remastered 2011" and "Song (feat. X)" are the same song in a lyrics
// library. A remix or live take is not: its lines come at other times.
export function plainTitle(title) {
  const cut = String(title ?? '')
    .replace(/\s*[([][^)\]]*\b(feat|ft|featuring|remaster(ed)?|official|video|audio|lyrics?)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+[^-]*\bremaster(ed)?\b.*$/i, '')
    .trim();
  return cut || String(title ?? '').trim();
}
// The best answer for a track: timed words first, then the closest length.
// Another title or artist does not count, nor a length that is far off.
export function pickLyrics(results, track, duration = 0) {
  const title = plain(plainTitle(track.title)),
    artist = plain(track.artist);
  let best = null,
    score = -Infinity;
  for (const r of Array.isArray(results) ? results : []) {
    if (!r || typeof r !== 'object' || plain(plainTitle(r.trackName)) !== title) continue;
    const by = plain(r.artistName);
    if (artist && by !== artist && !by.includes(artist) && !artist.includes(by)) continue;
    const timed = typeof r.syncedLyrics === 'string' && isTimed(r.syncedLyrics);
    if (!timed && typeof r.plainLyrics !== 'string') continue;
    const off = duration > 0 && r.duration > 0 ? Math.abs(r.duration - duration) : 5;
    const value = (timed ? 100 : 0) - off - (timed && off > 8 ? 60 : 0) + (by === artist ? 3 : 0);
    if (value > score) {
      score = value;
      best = { text: (timed ? r.syncedLyrics : r.plainLyrics).slice(0, MAX_LYRICS), timed, off: duration > 0 ? off : null, title: String(r.trackName), artist: String(r.artistName || '') };
    }
  }
  return best;
}
export async function findLyrics(track, duration = 0, fetchImpl = (...a) => fetch(...a)) {
  const query = new URLSearchParams({ track_name: plainTitle(track.title) });
  if (track.artist) query.set('artist_name', track.artist);
  const r = await fetchImpl(LRCLIB + '?' + query, { headers: { 'Lrclib-Client': 'Eidolarium (https://github.com/cephyrixzyth/Eidolarium)' }, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (r.status === 429) throw new Error('LRCLIB asks for a pause. Try again in a minute.');
  if (!r.ok) throw new Error('LRCLIB answered with error ' + r.status + '.');
  return pickLyrics(await r.json(), track, duration);
}

// ── Kept on this computer ──
// Lyrics by track, the most recently used first. They stay out of the show
// file: most lyrics belong to someone, and shows get passed on.
export const LYRICS_KEY = 'eidolarium.lyrics.v1';
const MAX_SONGS = 300,
  MAX_KEPT = 1500000;
export function createLyricStore(storage) {
  const read = () => {
    try {
      const list = JSON.parse(storage.getItem(LYRICS_KEY) || '[]');
      return Array.isArray(list) ? list.filter((e) => typeof e?.key === 'string' && typeof e.text === 'string') : [];
    } catch {
      return [];
    }
  };
  return {
    get(track) {
      const e = read().find((x) => x.key === trackKey(track));
      return e ? { text: e.text, nudge: Number.isFinite(e.nudge) ? e.nudge : 0 } : null;
    },
    // False when the browser would not store it.
    put(track, text, nudge = 0) {
      const key = trackKey(track);
      if (!key.trim()) return true;
      const list = read().filter((e) => e.key !== key);
      if (text.trim()) list.unshift({ key, text: text.slice(0, MAX_LYRICS), nudge });
      let size = 0;
      const kept = list.slice(0, MAX_SONGS).filter((e) => (size += e.text.length) <= MAX_KEPT);
      try {
        storage.setItem(LYRICS_KEY, JSON.stringify(kept));
        return true;
      } catch {
        return false;
      }
    },
  };
}

// ── The player's place in the song ──
// Readings come every second or two and a little uneven. Between them the
// clock runs on; it only jumps when a reading is clearly somewhere else.
export function createPlayerClock(jump = 0.7) {
  let at = null, // song position at `since`
    since = 0,
    playing = false;
  const now = (stamp) => (at === null ? null : at + (playing ? (stamp - since) / 1000 : 0));
  return {
    // `position` is in seconds, `age` how old the reading is; stamp in ms.
    read(position, isPlaying, stamp, age = 0) {
      if (!Number.isFinite(position)) {
        at = null;
        return;
      }
      const real = position + (isPlaying ? age : 0),
        mine = now(stamp);
      const off = mine === null || isPlaying !== playing ? Infinity : real - mine;
      at = Math.abs(off) > jump ? real : mine + off * 0.2;
      since = stamp;
      playing = isPlaying;
    },
    now,
    clear: () => (at = null),
  };
}
