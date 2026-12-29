import assert from 'node:assert/strict';
import test from 'node:test';
import { parseLrc } from '../lyrics.js';
import { readSubtitles, subtitleLines, writeSubtitles } from '../subtitle-files.js';
import { cutSections, headingOf, readBlocks, readSongs, rtfText, sectionName, songText } from '../song-files.js';
import { passage, passageSections, readBible, readReference, searchBible } from '../bible-text.js';
import { decodeText, textOf, within, xmlTree } from '../xml-tree.js';

const song = async (text, name) => (await readSongs(new TextEncoder().encode(text), name))[0];
const GRACE = ['Amazing grace, how sweet the sound', 'That saved a wretch like me'];

test('SubRip, with a missing empty line, tags and two lines', () => {
  const got = readSubtitles('\ufeff1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello &amp; welcome</i>\r\nto the show\r\n2\r\n00:00:03,000 --> 00:01:00,25\r\n{\\an8}Two\r\n\r\n3\r\n01:00:00,000 --> 00:00:01,000\r\nbackwards\r\n');
  assert.deepEqual(got, [{ start: 1.5, end: 3, text: 'Hello & welcome\nto the show' }, { start: 3, end: 60.25, text: 'Two' }]);
});
test('WebVTT with words that have times, YouTube and MicroDVD', () => {
  const vtt = readSubtitles('WEBVTT\n\nNOTE a remark\n\nid\n00:01.000 --> 00:04.000 align:start\nNever <00:01.200>gonna <00:01.500>give\n');
  assert.deepEqual(vtt, [{ start: 1, end: 4, text: 'Never gonna give', words: [1, 1.2, 1.5] }]);
  assert.deepEqual(readSubtitles('0:00:01.000,0:00:02.500\nHi\n'), [{ start: 1, end: 2.5, text: 'Hi' }]);
  assert.deepEqual(readSubtitles('{1}{1}10\n{20}{30}One|two\n'), [{ start: 2, end: 3, text: 'One\ntwo' }]);
  assert.deepEqual(readSubtitles('just words'), []);
});
test('Advanced SubStation with karaoke marks, and drawings left out', () => {
  const got = readSubtitles('[Script Info]\nTitle: x\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:03.00,Main,{\\k20}Nev{\\k30}er, {\\k40}gonna\nDialogue: 0,0:00:04.00,0:00:05.00,Main,{\\i1}One\\NTwo, three\nDialogue: 0,0:00:04.00,0:00:05.00,Main,{\\p1}m 0 0 l 9 9\n');
  assert.equal(got.length, 2);
  assert.equal(got[0].text, 'Never, gonna');
  assert.deepEqual(got[0].words.map((w) => Math.round(w * 100)), [100, 150]);
  assert.equal(got[1].text, 'One\nTwo, three');
});
test('TTML', () => {
  const got = readSubtitles('<?xml version="1.0"?><tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="x" ttp:frameRate="25"><body><div><p begin="00:00:01:05" end="2.5s">Hello<br/>there</p><p begin="3s" dur="500ms">Bye</p></div></body></tt>');
  assert.deepEqual(got, [{ start: 1.2, end: 2.5, text: 'Hello\nthere' }, { start: 3, end: 3.5, text: 'Bye' }]);
});
test('subtitles as timed lines and back', () => {
  const cues = [{ start: 1, end: 2, text: 'A\nb' }, { start: 2, end: 3, text: 'C' }, { start: 9, end: 10, text: 'D' }];
  const lines = subtitleLines(cues);
  assert.deepEqual(lines.map((l) => [l.time, l.text]), [[1, 'A\nb'], [2, 'C'], [3, ''], [9, 'D'], [10, '']]);
  assert.deepEqual(readSubtitles(writeSubtitles(lines)), cues);
  assert.deepEqual(readSubtitles(writeSubtitles(lines, 'vtt')), cues);
  // A timed song without ends: a line does not stay through a long break.
  assert.deepEqual(readSubtitles(writeSubtitles(parseLrc('[00:01]a <b\n[00:20]c').lines, 'vtt')), [{ start: 1, end: 8, text: 'a <b' }, { start: 20, end: 24, text: 'c' }]);
});

