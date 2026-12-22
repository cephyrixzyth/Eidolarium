import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTrackWatch,
  cueForTrack,
  matchWindow,
  parseTrackName,
  readTags,
  trackAction,
  trackMatches,
  trackOfFile,
  trackText,
  validateNowPlaying,
} from '../now-playing.js';
import { routeCommand } from '../bridge-client.js';

const t = (artist, title, album = '') => ({ title, artist, album });

test('file names and window titles are read into artist and title', () => {
  assert.deepEqual(parseTrackName('03 - Boards of Canada - Roygbiv.mp3'), t('Boards of Canada', 'Roygbiv'));
  assert.deepEqual(parseTrackName('Untitled jam'), t('', 'Untitled jam'));
  assert.deepEqual(parseTrackName('99 Luftballons.flac').title, 'Luftballons', 'a leading number reads as a track number');
  assert.deepEqual(matchWindow('Orbital – Halcyon (Live) - VLC media player', '{artist} – {title} - VLC media player'), t('Orbital', 'Halcyon (Live)'));
  assert.deepEqual(matchWindow('[12] Autechre - Bike  [foobar2000]', '{any} {artist} - {title} [foobar2000]'), t('Autechre', 'Bike'));
  assert.equal(matchWindow('foobar2000', '{artist} - {title}'), null);
});

test('the text template leaves out what is missing', () => {
  assert.equal(trackText('{title}\n{artist}', t('A', 'B')), 'B\nA');
  assert.equal(trackText('{title}\n{artist}', t('', 'B')), 'B');
  assert.equal(trackText('Now: {artist} - {title}', t('', 'B')), 'Now:  - B');
  assert.equal(trackText('{artist} - {title}', t('', 'B')), 'B');
  assert.equal(trackText('{title}', null), '');
});

test('rules match parts of the name without case, accents or punctuation', () => {
  const track = t('Björk', 'Hyper-Ballad (Remix)');
  assert.ok(trackMatches('bjork', track));
  assert.ok(trackMatches('BJÖRK * remix', track));
  assert.ok(trackMatches('hyper ballad', track));
  assert.ok(!trackMatches('remix * bjork', track));
  assert.ok(!trackMatches('', track) && !trackMatches('*', track));
});

test('a track finds the cue named after it', () => {
  const cues = ['Intro', 'Halcyon', 'Halcyon and on', 'Belfast'];
  assert.equal(cueForTrack(cues, t('Orbital', 'Halcyon and on')), 2);
  assert.equal(cueForTrack(cues, t('Orbital', 'Belfast')), 3);
  assert.equal(cueForTrack(cues, t('Orbital', 'Chime')), -1);
});

test('nothing runs until armed; the first matching rule wins; moved cues are found by name', () => {
  const show = validateNowPlaying({
    armed: true,
    action: 'go',
    rules: [
      { match: 'orbital', action: 'cue', cue: 0, cueName: 'Halcyon' },
      { match: 'halcyon', action: 'stop-clips' },
      { match: 'talk', action: 'none' },
      { match: 'lost', action: 'cue', cue: 1, cueName: 'Gone' },
    ],
  });
  const cues = ['Intro', 'Halcyon'];
  assert.equal(show.armed, false);
  assert.equal(trackAction(show, t('Orbital', 'Halcyon'), cues), null);
  show.armed = true;
  assert.equal(trackAction(show, t('Orbital', 'Halcyon'), cues).cue, 1);
  assert.equal(trackAction(show, t('', 'Talk'), cues), null);
  assert.equal(trackAction(show, t('', 'Lost'), cues).cue, -1);
  assert.deepEqual(trackAction(show, t('', 'Other'), cues), { action: 'go' });
});

test('saved settings are cleaned', () => {
  const s = validateNowPlaying({ seconds: 1e9, action: 'x', template: 4, rules: [null, { match: 5, action: 'clip', layer: 99, slot: -2 }] });
  assert.equal(s.seconds, 600);
  assert.equal(s.action, 'none');
  assert.equal(s.template, '{title}\n{artist}');
  assert.deepEqual(s.rules, [{ match: '', action: 'clip', cue: 0, cueName: '', layer: 31, slot: 0 }]);
  assert.deepEqual(validateNowPlaying(null).rules, []);
});

test('a change must settle, and a pause keeps the track', () => {
  const w = createTrackWatch(1000);
  assert.equal(w.offer(t('A', 'One'), 0), null);
  assert.equal(w.offer(t('A', 'Two'), 900), null, 'still changing');
  assert.equal(w.offer(t('B', 'Two'), 1500), null);
  assert.equal(w.offer(t('B', 'Two'), 2500).artist, 'B');
  assert.equal(w.offer(t('B', 'Two'), 9000), null, 'reported once');
  assert.equal(w.offer(t('', ''), 9500), null);
  assert.equal(w.track.title, 'Two');
  assert.equal(w.offer(t('C', 'Three'), 9600, 0).title, 'Three', 'an announced track is taken at once');
});

const enc = new TextEncoder();
function id3(major, frames) {
  const size4 = (n) => (major === 4 ? [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127] : [n >> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
  const body = frames.flatMap(([id, data]) => (major === 2 ? [...enc.encode(id), 0, data.length >> 8, data.length & 255, ...data] : [...enc.encode(id), ...size4(data.length), 0, 0, ...data]));
  const n = body.length + 20;
  return Uint8Array.from([...enc.encode('ID3'), major, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127, ...body, ...Array(20).fill(0)]);
}
test('tags are read from ID3 and FLAC, and damaged ones do no harm', async () => {
  const utf16 = (s) => [1, 0xff, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
  assert.deepEqual(readTags(id3(3, [['TIT2', utf16('Jóga')], ['TPE1', [0, ...enc.encode('Bjork'), 0]]])), t('Bjork', 'Jóga'));
  const long = 'x'.repeat(200);
  assert.deepEqual(readTags(id3(4, [['TALB', [3, ...enc.encode(long)]], ['TIT2', [3, ...enc.encode('Ü')]]])), t('', 'Ü', long));
  assert.deepEqual(readTags(id3(2, [['TT2', [0, ...enc.encode('Old')]]])), t('', 'Old'));
  const le = (n) => [n & 255, (n >> 8) & 255, 0, 0];
  const comments = ['TITLE=Roygbiv', 'artist=BoC'].flatMap((c) => [...le(c.length), ...enc.encode(c)]);
  const vc = [...le(3), 97, 98, 99, ...le(2), ...comments];
  const flac = Uint8Array.from([...enc.encode('fLaC'), 0, 0, 0, 2, 0, 0, 132, 0, 0, vc.length, ...vc]);
  assert.deepEqual(readTags(flac), t('BoC', 'Roygbiv'));
  for (let cut = 0; cut < flac.length; cut++) {
    try {
      readTags(flac.slice(0, cut));
    } catch (e) {
      assert.ok(e instanceof RangeError);
    }
  }
  const file = (name, bytes) => ({ name, slice: () => ({ arrayBuffer: async () => bytes.buffer }) });
  assert.deepEqual(await trackOfFile(file('x.flac', flac)), t('BoC', 'Roygbiv'));
  assert.deepEqual(await trackOfFile(file('Plaid - Eyen.wav', new Uint8Array(4))), t('Plaid', 'Eyen'));
});

test('a track command reaches the studio', () => {
  let got = null;
  const api = { track: (x) => (got = x) };
  assert.equal(routeCommand({ type: 'track', title: 'A', artist: 'B' }, api), '');
  assert.equal(got.artist, 'B');
  assert.match(routeCommand({ type: 'track' }, api), /title/);
});
