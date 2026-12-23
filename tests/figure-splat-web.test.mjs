import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPace, figureDefaults, moveMix, moveTime, validateFigure } from '../figure-model.js';
import { SPLAT_BYTES, fromHalf, packSplats, sortSplats, toHalf, unpackSplats } from '../splat-file.js';
import { splatDefaults, validateSplat } from '../splat-lab.js';
import { openPage, pageOf, placePage, validateWeb, webAddress, webDefaults } from '../web-lab.js';
import { checkGltf } from '../figure-lab.js';
import { modelType } from '../media-assets.js';

const file = { name: 'a.glb', hash: 'a'.repeat(64), bytes: 5, moves: ['idle', 'walk', 'wave'], shapes: ['smile'] };
const bytes = (text) => new TextEncoder().encode(text);

test('a model keeps only choices its file has', () => {
  const s = validateFigure({ ...figureDefaults, file, move: 'walk', morph: 'smile' });
  assert.deepEqual([s.move, s.morph], ['walk', 'smile']);
  const other = validateFigure({ ...s, file: { ...file, moves: ['run'], shapes: [] } });
  assert.deepEqual([other.move, other.morph], ['', '']);
  assert.equal(validateFigure({ ...s, move: '-' }).move, '-');
  assert.throws(() => validateFigure({ ...s, file: { ...file, hash: '../x' } }));
  assert.throws(() => validateFigure({ ...s, file: { ...file, moves: [5] } }));
  assert.throws(() => validateFigure({ ...s, colorA: 'red' }));
});
test('an animation runs on the clock or takes whole beats', () => {
  const clock = { pace: 'clock', beats: 4, pingpong: false };
  assert.equal(moveTime(2, clock, 5, 0), 1);
  assert.equal(moveTime(2, clock, -0.5, 0), 1.5);
  assert.equal(moveTime(2, { ...clock, pingpong: true }, 2.5, 0), 1.5);
  assert.equal(moveTime(3, { ...clock, pace: 'beat' }, 99, 6), 1.5);
  assert.equal(moveTime(0, clock, 5, 0), 0);
  const pace = createPace();
  assert.equal(pace(10, 1), 10);
  assert.ok(Math.abs(pace(10.1, 2) - 10.2) < 1e-9); // a new speed does not jump
  assert.equal(pace(3, 1), 3); // seeking does
});
test('animations change by themselves with a blend', () => {
  const s = validateFigure({ ...figureDefaults, file, move: 'walk', change: 4, blend: 2 });
  assert.deepEqual(moveMix(s, 1), [{ move: 'walk', weight: 1 }]);
  assert.deepEqual(moveMix(s, 5), [{ move: 'walk', weight: 0.5 }, { move: 'wave', weight: 0.5 }]);
  assert.deepEqual(moveMix(s, 11), [{ move: 'idle', weight: 1 }]);
  assert.deepEqual(moveMix({ ...s, move: '-' }, 5), []);
});
test('a glTF that needs other files is refused with a reason', () => {
  assert.throws(() => checkGltf({ buffers: [{ uri: 'scene.bin' }] }), /one \.glb file/);
  assert.throws(() => checkGltf({ extensionsRequired: ['KHR_texture_basisu'] }), /KTX2/);
  checkGltf({ buffers: [{}], images: [{ uri: 'data:image/png;base64,' }] });
});
test('model files are known by their first bytes', () => {
  assert.equal(modelType(bytes('glTF\u0002')), 'model/gltf-binary');
  assert.equal(modelType(bytes('Kaydara FBX Binary  ')), 'model/x-fbx');
  assert.equal(modelType(bytes('; FBX 7.4.0 project')), 'model/x-fbx');
  assert.equal(modelType(bytes(' {"asset":{}}')), 'model/gltf+json');
  assert.equal(modelType(bytes('EIDSPLT1')), 'model/x-eidolarium-splats');
  assert.equal(modelType(bytes('RIFF....WEBP')), '');
});

test('half floats hold the widths of splats', () => {
  for (const v of [0, 1, -2.5, 0.333, 1000, 65000, 1e-6]) assert.ok(Math.abs(fromHalf(toHalf(v)) - v) <= Math.abs(v) * 0.001 + 3e-8, String(v));
  assert.ok(fromHalf(toHalf(1e9)) > 60000);
});
const cloud = (points, alpha = () => 255) => ({
  position: Float32Array.from(points.flat()),
  covariance: Float32Array.from(points.flatMap(() => [0.01, 0, 0, 0.02, 0.003, 0.03])),
  color: Uint8Array.from(points.flatMap((_, i) => [i, 2, 3, alpha(i)])),
});
test('splats are centred, turned upright and read back', () => {
  const packed = packSplats({ ...cloud([[0, 0, 0], [4, 2, 0]]), upsideDown: true });
  assert.equal(packed.length, 16 + 2 * SPLAT_BYTES);
  const { count, positions, texels } = unpackSplats(packed.buffer);
  assert.equal(count, 2);
  assert.deepEqual([...positions].map((v) => v + 0), [-0.5, 0.25, 0, 0.5, -0.25, 0]);
  assert.equal(texels[8 + 3], 0xff030201);
  const view = new DataView(packed.buffer);
  assert.ok(Math.abs(fromHalf(view.getUint16(16 + 16, true)) / 4096 - 0.01 / 16) < 1e-6);
  assert.throws(() => unpackSplats(packed.buffer.slice(0, 40)), /Damaged/);
});
test('unseen splats go, and the faintest when there are too many', () => {
  const points = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [NaN, 0, 0], [3, 0, 0]];
  const reds = (packed) => [...unpackSplats(packed.buffer).texels].filter((_, i) => i % 8 === 3).map((v) => v & 255);
  assert.deepEqual(reds(packSplats(cloud(points, (i) => (i === 1 ? 1 : 255)))), [0, 2, 4]);
  assert.deepEqual(reds(packSplats(cloud(points, (i) => 50 + i * 20), 2)), [2, 4]);
  assert.throws(() => packSplats(cloud([[0, 0, 0]], () => 0)), /nothing to see/);
});
test('splats are drawn back to front', () => {
  const z = Array.from({ length: 500 }, (_, i) => Math.sin(i * 7.3));
  const order = sortSplats(Float32Array.from(z.flatMap((v) => [0, 0, v])), [0, 0, 1]);
  assert.equal(new Set(order).size, 500);
  for (let i = 1; i < 500; i++) assert.ok(z[order[i]] <= z[order[i - 1]] + 1e-4, 'place ' + i);
  assert.deepEqual([...sortSplats(new Float32Array(9), [0, 0, 1])], [0, 1, 2]);
});
test('splat settings', () => {
  assert.equal(validateSplat(splatDefaults).file, null);
  assert.throws(() => validateSplat({ ...splatDefaults, file: { ...file, count: 0 } }));
});

