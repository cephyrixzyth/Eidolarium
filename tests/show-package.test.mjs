import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, packShow, unpackShow, writeZip, readZip, isZip } from '../show-package.js';

test('crc32 matches the reference value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a show package round-trips the show and its clips', async () => {
  const hash = 'a'.repeat(64),
    other = 'b'.repeat(64);
  const clip = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'video/webm' });
  const { blob, clips, missing } = await packShow(
    '{"name":"Show"}',
    [hash, other],
    async (h) => (h === hash ? { blob: clip, asset: { name: 'Loop.webm' } } : null),
  );
  assert.equal(clips, 1);
  assert.deepEqual(missing, [other]);
  const file = new File([blob], 'Show.eidolshow.zip');
  assert.equal(await isZip(file), true);
  const stored = [];
  const result = await unpackShow(file, async (f, h) => {
    stored.push([f.name, f.type, h, [...new Uint8Array(await f.arrayBuffer())]]);
  });
  assert.equal(result.showText, '{"name":"Show"}');
  assert.equal(result.clips, 1);
  assert.deepEqual(stored, [['Loop.webm', 'video/webm', hash, [1, 2, 3, 4, 5]]]);
});

test('readZip lists entries written by writeZip', async () => {
  const zip = await writeZip([{ name: 'a.txt', data: 'hello' }, { name: 'é.txt', data: 'x' }]);
  const entries = await readZip(new File([zip], 'z.zip'));
  assert.deepEqual(entries.map((e) => e.name), ['a.txt', 'é.txt']);
  assert.equal(await entries[0].blob.text(), 'hello');
});

test('a package writes clips only after the show is accepted and while it is current', async () => {
  const hash = 'a'.repeat(64);
  const { blob } = await packShow('show', [hash, 'b'.repeat(64)], async () => ({ blob: new Blob(['video']) }));
  const stored = [];
  const store = async (_clip, h) => stored.push(h);
  assert.equal(await unpackShow(blob, store, { acceptShow: async () => false }), null);
  assert.deepEqual(stored, []);
  const result = await unpackShow(blob, store, {
    acceptShow: async (text) => text === 'show',
    isCurrent: () => stored.length === 0,
  });
  assert.equal(result.clips, 1);
  assert.deepEqual(stored, [hash]);
});

test('a clip asked for goes ahead of the others, several are stored at once, and nobody waits forever', async () => {
  const hashes = [...'abcdef'].map((c) => c.repeat(64));
  const { blob } = await packShow('show', hashes, async () => ({ blob: new Blob(['video']) }));
  const order = [];
  let running = 0,
    most = 0,
    asked,
    current = true,
    first;
  const store = async (_clip, h) => {
    order.push(h[0]);
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    if (h[0] === 'c') throw new Error('broken');
  };
  const options = { atOnce: 2, isCurrent: () => current };
  const onArriving = (f, count) => {
    assert.equal(count, 6);
    first = f;
    asked = Promise.all([f(hashes[5]), f(hashes[2]), f('0'.repeat(64))]);
  };
  const result = await unpackShow(blob, store, { ...options, onArriving });
  assert.deepEqual(order, ['c', 'f', 'a', 'b', 'd', 'e']);
  assert.equal(most, 2);
  assert.deepEqual(await asked, [true, false, false]);
  assert.deepEqual([result.clips, result.failed.length], [5, 1]);
  const stop = async () => void (current = false);
  await unpackShow(blob, stop, { ...options, onArriving: (f) => (first = f) });
  assert.equal(await first(hashes[4]), false, 'another show was opened meanwhile');
});

test('a cut-off or oversized package is reported as such', async () => {
  const zip = await writeZip([{ name: 'show.eidolarium.json', data: '{}' }, { name: 'clips/a.bin', data: 'abc' }]);
  const bytes = new Uint8Array(await zip.arrayBuffer());
  // The directory claims more entries than it holds.
  const more = bytes.slice();
  new DataView(more.buffer).setUint16(more.length - 22 + 10, 9, true);
  await assert.rejects(readZip(new Blob([more])), /damaged/);
  // An entry points outside the file.
  const astray = bytes.slice();
  const dirOffset = new DataView(astray.buffer).getUint32(astray.length - 22 + 16, true);
  new DataView(astray.buffer).setUint32(dirOffset + 42, 0xfffffff0, true);
  await assert.rejects(readZip(new Blob([astray])), /damaged/);
  const huge = await writeZip([{ name: 'show.eidolarium.json', data: new Blob([new Uint8Array(33 * 1048576)]) }]);
  await assert.rejects(unpackShow(huge, async () => {}), /8 MiB/);
});
