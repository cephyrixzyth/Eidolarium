// Marker import for the cue list: song sections from a DAW or DJ app become cue
// boundaries, so the show follows the song when it plays from the top or chases
// timecode. Reads CSV or text (seconds, m:ss or hh:mm:ss:ff, with a name),
// Audacity label tracks, Ableton Live sets (.als locators) and rekordbox XML
// (memory cues and hot cues). Parsing is pure and unit tested.

const MAX_MARKERS = 256;

// Seconds from "93.5", "1:33.5", "01:01:33.5" or timecode "00:01:33:12" (with fps).
export function parseTime(text, fps = 30) {
  const t = String(text).trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const tc = /^(\d{1,2}):(\d{2}):(\d{2})[:;](\d{2})$/.exec(t);
  if (tc) return Number(tc[1]) * 3600 + Number(tc[2]) * 60 + Number(tc[3]) + Number(tc[4]) / fps;
  const parts = /^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(t);
  if (parts) return Number(parts[1] || 0) * 3600 + Number(parts[2]) * 60 + Number(parts[3]);
  return NaN;
}

export function splitRow(line, sep) {
  const out = [];
  let cell = '',
    quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      out.push(cell);
      cell = '';
    } else cell += c;
  }
  out.push(cell);
  return out.map((c) => c.trim());
}

// CSV, TSV or Audacity labels. A header row with a time-like column ("time",
// "start", "position") and a name column picks the columns; otherwise the first
// cell that reads as a time is the time and the last other cell is the name.
export function parseMarkerText(text, fps = 30) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() && !/^#(?![,;\t])/.test(l.trim()));
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const head = splitRow(lines[0], sep).map((h) => h.toLowerCase());
  let timeCol = head.findIndex((h) => /^(time|start|position|timecode|in)\b/.test(h));
  let nameCol = head.findIndex((h) => /^(name|label|marker|title|comment)\b/.test(h));
  const hasHeader = timeCol >= 0;
  const markers = [];
  for (const line of lines.slice(hasHeader ? 1 : 0)) {
    const cells = splitRow(line, sep);
    let time = NaN,
      name = '';
    if (hasHeader) {
      time = parseTime(cells[timeCol], fps);
      name = nameCol >= 0 ? cells[nameCol] || '' : '';
    } else {
      const at = cells.findIndex((c) => Number.isFinite(parseTime(c, fps)));
      if (at < 0) continue;
      time = parseTime(cells[at], fps);
      // Audacity: start, end, label. Others: time, name.
      const rest = cells.filter((c, i) => i !== at && !(i === at + 1 && Number.isFinite(parseTime(c, fps))));
      name = rest.at(-1) || '';
    }
    if (Number.isFinite(time) && time >= 0) markers.push({ time, name: name.slice(0, 72) });
  }
  return markers;
}

const decode = (v) =>
  v.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) =>
    e === 'amp' ? '&' : e === 'lt' ? '<' : e === 'gt' ? '>' : e === 'quot' ? '"' : e === 'apos' ? "'"
      : String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))),
  );
// Attributes of one XML start tag, as a plain object.
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([A-Za-z_][\w.-]*)\s*=\s*"([^"]*)"/g)) out[m[1]] = decode(m[2]);
  return out;
}

// rekordbox XML export: the track with the most cue points, memory cues and hot
// cues together. Returns the track name so the operator can see which song it was.
export function parseRekordbox(xml) {
  const tracks = [];
  for (const m of xml.matchAll(/<TRACK\b([^>]*?)(\/?)>([\s\S]*?)(?=<TRACK\b|<\/COLLECTION>|<\/DJ_PLAYLISTS>|$)/g)) {
    const marks = [...m[3].matchAll(/<POSITION_MARK\b([^>]*)\/?>/g)].map((p) => attrs(p[1]));
    if (marks.length) tracks.push({ info: attrs(m[1]), marks });
  }
  if (!tracks.length) throw new Error('This rekordbox file has no tracks with cue points.');
  tracks.sort((a, b) => b.marks.length - a.marks.length);
  const { info, marks } = tracks[0];
  const markers = marks.map((a) => {
    const num = Number(a.Num);
    const label = a.Name || (num >= 0 ? 'Hot cue ' + String.fromCharCode(65 + num) : 'Memory cue');
    return { time: Number(a.Start), name: label.slice(0, 72) };
  });
  return { markers, track: [info.Artist, info.Name].filter(Boolean).join(' – '), tracks: tracks.length };
}

