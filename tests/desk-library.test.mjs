import test from 'node:test';
import assert from 'node:assert/strict';
import { deskLibraries, pictureSize } from '../desk-library.js';
import { createDeskReader, sanitizeMap } from '../desk-control.js';

test('the numbers a desk sees are the values its channel sends', () => {
  const rows = sanitizeMap([{ from: 'dmx', universe: 257, channel: 8, to: 'cue' }, { from: 'dmx', universe: 257, channel: 9, to: 'clip.2' }]);
  const [cues, one, two] = deskLibraries({ cues: ['Intro', 'Drop'], layers: [['', 'Fog'], ['Sun', '']], rows, protocol: 'artnet' });
  assert.deepEqual(cues, { name: 'Cues', dmx: 'ArtNet/1/1/8', items: [{ n: 1, name: 'Intro' }, { n: 2, name: 'Drop' }] });
  assert.deepEqual([one.dmx, one.items, two.dmx], ['', [{ n: 2, name: 'Fog' }], 'ArtNet/1/1/9']);
  const reader = createDeskReader(), level = (v) => ({ trackers: new Map(), universes: new Map([[257, Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 1, v])]]) });
  assert.deepEqual(reader.read(rows, level(1)), []);
  assert.deepEqual(reader.read(rows, level(2)), [{ type: 'clip', layer: 1, slot: 1 }]);
  assert.deepEqual(reader.read(rows, level(0)), [{ type: 'clip', layer: 1, slot: null }]);
});

test('pictures keep their shape and fit one message', () => {
  assert.deepEqual(pictureSize(1280, 720, 128, 128, false), [128, 72]);
  const [w, h] = pictureSize(1280, 720, 512, 512, true);
  assert.ok(w * h * 3 <= 60000 && Math.abs(w / h - 16 / 9) < 0.05);
});