test('what is typed becomes a web address', () => {
  assert.equal(webAddress(' example.com/a '), 'https://example.com/a');
  assert.equal(webAddress('localhost:3000'), 'http://localhost:3000/');
  assert.equal(webAddress('192.168.1.5/x'), 'http://192.168.1.5/x');
  assert.equal(webAddress('tower:8080'), 'http://tower:8080/');
  assert.equal(webAddress('http://a.example/?q=1#z'), 'http://a.example/?q=1#z');
  assert.equal(webAddress(''), '');
  for (const bad of ['file:///etc/passwd', 'javascript://x', 'chrome://version', 'https://', 'ht tp']) assert.throws(() => webAddress(bad), undefined, bad);
});
test('layers share a page when only their look differs', () => {
  const a = validateWeb({ ...webDefaults, url: 'example.com', near: 2, scroll: 0.4 }),
    b = validateWeb({ ...webDefaults, url: 'https://example.com/', bright: 0.5 });
  assert.deepEqual(pageOf(a), pageOf(b));
  assert.equal(pageOf(validateWeb({ ...webDefaults, size: '1080x1920' })).height, 1920);
  assert.throws(() => validateWeb({ ...webDefaults, css: 5 }));
});
test('a page fills, fits or stretches, and can be shown close up', () => {
  const look = { fit: 'cover', near: 1, panX: 0, panY: 0 };
  assert.deepEqual(placePage(200, 100, 100, 100, look), [[50, 0, 100, 100], [0, 0, 100, 100]]);
  assert.deepEqual(placePage(200, 100, 100, 100, { ...look, fit: 'contain' }), [[0, 0, 200, 100], [0, 25, 100, 50]]);
  assert.deepEqual(placePage(200, 100, 100, 100, { ...look, fit: 'stretch', near: 2, panX: 1, panY: 1 }), [[100, 0, 100, 50], [0, 0, 100, 100]]);
});
test('one stream feeds every view of a page and ends with the last', async () => {
  let asked = 0;
  const pictures = [];
  globalThis.createImageBitmap = async () => {
    const p = { closed: false, close: () => (p.closed = true) };
    pictures.push(p);
    return p;
  };
  const fetcher = async (url, options) => {
    asked++;
    await new Promise((r) => setTimeout(r, 2));
    const { after } = JSON.parse(options.body);
    return new Response('x', { headers: { 'content-type': 'image/jpeg', 'X-Frame-Seq': String(after + 1) } });
  };
  const page = pageOf(validateWeb({ ...webDefaults, url: 'example.com', rate: '60' }));
  const one = openPage(page, fetcher),
    two = openPage({ ...page }, fetcher);
  assert.equal(one.feed, two.feed);
  await new Promise((r) => setTimeout(r, 90));
  assert.ok(pictures.length > 1 && one.feed.picture);
  one.release();
  one.release();
  assert.ok(two.feed.picture);
  two.release();
  await new Promise((r) => setTimeout(r, 40));
  assert.ok(pictures.every((p) => p.closed));
  const before = asked;
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(asked, before);
});
test('clicks and typing reach a page in order, however slow the launcher is', async () => {
  const got = [];
  let sent = 0;
  const fetcher = async (url, options) => {
    if (!url.endsWith('/act')) {
      await new Promise((r) => setTimeout(r, 5));
      return new Response('{}');
    }
    await new Promise((r) => setTimeout(r, sent++ ? 1 : 20)); // The first one is the slowest.
    const { event } = JSON.parse(options.body);
    got.push(event.text || event.type + (event.x ?? ''));
    return new Response('{}');
  };
  const view = openPage(pageOf(validateWeb({ ...webDefaults, url: 'example.org' })), fetcher);
  for (const event of [{ type: 'down' }, { type: 'move', x: 1 }, { type: 'move', x: 2 }, { type: 'up' }, { type: 'text', text: 'h' }, { type: 'text', text: 'i' }]) view.act(event);
  await new Promise((r) => setTimeout(r, 80));
  view.release();
  assert.deepEqual(got, ['down', 'move2', 'up', 'h', 'i']);
});
