// Karaoke: reads CD+G and UltraStar songs, keeps the singers' queue fair, and
// hears how well a voice follows the notes. Pure logic; karaoke-ui.js has the
// panel, karaoke-draw.js the picture and karaoke-store.js the songbook.
import { parseLrc } from './lyrics.js';

const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));

// ---- CD+G: pictures of 300 × 216 in 16 colours, sent as 300 small packets a second ----

export const CDG_WIDTH = 300,
  CDG_HEIGHT = 216;
const PACKETS = 300; // a second
export const isCdg = (bytes) => {
  // Some files begin with empty packets, so any of the first thousand counts.
  for (let i = 0; i + 24 <= Math.min(bytes.length, 24000); i += 24) if ((bytes[i] & 63) === 9) return true;
  return false;
};
/** Plays a .cdg file: to(seconds) brings `pixels` (one colour number each) and `colours` up to that moment. */
export function createCdg(bytes) {
  const total = Math.floor(bytes.length / 24),
    pixels = new Uint8Array(CDG_WIDTH * CDG_HEIGHT),
    colours = Array.from({ length: 16 }, () => [0, 0, 0]);
  let at = 0,
    shift = [0, 0],
    background = 0,
    changed = true;
  function begin() {
    at = 0;
    pixels.fill(0);
    for (const c of colours) c.fill(0);
    shift = [0, 0];
    background = 0;
    changed = true;
  }
  function tile(d, xor) {
    const [c0, c1] = [d[0] & 15, d[1] & 15],
      row = (d[2] & 31) * 12,
      column = (d[3] & 63) * 6;
    if (row > CDG_HEIGHT - 12 || column > CDG_WIDTH - 6) return;
    for (let y = 0; y < 12; y++)
      for (let x = 0; x < 6; x++) {
        const i = (row + y) * CDG_WIDTH + column + x,
          c = (d[4 + y] >> (5 - x)) & 1 ? c1 : c0;
        pixels[i] = xor ? pixels[i] ^ c : c;
      }
  }
  function scroll(d, copy) {
    const [h, v] = [d[1] & 63, d[2] & 63],
      dx = [0, 6, -6][h >> 4] || 0,
      dy = [0, 12, -12][v >> 4] || 0,
      fill = d[0] & 15;
    shift = [Math.min(5, h & 7), Math.min(11, v & 15)];
    if (!dx && !dy) return;
    const before = pixels.slice();
    for (let y = 0; y < CDG_HEIGHT; y++)
      for (let x = 0; x < CDG_WIDTH; x++) {
        let [fx, fy] = [x - dx, y - dy];
        const out = fx < 0 || fy < 0 || fx >= CDG_WIDTH || fy >= CDG_HEIGHT;
        if (out && copy) [fx, fy] = [(fx + CDG_WIDTH) % CDG_WIDTH, (fy + CDG_HEIGHT) % CDG_HEIGHT];
        pixels[y * CDG_WIDTH + x] = out && !copy ? fill : before[fy * CDG_WIDTH + fx];
      }
  }
  function step(i) {
    const p = i * 24;
    if ((bytes[p] & 63) !== 9) return;
    const d = bytes.subarray(p + 4, p + 20);
    switch (bytes[p + 1] & 63) {
      case 1: // clear; it is sent several times for safety
        if (!(d[1] & 15)) {
          pixels.fill(d[0] & 15);
          background = d[0] & 15;
        }
        break;
      case 2:
        for (let y = 0; y < CDG_HEIGHT; y++) for (let x = 0; x < CDG_WIDTH; x++) if (x < 6 || x >= 294 || y < 12 || y >= 204) pixels[y * CDG_WIDTH + x] = d[0] & 15;
        break;
      case 6:
        tile(d, false);
        break;
      case 38:
        tile(d, true);
        break;
      case 20:
        scroll(d, false);
        break;
      case 24:
        scroll(d, true);
        break;
      case 30:
      case 31: {
        const from = (bytes[p + 1] & 63) === 30 ? 0 : 8;
        for (let k = 0; k < 8; k++) {
          const [a, b] = [d[k * 2] & 63, d[k * 2 + 1] & 63];
          colours[from + k] = [a >> 2, ((a & 3) << 2) | (b >> 4), b & 15].map((v) => v * 17);
        }
        break;
      }
      default:
        return;
    }
    changed = true;
  }
  return {
    pixels,
    seconds: total / PACKETS,
    get colours() {
      return colours;
    },
    get shift() {
      return shift;
    },
    get background() {
      return background;
    },
    /** True when the picture is another one than at the last call. */
    to(seconds) {
      const want = clamp(Math.floor(seconds * PACKETS), 0, total);
      if (want < at) begin();
      while (at < want) step(at++);
      const was = changed;
      changed = false;
      return was;
    },
  };
}

