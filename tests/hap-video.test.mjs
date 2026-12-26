import test from 'node:test';
import assert from 'node:assert/strict';
import { openAsBlob, readFileSync } from 'node:fs';
import { hapTextures, readMovie, unsnap } from '../hap-video.js';

const fixture = (name) => new URL('./fixtures/' + name, import.meta.url);

test('Snappy data unpacks, with repeats that overlap themselves', () => {
  // "ab", then ten bytes copied from two back.
  assert.equal(Buffer.from(unsnap(Uint8Array.of(12, 1 << 2, 97, 98, (9 << 2) | 2, 2, 0))).toString(), 'abababababab');
  assert.throws(() => unsnap(Uint8Array.of(12, 1 << 2, 97)), /damaged/, 'cut short');
  assert.throws(() => unsnap(Uint8Array.of(4, 0, 97, (2 << 2) | 2, 9, 0)), /damaged/, 'a copy from before the start');
  assert.throws(() => unsnap(Uint8Array.of(255, 255, 255, 255, 15)), /damaged/, 'too large to be true');
});

for (const [file, codec, kind, bytes] of [
  ['hap.mov', 'Hap1', 'dxt1', 64 * 36 / 2],
  ['hap-alpha.mov', 'Hap5', 'dxt5', 64 * 36],
  ['hap-q.mov', 'HapY', 'ycocg', 64 * 36],
])
  test(file + ' is indexed and every picture unpacks', async () => {
    const movie = await readMovie(await openAsBlob(fixture(file)));
    assert.deepEqual([movie.codec, movie.width, movie.height, movie.frames.length], [codec, 64, 36, 6]);
    const all = readFileSync(fixture(file));
    for (const f of movie.frames) {
      assert.equal(f.us, 100000);
      const [t] = hapTextures(new Uint8Array(all.subarray(f.at, f.at + f.size)));
      assert.deepEqual([t.kind, t.data.length], [kind, bytes]);
    }
    const { at, size } = movie.frames[0];
    assert.throws(() => hapTextures(new Uint8Array(all.subarray(at, at + size - 9))), /damaged/);
  });

test('files that are not QuickTime, or are cut short, have no index', async () => {
  assert.equal(await readMovie(await openAsBlob(fixture('clip-magenta.webm'))), null);
  const all = readFileSync(fixture('hap.mov'));
  for (let n = 0; n < all.length; n += 37) {
    // Any answer but a crash or a hang will do.
    await readMovie(new Blob([all.subarray(0, n)])).catch((e) => assert.ok(e instanceof RangeError));
  }
});
