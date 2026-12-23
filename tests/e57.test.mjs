import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { parseXml, readE57 } from '../e57-file.js';
import { parseE57 } from '../point-scan.js';

// Written with libE57 (pye57): two scans of 60 points, the second a quarter turn
// round and at (10, 20, 30). x = 1000 + i / 10, y = 2, z = i / 20, blue = i.
const file = fs.readFileSync(new URL('./fixtures/two-scans.e57', import.meta.url));
const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-3, a + ' / ' + b));

test('Every scan of an E57 file is read and put in its place', () => {
  const { position, color } = readE57(buffer);
  assert.equal(position.length, 360);
  near([...position.slice(0, 3)], [0, 0, 0]);
  near([...position.slice(30, 33)], [1, 0.5, 0]); // z becomes up
  assert.deepEqual([...color.slice(41, 44)], [20, 10, 255]);
  // Turned: x' = -2 + 10, y' = 1000 + 20, z' = 30, counted from (1000, 2, 0).
  near([...position.slice(180, 183)], [8 - 1000, 30, 2 - 1020]);
});
test('Large scans are thinned evenly', () => assert.equal(readE57(buffer, 30).position.length / 3, 30));
test('Damaged files are refused in words', () => {
  assert.throws(() => readE57(new ArrayBuffer(100)), /not an E57/);
  assert.throws(() => readE57(buffer.slice(0, 2048)), /cut off/);
});
test('The description is read as XML', () => {
  const x = parseXml('<?xml version="1.0"?><!-- a --><r a="1 &gt; 0"><b/><c d=\'2\'><![CDATA[x<y]]></c>t&amp;u</r>');
  const r = x.children[0];
  assert.deepEqual([r.attributes.a, r.children.map((c) => c.name).join(), r.children[1].text, r.text], ['1 > 0', 'b,c', 'x<y', 't&u']);
});
test('Mapping reads the same places, exact and with z upwards', () => {
  const { points } = parseE57(new Uint8Array(buffer));
  assert.equal(points.length, 120);
  near(points[10], [1001, 2, 0.5]);
  near(points[60], [8, 1020, 30]);
});
