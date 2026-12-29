import assert from 'node:assert/strict';
import test from 'node:test';
import { atLightness, coverColours, drawCover, readCover } from '../cover-art.js';
import { validateOverlays } from '../overlays.js';
import { setCoverTheme, themeColors } from '../master-fx.js';

const JPEG = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
const PNG = [0x89, 0x50, 0x4e, 0x47, 9];
const be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chars = (s) => [...s].map((c) => c.charCodeAt(0));
const frame = (id, body) => [...chars(id), ...be(body.length), 0, 0, ...body];
const id3 = (...frames) => {
  const body = frames.flat();
  return new Uint8Array([...chars('ID3'), 3, 0, 0, 0, 0, (body.length >> 7) & 127, body.length & 127, ...body]);
};
const apic = (kind, picture, encoding = 0, note = [0]) => frame('APIC', [encoding, ...chars('image/jpeg'), 0, kind, ...note, ...picture]);

test('the front cover is found in MP3 and FLAC files', () => {
  assert.deepEqual([...readCover(id3(frame('TIT2', [0, 65]), apic(4, PNG), apic(3, JPEG))).bytes], JPEG);
  assert.equal(readCover(id3(apic(4, PNG))).type, 'image/png', 'any picture will do without a front cover');
  assert.deepEqual([...readCover(id3(apic(3, JPEG, 1, [0xff, 0xfe, 65, 0, 0, 0]))).bytes], JPEG, 'a description in UTF-16');
  assert.equal(readCover(id3(apic(3, [1, 2, 3]))), null);
  const picture = [...be(3), ...be(10), ...chars('image/jpeg'), ...be(2), 65, 66, ...be(1), ...be(1), ...be(24), ...be(0), ...be(JPEG.length), ...JPEG];
  const flac = new Uint8Array([...chars('fLaC'), 0, 0, 0, 2, 7, 7, 0x86, 0, 0, picture.length, ...picture]);
  assert.deepEqual([...readCover(flac).bytes], JPEG);
  assert.equal(readCover(new Uint8Array(3)), null);
});

test('a cover lends its shadows, main colour and highlights', () => {
  const px = (c, n) => Array.from({ length: n }, () => [...c, 255]).flat();
  const [dark, mid, light] = coverColours([...px([10, 10, 30], 300), ...px([200, 30, 40], 200), ...px([240, 230, 200], 100)]);
  const l = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  assert.ok(l(dark) < 20 && l(mid) > 60 && l(mid) < 160 && l(light) >= 214, [dark, mid, light].join(' | '));
  assert.ok(mid[0] > mid[1] * 2, 'red stays red');
  for (const c of [dark, mid, light]) for (const v of c) assert.ok(v >= 0 && v <= 255);
  assert.equal(coverColours([1, 2, 3, 0]), null);
  assert.ok(coverColours(px([0, 0, 0], 4)), 'a black cover still gives three colours');
  assert.deepEqual(atLightness([0, 0, 255], 200).map((v) => v <= 255), [true, true, true]);
});

test('the cover theme is off until there is a cover', () => {
  assert.equal(themeColors('cover'), null);
  setCoverTheme(() => [0, 0, 0, 1, 0, 0, 1, 1, 1]);
  assert.equal(themeColors('cover').length, 9);
  setCoverTheme(() => null);
});

test('cover overlays', () => {
  const [o, still] = validateOverlays([{ id: 'oaaaaaa', kind: 'cover', style: 'nope' }, { id: 'obbbbbb', kind: 'cover', style: 'vinyl', still: true }]);
  assert.equal(o.style, 'square');
  assert.equal(still.still, true);
  assert.equal(drawCover({}, o, { art: null }), false);
});
