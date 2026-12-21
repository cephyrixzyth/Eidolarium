import test from 'node:test';
import assert from 'node:assert/strict';
import { stillSize, mediaFileName, receivePhoneMedia } from '../phone-media.js';

test('still clips fit 1920 x 1080 with even sides', () => {
  assert.deepEqual(stillSize(4032, 3024), [1440, 1080]);
  assert.deepEqual(stillSize(3024, 4032), [810, 1080]);
  assert.deepEqual(stillSize(641, 481), [642, 482]);
  assert.deepEqual(stillSize(0, 0), [1920, 1080]);
});

test('clip names get an extension that fits', () => {
  assert.equal(mediaFileName('IMG_0001.HEIC', 'image/jpeg'), 'IMG_0001.jpg');
  assert.equal(mediaFileName('clip', 'video/quicktime'), 'clip.mov');
  assert.equal(mediaFileName('', 'video/mp4'), 'Phone media.mp4');
});

test('a phone video lands in a free slot and can start at once', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init.headers['X-Eidolarium-Bridge']]);
    return { ok: true, blob: async () => new Blob(['v'], { type: 'video/mp4' }) };
  };
  const placed = [];
  const at = await receivePhoneMedia(
    { id: 'abcdef0123456789', name: 'walk.mp4', mime: 'video/mp4', layer: 1, show: true },
    { place: async (file, layer) => (placed.push([file.name, layer]), [layer, 3]), trigger: (...a) => placed.push(['play', ...a]), fetchImpl },
  );
  assert.deepEqual(at, [1, 3]);
  assert.deepEqual(calls, [['/api/phone-media/abcdef0123456789', '1']]);
  assert.deepEqual(placed, [['walk.mp4', 1], ['play', 1, 3]]);
  await assert.rejects(receivePhoneMedia({ id: 'x', name: 'a', mime: 'video/mp4' }, { place() {}, trigger() {}, fetchImpl: async () => ({ ok: false }) }));
});
