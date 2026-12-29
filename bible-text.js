// Bible verses from files you have: OpenSong, Zefania, OSIS and USFX XML, and plain lists
// ("GEN 1:1 In the beginning"). Reading and looking up are pure and unit tested.
import { unescapeXml } from './xml-tree.js';

// Number, English name and the short codes the formats use.
const BOOKS = `Genesis Gen GEN|Exodus Exod EXO|Leviticus Lev LEV|Numbers Num NUM|Deuteronomy Deut DEU|Joshua Josh JOS|Judges Judg JDG|Ruth Ruth RUT|1 Samuel 1Sam 1SA|2 Samuel 2Sam 2SA|1 Kings 1Kgs 1KI|2 Kings 2Kgs 2KI|1 Chronicles 1Chr 1CH|2 Chronicles 2Chr 2CH|Ezra Ezra EZR|Nehemiah Neh NEH|Esther Esth EST|Job Job JOB|Psalms Ps PSA|Proverbs Prov PRO|Ecclesiastes Eccl ECC|Song of Solomon Song SNG|Isaiah Isa ISA|Jeremiah Jer JER|Lamentations Lam LAM|Ezekiel Ezek EZK|Daniel Dan DAN|Hosea Hos HOS|Joel Joel JOL|Amos Amos AMO|Obadiah Obad OBA|Jonah Jonah JON|Micah Mic MIC|Nahum Nah NAM|Habakkuk Hab HAB|Zephaniah Zeph ZEP|Haggai Hag HAG|Zechariah Zech ZEC|Malachi Mal MAL|Matthew Matt MAT|Mark Mark MRK|Luke Luke LUK|John John JHN|Acts Acts ACT|Romans Rom ROM|1 Corinthians 1Cor 1CO|2 Corinthians 2Cor 2CO|Galatians Gal GAL|Ephesians Eph EPH|Philippians Phil PHP|Colossians Col COL|1 Thessalonians 1Thess 1TH|2 Thessalonians 2Thess 2TH|1 Timothy 1Tim 1TI|2 Timothy 2Tim 2TI|Titus Titus TIT|Philemon Phlm PHM|Hebrews Heb HEB|James Jas JAS|1 Peter 1Pet 1PE|2 Peter 2Pet 2PE|1 John 1John 1JN|2 John 2John 2JN|3 John 3John 3JN|Jude Jude JUD|Revelation Rev REV`
  .split('|').map((b, i) => {
    const parts = b.split(' ');
    return { number: i + 1, code: parts.pop(), short: parts.pop(), name: parts.join(' ') };
  });
const flat = (s) => String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^(iii|ii|i)\s+(?=\S)/, (m) => m.trim().length + ' ').replace(/[^\p{L}\p{N}]+/gu, '');
const known = (word) => BOOKS.find((b) => [b.code, b.short, b.name].some((n) => flat(n) === flat(word)));