// Ableton Live set XML (already un-gzipped): locators in beats, at the set's tempo.
export function parseAbletonXml(xml) {
  const tempo = /<Tempo>[\s\S]*?<Manual\s+Value="([\d.]+)"/.exec(xml);
  const bpm = Number(tempo?.[1]);
  if (!(bpm > 0)) throw new Error('This Live set has no tempo.');
  const block = /<Locators>\s*<Locators>([\s\S]*?)<\/Locators>\s*<\/Locators>/.exec(xml)?.[1] ?? /<Locators>([\s\S]*?)<\/Locators>/.exec(xml)?.[1] ?? '';
  const markers = [...block.matchAll(/<Locator\b[^>]*>([\s\S]*?)<\/Locator>/g)].map((l) => ({
    time: (Number(/<Time\s+Value="([-\d.]+)"/.exec(l[1])?.[1]) * 60) / bpm,
    name: decode(/<Name\s+Value="([^"]*)"/.exec(l[1])?.[1] || '').slice(0, 72),
  }));
  if (!markers.length) throw new Error('This Live set has no locators. Add some in the arrangement first.');
  return { markers, bpm: Math.round(bpm * 100) / 100 };
}

// Sorted, de-duplicated markers at least one second apart (cue holds are whole seconds).
export function tidyMarkers(markers) {
  const sorted = markers.filter((m) => Number.isFinite(m.time) && m.time >= 0).sort((a, b) => a.time - b.time);
  const out = [];
  for (const m of sorted) if (!out.length || Math.round(m.time) - Math.round(out.at(-1).time) >= 1) out.push(m);
  return out.slice(0, MAX_MARKERS);
}

// New cue list: one cue per marker, lasting until the next marker. Boundaries
// are rounded to whole seconds from the song start, so they never drift. A
// marker after 0 s gets a lead-in cue. Existing cues keep their scene and
// options in order; extra cues reuse the existing scenes in turn.
export function cuesFromMarkers(cues, markers, { lastSeconds = 20, fallbackScene } = {}) {
  const list = tidyMarkers(markers);
  if (!list.length) throw new Error('No markers with times were found.');
  const bounds = list.map((m) => Math.round(m.time));
  const rows = bounds[0] > 0 ? [{ start: 0, name: 'Intro' }] : [];
  list.forEach((m, i) => rows.push({ start: bounds[i], name: m.name }));
  const limited = rows.slice(0, MAX_MARKERS);
  const pool = cues.length ? cues : [{ scene: fallbackScene, seconds: lastSeconds, controls: {} }];
  return limited.map((row, i) => {
    const base = structuredClone(pool[i % pool.length]);
    const next = limited[i + 1]?.start;
    base.seconds = Math.min(3600, Math.max(1, next === undefined ? (i < cues.length ? cues[i].seconds : lastSeconds) : next - row.start));
    if (row.name) base.label = row.name;
    else delete base.label;
    return base;
  });
}

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

// Reads a dropped or chosen file into { markers, source, detail }.
export async function readMarkerFile(file, fps = 30) {
  const name = file.name.toLowerCase();
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (name.endsWith('.als') || (bytes[0] === 0x1f && bytes[1] === 0x8b)) {
    const { markers, bpm } = parseAbletonXml(await gunzip(bytes));
    return { markers, source: 'Ableton Live set', detail: 'locators at ' + bpm + ' BPM' };
  }
  const text = new TextDecoder().decode(bytes);
  if (/<DJ_PLAYLISTS|<TRACK\b/.test(text.slice(0, 4096)) || name.endsWith('.xml')) {
    const { markers, track, tracks } = parseRekordbox(text);
    return { markers, source: 'rekordbox', detail: (track || 'track') + (tracks > 1 ? ' (the track with the most cues of ' + tracks + ')' : '') };
  }
  if (/<Ableton\b/.test(text.slice(0, 512))) {
    const { markers, bpm } = parseAbletonXml(text);
    return { markers, source: 'Ableton Live set', detail: 'locators at ' + bpm + ' BPM' };
  }
  const markers = parseMarkerText(text, fps);
  if (!markers.length) throw new Error('No markers found. Use one marker per line: a time (seconds, m:ss or hh:mm:ss:ff) and a name.');
  return { markers, source: name.endsWith('.txt') ? 'text or Audacity labels' : 'CSV', detail: '' };
}
