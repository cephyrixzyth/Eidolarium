// Now playing: which track is on, where the news comes from, and what a new
// track does. Pure logic; the panel is in now-playing-ui.js.
//
// A track is { title, artist, album }. It can come from this computer's media
// player (through the launcher), an app's window title, the tags of the local
// audio file, OSC or REST, or be typed in.

export const TRACK_SOURCES = [
  ['off', 'Only what is typed or sent'],
  ['system', 'This computer’s media player'],
  ['window', 'An app’s window title (Windows)'],
];
export const TRACK_ACTIONS = [
  ['none', 'Do nothing'],
  ['go', 'Next cue (Go)'],
  ['match-cue', 'Cue named after the track'],
];
export const RULE_ACTIONS = [
  ['cue', 'Take cue'],
  ['go', 'Next cue (Go)'],
  ['clip', 'Launch a clip'],
  ['stop-clips', 'Stop all clips'],
  ['none', 'Do nothing'],
];
export const MAX_TRACK_RULES = 100;
export const DEFAULT_TEMPLATE = '{title}\n{artist}';
const DEFAULT_PATTERN = '{artist} - {title}';

const text = (x, max = 300) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const has = (list, v) => list.some(([x]) => x === v);
const int = (v, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(0, Math.round(v))) : 0);

export function cleanTrack(raw) {
  return { title: text(raw?.title), artist: text(raw?.artist), album: text(raw?.album) };
}
export const trackKey = (t) => (t ? (t.artist + '\n' + t.title).toLowerCase() : '');
export const trackName = (t) => [t?.artist, t?.title].filter(Boolean).join(' - ');

// "Artist - Title" as files and streams write it. Without a dash it is all title.
export function parseTrackName(name) {
  const clean = text(String(name ?? '').replace(/\.(mp3|m4a|aac|ogg|opus|flac|wav|aiff?|webm)$/i, '').replace(/^\d{1,3}[.\s_-]+(?=\D)/, ''));
  const at = clean.search(/\s[-–—]\s/);
  if (at < 0) return cleanTrack({ title: clean });
  return cleanTrack({ artist: clean.slice(0, at), title: clean.slice(at + 3) });
}

// Reads a window title through a pattern such as "{artist} - {title} - VLC media
// player". {any} skips over text. Returns null when the title does not fit.
export function matchWindow(title, pattern = DEFAULT_PATTERN) {
  const names = [];
  const source = String(pattern || DEFAULT_PATTERN)
    .split(/(\{(?:title|artist|album|any)\})/)
    .map((part) => {
      const m = /^\{(\w+)\}$/.exec(part);
      if (!m) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      if (m[1] === 'any') return '.*?';
      if (names.includes(m[1])) return '.*?';
      names.push(m[1]);
      return '(.+?)';
    })
    .join('');
  const m = new RegExp('^\\s*' + source + '\\s*$', 'i').exec(String(title ?? ''));
  if (!m || !names.length) return null;
  return cleanTrack(Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
}

// Fills in a text template. A line whose fields are all empty is left out.
export function trackText(template, track) {
  return String(template || DEFAULT_TEMPLATE)
    .replace(/\\n/g, '\n')
    .split('\n')
    .map((line) => {
      let fields = 0,
        filled = 0;
      const out = line.replace(/\{(title|artist|album)\}/g, (_, k) => {
        fields++;
        if (track?.[k]) filled++;
        return track?.[k] || '';
      });
      if (fields && !filled) return '';
      // One of two fields missing: drop the separator it leaves at an end.
      return filled < fields ? out.replace(/^[\s\-–—:|,·]+|[\s\-–—:|,·]+$/g, '') : out.trim();
    })
    .filter(Boolean)
    .join('\n')
    .slice(0, 400);
}

const fold = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}*]+/gu, ' ')
    .trim();