// ---- UltraStar and .lrc: lines of syllables, with notes where the file has them ----

const number = (v) => Number(String(v ?? '').trim().replace(',', '.'));
/** Reads an UltraStar .txt. Returns { title, artist, language, year, audio, video, cover, videoGap, start, end, voices: [{ name, lines }] }. */
export function parseUltraStar(source) {
  const head = {},
    voices = [];
  let voice = null,
    line = null,
    offset = 0;
  const rows = String(source).replace(/^\ufeff/, '').split(/\r\n|\r|\n/);
  const singer = (n) => (voices[n] ||= { name: '', lines: [] });
  for (const raw of rows) {
    if (!raw.trim()) continue;
    const tag = /^#([A-Z0-9]+):(.*)$/i.exec(raw);
    if (tag) {
      head[tag[1].toUpperCase()] = tag[2].trim();
      continue;
    }
    const part = /^P\s*([1-9])\s*$/i.exec(raw);
    if (part) {
      voice = singer(Number(part[1]) - 1);
      line = null;
      offset = 0;
      continue;
    }
    if (/^E\s*$/.test(raw)) {
      line = null;
      if (voices.length < 2) break;
      continue;
    }
    voice ||= singer(0);
    const end = /^-\s*(-?\d+)(?:\s+(-?\d+))?/.exec(raw);
    if (end) {
      if (/^yes$/i.test(head.RELATIVE || '')) offset += Number(end[2] ?? end[1]);
      line = null;
      continue;
    }
    // One space parts the pitch from the syllable; any more belong to the word.
    const n = /^([:*FRG])\s*(-?\d+)\s+(\d+)\s+(-?\d+)(?: (.*))?$/i.exec(raw);
    if (!n) continue;
    if (!line) voice.lines.push((line = []));
    line.push({ kind: { ':': 'note', '*': 'gold', f: 'free', r: 'rap', g: 'rapgold' }[n[1].toLowerCase()], beat: Number(n[2]) + offset, beats: Number(n[3]), pitch: Number(n[4]) + 60, text: n[5] ?? '' });
  }
  const bpm = number(head.BPM);
  if (!(bpm > 0) || !voices.some((v) => v?.lines.length)) throw new Error('That is not an UltraStar song.');
  const beat = 15 / bpm, // the file counts quarters of a beat
    gap = (number(head.GAP) || 0) / 1000;
  const out = voices.filter(Boolean).map((v, i) => ({
    name: head['P' + (i + 1)] || head['DUETSINGERP' + (i + 1)] || '',
    lines: v.lines.map((notes) => finish(notes.map(({ beat: b, beats, ...n }) => ({ ...n, t: gap + b * beat, d: beats * beat })))).sort((a, b) => a.start - b.start),
  }));
  return {
    title: head.TITLE || '', artist: head.ARTIST || '', language: head.LANGUAGE || '', year: number(head.YEAR) || 0,
    audio: head.AUDIO || head.MP3 || '', video: head.VIDEO || '', cover: head.COVER || '', videoGap: number(head.VIDEOGAP) || 0,
    start: number(head.START) || 0, end: (number(head.END) || 0) / 1000, voices: out,
  };
}
const finish = (parts) => ({ start: parts[0].t, end: Math.max(...parts.map((p) => p.t + p.d)), parts, text: parts.map((p) => p.text).join('').replace(/~/g, '').trim() });
/** A song with times in an .lrc file, in the same shape. */
export function linesFromLrc(source) {
  const { lines, title, artist } = parseLrc(source);
  const sung = lines
    .map((l, i) => {
      const words = l.text.split(/\s+/).filter(Boolean),
        room = Math.max(0.3, (lines[i + 1]?.time ?? l.time + words.length * 0.6 + 0.6) - l.time),
        span = Math.min(room * 0.9, words.length * 0.6),
        total = words.reduce((n, w) => n + w.length + 1, 0);
      let before = 0;
      const parts = words.map((w, k) => {
        const from = l.words ? l.words[k] : l.time + (before / total) * span;
        before += w.length + 1;
        const to = l.words ? (l.words[k + 1] ?? Math.min(from + 0.6, l.time + room)) : l.time + (before / total) * span;
        return { kind: 'free', t: from, d: Math.max(0.05, to - from), text: (k ? ' ' : '') + w };
      });
      return parts.length ? finish(parts) : null;
    })
    .filter(Boolean);
  if (!sung.length) throw new Error('That file has no times in it.');
  return { title, artist, voices: [{ name: '', lines: sung }] };
}

