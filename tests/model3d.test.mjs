import assert from 'node:assert/strict';
import test from 'node:test';
import { analyse, cameraMatrix4, cleanModel, domeCoverage, domeRing, domeUv, extent, faceLayout, geometryOf, lookAt, makeShape, newModel, packModel, parseGltf, parseModel, parseObj, parsePly, parseStl, pickPoints, seePoint, solveCamera, unpackModel } from '../model3d.js';

const near = (a, b, e = 1e-6, what = '') => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < e, what + ' ' + a + ' is not ' + b));
const text = (s) => new TextEncoder().encode(s);
const CUBE = `v 0 0 0\nv 2 0 0\nv 2 2 0\nv 0 2 0\nv 0 0 -2\nv 2 0 -2\nv 2 2 -2\nv 0 2 -2\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1
f 1/1 2/2 3/3 4/4\nf 2 6 7 3\nf -3 -4 -8 -7\nf 5 1 4 8\nf 4 3 7 8`;

test('reads OBJ with polygons, textures and counting from the end', () => {
  const m = parseObj(CUBE);
  assert.equal(m.points.length, 8);
  assert.equal(m.faces.length, 10);
  assert.deepEqual(m.uvs[0], [[0, 1], [1, 1], [1, 0]]);
  assert.ok(m.faces.flat().every((v) => v >= 0 && v < 8));
});

test('reads both kinds of STL and PLY', () => {
  const ascii = parseStl(text('solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid'));
  assert.deepEqual(ascii.points, [[0, 0, 0], [1, 0, 0], [0, 1, 0]]);
  const b = new DataView(new ArrayBuffer(134));
  b.setUint32(80, 1, true);
  [0, 0, 0, 3, 0, 0, 0, 4, 0].forEach((v, i) => b.setFloat32(96 + i * 4, v, true));
  assert.deepEqual(parseStl(new Uint8Array(b.buffer)).points[2], [0, 4, 0]);
  const head = 'element vertex 4\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n';
  const ply = parsePly(text('ply\nformat ascii 1.0\n' + head + '0 0 0 9\n1 0 0 9\n1 1 0 9\n0 1 0 9\n4 0 1 2 3\n'));
  assert.deepEqual(ply.faces, [[0, 1, 2], [0, 2, 3]]);
  const h = text('ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty double x\nproperty float y\nproperty float z\nend_header\n');
  const all = new Uint8Array(h.length + 16), d = new DataView(all.buffer);
  all.set(h);
  d.setFloat64(h.length, 5, true);
  d.setFloat32(h.length + 8, 6, true);
  assert.deepEqual(parsePly(all), { points: [[5, 6, 0]], faces: [] });
  assert.throws(() => parsePly(all.subarray(0, all.length - 4)), /too early/);
});

test('reads glTF with moved nodes and refuses what it cannot read', () => {
  const bin = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer).toString('base64');
  const doc = {
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ children: [1], translation: [10, 0, 0] }, { mesh: 0, scale: [2, 2, 2], rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36, uri: 'data:application/octet-stream;base64,' + bin }],
  };
  const m = parseGltf(text(JSON.stringify(doc)));
  near(m.points[1], [10, 2, 0]); // turned a quarter, doubled, moved
  near(m.points[2], [8, 0, 0]);
  assert.throws(() => parseGltf(text(JSON.stringify({ ...doc, buffers: [{ uri: 'a.bin' }] }))), /one \.glb/);
  assert.throws(() => parseGltf(text(JSON.stringify({ ...doc, extensionsRequired: ['KHR_draco_mesh_compression'] }))), /compressed/);
  assert.throws(() => parseModel('x.fbx', text('')), /Blender/);
});

test('a stored model keeps its shape, stands on the floor and survives a save', () => {
  const file = packModel(parseObj(CUBE), { name: 'cube.obj', scale: 0.5 });
  const back = unpackModel(file), box = extent(back.points);
  near(box.low, [-0.5, 0, -0.5], 1e-4);
  near(box.high, [0.5, 1, 0.5], 1e-4);
  near(back.uvs[0][1], [1, 1], 1e-3);
  const saved = cleanModel(JSON.parse(JSON.stringify({ ...newModel('file'), file })));
  assert.deepEqual(saved.file, file);
  assert.equal(geometryOf(saved).faces.length, 10);
  near(extent(unpackModel(packModel(parseObj('v 0 0 0\nv 1 0 0\nv 0 0 3\nf 1 2 3'), { up: 'z' })).points).size, [1, 3, 0], 1e-3);
  assert.throws(() => packModel(parseObj(CUBE), { scale: 1e6 }), /units/);
  assert.throws(() => cleanModel({ ...newModel('file'), file: { ...file, points: '<b>' } }));
  assert.throws(() => cleanModel({ ...newModel(), kind: 'teapot' }));
});

