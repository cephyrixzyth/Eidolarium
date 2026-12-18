import test from 'node:test';
import assert from 'node:assert/strict';
import { fitInside } from '../multiview.js';

test('sources are letterboxed inside their tile', () => {
  assert.deepEqual(fitInside(1920, 1080, 320, 180), [0, 0, 320, 180]);
  assert.deepEqual(fitInside(1080, 1080, 320, 180), [70, 0, 180, 180]);
  assert.deepEqual(fitInside(0, 0, 320, 180), [0, 0, 320, 180]);
});

import { cleanMonitors, pickMonitors, MAX_MONITORS } from '../multiview.js';

test('monitor layouts are cleaned', () => {
  assert.deepEqual(cleanMonitors(null), { custom: false, tiles: [], bg: 'black' });
  const c = cleanMonitors({ custom: true, tiles: ['program', 3, 'clip-0', ...Array(20).fill('deck-b')], bg: 'plaid' });
  assert.equal(c.custom, true);
  assert.equal(c.tiles.length, MAX_MONITORS);
  assert.deepEqual(c.tiles.slice(0, 2), ['program', 'clip-0']);
  assert.equal(c.bg, 'black');
  assert.equal(cleanMonitors({ bg: 'checker' }).bg, 'checker');
});

test('chosen monitors keep order, allow repeats and mark missing sources', () => {
  const list = [
    { id: 'program', label: 'Program', image: 1 },
    { id: 'clip-0', label: 'Layer 1', image: 2 },
  ];
  assert.deepEqual(pickMonitors({ custom: false }, list).map((s) => s.key), ['program', 'clip-0']);
  const shown = pickMonitors({ custom: true, tiles: ['clip-0', 'program', 'clip-0', 'clip-9'] }, list);
  assert.deepEqual(shown.map((s) => s.id), ['clip-0', 'program', 'clip-0', 'clip-9']);
  assert.equal(new Set(shown.map((s) => s.key)).size, 4);
  assert.equal(shown[3].label, 'Missing source');
  assert.equal(shown[3].image, null);
  assert.equal(shown[2].index, 2);
});
