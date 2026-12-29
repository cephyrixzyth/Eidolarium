// Karaoke: CD+G pictures, UltraStar files, the fair queue, song wishes and points.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCdg, createScore, groupFiles, isCdg, linesAt, linesFromLrc, offBy, orderQueue, parseUltraStar, roundFor, searchSongs, singerKey, songName, songWished, voicePitch } from '../karaoke.js';

const packet = (instruction, data) => {
  const p = new Uint8Array(24);
  p[0] = 9;
  p[1] = instruction;
  p.set(data, 4);
  return p;
};
const join = (list) => {
  const out = new Uint8Array(list.length * 24);
  list.forEach((p, i) => out.set(p, i * 24));
  return out;
};
const colours = packet(30, [0, 0, 0x3c, 0, 0x03, 0x30]); // 0 black, 1 red, 2 green

test('A CD+G draws tiles, combines colours and goes back in time', () => {
  const bytes = join([colours, packet(1, [0, 0]), packet(6, [0, 1, 1, 1, 0b100001, ...Array(11).fill(0)]), packet(38, [0, 3, 1, 1, 0b100000, ...Array(11).fill(0)])]);
  assert.equal(isCdg(bytes), true);
  assert.equal(isCdg(new Uint8Array(96)), false);
  const cdg = createCdg(bytes),
    at = 12 * 300 + 6;
  assert.equal(cdg.to(3.1 / 300), true);
  assert.deepEqual([cdg.pixels[at], cdg.pixels[at + 1], cdg.pixels[at + 5]], [1, 0, 1]);
  assert.deepEqual(cdg.colours.slice(0, 3), [[0, 0, 0], [255, 0, 0], [0, 255, 0]]);
  cdg.to(1);
  assert.equal(cdg.pixels[at], 2);
  assert.equal(cdg.to(1), false);
  cdg.to(3.1 / 300);
  assert.equal(cdg.pixels[at], 1);
});
test('A CD+G scrolls, with and without what leaves the picture', () => {
  const draw = packet(6, [0, 1, 0, 0, 0b111111, ...Array(11).fill(0)]);
  const around = createCdg(join([draw, packet(24, [0, 0x20, 0])]));
  around.to(1);
  assert.equal(around.pixels[294], 1);
  const away = createCdg(join([draw, packet(20, [2, 0x20, 0])]));
  away.to(1);
  assert.deepEqual([away.pixels[294], away.pixels[0]], [2, 0]);
});
const SONG = '#TITLE:Test\n#ARTIST:Nobody\n#MP3:a.mp3\n#BPM:60\n#GAP:1000\n: 0 4 9 La\n* 4 4 11 la\n- 8\nF 12 4 0 talk\nE\n';
test('An UltraStar file becomes lines with notes in seconds', () => {
  const s = parseUltraStar(SONG);
  assert.deepEqual([s.title, s.artist, s.audio], ['Test', 'Nobody', 'a.mp3']);
  const [one, two] = s.voices[0].lines;
  // Four of the file's steps go into one beat.
  assert.deepEqual(one.parts.map((p) => [p.t, p.d]), [[1, 1], [2, 1]]);
  assert.equal(one.parts[1].pitch - one.parts[0].pitch, 2);
  assert.equal(two.text, 'talk');
  assert.throws(() => parseUltraStar('Dear diary'));
});
test('A duet keeps its two voices', () => {
  const s = parseUltraStar('#TITLE:T\n#BPM:60\n#MP3:a.mp3\nP1\n: 0 4 0 one\nP2\n: 4 4 0 two\nE\n');
  assert.deepEqual(s.voices.map((v) => v.lines[0].text), ['one', 'two']);
});
test('The line that is on fills as it is sung', () => {
  const { lines } = parseUltraStar(SONG).voices[0],
    now = linesAt(lines, 1.5);
  assert.equal(now.line, lines[0]);
  assert.deepEqual(now.done, [0.5, 0]);
  assert.equal(now.next, lines[1]);
  assert.ok(linesAt(lines, 0).wait > 0.9);
  assert.equal(linesAt(lines, 60).line, null);
});
test('An .lrc gives each word its time', () => {
  const s = linesFromLrc('[ti:Test]\n[00:01.00]one two\n[00:03.00]three');
  assert.equal(s.voices[0].lines[0].parts.length, 2);
  assert.equal(s.voices[0].lines[1].start, 3);
  assert.throws(() => linesFromLrc('no times'));
});
test('File names and folders become songs', () => {
  assert.deepEqual(songName('disc/SC1234-05 - Some Band - A Song.cdg'), { artist: 'Some Band', title: 'A Song' });
  assert.deepEqual(songName('Just_a_title.zip'), { artist: '', title: 'Just a title' });
  const songs = groupFiles(['a/One.cdg', 'a/One.mp3', 'a/Alone.cdg', 'b/Two.zip', 'c/s.txt', 'c/tune.ogg', 'c/readme.txt']);
  assert.deepEqual(songs.map((s) => s.kind), ['cdg', 'zip', 'ultrastar']);
  assert.equal(songs[2].find('TUNE.ogg'), 'c/tune.ogg');
});
test('A wish finds the one song it means', () => {
  const songs = [{ title: 'Été', artist: 'Anna' }, { title: 'Winter', artist: 'Bob' }, { title: 'Winter Sun', artist: 'Bob' }];
  assert.equal(searchSongs(songs, 'ete')[0], songs[0]);
  assert.equal(songWished(songs, 'Winter by Bob'), songs[1]);
  assert.equal(songWished(songs, 'bob'), null);
  assert.equal(songWished(songs, 'nothing like it'), null);
});
test('Everyone sings once before anyone sings again', () => {
  const sung = {},
    queue = [];
  const add = (singer) => queue.push({ id: queue.length, singer, round: roundFor(singer, sung, queue) });
  for (const s of ['Ann', 'Ann', 'Ben', 'Cy']) add(s);
  const names = (turns) => orderQueue(queue, turns, sung).map((q) => q.singer).join(' ');
  assert.equal(names(true), 'Ann Ben Cy Ann');
  assert.equal(names(false), 'Ann Ann Ben Cy');
  // Ann has sung; a newcomer still comes before her second song.
  sung[singerKey('Ann')] = queue.shift().round;
  add('Dee');
  assert.match(names(true), /Ann$/);
  queue.at(-1).first = true;
  assert.match(names(true), /^Dee/);
});
test('A voice has a pitch, noise and silence have none', () => {
  const rate = 48000,
    tone = (f) => Float32Array.from({ length: 2048 }, (_, i) => 0.3 * Math.sin((2 * Math.PI * f * i) / rate) + 0.15 * Math.sin((4 * Math.PI * f * i) / rate));
  for (const [f, note] of [[440, 69], [110, 45], [261.63, 60]]) assert.ok(Math.abs(voicePitch(tone(f), rate) - note) < 0.2, f + ' Hz');
  assert.equal(voicePitch(new Float32Array(2048), rate), null);
  let seed = 1;
  assert.equal(voicePitch(Float32Array.from({ length: 2048 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5)), rate), null);
});
test('Points follow the notes, in any octave, and gold ones count twice', () => {
  assert.equal(offBy(69, 57), 0);
  assert.equal(offBy(70, 57), 1);
  const { lines } = parseUltraStar(SONG).voices[0],
    [la] = lines[0].parts;
  const good = createScore(lines);
  for (let t = 0; t < 6; t += 0.05) {
    const p = lines.flatMap((l) => l.parts).find((q) => t < q.t + q.d && t + 0.05 > q.t);
    good.hear(p ? p.pitch - 12 : null, t, t + 0.05);
  }
  assert.ok(good.points > 9500, String(good.points));
  const half = createScore(lines);
  half.hear(la.pitch, 1, 2);
  assert.equal(half.points, 3333);
  const bad = createScore(lines);
  bad.hear(la.pitch + 6, 1, 2);
  assert.equal(bad.points, 0);
});