test('faces, edges and one upright picture per face', () => {
  const box = makeShape('box', [2, 1, 1]), a = analyse(box);
  assert.equal(a.groups, 5);
  assert.equal(a.hard.flat().filter(Boolean).length, 20);
  const uv = faceLayout(box, a);
  // The front's top left corner is the picture's top left, seen from the front.
  box.faces.forEach((f, i) => f.forEach((v, k) => {
    const [x, y, z] = box.points[v];
    if (a.group[i] === a.group[0]) near(uv[i][k], [(x + 1) / 2, 1 - y], 1e-9);
    if (a.normals[i][0] > 0.9) near(uv[i][k], [0.5 - z, 1 - y], 1e-9);
  }));
  const column = makeShape('cylinder', [1, 2, 1]), c = analyse(column);
  assert.equal(c.groups, 2);
  const round = faceLayout(column, c);
  column.faces.forEach((f, i) => {
    if (c.group[i] !== c.group[0]) return;
    const u = round[i].map((t) => t[0]);
    assert.ok(Math.max(...u) - Math.min(...u) < 0.05, 'no triangle crosses the seam');
  });
  assert.equal(pickPoints(box).length, 8);
});

test('the projector is found from matched points', () => {
  const aspect = 1.6, truth = { pos: [2.4, 1.7, 5], turn: [-24, -8, 2], zoom: 1.9, shift: [0.5, 0.5] };
  const box = pickPoints(makeShape('box', [2, 1.2, 1.4]));
  const see = (c, list) => list.map((m) => ({ m, o: seePoint(c, m, aspect).slice(0, 2) }));
  const four = solveCamera(see(truth, [box[0], box[1], box[3], box[5], box[7]]), aspect);
  assert.ok(Math.max(...four.errors) < 0.003, 'errors ' + four.errors);
  const shifted = { ...truth, shift: [0.55, 0.9] };
  const all = solveCamera(see(shifted, box), aspect);
  assert.ok(Math.max(...all.errors) < 0.002, 'errors ' + all.errors);
  near(all.camera.pos, shifted.pos, 0.15);
  // Points on one flat wall.
  const wall = [[-1, 0, 0], [1, 0, 0], [1, 1, 0], [-1, 1, 0], [0.3, 0.6, 0]];
  const flat = solveCamera(see(truth, wall), aspect);
  assert.ok(Math.max(...flat.errors) < 0.003);
  assert.equal(solveCamera(see(truth, wall.slice(0, 3)), aspect), null);
});

test('the drawing matrix agrees with the solver', () => {
  const c = { pos: [1, 2, 6], turn: [-12, -14, 5], zoom: 1.4, shift: [0.45, 0.7] }, p = [0.3, 0.8, -0.4], aspect = 1.5;
  const m = cameraMatrix4(c, aspect, 0.1, 100);
  const clip = [0, 1, 2, 3].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  const [x, y, z] = seePoint(c, p, aspect);
  near([(clip[0] / clip[3] + 1) / 2, (1 - clip[1] / clip[3]) / 2, clip[3]], [x, y, z]);
  near(seePoint(lookAt([3, 1, 3], [0, 0, 0]), [0, 0, 0], 1).slice(0, 2), [0.5, 0.5]);
});

test('domes: the front is at the bottom, and a ring covers its slices', () => {
  near(domeUv([0, 1, 0]), [0.5, 0.5]);
  near(domeUv([0, 0, 1]), [0.5, 1]);
  near(domeUv([-1, 0, 0]), [1, 0.5]);
  const size = { diameter: 10, height: 5 };
  const ring = domeRing({ count: 6, ...size, ring: 9, throwRatio: 0.5 });
  assert.equal(ring.length, 6);
  assert.ok(domeCoverage(ring, size) > 0.9, 'covered ' + domeCoverage(ring, size));
  assert.ok(domeCoverage(ring.slice(0, 3), size) < 0.6);
  near(ring[0].camera.pos, [0, 0, -4.5]);
});
