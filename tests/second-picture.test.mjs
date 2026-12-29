import test from 'node:test';
import assert from 'node:assert/strict';
import { busiest, createSoftener, cropFor, framing, placeFor, shapeSize } from '../second-picture.js';
import { cleanParts, createPartRecorder, createSaveFolder, fileText } from '../record-parts.js';
import { wavFile } from '../wav-file.js';

test('shapes keep their proportions and even sizes', () => {
  assert.deepEqual(shapeSize('9:16', 1920), [1080, 1920]);
  assert.deepEqual(shapeSize('4:5', '1280'), [1024, 1280]);
  assert.deepEqual(shapeSize('1:1', 1920), [1920, 1920]);
  assert.deepEqual(shapeSize('nonsense', 'x'), [1080, 1920]);
});

test('a cut stays inside the picture and keeps the shape', () => {
  assert.deepEqual(cropFor(1920, 1080, 9 / 16), [656.25, 0, 607.5, 1080]);
  assert.deepEqual(cropFor(1920, 1080, 9 / 16, { x: 1, y: 0, zoom: 2 }), [1920 - 303.75, 0, 303.75, 540]);
  assert.deepEqual(cropFor(1000, 1000, 1, { x: 9, y: -3, zoom: 0.2 }), [0, 0, 1000, 1000]);
});

test('framings fill the whole picture', () => {
  const [one] = framing('crop', [1920, 1080], [1080, 1920], { x: 0 });
  assert.deepEqual(one, [0, 0, 607.5, 1080, 0, 0, 1080, 1920, false]);
  const [back, front] = framing('blur', [1920, 1080], [1080, 1920], {});
  assert.equal(back.at(-1), true);
  assert.deepEqual(front.slice(4), [0, 656.25, 1080, 607.5, false]);
  const [top, bottom] = framing('stack', [1920, 1080], [1080, 1920], {});
  assert.deepEqual([top[5], top[7], bottom[5], bottom[7]], [0, 960, 960, 960]);
  assert.ok(top[0] + top[2] <= 960 && bottom[0] >= 960);
});

test('the busiest place is found, and stillness and grain are left alone', () => {
  const w = 10,
    before = new Uint8Array(100),
    now = new Uint8Array(100);
  assert.equal(busiest(now, null, w), null);
  now.fill(6);
  assert.equal(busiest(now, before, w), null);
  for (let y = 0; y < 10; y++) now[y * w + 8] = 200;
  assert.ok(Math.abs(busiest(now, before, w) - 8 / 9) < 1e-9);
  assert.equal(placeFor(0.5, 0.3), 0.5);
  assert.equal(placeFor(0.05, 0.3), 0);
  assert.equal(placeFor(0.5, 1), 0.5);
});

test('flashes are softened on the second picture too', () => {
  let level = 0;
  const drawn = [];
  const make = (width, height) => {
    const canvas = { width, height };
    const ctx = { save() {}, restore() {}, fillRect() {}, globalAlpha: 1, drawImage: () => {}, getImageData: () => ({ data: new Uint8ClampedArray(32 * 18 * 4).fill(level) }) };
    return { canvas, ctx };
  };
  const soft = createSoftener(make),
    out = make(100, 200),
    v = { 'safety.maxFlashes': 3, 'safety.threshold': 0.1 };
  out.ctx.drawImage = () => drawn.push(out.ctx.globalAlpha);
  for (let i = 0; i < 60; i++) {
    level = 90;
    soft.apply(out.canvas, out.ctx, i * 40, v);
  }
  assert.equal(drawn.length, 0);
  for (let i = 60; i < 150; i++) {
    level = i % 4 < 2 ? 0 : 255;
    soft.apply(out.canvas, out.ctx, i * 40, v);
  }
  assert.ok(drawn.length > 10);
});

test('ticks and file names are cleaned', () => {
  assert.deepEqual(cleanParts(['program', 'program', 'layer:2', '../x', 7]), ['program', 'layer:2']);
  assert.deepEqual(cleanParts('x'), []);
  assert.equal(fileText('Clip layer 1: a/b?'), 'Clip layer 1 a b');
  assert.equal(fileText('///'), 'part');
});

