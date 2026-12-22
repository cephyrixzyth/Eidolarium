import assert from 'node:assert/strict';
import test from 'node:test';
import { createLetterbox, pictureBounds } from '../letterbox.js';
import { cleanNudges, createNudge, FORMAT, move, nudged, readNudgeFile } from '../receiver-nudge.js';
import { brightnessAlpha, createVideoShare } from '../video-share.js';

const W = 160, H = 90;
function frame(lit) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.fill(lit(x, y) ? 120 : 6, (y * W + x) * 4, (y * W + x) * 4 + 3);
  return d;
}
const close = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, a + ' is not ' + b));

test('black bars are found in pairs only', () => {
  close(pictureBounds(frame((x, y) => y >= 9 && y < 81), W, H), [0, 0.1, 1, 0.8]);
  close(pictureBounds(frame((x) => x >= 20 && x < 140), W, H), [0.125, 0, 0.75, 1]);
  close(pictureBounds(frame(() => true), W, H), [0, 0, 1, 1]);
  close(pictureBounds(frame((x, y) => y > 60), W, H), [0, 0, 1, 1]); // a dark sky
  assert.equal(pictureBounds(frame(() => false), W, H), null);
});

test('cropping waits for a steady picture, and showing more does not', () => {
  const box = createLetterbox({ settle: 1000 }), full = [0, 0, 1, 1], bars = [0, 0.1, 1, 0.8];
  assert.deepEqual(box.see(null, 0), full);
  assert.deepEqual(box.see(full, 10), full);
  assert.deepEqual(box.see(bars, 100), full);
  assert.deepEqual(box.see(bars, 900), full);
  assert.deepEqual(box.see(bars, 1200), bars);
  assert.deepEqual(box.see(null, 1300), bars); // a fade to black keeps the crop
  assert.deepEqual(box.see(full, 1400), full);
  assert.deepEqual(createLetterbox().see(bars, 0), bars);
});

function memory() {
  const m = {};
  return { getItem: (k) => m[k] ?? null, setItem: (k, v) => (m[k] = v) };
}
const output = { corners: [[0, 0], [1, 0], [1, 1], [0, 1]] };

test('corrections move the picture or a corner and are kept per output', () => {
  const storage = memory();
  const make = () => createNudge({ index: () => 2, size: () => [1000, 500], storage });
  const n = make();
  const press = (key, more = {}) => n.key({ key, ...more });
  assert.equal(press('ArrowLeft'), false, 'arrows do nothing until nudging starts');
  press('n');
  press('ArrowRight');
  press('3');
  press('ArrowUp', { shiftKey: true });
  close(n.apply(output, 2).corners.flat(), [0.001, 0, 1.001, 0, 1.001, 0.98, 0.001, 1]);
  assert.equal(n.apply(output, 1), output);
  assert.deepEqual(make().apply(output, 2), n.apply(output, 2), 'kept for the next start');
  const file = n.toFile();
  press('r');
  assert.equal(n.apply(output, 2), output);
  assert.equal(n.fromFile(file), 1);
  assert.notEqual(n.apply(output, 2), output);
  press('Escape');
  assert.equal(n.on, false);
  assert.deepEqual(output.corners[2], [1, 1], 'the stage’s mapping is untouched');
});

test('broken correction files are refused', () => {
  assert.throws(() => readNudgeFile('{}'));
  assert.throws(() => readNudgeFile(JSON.stringify({ format: FORMAT, outputs: { 0: [[9, 0], [0, 0], [0, 0], [0, 0]] } })));
  assert.deepEqual(cleanNudges({ 0: move(null, null, 0, 0), 99: 'x' }), {});
  assert.equal(nudged(output), output);
});

test('sharing can send one region with black made transparent', async () => {
  assert.deepEqual([...brightnessAlpha(new Uint8ClampedArray([0, 0, 0, 255, 51, 102, 0, 255, 255, 9, 0, 255]))], [0, 0, 0, 0, 128, 255, 0, 102, 255, 9, 0, 255]);
  const drawn = [], posts = [];
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({ drawImage: (...a) => drawn.push(a.slice(1)), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }) }),
    }),
  };
  const values = { 'video.ndi': true, 'video.size': '640', 'video.fps': '30', 'video.region': '2' };
  const share = createVideoShare({
    settings: { get: (k) => values[k] },
    bridge: { available: true, lead: true },
    program: { width: 1920, height: 1080 },
    region: (which) => (which === '2' ? [0.5, 0, 0.5, 1] : null),
    fetchImpl: async (url, o) => (posts.push(o.headers), { ok: true }),
  });
  assert.equal(share.frame(1000), true);
  assert.deepEqual(drawn[0], [960, 0, 960, 1080, 0, 0, 640, 720]);
  assert.equal(posts[0]['X-Frame-Height'], '720');
  delete globalThis.document;
});
