import assert from 'node:assert/strict';
import test from 'node:test';
import { createCameraWatch, createFollower, createScene, findShapes, handMeasures, shareIn } from '../camera-watch.js';
import { hasText, sureText } from '../text-read.js';
import { createLiveData, defaultSource, validateSources } from '../live-data.js';

const W = 80,
  H = 45;
const view = (light, ...boxes) => {
  const g = new Uint8Array(W * H).fill(light);
  for (const [x, y, w, h] of boxes) for (let j = y; j < y + h; j++) g.fill(light + 90, j * W + x, j * W + x + w);
  return g;
};

test('movement and cover, but not a change of exposure', () => {
  const see = createScene();
  see(view(60));
  let s = see(view(90));
  assert.equal(shareIn(s.moved, W, H, [0, 0, 1, 1]), 0);
  assert.equal(shareIn(s.front, W, H, [0, 0, 1, 1]), 0);
  s = see(view(90, [0, 0, 20, 45]));
  assert.equal(shareIn(s.front, W, H, [0, 0, 0.25, 1]), 1);
  assert.equal(shareIn(s.front, W, H, [0.5, 0, 0.5, 1]), 0);
  assert.equal(shareIn(s.moved, W, H, [0, 0, 0.5, 1]), 0.5);
  // Standing still is no movement, and in the end part of the background.
  s = see(view(90, [0, 0, 20, 45]));
  assert.equal(shareIn(s.moved, W, H, [0, 0, 1, 1]), 0);
  assert.ok(shareIn(s.front, W, H, [0, 0, 1, 1]) > 0.2);
  for (let i = 0; i < 900; i++) s = see(view(90, [0, 0, 20, 45]));
  assert.equal(shareIn(s.front, W, H, [0, 0, 1, 1]), 0);
});

test('shapes keep their number while they pass each other by', () => {
  const see = createScene(),
    follow = createFollower();
  see(view(60));
  let list = [];
  for (let i = 0; i < 20; i++) list = follow(findShapes(see(view(60, [5 + i, 5, 8, 8], [70 - i, 30, 8, 8])).front, W, H), i / 15);
  assert.deepEqual(list.map((k) => k.id), [1, 2]);
  const top = list.find((k) => k.y > 0.5);
  assert.ok(Math.abs(top.x - (24 + 4) / W) < 0.02);
  assert.equal(follow([], 5).length, 0);
});

test('text: only sure words, found without case or accents', () => {
  const w = (text, confidence) => ({ text, confidence });
  const blocks = [{ paragraphs: [{ lines: [{ words: [w('Café', 90), w('~~', 95), w('xq', 20)] }, { words: [w('open', 80)] }, { words: [w('|', 99)] }] }] }];
  assert.equal(sureText(blocks), 'Café\nopen');
  assert.equal(sureText(null), '');
  assert.ok(hasText('Café\nOpen', 'cafe open'));
  assert.ok(!hasText('Café', ''));
});

test('each zone is read in turn, and one missed look keeps the text', async () => {
  globalThis.document = { createElement: () => ({ play: async () => {}, videoWidth: 640, videoHeight: 360 }) };
  const said = { '0,0,0.5,1': ['LEFT', '', ''], '0.5,0,0.5,1': ['RIGHT', 'RIGHT', 'RIGHT'] },
    asked = [];
  let closed = 0;
  const watch = createCameraWatch({
    camera: (use) => (use({}), () => {}),
    textReader: () => ({ error: '', read: async (video, zone) => (asked.push(String(zone)), said[zone].shift()), dispose: () => closed++ }),
  });
  const left = { see: 'text', want: '', zone: [0, 0, 0.5, 1] },
    right = { see: 'text', want: 'right', zone: [0, 0, 0.5, 1], mirror: true };
  const seen = [];
  for (let i = 1; i <= 6; i++) {
    watch.tick([left, right], i * 600);
    await new Promise((done) => setTimeout(done));
    seen.push([watch.read(left), watch.read(right)]);
  }
  assert.deepEqual(asked, ['0,0,0.5,1', '0.5,0,0.5,1', '0,0,0.5,1', '0.5,0,0.5,1', '0,0,0.5,1', '0.5,0,0.5,1']);
  assert.deepEqual(seen, [['LEFT', undefined], ['LEFT', true], ['LEFT', true], ['LEFT', true], ['', true], ['', true]]);
  watch.tick([], 5000);
  assert.equal(closed, 1, 'the reader goes with the last source');
  delete globalThis.document;
});

test('hands', () => {
  const points = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  points[0] = { x: 0.5, y: 0.8 };
  points[8] = { x: 0.5, y: 0.92 };
  const m = handMeasures([{ points, sign: '' }, { points, sign: 'Victory' }]);
  assert.equal(m.hands, 2);
  assert.equal(m.sign, 'Victory');
  assert.ok(Math.abs(m.handY - 0.35) < 1e-9);
  assert.equal(m.pinch, 1);
  assert.equal(handMeasures([]).hands, 0);
});

test('camera and speech sources', () => {
  const [a, b, c] = validateSources([{ name: 'a', kind: 'camera', see: 'cover', zone: [0.8, 0, 0.5, 0] }, { name: 'b', kind: 'camera', see: 'sign', want: 'Victory', min: 0, max: 1 }, { name: 'c', kind: 'speech', lang: 'x y' }]);
  assert.deepEqual(a.zone.map((v) => Math.round(v * 100)), [80, 0, 20, 2]);
  assert.equal(c.lang, '');
  assert.equal(defaultSource('camera').see, 'movement');
  let sign = false;
  const live = createLiveData({
    getSources: () => [b, c],
    watch: { tick: (list) => assert.deepEqual(list, [b]), read: () => sign, problem: () => '' },
    listener: { tick: (lang) => assert.equal(lang, ''), read: () => 'hello there', problem: () => '' },
  });
  live.tick();
  assert.deepEqual(live.units(), { b: 0, c: 0 });
  sign = true;
  live.tick();
  assert.deepEqual(live.units(), { b: 1, c: 0 });
  assert.equal(live.texts().c, 'hello there');
});
