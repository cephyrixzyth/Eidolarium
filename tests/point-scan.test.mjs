import test from 'node:test';
import assert from 'node:assert/strict';
import { parseE57, parseLas, parsePointText, readXml, scatter, shrinkWrap } from '../point-scan.js';
import { MIRROR_DEFAULTS, mirrorDome } from '../mirror-dome.js';
import { domeUv, extent, makeShape, packModel, seePoint } from '../model3d.js';

/** Writes bits, lowest first, as E57 packs them. */
function bits() {
  const out = [];
  let n = 0;
  return {
    out,
    put(value, size) {
      for (let i = 0; i < size; i++, n++) {
        if (n % 8 === 0) out.push(0);
        if ((value / 2 ** i) % 2 >= 1) out[out.length - 1] |= 1 << (n % 8);
      }
    },
  };
}
/** An E57 file: X as 11-bit whole numbers of mm, Y as doubles, Z always 5, an invalid flag; 7 values start in one packet and end in the next. */
function e57(points) {
  const x = bits(),
    y = [],
    bad = bits();
  for (const [a, b, c] of points) {
    x.put(Math.round(a * 1000) + 1000, 11);
    y.push(...new Uint8Array(new Float64Array([b]).buffer));
    bad.put(c ? 0 : 2, 2);
  }
  const streams = [x.out, y, [], bad.out],
    packets = [[0, 0, 15, 0, ...new Array(12).fill(0)]];
  while (streams.some((s) => s.length)) {
    const parts = streams.map((s, i) => s.splice(0, [7, 501, 0, 3][i])),
      body = [...parts.flatMap((p) => [p.length & 255, p.length >> 8]), ...parts.flat()];
    while ((6 + body.length) % 4) body.push(0);
    const size = 5 + body.length;
    packets.push([1, 0, size & 255, size >> 8, 4, 0, ...body]);
  }
  const u64 = (v) => [...new Uint8Array(new BigUint64Array([BigInt(v)]).buffer)];
  const physical = (at) => Math.floor(at / 1020) * 1024 + (at % 1020);
  const data = packets.flat(),
    section = [1, 0, 0, 0, 0, 0, 0, 0, ...u64(32 + data.length), ...u64(physical(80)), ...u64(0)];
  const xml = `<?xml version="1.0"?><e57Root type="Structure"><!-- a > b --><data3D type="Vector"><vectorChild type="Structure"><name type="String"><![CDATA[Room <1>]]></name>
    <pose type="Structure"><rotation type="Structure"><w type="Float">0.7071067811865476</w><x type="Float"/><y type="Float"/><z type="Float">0.7071067811865476</z></rotation><translation type="Structure"><x type="Float">10</x></translation></pose>
    <points type="CompressedVector" fileOffset="48" recordCount="${points.length}"><prototype type="Structure"><cartesianX type="ScaledInteger" minimum="-1000" maximum="1000" scale="0.001"/><cartesianY type="Float"/><cartesianZ type="Integer" minimum="5" maximum="5"/><cartesianInvalidState type="Integer" minimum="0" maximum="2"/></prototype></points></vectorChild></data3D></e57Root>`;
  const text = [...new TextEncoder().encode(xml)],
    logical = [...new Array(48).fill(0), ...section, ...data, ...text],
    pages = Math.ceil(logical.length / 1020);
  const at = 80 + data.length;
  [...new TextEncoder().encode('ASTM-E57')].concat([1, 0, 0, 0, 0, 0, 0, 0], u64(pages * 1024), u64(physical(at)), u64(text.length), u64(1024)).forEach((b, i) => (logical[i] = b));
  return Uint8Array.from({ length: pages * 1024 }, (_, i) => (i % 1024 < 1020 ? logical[Math.floor(i / 1024) * 1020 + (i % 1024)] || 0 : 0xee));
}

test('an E57 scan with packed numbers, a pose and invalid points', () => {
  const points = Array.from({ length: 500 }, (_, i) => [((i * 37) % 2000) / 1000 - 1, i / 7, i % 10 !== 3]);
  const got = parseE57(e57(points)).points;
  assert.equal(got.length, 450);
  // A quarter turn about Z, then 10 m along X.
  const want = points.filter((p) => p[2]).map(([x, y]) => [10 - y, x, 5]);
  got.forEach((p, i) => p.forEach((v, k) => assert.ok(Math.abs(v - want[i][k]) < 1e-9, i + ': ' + p + ' / ' + want[i])));
  // Thinned evenly: every fifth point of the file.
  const few = parseE57(e57(points), 100).points;
  assert.ok(few.length >= 80 && few.length <= 100 && Math.abs(few[1][1] - points[5][0]) < 1e-9);
  assert.throws(() => parseE57(e57(points).subarray(0, 2048)), /ends too early|damaged/);
  assert.equal(readXml('<a b="1"><c/>x<![CDATA[<y>]]></a>').kids[0].text, 'x<y>');
});

