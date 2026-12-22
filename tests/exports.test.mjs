import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { averageDown, png16 } from '../still-export.js';
import { isLookLink, lookLink, packLook, readLook } from '../look-link.js';
import { shaderPage } from '../shader-page.js';

test('four pixels average into steps finer than the screen has', () => {
  const px = Uint8Array.from([0, 1, 1, 1].flatMap((v) => [v, 255, 0, 255]));
  assert.deepEqual([...averageDown(px, 2, 2, 2)], [Math.round((3 * 257) / 4), 65535, 0, 65535]);
});

test('a 16-bit PNG reads back exactly', async () => {
  const w = 3;
  const rows = [Uint16Array.from({ length: w * 4 }, (_, i) => i * 5003), Uint16Array.from({ length: w * 4 }, (_, i) => 65535 - i * 4001)];
  const bytes = Buffer.from(await (await png16(w, 2, rows)).arrayBuffer());
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.equal(bytes[24], 16);
  const at = bytes.indexOf('IDAT');
  const raw = inflateSync(bytes.subarray(at + 4, at + 4 + bytes.readUInt32BE(at - 4)));
  assert.equal(raw.length, 2 * (1 + w * 8));
  for (let y = 0; y < 2; y++) {
    const line = raw.subarray(y * (1 + w * 8), (y + 1) * (1 + w * 8));
    assert.equal(line[0], 1);
    const back = Buffer.alloc(w * 8);
    for (let i = 0; i < back.length; i++) back[i] = line[i + 1] + (i < 8 ? 0 : back[i - 8]);
    for (let i = 0; i < w * 4; i++) assert.equal(back.readUInt16BE(i * 2), rows[y][i]);
  }
});

const doc = { format: 'eidolarium-artwork', version: 1, name: 'Überblick ☼', model: { layers: [{ engine: 'shader' }] } };

test('a look survives a trip through a link', async () => {
  const link = await lookLink(doc, 'http://127.0.0.1:4863/');
  assert.ok(isLookLink(link) && isLookLink(new URL(link).hash));
  assert.deepEqual(await readLook(link), doc);
  assert.ok(!isLookLink('#stage') && !isLookLink('#look='));
});

test('damaged, oversized and foreign links are refused', async () => {
  const link = await packLook(doc);
  await assert.rejects(readLook(link.slice(0, -9)), /damaged/);
  await assert.rejects(readLook('#stage'), /not a look/);
  await assert.rejects(readLook(await packLook({ name: 'x', other: 1 })), /damaged/);
  await assert.rejects(readLook(await packLook({ name: 'x', model: { a: 'a'.repeat(5e6) } })), /damaged/);
  let seed = 1;
  const noise = Array.from({ length: 9000 }, () => (seed = (seed * 48271) % 2147483647));
  await assert.rejects(lookLink({ name: 'x', model: { noise } }, 'http://a/'), /too large/);
});

test('shader text cannot end the page script', () => {
  const html = shaderPage({ name: 'A <b> & "c"', vertex: '', fragment: '// </script><script>alert(1)</script><!--', passes: [{}], values: [], textures: [] });
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.ok(!html.includes('<!--') && html.includes('<title>A &lt;b&gt; &amp; &quot;c&quot;</title>'));
});
