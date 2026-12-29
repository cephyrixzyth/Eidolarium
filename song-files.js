// Song words from the files of church and lyric programs, as sections of lines: OpenSong,
// OpenLyrics, ChordPro, SongBeamer, ProPresenter (4 to 7), OpenLP services, CCLI files and
// plain text. Chords are left out. Reading is pure except for the zip container.
import { child, children, decodeText, textOf, within, xmlTree } from './xml-tree.js';

const NAMES = { v: 'Verse', c: 'Chorus', b: 'Bridge', p: 'Pre-chorus', t: 'Tag', i: 'Intro', e: 'Ending', o: 'Other', s: 'Section' };
/** "v1" as "Verse 1"; a name that says more stays as it is. */
export function sectionName(raw) {
  const t = String(raw || '').trim(),
    m = /^([vcbptieos])\s*(\d*)([a-z]?)$/i.exec(t);
  return m ? (NAMES[m[1].toLowerCase()] + ' ' + m[2] + m[3]).trim() : t.replace(/[[\]\r\n]/g, ' ').trim().slice(0, 60);
}
const tidy = (l) => l.replace(/\s+/g, ' ').trim();
const blank = (more) => ({ title: '', author: '', copyright: '', sections: [], ...more });
/** Sections in the order they are sung, where the file says it. */
function inOrder(sections, order) {
  const wanted = order.map((o) => sections.find((s) => s.key.toLowerCase() === o.toLowerCase())).filter(Boolean);
  return (wanted.length ? wanted : sections).map(({ name, lines }) => ({ name, lines }));
}