test('LAS and text scans', () => {
  const las = new Uint8Array(227 + 3 * 20),
    v = new DataView(las.buffer);
  las.set(new TextEncoder().encode('LASF'));
  las[25] = 2;
  v.setUint32(96, 227, true);
  v.setUint16(105, 20, true);
  v.setUint32(107, 3, true);
  [0, 1, 2].forEach((k) => (v.setFloat64(131 + k * 8, 0.01, true), v.setFloat64(155 + k * 8, 100 * k, true)));
  [[1, 2, 3], [4, 5, 6], [700, 800, -900]].forEach((p, i) => p.forEach((n, k) => v.setInt32(227 + i * 20 + k * 4, n, true)));
  assert.deepEqual(parseLas(las).points[2], [7, 108, 191]);
  las[104] = 0x83;
  assert.throws(() => parseLas(las), /LAZ/);
  assert.deepEqual(parsePointText(new TextEncoder().encode('3\n1 2 3 255 0 0\n4;5;6\nx y z\n\n7,8,9')).points, [[1, 2, 3], [4, 5, 6], [7, 8, 9]]);
});

test('a sheet from the front follows a step and closes gaps, not the outside', () => {
  const points = [];
  for (let x = 0; x < 200; x++)
    for (let y = 0; y < 100; y++) {
      // A wall 2 x 1 m whose right half stands 30 cm forward, with a hole, and nothing at the top left.
      if ((x > 40 && x < 48 && y > 40 && y < 48) || (x < 60 && y > 70)) continue;
      points.push([x / 100, y / 100, x < 100 ? 0 : 0.3]);
    }
  points.push([0.5, 0.5, 4]); // a stray point
  const sheet = shrinkWrap(points, { detail: 50, holes: 6 });
  const near = (x, y) => sheet.points.find((p) => Math.hypot(p[0] - x, p[1] - y) < 0.025);
  assert.equal(near(0.3, 0.3)[2], 0);
  assert.equal(near(1.5, 0.3)[2], 0.3);
  assert.equal(near(0.5, 0.5)[2], 0, 'one stray point does not lift the sheet');
  assert.ok(near(0.44, 0.44), 'the hole is closed');
  assert.equal(near(0.2, 0.9), undefined, 'the corner stays open');
  const i = sheet.faces.findIndex((f) => sheet.points[f[0]][0] > 1.9 && sheet.points[f[0]][1] < 0.1);
  assert.ok(sheet.uvs[i][0][0] > 0.93 && sheet.uvs[i][0][1] > 0.85, 'right and low in the picture');
  const packed = packModel(sheet, { still: true });
  extent(sheet.points).low.forEach((v, k) => assert.equal(packed.low[k], v));
});

test('a sleeve fits a column, and a model can be wrapped too', () => {
  const column = makeShape('cylinder', [2, 3, 2]),
    sheet = shrinkWrap(scatter(column, 40000), { way: 'around', detail: 60, holes: 4 });
  const radius = sheet.points.map((p) => Math.hypot(p[0], p[2]));
  assert.ok(Math.min(...radius) > 0.93 && Math.max(...radius) < 1.01, Math.min(...radius) + ' ' + Math.max(...radius));
  // The front of the column (+z) is the middle of the sheet.
  const f = sheet.faces.findIndex((q) => Math.abs(sheet.points[q[0]][0]) < 0.06 && sheet.points[q[0]][2] > 0);
  assert.ok(Math.abs(sheet.uvs[f][0][0] - 0.5) < 0.03);
});

test('light from the projector reaches the dome where the picture says', () => {
  const setup = { ...MIRROR_DEFAULTS },
    { mesh, camera, lit } = mirrorDome(setup);
  assert.ok(lit > 0.5 && lit <= 1, String(lit));
  const centre = [0, setup.height, -setup.away],
    length = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
  // Light takes the shortest way by the mirror: no other spot on it is shorter.
  for (let i = 7; i < mesh.faces.length; i += 997) {
    const p = mesh.points[mesh.faces[i][0]],
      [u, v] = mesh.uvs[i][0];
    const r = Math.hypot(u - 0.5, v - 0.5) * Math.PI,
      a = Math.atan2(0.5 - u, v - 0.5),
      hit = [Math.sin(r) * Math.sin(a), Math.cos(r), Math.sin(r) * Math.cos(a)].map((q) => (q * setup.dome) / 2);
    domeUv(hit).forEach((q, k) => assert.ok(Math.abs(q - [u, v][k]) < 1e-9));
    const way = (q) => length(camera.pos, q) + length(q, hit);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const q = p.map((w, k) => w + [dx, dy, dz][k] * 0.01 - centre[k]),
        n = Math.hypot(...q);
      assert.ok(way(q.map((w, k) => centre[k] + (w / n) * (setup.mirror / 2))) >= way(p) - 1e-9);
    }
    const [x, y, z] = seePoint(camera, p, 1.6);
    assert.ok(z > 0 && x > 0 && x < 1 && y > 0 && y < 1, 'the mirror is in the projector’s picture');
  }
  assert.equal(mirrorDome({ ...setup, throwFrom: 0.2 }), null);
});
