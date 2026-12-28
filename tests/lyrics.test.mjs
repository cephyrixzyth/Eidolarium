import test from 'node:test';
import assert from 'node:assert/strict';
import { createLyricStore, createPlayerClock, findLyrics, isTimed, lineAt, nextLine, parseLrc, pickLyrics, plainTitle, wordsLit, writeLrc } from '../lyrics.js';

test('reads lrc files with repeats, tags, offset and word times', () => {
  const got = parseLrc('\ufeff[ti:Song]\r\n[ar:Band]\r\n[offset:500]\r\n[00:10.00][00:30.5]Again and again\r\n[00:20]\r\n[01:02:50]<01:02.50>One <01:03.00> two\r\nno time');
  assert.equal(got.title, 'Song');
  assert.equal(got.artist, 'Band');
  assert.deepEqual(got.lines.map((l) => [l.time, l.text]), [[9.5, 'Again and again'], [19.5, ''], [30, 'Again and again'], [62, 'One two']]);
  assert.deepEqual(got.lines[3].words, [62, 62.5]);
  assert.equal(isTimed('just\nwords [chorus]'), false);
  assert.equal(parseLrc(null).lines.length, 0);
});
test('word times move along with a repeated line', () => {
  const { lines } = parseLrc('[00:10.00][00:20.00]<00:10.00>a <00:11.00>b');
  assert.deepEqual(lines.map((l) => l.words), [[10, 11], [20, 21]]);
});
test('writes what it reads', () => {
  const text = '[ti:S]\n[ar:B]\n[00:01.50]<00:01.50>One <00:02.00>two\n[00:59.99]Three\n[01:00.00]';
  assert.equal(writeLrc(parseLrc(text).lines, { title: 'S', artist: 'B' }), text);
  assert.equal(writeLrc([{ time: 59.999, text: 'x' }]), '[01:00.00]x');
});
test('finds the line and its words', () => {
  const { lines } = parseLrc('[00:02.00]aa bb cc\n[00:06.00]\n[00:08.00]next');
  assert.deepEqual([0, 2, 5.9, 6, 100].map((t) => lineAt(lines, t)), [-1, 0, 0, 1, 2]);
  assert.equal(lineAt([], 3), -1);
  assert.deepEqual([1, 2, 2.7, 3.3, 5].map((t) => wordsLit(lines, 0, t)), [0, 1, 2, 3, 3]);
  assert.equal(wordsLit(lines, 1, 7), 0);
  assert.equal(nextLine(lines, 0), 'next');
  assert.equal(nextLine(lines, 2), '');
});
test('picks the right song', () => {
  const r = (o) => ({ trackName: 'Song', artistName: 'Band', duration: 200, syncedLyrics: '[00:01.00]a', plainLyrics: 'a', ...o });
  const track = { title: 'Song (feat. X)', artist: 'Bänd' };
  assert.equal(pickLyrics([r({ duration: 230 }), r({ duration: 201 })], track, 200).off, 1);
  assert.equal(pickLyrics([r({ trackName: 'Song (Live)' }), r({ artistName: 'Someone' })], track, 200), null);
  assert.equal(pickLyrics([r({ syncedLyrics: null }), r({ duration: 204 })], track, 200).timed, true);
  assert.equal(pickLyrics([r({ syncedLyrics: null, plainLyrics: 'words' })], track).text, 'words');
  assert.equal(pickLyrics([r({ syncedLyrics: null, plainLyrics: null })], track), null);
  assert.equal(pickLyrics({ error: 1 }, track), null);
  assert.equal(plainTitle('Song - 2011 Remaster'), 'Song');
  assert.equal(plainTitle('Song (Someone Remix)'), 'Song (Someone Remix)');
});
test('asks LRCLIB for title and artist only', async () => {
  let asked;
  const answer = (status, body) => async (u) => ((asked = u), { ok: status === 200, status, json: async () => body });
  assert.equal(await findLyrics({ title: 'A & B', artist: 'C', album: 'D' }, 10, answer(200, [])), null);
  assert.equal(asked, 'https://lrclib.net/api/search?track_name=A+%26+B&artist_name=C');
  await assert.rejects(findLyrics({ title: 'A' }, 0, answer(429)), /pause/);
  await assert.rejects(findLyrics({ title: 'A' }, 0, answer(500)), /500/);
});
test('keeps lyrics by track', () => {
  const data = {};
  const store = createLyricStore({ getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = v) });
  const track = { title: 'Song', artist: 'Band' };
  assert.equal(store.get(track), null);
  store.put(track, '[00:01.00]a', 0.4);
  assert.deepEqual(store.get(track), { text: '[00:01.00]a', nudge: 0.4 });
  store.put(track, ' ');
  assert.equal(store.get(track), null);
  assert.equal(createLyricStore({ getItem: () => '{bad', setItem: () => { throw new Error('full'); } }).put(track, 'x'), false);
});
test('the player clock runs on between readings and jumps only when it must', () => {
  const c = createPlayerClock();
  assert.equal(c.now(0), null);
  c.read(10, true, 0, 0.5);
  assert.equal(c.now(1000), 11.5);
  c.read(11.8, true, 1000);
  assert.ok(Math.abs(c.now(1000) - 11.56) < 1e-9);
  c.read(60, true, 2000);
  assert.equal(c.now(2000), 60);
  c.read(61, false, 3000);
  assert.equal(c.now(9000), 61);
  c.read(NaN, true, 9000);
  assert.equal(c.now(9000), null);
});
