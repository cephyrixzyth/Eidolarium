import assert from 'node:assert/strict';
import test from 'node:test';
import { autoPool, createSceneMarks, matchesFilter, mutateControls, sanitizeMarks } from '../scene-marks.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
};

test('marks persist ratings, labels, skip and hotkeys', () => {
  const storage = memory();
  const a = createSceneMarks(storage);
  a.set('aurora', { rating: 4, color: 'blue', skip: true, hotkey: 'KeyQ' });
  const b = createSceneMarks(storage);
  assert.deepEqual(b.get('aurora'), { rating: 4, color: 'blue', skip: true, hotkey: 'KeyQ' });
  assert.equal(b.sceneForKey('KeyQ'), 'aurora');
  b.set('aurora', { rating: undefined, skip: undefined });
  assert.deepEqual(b.get('aurora'), { color: 'blue', hotkey: 'KeyQ' });
});

test('sanitize drops bad values', () => {
  const clean = sanitizeMarks({ scenes: { ok: { rating: 9, color: 'pink', hotkey: '!!' }, 'bad id!': { rating: 3 } } });
  assert.deepEqual(clean.scenes, {});
});

test('autopilot pool honours skip, ratings and playlists', () => {
  const marks = createSceneMarks(memory());
  const scenes = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  marks.set('a', { skip: true });
  marks.set('b', { rating: 3 });
  marks.set('c', { rating: 5 });
  assert.deepEqual(autoPool(scenes, marks).map((s) => s.id), ['b', 'c', 'd']);
  assert.deepEqual(autoPool(scenes, marks, 'rated').map((s) => s.id), ['b', 'c']);
  assert.deepEqual(autoPool(scenes, marks, 'top').map((s) => s.id), ['c']);
  marks.createPlaylist('Set 1');
  marks.toggleInPlaylist('Set 1', 'd');
  assert.deepEqual(autoPool(scenes, marks, 'playlist').map((s) => s.id), ['d']);
  assert.equal(matchesFilter({ id: 'd' }, marks, 'playlist:Set 1'), true);
  assert.equal(matchesFilter({ id: 'b' }, marks, 'playlist:Set 1'), false);
});

test('mutations stay in range', () => {
  const set = mutateControls({ intensity: 1, scale: 0, motion: 0.5, hue: 0.95 }, 8, 0.5);
  assert.equal(set.length, 8);
  for (const c of set) for (const v of Object.values(c)) assert.ok(v >= 0 && v <= 1);
});

test('ratings go to another computer by id or by name', async () => {
  const { marksFile, mergeMarksFile, sanitizeMarks } = await import('../scene-marks.js');
  const mine = sanitizeMarks({ scenes: { 'user-1': { rating: 5, hotkey: 'KeyQ' }, loom: { skip: true }, gone: { hotkey: 'KeyW' } }, playlists: { Set: ['user-1', 'loom'] } });
  const text = marksFile(mine, (id) => ({ 'user-1': 'Warp Nine', loom: 'Orbital Loom' })[id]);
  assert.equal(JSON.parse(text).scenes.length, 2);
  const theirs = sanitizeMarks({ scenes: { 'user-9': { color: 'red', rating: 1 } }, playlists: { Set: ['fern'] } });
  const { data, matched, missing } = mergeMarksFile(text, theirs, [{ id: 'user-9', name: 'warp nine' }, { id: 'fern', name: 'Fern' }]);
  assert.equal(matched, 1);
  assert.deepEqual(missing, ['Orbital Loom']);
  assert.deepEqual(data.scenes, { 'user-9': { rating: 5, color: 'red' } });
  assert.deepEqual(data.playlists, { Set: ['fern', 'user-9'] });
  assert.throws(() => mergeMarksFile('{}', theirs, []), /ratings file/);
});

test('strong words are masked on screen and saved as they were', async () => {
  const { cleanName, tidyNames } = await import('../clean-names.js');
  const { packAsset } = await import('../project.js');
  assert.equal(cleanName('Holy Shit (remix)'), 'Holy S••• (remix)');
  for (const fine of ['Scunthorpe glass', 'Peacock Dickens', 'Grape shift', 'Titan classic']) assert.equal(cleanName(fine), fine);
  const scene = { id: 'user-1', kind: 'milk', name: 'Fuckup 9', source: 'x' };
  assert.equal(tidyNames([scene], true), true);
  assert.equal(scene.name, 'F•••••' + ' 9');
  assert.equal(packAsset(scene).name, 'Fuckup 9');
  tidyNames([scene], false);
  assert.deepEqual(scene, { id: 'user-1', kind: 'milk', name: 'Fuckup 9', source: 'x' });
});