// True when every part of `pattern` between * marks is found, in order, in
// "artist - title". Case, accents and punctuation do not matter.
export function trackMatches(pattern, track) {
  const parts = fold(pattern).split('*').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return false;
  const name = ' ' + fold(trackName(track)) + ' ';
  let from = 0;
  for (const part of parts) {
    const at = name.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  return true;
}
// The cue named after a track: its label holds the title, the longest first.
export function cueForTrack(names, track) {
  const title = fold(track?.title);
  if (!title) return -1;
  let best = -1,
    size = 0;
  names.forEach((name, i) => {
    const label = fold(name);
    if (label.length < 3) return;
    const hit = (' ' + label + ' ').includes(' ' + title + ' ') || (label.length > 4 && (' ' + title + ' ').includes(' ' + label + ' '));
    if (hit && label.length > size) {
      best = i;
      size = label.length;
    }
  });
  return best;
}

export function defaultTrackRule() {
  return { match: '', action: 'cue', cue: 0, cueName: '', layer: 0, slot: 0 };
}
export function validateNowPlaying(data) {
  const raw = data && typeof data === 'object' ? data : {};
  const seconds = Number(raw.seconds);
  return {
    armed: false, // never armed on open, like the audio triggers
    show: raw.show === true,
    template: typeof raw.template === 'string' && raw.template.trim() ? raw.template.slice(0, 200) : DEFAULT_TEMPLATE,
    seconds: Number.isFinite(seconds) ? Math.min(600, Math.max(0, seconds)) : 8,
    action: has(TRACK_ACTIONS, raw.action) ? raw.action : 'none',
    rules: (Array.isArray(raw.rules) ? raw.rules : []).slice(0, MAX_TRACK_RULES).flatMap((r) => {
      if (!r || typeof r !== 'object') return [];
      return [
        {
          match: text(r.match, 200),
          action: has(RULE_ACTIONS, r.action) ? r.action : 'cue',
          cue: int(r.cue, 9999),
          cueName: text(r.cueName, 200),
          layer: int(r.layer, 31),
          slot: int(r.slot, 31),
        },
      ];
    }),
  };
}

// Where a rule's cue is now. Cues move and are renamed, so the name it was
// chosen by counts before its number. -1 when it is gone.
export function ruleCue(rule, names) {
  if (!rule.cueName) return rule.cue < names.length ? rule.cue : -1;
  if (names[rule.cue] === rule.cueName) return rule.cue;
  return names.indexOf(rule.cueName);
}

// What a new track should do: { action, cue, layer, slot, rule } or null.
export function trackAction(show, track, cueNames) {
  if (!show?.armed) return null;
  const rule = show.rules.find((r) => r.match && trackMatches(r.match, track));
  if (rule) {
    if (rule.action === 'none') return null;
    return { action: rule.action, cue: rule.action === 'cue' ? ruleCue(rule, cueNames) : null, layer: rule.layer, slot: rule.slot, rule };
  }
  if (show.action === 'go') return { action: 'go' };
  if (show.action === 'match-cue') {
    const cue = cueForTrack(cueNames, track);
    return cue < 0 ? null : { action: 'cue', cue };
  }
  return null;
}

// Decides when there is a new track. Players report a change in pieces (the
// title, then the artist), so a reading must hold still for `settle` ms.
export function createTrackWatch(settle = 1200) {
  let current = null,
    pending = null,
    since = 0;
  return {
    get track() {
      return current;
    },
    // Returns the new track once, or null. `now` is in ms. An empty reading (a
    // pause, a stopped player) keeps the last track and changes nothing.
    offer(raw, now, wait = settle) {
      const track = cleanTrack(raw);
      if (!track.title && !track.artist) {
        pending = null;
        return null;
      }
      const key = trackKey(track);
      if (current && key === trackKey(current)) {
        pending = null;
        return null;
      }
      if (!pending || key !== trackKey(pending)) {
        pending = track;
        since = now;
      }
      if (now - since < wait) return null;
      current = track;
      pending = null;
      return track;
    },
  };
}

// Title, artist and album from an ID3v2 (MP3, WAV, AIFF) or FLAC file.
export function readTags(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (at, n) => String.fromCharCode(...bytes.subarray(at, at + n));
  const out = {};
  if (ascii(0, 4) === 'fLaC') {
    for (let at = 4; at + 4 <= bytes.length; ) {
      const type = bytes[at] & 127,
        last = bytes[at] & 128,
        size = view.getUint32(at) & 0xffffff;
      at += 4;
      if (type === 4 && at + size <= bytes.length) {
        const end = at + size;
        let p = at + 4 + view.getUint32(at, true);
        if (p + 4 > end) break;
        let count = view.getUint32(p, true);
        p += 4;
        while (count-- > 0 && p + 4 <= end) {
          const n = view.getUint32(p, true);
          p += 4;
          if (n > end - p) break;
          const line = new TextDecoder().decode(bytes.subarray(p, p + n));
          p += n;
          const eq = line.indexOf('=');
          const key = line.slice(0, eq).toLowerCase();
          if (['title', 'artist', 'album'].includes(key) && !out[key]) out[key] = line.slice(eq + 1);
        }
        break;
      }
      if (last) break;
      at += size;
    }
    return cleanTrack(out);
  }
  if (ascii(0, 3) !== 'ID3' || bytes.length < 10) return cleanTrack(out);
  const major = bytes[3];
  const syncsafe = (at) => (bytes[at] << 21) | (bytes[at + 1] << 14) | (bytes[at + 2] << 7) | bytes[at + 3];
  const end = Math.min(bytes.length, 10 + syncsafe(6));
  const old = major === 2;
  const names = old ? { TT2: 'title', TP1: 'artist', TAL: 'album' } : { TIT2: 'title', TPE1: 'artist', TALB: 'album' };
  let at = 10;
  if (!old && bytes[5] & 64) at += major === 4 ? syncsafe(10) : view.getUint32(10) + 4;
  const head = old ? 6 : 10;
  while (at + head < end && bytes[at]) {
    const id = ascii(at, old ? 3 : 4);
    const size = old ? (bytes[at + 3] << 16) | (bytes[at + 4] << 8) | bytes[at + 5] : major === 4 ? syncsafe(at + 4) : view.getUint32(at + 4);
    const from = at + head;
    if (size < 1 || from + size > end) break;
    if (names[id]) {
      const encoding = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'][bytes[from]] || 'utf-8';
      let data = bytes.subarray(from + 1, from + size);
      let label = encoding;
      if (encoding === 'utf-16') {
        // The byte order mark says which way round it is.
        if (data[0] === 0xfe && data[1] === 0xff) label = 'utf-16be';
        if (data[0] >= 0xfe) data = data.subarray(2);
      }
      out[names[id]] = new TextDecoder(label).decode(data).split('\0')[0];
    }
    at = from + size;
  }
  return cleanTrack(out);
}

// The track a local audio file holds: its tags, or else its file name.
export async function trackOfFile(file) {
  let tags = null;
  try {
    // Tags sit at the front; cover art before them can make them long.
    tags = readTags(new Uint8Array(await file.slice(0, 4 * 1048576).arrayBuffer()));
  } catch {
    /* the name will do */
  }
  const named = parseTrackName(file.name);
  return tags?.title ? { ...tags, artist: tags.artist || named.artist } : named;
}
