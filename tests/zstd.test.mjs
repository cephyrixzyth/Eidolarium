import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { unzstd } from '../zstd.js';

// Node packs with the reference library, so both sides cannot share a mistake.
const can = { skip: !zlib.zstdCompressSync && 'this Node cannot pack Zstandard' };
const { ZSTD_c_compressionLevel: LEVEL, ZSTD_c_checksumFlag: CHECK, ZSTD_c_contentSizeFlag: SIZE } = zlib.constants;
const pack = (data, level = 3, more = {}) => new Uint8Array(zlib.zstdCompressSync(data, { params: { [LEVEL]: level, ...more } }));
let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const same = (got, want, why) => assert.ok(Buffer.from(got).equals(Buffer.from(want)), why);

const words = 'lamp stage light cue fade blue red amber strobe wash '.split(' ');
const KINDS = {
  empty: () => new Uint8Array(0),
  'one byte': () => Uint8Array.of(7),
  'all the same': () => new Uint8Array(300000).fill(9),
  noise: () => Uint8Array.from({ length: 200000 }, () => random() * 256),
  text: () => Buffer.from(Array.from({ length: 60000 }, () => words[Math.floor(random() * words.length)]).join(' ')),
  'few levels': () => Uint8Array.from({ length: 150000 }, () => random() ** 6 * 200),
  'slow fades': () => Uint8Array.from({ length: 400000 }, (_, i) => 127 + 127 * Math.sin(((i % 512) + 1) * Math.floor(i / 512) * 0.0004)),
  'short pieces': () => Uint8Array.from({ length: 700 }, (_, i) => (i % 13) * (i % 7)),
};

test('data packed by the reference library comes back whole', can, () => {
  for (const [name, make] of Object.entries(KINDS)) {
    const data = make();
    for (const level of [-5, 1, 3, 9, 19]) same(unzstd(pack(data, level)), data, name + ' at level ' + level);
  }
});

test('many sizes', can, () => {
  for (let n = 1; n < 1500; n += 7) {
    const data = Uint8Array.from({ length: n }, () => random() ** 3 * 40);
    same(unzstd(pack(data, 1 + (n % 19))), data, n + ' bytes');
  }
});

test('frames after each other, checksums, a missing size and skipped notes', can, () => {
  const a = KINDS.text(),
    b = KINDS['few levels']();
  const note = Uint8Array.of(0x53, 0x2a, 0x4d, 0x18, 3, 0, 0, 0, 1, 2, 3);
  const all = Buffer.concat([pack(a, 3, { [CHECK]: 1 }), note, pack(b, 3, { [SIZE]: 0 })]);
  same(unzstd(all), Buffer.concat([a, b]));
});

test('damaged data ends with an error, not in a loop', can, () => {
  const data = KINDS.text().subarray(0, 20000),
    good = pack(data, 9);
  assert.throws(() => unzstd(good.subarray(0, good.length - 5)), /damaged/);
  assert.throws(() => unzstd(Uint8Array.of(1, 2, 3, 4, 5, 6)), /damaged/);
  for (let i = 0; i < 3000; i++) {
    const hurt = good.slice();
    hurt[Math.floor(random() * hurt.length)] ^= 1 + Math.floor(random() * 255);
    try {
      assert.ok(unzstd(hurt).length <= 1 << 29);
    } catch (e) {
      assert.match(e.message, /damaged|dictionary|too large/);
    }
  }
});