test('sound becomes a WAV file', async () => {
  const v = new DataView(await wavFile([[Float32Array.of(0, 1), Float32Array.of(-1, 2)]], 48000).arrayBuffer());
  assert.equal(v.byteLength, 44 + 8);
  assert.equal(v.getUint32(24, true), 48000);
  assert.deepEqual([44, 46, 48, 50].map((at) => v.getInt16(at, true)), [0, -32767, 32767, 32767]);
});

function fakePage() {
  const ctx = { fillRect() {}, drawImage() {} };
  globalThis.document = { createElement: () => ({ getContext() { return Object.assign(ctx, { canvas: this }); } }) };
}
function recorderWith(over = {}) {
  fakePage();
  const saved = [],
    said = [],
    sessions = [],
    image = { width: 640, height: 360 };
  const recorder = createPartRecorder({
    sources: () => [
      { id: 'program', label: 'Program', image: () => image },
      { id: 'layer:0', label: 'Clip layer 1', image: () => null, use: (on) => said.push(on) },
      { id: 'sound', label: 'Sound alone' },
    ],
    fallback: () => ({ width: 1280, height: 720 }),
    input: { recordPcm: async () => { throw new Error('No sound input.'); } },
    save: async (blob, name) => void saved.push(name),
    name: () => 'My show',
    notify: (m) => said.push(m),
    getOptions: () => ({ fps: 30, bitrate: 0, format: 'auto', size: 'program' }),
    start: async (o) => {
      const s = { o, state: 'recording', began: null, frames: 0, begin: (t) => (s.began = t), frame: () => s.frames++, stop: async () => ({ size: 1 }), abort: () => (s.gone = true) };
      sessions.push(s);
      return s;
    },
    ...over,
  });
  return { recorder, saved, said, sessions };
}

test('parts begin at the same moment and each gets its file', async () => {
  const { recorder, saved, sessions, said } = recorderWith();
  assert.equal(await recorder.start(['program', 'layer:0']), true);
  assert.equal(sessions[0].began, sessions[1].began);
  assert.ok(sessions.every((s) => s.o.hold));
  // A layer with nothing on it is as large as the program.
  assert.deepEqual([sessions[1].o.canvas.width, sessions[1].o.canvas.height], [1280, 720]);
  recorder.frame(performance.now() + 100);
  assert.deepEqual(sessions.map((s) => s.frames), [1, 1]);
  // Full: the file is saved and the next one follows.
  sessions[0].o.onLimit();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sessions.length, 3);
  assert.equal(await recorder.stop(), 2);
  assert.deepEqual(saved, ['My show - Program (1).webm', 'My show - Program (2).webm', 'My show - Clip layer 1.webm']);
  assert.deepEqual(said, [true, false]);
  assert.equal(recorder.state, 'off');
});

test('when one part cannot start, none is left running', async () => {
  const { recorder, sessions, said } = recorderWith();
  assert.equal(await recorder.start(['program', 'sound']), false);
  assert.ok(sessions[0].gone);
  assert.deepEqual(said, ['No sound input.']);
  assert.equal(recorder.state, 'off');
  assert.equal(await recorder.start([]), false);
});

test('a chosen folder keeps files that are there already', async () => {
  const files = new Map([['a.webm', 'old']]);
  const dir = {
    name: 'Takes',
    async getFileHandle(name, { create } = {}) {
      if (!files.has(name) && !create) throw Object.assign(new Error(), { name: 'NotFoundError' });
      return { createWritable: async () => ({ write: async (b) => void files.set(name, b), close: async () => {} }) };
    },
  };
  const downloads = [];
  const folder = createSaveFolder({ download: (b, n) => downloads.push(n), picker: async () => dir });
  await folder.save('x', 'first.webm');
  await folder.choose();
  await folder.save('new', 'a.webm');
  assert.deepEqual([...files], [['a.webm', 'old'], ['a 2.webm', 'new']]);
  dir.getFileHandle = async () => { throw new Error('gone'); };
  await folder.save('y', 'b.webm');
  assert.deepEqual(downloads, ['first.webm', 'b.webm']);
});