/** Which line of a voice is on, how far it is sung (0 to 1 of each part), and the next one, at `t` seconds. */
export function linesAt(lines, t) {
  // A line comes up two seconds early, or once the one before it has ended.
  let i = lines.findLastIndex((l, k) => t >= Math.max(l.start - 2.5, k ? Math.min(l.start, lines[k - 1].end + 0.15) : -Infinity));
  if (i >= 0 && t > lines[i].end + 3) i = lines[i + 1] && lines[i + 1].start - t < 5 ? i + 1 : -1 - i;
  if (i < 0) {
    const next = lines.find((l) => l.start > t);
    return { line: null, next: next || null, wait: next ? next.start - t : null };
  }
  const line = lines[i];
  return { line, index: i, next: lines[i + 1] || null, wait: t < line.start ? line.start - t : null, done: line.parts.map((p) => clamp((t - p.t) / p.d)) };
}

// ---- Names of songs ----

const clean = (s) => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
/** What a file's name says: "SC1234-05 - Artist - Title.cdg" and "Artist - Title". */
export function songName(file) {
  const base = clean(file.replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]{2,4}$/i, ''));
  const parts = base.split(/\s+-\s+|\s+–\s+/).map((p) => p.trim()).filter(Boolean);
  // A code of a karaoke disc: letters and numbers with a digit in it, nothing else.
  while (parts.length > 2 && /^(?=.*\d)[A-Z]{0,6}[-\s]?\d+([-\s]\d+)*$/i.test(parts[0])) parts.shift();
  if (parts.length < 2) return { artist: '', title: parts[0] || base };
  return { artist: parts[0], title: parts.slice(1).join(' - ') };
}
const AUDIO = /\.(mp3|ogg|oga|opus|m4a|aac|flac|wav|webm)$/i;
const VIDEO = /\.(mp4|webm|mkv|avi|mpg|mpeg|m4v|mov)$/i;
/** Groups the paths of files into songs: a .cdg, .txt or .lrc with the sound of the same name (or the one the .txt names), and zips. */
export function groupFiles(paths) {
  const lower = new Map(paths.map((p) => [p.toLowerCase(), p])),
    stem = (p) => p.toLowerCase().replace(/\.[^./\\]+$/, ''),
    sound = new Map(),
    songs = [];
  for (const p of paths) if (AUDIO.test(p) && !sound.has(stem(p))) sound.set(stem(p), p);
  for (const p of paths) {
    const dir = p.replace(/[^/\\]*$/, '');
    if (/\.zip$/i.test(p)) songs.push({ kind: 'zip', zip: p, ...songName(p) });
    else if (/\.cdg$/i.test(p) && sound.has(stem(p))) songs.push({ kind: 'cdg', cdg: p, audio: sound.get(stem(p)), ...songName(p) });
    else if (/\.lrc$/i.test(p) && sound.has(stem(p))) songs.push({ kind: 'lrc', text: p, audio: sound.get(stem(p)), ...songName(p) });
    else if (/\.txt$/i.test(p) && !/(^|[\\/])(licen[sc]e|readme|info)[^\\/]*$/i.test(p)) songs.push({ kind: 'ultrastar', text: p, find: (name) => name && lower.get((dir + name).toLowerCase()), audio: sound.get(stem(p)) || null, ...songName(p) });
  }
  return songs;
}
export const isVideo = (name) => VIDEO.test(name);

const plain = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Songs that hold every word, the best first. */
export function searchSongs(songs, query, most = 60) {
  const words = plain(query).split(' ').filter(Boolean);
  if (!words.length) return songs.slice(0, most);
  const found = [];
  for (const s of songs) {
    const title = plain(s.title),
      all = title + ' ' + plain(s.artist);
    if (!words.every((w) => all.includes(w))) continue;
    found.push([(title === words.join(' ') ? 0 : title.startsWith(words[0]) ? 1 : 2), s]);
  }
  return found.sort((a, b) => a[0] - b[0]).slice(0, most).map((f) => f[1]);
}
/** The one song a wish such as "Artist - Title" or "title by artist" means, or null when it could be several or none. */
export function songWished(songs, wish) {
  const text = plain(wish.replace(/\b(by|von|door|de)\b/gi, ' '));
  if (!text) return null;
  const exact = songs.filter((s) => [plain(s.title), plain(s.artist + ' ' + s.title), plain(s.title + ' ' + s.artist)].includes(text));
  if (exact.length) return exact[0];
  const found = searchSongs(songs, text, 2);
  return found.length === 1 ? found[0] : null;
}