test('OpenSong, with chords, verses under one line and an order', async () => {
  const s = await song('<?xml version="1.0"?><song><title>Grace</title><author>J. Newton</author><presentation>V1 C V1</presentation><lyrics>[V]\n.G   C\n1Amazing gra__ce,|how sweet\n2Through many dangers\n[C]\n My chains are gone\n;remark\n</lyrics></song>', 'Grace');
  assert.deepEqual(s.sections, [{ name: 'Verse 1', lines: ['Amazing grace,', 'how sweet'] }, { name: 'Chorus', lines: ['My chains are gone'] }, { name: 'Verse 1', lines: ['Amazing grace,', 'how sweet'] }]);
  assert.equal(s.author, 'J. Newton');
});
test('OpenLyrics', async () => {
  const s = await song('<song xmlns="http://openlyrics.info/namespace/2009/song"><properties><titles><title>Grace</title></titles><authors><author>A</author><author>B</author></authors><verseOrder>v1 c v1</verseOrder></properties><lyrics><verse name="v1"><lines><chord name="D"/>Amazing grace,<br/>how sweet</lines></verse><verse name="c"><lines>Oh</lines></verse></lyrics></song>', 'x.xml');
  assert.deepEqual(s.sections.map((x) => x.name), ['Verse 1', 'Chorus', 'Verse 1']);
  assert.deepEqual(s.sections[0].lines, ['Amazing grace,', 'how sweet']);
  assert.equal(s.author, 'A, B');
});
test('ChordPro', async () => {
  const s = await song('# remark\n{title: Grace}\n{artist: J. Newton}\n[G]Amazing [C]grace, how sweet the [G]sound\nThat saved a wretch like me\n\n{soc}\n[G]   [D]\nOh my\n{eoc}\n\nI once was lost\n{start_of_tab}\ne|---1---|\n{end_of_tab}\n{chorus}\n', 'g.cho');
  assert.deepEqual(s.sections, [{ name: 'Verse 1', lines: GRACE }, { name: 'Chorus', lines: ['Oh my'] }, { name: 'Verse 2', lines: ['I once was lost'] }, { name: 'Chorus', lines: ['Oh my'] }]);
  assert.equal(s.title, 'Grace');
});
test('SongBeamer, CCLI and plain text', async () => {
  const beam = await song('#LangCount=1\n#Title=Grace\n#VerseOrder=Verse 1,Chorus,Verse 1\n---\nVerse 1\nAmazing\n---\nChorus\nOh\n', 'g.sng');
  assert.deepEqual(beam.sections.map((x) => x.name + ': ' + x.lines), ['Verse 1: Amazing', 'Chorus: Oh', 'Verse 1: Amazing']);
  const usr = await song('[File]\nType=SongSelect Import File\n[S A1]\nTitle=Grace\nAuthor=J|N\nFields=Verse 1/tChorus 1\nWords=Amazing/ngrace/tOh/n', 'g.usr');
  assert.deepEqual(usr.sections, [{ name: 'Verse 1', lines: ['Amazing', 'grace'] }, { name: 'Chorus 1', lines: ['Oh'] }]);
  const plain = await song('Grace\n\n\nVerse 1\nAmazing\ngrace\n\nChorus\nOh\n\nJohn Newton\nCCLI Song # 1\n© 1779', 'g.txt');
  assert.deepEqual([plain.title, plain.author, plain.copyright, plain.sections.length], ['Grace', 'John Newton', '© 1779', 2]);
});
test('ProPresenter: Rich Text inside XML, and inside its later format', async () => {
  const rtf = String.raw`{\rtf1\ansi\uc1{\fonttbl\f0 Arial;}{\*\hidden x}\f0\fs60 Amazing gr\'e2ce,\par how \u8220?sweet\u8221? \{it\} is}`;
  assert.equal(rtfText(rtf), 'Amazing grâce,\nhow “sweet” {it} is');
  const xml = '<RVPresentationDocument CCLISongTitle="Grace"><array rvXMLIvarName="groups"><RVSlideGrouping name="Verse 1"><array><RVDisplaySlide><array><RVTextElement><NSString rvXMLIvarName="RTFData">' + btoa(rtf) + '</NSString></RVTextElement></array></RVDisplaySlide></array></RVSlideGrouping></array></RVPresentationDocument>';
  assert.deepEqual((await song(xml, 'g.pro6')).sections, [{ name: 'Verse 1', lines: ['Amazing grâce,', 'how “sweet” {it} is'] }]);
  const later = new Uint8Array([10, 5, 1, 2, ...new TextEncoder().encode('junk' + rtf), 0, 3, ...new TextEncoder().encode(String.raw`{\rtf1 Two\line three}`), 9]);
  const [s] = await readSongs(later, 'Service/Grace.pro');
  assert.equal(s.title, 'Grace');
  assert.deepEqual(s.sections.map((x) => x.lines), [['Amazing grâce,', 'how “sweet” {it} is'], ['Two', 'three']]);
});
test('an OpenLP service holds several songs', async () => {
  const items = [{ openlp_core: {} }, { serviceitem: { header: { name: 'songs', title: 'Grace', footer: ['Grace', 'Written by: J. Newton'] }, data: [{ title: 'Amazing', raw_slide: 'Amazing {st}grace{/st}\nhow sweet', verseTag: 'V1' }] } }, { serviceitem: { header: { name: 'images', title: 'x' }, data: [{}] } }, { serviceitem: { header: { name: 'custom', title: 'Welcome' }, data: [{ raw_slide: 'Hello' }] } }];
  const got = await readSongs(new TextEncoder().encode(JSON.stringify(items)), 'sunday.osj');
  assert.deepEqual(got.map((s) => [s.title, s.author, s.sections]), [['Grace', 'J. Newton', [{ name: 'Verse 1', lines: ['Amazing grace', 'how sweet'] }]], ['Welcome', '', [{ name: '', lines: ['Hello'] }]]]);
});
test('files with nothing to sing are refused', async () => {
  await assert.rejects(song('<html><body/></html>', 'x.xml'), /no song/);
  await assert.rejects(song('   ', 'x.txt'), /no words/);
});
test('parts of a few lines, and the text they are edited in', () => {
  const six = [{ name: 'Verse 1', lines: ['1', '2', '3', '4', '5', '6'] }];
  assert.deepEqual(cutSections(six, 4).map((s) => s.lines.length), [3, 3]);
  assert.deepEqual(cutSections(six, 99), six);
  assert.deepEqual(readBlocks(songText([...six, { name: '', lines: ['x'] }])), [...six, { name: '', lines: ['x'] }]);
  assert.equal(headingOf('[Chorus]'), 'Chorus');
  assert.equal(headingOf('[00:12.00]') + headingOf('[ti:Song]') + headingOf('Chorus'), '');
  assert.equal(headingOf('[1 John 3:17]'), '1 John 3:17');
  assert.equal(sectionName('c'), 'Chorus');
  assert.equal(sectionName('Strophe 2'), 'Strophe 2');
});

