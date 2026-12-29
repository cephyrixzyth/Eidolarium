import assert from 'node:assert/strict';
import test from 'node:test';
import { createEar, points, songIndex, songPrint, toEar } from '../song-ear.js';
import { inRoom, madeSong } from './fixtures/made-song.mjs';

const RATE = 22050;
const songs = Array.from({ length: 12 }, (_, i) => madeSong(i));
const index = songIndex(songs.map((s) => songPrint([s], RATE)));
/** Plays sound to a new ear, a second at a time, until it names a song. */
function play(sound) {
  const ear = createEar();
  for (let at = 0; at + RATE <= sound.length; at += RATE) {
    ear.push([sound.slice(at, at + RATE)], RATE);
    const found = ear.look(index);
    if (found) return { ...found, after: at / RATE + 1 };
  }
  return null;
}
const faster = (x, speed) => Float32Array.from({ length: Math.floor(x.length / speed) - 1 }, (_, i) => x[Math.floor(i * speed)]);

test('names a song from a few seconds in a room, and says how far on it is', () => {
  for (const [song, from] of [[0, 3], [5, 17], [11, 24]]) {
    const found = play(inRoom(songs[song].slice(from * RATE, (from + 14) * RATE), song));
    assert.equal(found?.song, song);
    assert.ok(Math.abs(found.position - from - found.after) < 0.2, found.position + ' ' + (from + found.after));
  }
});
test('knows it when a turntable plays it faster', () => {
  const found = play(inRoom(faster(songs[3].slice(5 * RATE, 22 * RATE), 1.04), 3));
  assert.equal(found?.song, 3);
  assert.ok(Math.abs(found.speed - 1.04) < 0.021);
});
test('says nothing about songs it does not know, or about silence', () => {
  for (let i = 100; i < 104; i++) assert.equal(play(inRoom(madeSong(i, 12), i)), null);
  assert.equal(play(new Float32Array(12 * RATE)), null);
  assert.deepEqual(points(new Float32Array(9000)), []);
});
test('sound is brought to 8 kHz in one channel', () => {
  const both = toEar([new Float32Array(44100).fill(1), new Float32Array(44100)], 44100);
  assert.ok(Math.abs(both.length - 8000) < 3);
  assert.ok(Math.abs(both[4000] - 0.5) < 1e-3);
});