const attr = (tag, name) => unescapeXml(new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag)?.slice(1).find((x) => x !== undefined) || '');
const NOTES = /<(note|f|x|title|rdg|s)\b[^>]*?>[\s\S]*?<\/\1>/gi;
const words = (t) => unescapeXml(t.replace(NOTES, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').replace(/ ([,.;:!?])/g, '$1').trim();

/** { name, books: [{ name, number, chapters: { 1: { 1: 'text' } } }] } */
export function readBible(source, fileName = '') {
  const text = String(source ?? ''),
    books = [];
  const book = (name, number = 0) => {
    const b = known(name) || BOOKS[number - 1];
    const title = name && !(b && [b.code, b.short].includes(name)) ? name : b?.name || name || 'Book ' + number;
    let found = books.find((x) => x.name === title);
    if (!found) books.push((found = { name: title.slice(0, 60), number: b?.number || number, chapters: {} }));
    return found;
  };
  const put = (b, chapter, verse, said) => {
    const t = words(said);
    if (b && chapter && verse && t) ((b.chapters[chapter] ||= {})[verse] = ((b.chapters[chapter][verse] || '') + ' ' + t).trim());
  };
  const head = text.slice(0, 4000);
  let title = attr(/<(?:bible|XMLBIBLE)\b[^>]*>/i.exec(head)?.[0] || '', 'name') || attr(/<XMLBIBLE\b[^>]*>/i.exec(head)?.[0] || '', 'biblename');
  if (/<XMLBIBLE|<x:XMLBIBLE/i.test(head) || /<bible\b/i.test(head)) {
    // Zefania, OpenSong: books, chapters and verses inside each other.
    let b = null,
      c = 0;
    for (const m of text.matchAll(/<(BIBLEBOOK|b)\b([^>]*)>|<(CHAPTER|c)\b([^>]*)>|<(VERS|v)\b([^>]*)>([\s\S]*?)<\/\5>/gi)) {
      if (m[1]) b = book(attr(m[2], 'bname') || attr(m[2], 'n'), Number(attr(m[2], 'bnumber')) || 0);
      else if (m[3]) c = Number(attr(m[4], 'cnumber') || attr(m[4], 'n')) || 0;
      else put(b, c, Number.parseInt(attr(m[6], 'vnumber') || attr(m[6], 'n'), 10) || 0, m[7]);
    }
  } else if (/<osis\b/i.test(head)) {
    title ||= words(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(text.slice(0, 20000))?.[1] || '');
    // Verses with an end of their own, or marks where one begins and ends.
    for (const m of text.matchAll(/<verse\b([^>]*?)(\/?)>/gi)) {
      const id = attr(m[1], 'osisID') || attr(m[1], 'sID');
      if (attr(m[1], 'eID') || !id) continue;
      const from = m.index + m[0].length,
        end = m[2] ? /<verse\b[^>]*eID|<verse\b/i.exec(text.slice(from, from + 20000)) : /<\/verse>/i.exec(text.slice(from, from + 20000)),
        [name, chapter, verse] = id.split(' ')[0].split('!')[0].split('.');
      put(book(name), Number(chapter), Number.parseInt(verse, 10), text.slice(from, from + (end?.index ?? 0)));
    }
  } else if (/<usfx\b/i.test(head)) {
    let b = null,
      c = 0;
    for (const m of text.matchAll(/<book\b([^>]*)>|<c\b([^>]*)\/?>|<v\b([^>]*)\/>([\s\S]*?)(?=<ve\s*\/>|<v\b|<c\b|<\/book>)/gi)) {
      if (m[1] !== undefined) b = book(attr(m[1], 'id'));
      else if (m[2] !== undefined) c = Number(attr(m[2], 'id')) || 0;
      else put(b, c, Number.parseInt(attr(m[3], 'id'), 10) || 0, m[4]);
    }
  } else
    for (const m of text.matchAll(/^\s*((?:[1-3]\s?)?\p{L}[\p{L}. ]*?)[\s|]+(\d{1,3})[:.|](\d{1,3})[\s|]+(.+)$/gmu)) put(book(m[1].trim()), Number(m[2]), Number(m[3]), m[4]);
  const full = books.filter((b) => Object.keys(b.chapters).length);
  if (!full.length) throw new Error('There are no Bible verses in this file.');
  return { name: (title || fileName.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '') || 'Bible').slice(0, 80), books: full };
}

/** { book: words, chapter, parts: [[from, to]] } of "1 Cor 13:4-7, 13", or null. Without verses the whole chapter. */
export function readReference(text) {
  const m = /^\s*((?:[1-3]|i{1,3})?\s*[^\d:]+?)\.?\s*(\d{1,3})(?:\s*[:.,]\s*([\d\s,–-]+))?\s*$/iu.exec(String(text ?? ''));
  if (!m) return null;
  const parts = (m[3] || '').split(',').map((p) => /^\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*$/.exec(p)).filter(Boolean).map((p) => [Number(p[1]), Number(p[2] || p[1])]);
  return m[3] && !parts.length ? null : { book: m[1].trim(), chapter: Number(m[2]), parts };
}
export function findBook(bible, wanted) {
  const w = flat(wanted),
    b = known(wanted);
  return (
    bible.books.find((x) => flat(x.name) === w) || (b && bible.books.find((x) => x.number === b.number)) || bible.books.find((x) => flat(x.name).startsWith(w)) ||
    bible.books.find((x) => BOOKS[x.number - 1] && flat(BOOKS[x.number - 1].name).startsWith(w)) || null
  );
}
/** { title, verses: [{ verse, text }] } for a reference; an Error says in words what is missing. */
export function passage(bible, reference) {
  const r = readReference(reference);
  if (!r) throw new Error('Write a place such as John 3:16 or Psalm 23:1-4.');
  const book = findBook(bible, r.book);
  if (!book) throw new Error(bible.name + ' has no book called ' + r.book + '.');
  const chapter = book.chapters[r.chapter];
  if (!chapter) throw new Error(book.name + ' has no chapter ' + r.chapter + ' here.');
  const verses = Object.keys(chapter).map(Number).sort((a, b) => a - b).filter((v) => !r.parts.length || r.parts.some(([a, b]) => v >= a && v <= b)).map((verse) => ({ verse, text: chapter[verse] }));
  if (!verses.length) throw new Error(book.name + ' ' + r.chapter + ' has no such verse here.');
  return { title: book.name + ' ' + r.chapter + (r.parts.length ? ':' + r.parts.map(([a, b]) => (a === b ? a : a + '–' + b)).join(', ') : ''), verses };
}
/** Verses that hold every word, at most `most`: [{ place, text }]. */
export function searchBible(bible, query, most = 30) {
  const wanted = String(query).toLowerCase().split(/\s+/).filter(Boolean),
    out = [];
  if (!wanted.length) return out;
  for (const b of bible.books)
    for (const [c, verses] of Object.entries(b.chapters))
      for (const [v, text] of Object.entries(verses)) {
        const low = text.toLowerCase();
        if (wanted.every((w) => low.includes(w)) && out.push({ place: b.name + ' ' + c + ':' + v, text }) >= most) return out;
      }
  return out;
}
/** A passage as sections for the text overlay: parts of at most `letters` letters, each with its verse number, and the place at the end. */
export function passageSections({ title, verses }, version = '', letters = 170) {
  const out = [];
  for (const { verse, text } of verses) {
    let now = verses.length > 1 ? verse + ' ' : '';
    for (const word of text.split(' ')) {
      if (now.length + word.length > letters && now.trim()) {
        out.push({ name: title, lines: [now.trim()] });
        now = '';
      }
      now += word + ' ';
    }
    out.push({ name: title, lines: [now.trim()] });
  }
  for (const s of out) s.lines.push(title + (version ? ' · ' + version : ''));
  return out;
}