const VERSE = 'For God so loved the world';
const bibles = {
  opensong: `<bible name="KJV"><b n="Psalms"><c n="23"><v n="1">The LORD is my shepherd;</v><v n="2">He maketh me</v></c></b><b n="John"><c n="3"><v n="16">${VERSE}</v><v n="17">For God sent</v></c></b></bible>`,
  zefania: `<?xml version="1.0"?><XMLBIBLE biblename="KJV"><BIBLEBOOK bnumber="19" bname="Psalms"><CHAPTER cnumber="23"><VERS vnumber="1">The LORD is my shepherd;</VERS><VERS vnumber="2">He <STYLE>maketh</STYLE> me</VERS></CHAPTER></BIBLEBOOK><BIBLEBOOK bnumber="43"><CHAPTER cnumber="3"><VERS vnumber="16">${VERSE}<NOTE>n</NOTE></VERS><VERS vnumber="17">For God sent</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`,
  osis: `<osis><osisText><header><work><title>KJV</title></work></header><div><chapter osisID="Ps.23"><verse osisID="Ps.23.1">The LORD is my shepherd;</verse><verse osisID="Ps.23.2">He maketh me</verse></chapter><verse sID="John.3.16" osisID="John.3.16"/>${VERSE}<note>n</note><verse eID="John.3.16"/> <verse sID="John.3.17" osisID="John.3.17"/>For God sent<verse eID="John.3.17"/></div></osisText></osis>`,
  usfx: `<usfx><book id="PSA"><c id="23"/><p><v id="1" bcv="PSA.23.1"/>The LORD is my shepherd;<ve/><v id="2"/>He maketh me<ve/></p></book><book id="JHN"><c id="3"/><p><v id="16"/>${VERSE}<f>n</f><ve/><v id="17"/>For God sent<ve/></p></book></usfx>`,
  list: `PSA 23:1 The LORD is my shepherd;\nPSA 23:2 He maketh me\nJHN 3:16 ${VERSE}\nJHN 3:17 For God sent\n`,
};
test('five kinds of Bible files', () => {
  for (const [kind, text] of Object.entries(bibles)) {
    const bible = readBible(text, 'KJV.xml');
    assert.equal(bible.name, 'KJV', kind);
    assert.deepEqual(passage(bible, 'John 3:16'), { title: 'John 3:16', verses: [{ verse: 16, text: VERSE }] }, kind);
    assert.deepEqual(passage(bible, 'ps 23').verses.map((v) => v.text), ['The LORD is my shepherd;', 'He maketh me'], kind);
  }
  assert.throws(() => readBible('<x/>'), /no Bible verses/);
});
test('places in the Bible', () => {
  assert.deepEqual(readReference('1 Cor 13:4-7, 13'), { book: '1 Cor', chapter: 13, parts: [[4, 7], [13, 13]] });
  assert.deepEqual(readReference('Psalm 23'), { book: 'Psalm', chapter: 23, parts: [] });
  assert.equal(readReference('John'), null);
  const bible = readBible(bibles.opensong);
  assert.throws(() => passage(bible, 'Mark 1:1'), /no book called Mark/);
  assert.throws(() => passage(bible, 'John 4'), /no chapter 4/);
  assert.throws(() => passage(bible, 'John 3:99'), /no such verse/);
  assert.deepEqual(searchBible(bible, 'god SENT').map((x) => x.place), ['John 3:17']);
  const parts = passageSections({ title: 'John 3:16–17', verses: [{ verse: 16, text: 'a '.repeat(150).trim() }, { verse: 17, text: 'b' }] }, 'KJV');
  assert.deepEqual(parts.map((p) => p.lines.length), [2, 2, 2]);
  assert.match(parts[0].lines[0], /^16 a/);
  assert.equal(parts[2].lines[1], 'John 3:16–17 · KJV');
});
test('XML that is untidy, and text in older letters', () => {
  const t = xmlTree('<!DOCTYPE x><a:p>one<a:br/>two<b>three</p><c>&#x41;&amp;</c>');
  assert.equal(textOf(t), 'onetwothreeA&');
  assert.equal(within(t, 'br').length, 1);
  assert.equal(decodeText(new Uint8Array([0x67, 0x72, 0xe2])), 'grâ');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0])), 'A');
});