function openSong(song) {
  const sections = [];
  let now = null;
  const at = (key) => {
    now = sections.find((s) => s.key === key);
    if (!now) sections.push((now = { key, name: sectionName(key), lines: [], verses: {} }));
  };
  for (const row of textOf(child(song, 'lyrics')).split(/\r?\n/)) {
    const head = /^\s*\[([^\]]+)\]/.exec(row);
    if (head) at(head[1].trim());
    // Chords and remarks.
    else if (/^[.;]/.test(row) || !row.trim() || /^\s*---/.test(row)) continue;
    else {
      if (!now) at('V1');
      const number = /^(\d)(.*)$/.exec(row),
        words = (number ? number[2] : row).replace(/_+/g, '').replace(/\s*\|\|?\s*/g, '\n');
      const list = number ? (now.verses[number[1]] ||= []) : now.lines;
      list.push(...words.split('\n').map(tidy).filter(Boolean));
    }
  }
  // Several verses written under one line of chords.
  const all = sections.flatMap((s) => {
    const keys = Object.keys(s.verses);
    return keys.length ? keys.map((k) => ({ key: s.key.replace(/\d+$/, '') + k, name: sectionName(s.key.replace(/\d+$/, '') + k), lines: s.verses[k] })) : [s];
  });
  const text = (name) => tidy(textOf(child(song, name)));
  return blank({ title: text('title'), author: text('author'), copyright: text('copyright'), sections: inOrder(all, text('presentation').split(/\s+/).filter(Boolean)) });
}
function openLyrics(song) {
  const words = (n) => (typeof n === 'string' ? n.replace(/\s+/g, ' ') : n.name === 'br' ? '\n' : n.name === 'comment' ? '' : n.nodes.map(words).join(''));
  const properties = child(song, 'properties'),
    sections = children(child(song, 'lyrics'), 'verse').map((v) => ({
      key: v.attrs.name || '',
      name: sectionName(v.attrs.name),
      lines: children(v, 'lines').flatMap((l) => (children(l, 'line').length ? children(l, 'line').map(words) : words(l).split('\n'))).map(tidy).filter(Boolean),
    }));
  return blank({
    title: tidy(textOf(child(properties, 'titles', 'title'))),
    author: children(child(properties, 'authors'), 'author').map((a) => tidy(textOf(a))).join(', '),
    copyright: tidy(textOf(child(properties, 'copyright'))),
    sections: inOrder(sections, tidy(textOf(child(properties, 'verseOrder'))).split(' ').filter(Boolean)),
  });
}
function chordPro(text) {
  const out = blank(),
    counts = {};
  let now = null;
  const start = (kind, label) => {
    counts[kind] = (counts[kind] || 0) + 1;
    out.sections.push((now = { name: label || NAMES[kind] + (kind === 'v' ? ' ' + counts[kind] : ''), lines: [], kind }));
  };
  for (const row of text.split(/\r?\n/)) {
    if (/^\s*#/.test(row)) continue;
    const order = /^\s*\{\s*([\w-]+)\s*:?\s*([^}]*)\}\s*$/.exec(row);
    if (order) {
      const [name, value] = [order[1].toLowerCase(), order[2].trim().replace(/^label\s*=\s*"?([^"]*)"?$/, '$1')];
      const kind = { soc: 'c', start_of_chorus: 'c', sov: 'v', start_of_verse: 'v', sob: 'b', start_of_bridge: 'b' }[name];
      if (kind) start(kind, value);
      else if (/^(eo[cvb]|end_of_.*)$/.test(name)) now = null;
      else if (/^(sot|start_of_tab|start_of_grid|sog)$/.test(name)) now = { lines: [], skip: true };
      else if (name === 'chorus') {
        const chorus = out.sections.findLast((s) => s.kind === 'c');
        if (chorus) out.sections.push({ ...chorus });
        now = null;
      } else if (/^(t|title)$/.test(name)) out.title ||= value;
      else if (/^(artist|composer|lyricist|st|subtitle)$/.test(name)) out.author ||= value;
      else if (name === 'copyright') out.copyright = value;
      else if (/^(new_song|ns)$/.test(name)) break;
      continue;
    }
    const line = tidy(row.replace(/\[[^\]]*\]/g, '').replace(/\{[^}]*\}/g, ''));
    if (!row.trim()) {
      if (!now?.kind || out.sections.at(-1)?.loose) now = now?.skip ? now : null;
      continue;
    }
    // A line of chords alone.
    if (!line) continue;
    if (!now) start('v'), (out.sections.at(-1).loose = true);
    now.lines.push(line);
  }
  out.sections = out.sections.map(({ name, lines }) => ({ name, lines }));
  return out;
}
function songBeamer(text) {
  const out = blank(),
    sections = [],
    [head, ...rest] = text.replace(/\r/g, '').split(/^-{2,3}[A-Z]?\s*$/m);
  let order = '';
  for (const [, key, value] of head.matchAll(/^#(\w+)=(.*)$/gm)) {
    if (/^title$/i.test(key)) out.title = value.trim();
    if (/^author$/i.test(key)) out.author = value.trim();
    if (/^\(c\)$|^copyright$/i.test(key)) out.copyright = value.trim();
    if (/^verseorder$/i.test(key)) order = value;
  }
  for (const part of rest) {
    const rows = part.split('\n').map((l) => tidy(l.replace(/^#C\s+.*$/, '').replace(/^#+\s?/, ''))).filter(Boolean),
      named = /^(verse|strophe|chorus|refrain|bridge|pre-?chorus|intro|outro|ending|coda|tag|part|teil|vers|unknown)\b.{0,12}$/i.test(rows[0] || '') && rows.length > 1;
    if (rows.length) sections.push({ key: named ? rows[0] : '', name: named ? sectionName(rows.shift()) : '', lines: rows });
  }
  return { ...out, sections: inOrder(sections, order.split(',').map((o) => o.trim()).filter(Boolean)) };
}
function cclUsr(text) {
  const field = (name) => new RegExp('^' + name + '=(.*)$', 'mi').exec(text)?.[1].trim() || '',
    names = field('Fields').split('/t'),
    words = field('Words').split('/t');
  return blank({
    title: field('Title'), author: field('Author').replaceAll('|', ', '), copyright: field('Copyright'),
    sections: words.map((w, i) => ({ name: sectionName(names[i]), lines: w.split('/n').map(tidy).filter(Boolean) })),
  });
}

const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
/** The plain text of Rich Text: its paragraphs as lines. */
export function rtfText(rtf) {
  const out = [],
    stack = [];
  let hidden = false,
    after = 1, // letters that stand in for a \u letter
    skip = 0;
  const put = (c) => {
    if (hidden) return;
    if (skip > 0) skip--;
    else out.push(c);
  };
  const token = /\\([a-z]+)(-?\d+)? ?|\\'([\da-f]{2})|\\([^a-z\d])|([{}])|([^\\{}\r\n])/gi;
  for (const [, word, n, hex, sign, brace, plain] of rtf.matchAll(token)) {
    if (brace === '{') stack.push([hidden, after]);
    else if (brace === '}') [hidden, after] = stack.pop() || [false, 1];
    else if (word) {
      if (/^(fonttbl|colortbl|stylesheet|info|pict|header|footer|expandedcolortbl|listtable|listoverridetable|generator)$/.test(word)) hidden = true;
      else if (/^(par|line|sect|row)$/.test(word)) !hidden && out.push('\n');
      else if (word === 'tab') put(' ');
      else if (word === 'uc') after = Number(n) || 0;
      else if (word === 'u') {
        skip = 0;
        put(String.fromCharCode((Number(n) + 65536) % 65536));
        skip = after;
      } else {
        const c = { lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', endash: '–', emdash: '—', bullet: '•' }[word];
        if (c) put(c);
      }
    } else if (hex) {
      const code = parseInt(hex, 16);
      put(code >= 128 && code < 160 ? CP1252[code - 128] : String.fromCharCode(code));
    } else if (sign === '*') hidden = true;
    else if (sign === '\n' || sign === '\r') !hidden && out.push('\n');
    else if (sign === '~') put(' ');
    else if (sign) put(sign);
    else put(plain);
  }
  return out.join('');
}
const rows = (text) => text.split(/[\n\u2028\u000b]/).map(tidy).filter(Boolean);
const fromBase64 = (t) => {
  try {
    return atob(t.replace(/\s+/g, ''));
  } catch {
    return '';
  }
};
function proPresenterXml(doc) {
  const sections = [];
  const words = (slide) =>
    within(slide, 'RVTextElement').flatMap((t) => {
      const kept = t.attrs.RTFData || textOf(children(t, 'NSString').find((s) => /RTFData/.test(s.attrs.rvXMLIvarName || '')));
      return rows(rtfText(fromBase64(kept || '')));
    });
  const groups = within(doc, 'RVSlideGrouping');
  for (const g of groups.length ? groups : [doc])
    for (const slide of within(g, 'RVDisplaySlide')) {
      const lines = words(slide);
      if (lines.length) sections.push({ name: sectionName(g.attrs.name || slide.attrs.label), lines });
    }
  return blank({ title: doc.attrs.CCLISongTitle || '', author: doc.attrs.CCLIArtistCredits || doc.attrs.CCLIAuthor || '', copyright: doc.attrs.CCLICopyrightInfo || doc.attrs.CCLICopyrightYear || '', sections });
}
// Version 7 keeps its slides in a format of its own, with the words of each as Rich Text inside.
function proPresenter7(bytes) {
  const text = new TextDecoder('latin1').decode(bytes),
    sections = [];
  for (let at = text.indexOf('{\\rtf'); at >= 0; at = text.indexOf('{\\rtf', at + 1)) {
    let depth = 0,
      end = at;
    for (; end < text.length; end++) {
      if (text[end] === '\\') end++;
      else if (text[end] === '{') depth++;
      else if (text[end] === '}' && --depth === 0) break;
    }
    const lines = rows(rtfText(text.slice(at, end + 1)));
    if (lines.length) sections.push({ name: '', lines });
    at = end;
  }
  return blank({ sections });
}
function openLp(json) {
  return (Array.isArray(json) ? json : []).flatMap((entry) => {
    const item = entry?.serviceitem,
      head = item?.header;
    if (!head || !Array.isArray(item.data) || !['songs', 'custom', 'bibles'].includes(head.name)) return [];
    const words = (t) => String(t || '').replace(/\{\/?[\w-]+\}/g, '').replace(/<br\s*\/?>/gi, '\n').replace(/\[---\]|\[[^\]\n]*\](?=[^\n]*\S)/g, '\n');
    const sections = item.data.filter((d) => d && typeof d === 'object').map((d) => ({ name: head.name === 'songs' ? sectionName(d.verseTag) : '', lines: rows(words(d.raw_slide)) })).filter((s) => s.lines.length);
    const footer = Array.isArray(head.footer) ? head.footer.map(String) : [];
    return sections.length ? [blank({ title: String(head.title || '').slice(0, 200), author: head.name === 'songs' ? String(footer[1] || '').replace(/^[^:]*:\s*/, '') : '', sections })] : [];
  });
}
const HEADING = /^\[?((?:verse|chorus|refrain|bridge|pre-?\s?chorus|intro|outro|ending|tag|interlude|vamp|coda|part|misc|strophe|couplet|estribillo|vers)\b[^\]]{0,14})\]?\s*:?$/i;
function plainText(text) {
  const blocks = text.replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.split('\n').map(tidy).filter(Boolean)).filter((b) => b.length),
    out = blank();
  // The words of a song service: a title alone on top, and the licence below.
  if (blocks.length > 1 && blocks[0].length === 1 && !HEADING.test(blocks[0][0]) && blocks.some((b) => HEADING.test(b[0]))) out.title = blocks.shift()[0];
  if (blocks.length > 1 && blocks.at(-1).some((l) => /CCLI/i.test(l))) {
    const foot = blocks.pop();
    out.author = foot.find((l) => !/CCLI|©|\(c\)|all rights|for use/i.test(l)) || '';
    out.copyright = foot.find((l) => /©|\(c\)/i.test(l)) || '';
  }
  for (const b of blocks) {
    const head = HEADING.exec(b[0]);
    if (head && b.length > 1) out.sections.push({ name: sectionName(head[1]), lines: b.slice(1) });
    else if (head) out.sections.push({ name: sectionName(head[1]), lines: [] });
    else if (out.sections.at(-1) && !out.sections.at(-1).lines.length) out.sections.at(-1).lines = b;
    else out.sections.push({ name: '', lines: b });
  }
  return out;
}

export const SONG_FILES = '.xml,.sng,.cho,.chopro,.chordpro,.crd,.pro,.pro4,.pro5,.pro6,.pro7,.osz,.osj,.usr,.txt';
/** Every song in a file: [{ title, author, copyright, sections: [{ name, lines }] }]. `readZip` opens an OpenLP service. */
export async function readSongs(bytes, name = '', readZip = null) {
  const b = new Uint8Array(bytes);
  let songs;
  if (b[0] === 0x50 && b[1] === 0x4b) {
    const inside = readZip ? (await readZip(new Blob([b]), { inflate: true })).find((e) => /\.os[jd]$/i.test(e.name)) : null;
    if (!inside) throw new Error('There is no list of songs in this file.');
    songs = openLp(JSON.parse(decodeText(await inside.blob.arrayBuffer())));
  } else if (/\.osj$/i.test(name)) songs = openLp(JSON.parse(decodeText(b)));
  else {
    const text = decodeText(b).replace(/^\ufeff/, '');
    // OpenSong files often have no ending in their name.
    if (/^\s*</.test(text)) {
      const tree = xmlTree(text),
        song = within(tree, 'song')[0],
        slides = within(tree, 'RVPresentationDocument')[0];
      if (slides) songs = [proPresenterXml(slides)];
      else if (song) songs = [child(song, 'properties') ? openLyrics(song) : openSong(song)];
      else throw new Error('This XML file has no song in it.');
    } else if (/\.pro7?$/i.test(name) && b.some((c, i) => i < 400 && c < 9)) songs = [proPresenter7(b)];
    else if (/^\[File\]/i.test(text) && /^Words=/im.test(text)) songs = [cclUsr(text)];
    else if (/^#\w+=/m.test(text) && /^--/m.test(text)) songs = [songBeamer(text)];
    else if (/\.(cho|chopro|chordpro|crd|pro)$/i.test(name) || /^\s*\{\s*(title|t|soc|start_of_\w+)\b/im.test(text)) songs = [chordPro(text)];
    else songs = [plainText(text)];
  }
  songs = songs.map((s) => ({ ...s, title: s.title || name.replace(/^.*[\\/]/, '').replace(/\.\w+$/, ''), sections: s.sections.filter((x) => x.lines.length) })).filter((s) => s.sections.length);
  if (!songs.length) throw new Error('There are no words in this file.');
  return songs;
}

/** Sections cut into parts of at most `most` lines, as even as can be: [{ name, lines }]. */
export function cutSections(sections, most = 4) {
  return sections.flatMap(({ name, lines }) => {
    const parts = Math.max(1, Math.ceil(lines.length / Math.max(1, most))),
      out = [];
    for (let i = 0, at = 0; i < parts; i++) {
      const n = Math.ceil((lines.length - at) / (parts - i));
      out.push({ name, lines: lines.slice(at, (at += n)) });
    }
    return out;
  });
}
/** Sections as text to edit: "[Chorus]" above each and an empty line between. */
export const songText = (sections) => sections.map((s) => (s.name ? '[' + s.name + ']\n' : '') + s.lines.join('\n')).join('\n\n');
/** That text read again. A heading in brackets names the lines below it. */
export function readBlocks(text) {
  return String(text ?? '').replace(/\r/g, '').split(/\n[ \t]*\n/).flatMap((block) => {
    const out = [{ name: '', lines: [] }];
    for (const l of block.split('\n').map((x) => x.trim()).filter(Boolean)) {
      const head = headingOf(l);
      if (head) out.push({ name: head, lines: [] });
      else out.at(-1).lines.push(l);
    }
    return out.filter((s) => s.lines.length);
  });
}
/** The name in "[Chorus]", or ''. A time in brackets is no heading. */
export const headingOf = (line) => /^\[(?![\d:.]+\]|(?:ti|ar|al|au|by|re|ve|offset|length):)([^\]]{1,80})\]$/i.exec(line.trim())?.[1].trim() || '';