// ---- The singers' queue ----

/**
 * The order of the queue. `turns`: everyone sings once before anyone sings again, and
 * who comes later joins the round that is on; otherwise first come, first served.
 */
export function orderQueue(queue, turns, sung = {}) {
  if (!turns) return [...queue];
  const ahead = {};
  return queue
    .map((q, i) => {
      const who = plain(q.singer);
      ahead[who] = (ahead[who] ?? -1) + 1;
      return { q, i, round: roundOf(q, sung) + ahead[who] };
    })
    .sort((a, b) => Number(Boolean(b.q.first)) - Number(Boolean(a.q.first)) || a.round - b.round || a.i - b.i)
    .map((x) => x.q);
}
/** The round a waiting song belongs to, now that its singer may have sung another. */
export const roundOf = (q, sung) => Math.max(q.round || 0, (sung[plain(q.singer)] ?? -1) + 1);
/** The round a singer's next song belongs to, from who has sung how often. `sung`: { name: round of the last song }. */
export function roundFor(singer, sung, queue) {
  const rounds = queue.map((q) => q.round || 0),
    now = rounds.length ? Math.min(...rounds) : Math.max(0, ...Object.values(sung));
  const last = sung[plain(singer)];
  return Math.max(now, last === undefined ? 0 : last + 1);
}
export const singerKey = plain;

// ---- Listening to the singer ----

/** The pitch of a voice in a piece of sound as a note number with decimals, or null. */
export function voicePitch(x, rate) {
  let power = 0;
  for (const v of x) power += v * v;
  if (Math.sqrt(power / x.length) < 0.012) return null;
  // How well the sound matches itself a moment later, 70 to 1,000 times a second.
  const from = Math.floor(rate / 1000),
    to = Math.min(Math.floor(x.length / 2), Math.ceil(rate / 70)),
    n = x.length - to,
    match = new Float32Array(to + 2);
  let best = 0;
  for (let lag = from; lag <= to; lag++) {
    let [ac, m] = [0, 0];
    for (let i = 0; i < n; i++) {
      ac += x[i] * x[i + lag];
      m += x[i] * x[i] + x[i + lag] * x[i + lag];
    }
    match[lag] = m ? (2 * ac) / m : 0;
    best = Math.max(best, match[lag]);
  }
  if (best < 0.75) return null;
  // The first peak that is nearly as good: later ones are octaves below.
  for (let lag = from + 1; lag < to; lag++)
    if (match[lag] > best * 0.92 && match[lag] >= match[lag - 1] && match[lag] >= match[lag + 1]) {
      const [a, b, c] = [match[lag - 1], match[lag], match[lag + 1]],
        shift = (a - c) / (2 * (a - 2 * b + c) || 1);
      return 69 + 12 * Math.log2(rate / (lag + clamp(shift, -1, 1)) / 440);
    }
  return null;
}
/** How far a sung note is from the written one, in semitones; the octave does not count. */
export const offBy = (sung, pitch) => ((((sung - pitch + 6) % 12) + 12) % 12) - 6;

/** Counts points up to 10,000 for one voice of a song. */
export function createScore(lines) {
  const notes = lines.flatMap((l) => l.parts).filter((p) => p.kind !== 'free' && p.d > 0),
    weight = (p) => p.d * (p.kind.endsWith('gold') ? 2 : 1),
    total = notes.reduce((n, p) => n + weight(p), 0);
  let got = 0;
  const trace = []; // what was sung, for the picture: [from, to, note, hit]
  return {
    possible: total > 0,
    trace,
    /** Tells what was sung between `from` and `to` seconds; `ease` is how far off still counts. */
    hear(sung, from, to, ease = 1) {
      const p = notes.find((q) => from < q.t + q.d && to > q.t);
      if (sung === null) return false;
      const rap = p?.kind.startsWith('rap'),
        off = p ? offBy(sung, p.pitch) : 0,
        hit = Boolean(p) && (rap || Math.abs(off) <= ease + 0.5);
      if (hit) got += (Math.min(to, p.t + p.d) - Math.max(from, p.t)) * (weight(p) / p.d);
      trace.push([from, to, p ? p.pitch + (hit ? 0 : off) : sung, hit]);
      if (trace.length > 4000) trace.shift();
      return hit;
    },
    get points() {
      return total ? Math.min(10000, Math.round((got / total) * 10000)) : 0;
    },
  };
}
export const praise = (points) => (points > 9000 ? 'Superstar' : points > 7500 ? 'Wonderful' : points > 5500 ? 'Great' : points > 3500 ? 'Well sung' : 'Thank you for singing');
