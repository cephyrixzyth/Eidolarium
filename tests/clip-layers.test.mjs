import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLIP_LAYERS,
  CLIP_SLOTS,
  coverRect,
  createClipPlayer,
  defaultClipGrid,
  gridIsEmpty,
  validateClipGrid,
} from '../clip-layers.js';

const hash = (c) => c.repeat(64);
const asset = (c, name = 'loop.webm') => ({ name, hash: hash(c), width: 64, height: 36, duration: 2, bytes: 1000 });

test('a saved grid keeps what is valid and fills in the rest', () => {
  assert.equal(defaultClipGrid().layers.length, CLIP_LAYERS);
  assert.ok(gridIsEmpty(validateClipGrid(undefined)));
  const grid = validateClipGrid({
    launch: 'bar',
    layers: [
      { opacity: 2, blend: 'difference', slots: [asset('a'), { hash: 'nope' }, 'x'] },
      { opacity: 0.25, blend: 'not-a-blend', slots: Array(20).fill(asset('b')) },
      'broken',
    ],
  });
  assert.equal(grid.launch, 'bar');
  assert.equal(grid.layers[0].opacity, 1);
  assert.equal(grid.layers[0].blend, 'difference');
  assert.deepEqual(grid.layers[0].slots.slice(0, 3), [asset('a'), null, null]);
  assert.equal(grid.layers[1].opacity, 0.25);
  assert.equal(grid.layers[1].blend, 'screen');
  assert.equal(grid.layers[1].slots.length, CLIP_SLOTS);
  assert.deepEqual(grid.layers[2], defaultClipGrid().layers[2]);
  assert.equal(validateClipGrid({ launch: 'whenever' }).launch, 'now');
});

test('clips cover the program without stretching', () => {
  assert.deepEqual(coverRect(100, 100, 200, 100), [0, -50, 200, 200]);
  assert.deepEqual(coverRect(0, 0, 200, 100), [0, 0, 200, 100]);
});

function fakeClip() {
  const video = {
    loop: false,
    currentTime: 5,
    readyState: 4,
    videoWidth: 64,
    videoHeight: 36,
    plays: 0,
    paused: true,
    play() {
      this.plays++;
      this.paused = false;
      return Promise.resolve();
    },
    pause() {
      this.paused = true;
    },
  };
  return { video, ready: Promise.resolve(), disposed: false, dispose() { this.disposed = true; } };
}
function fakeCanvas() {
  const calls = [];
  const ctx = {
    save() {},
    restore() {},
    drawImage(...args) {
      calls.push({ args, alpha: this.globalAlpha, blend: this.globalCompositeOperation });
    },
  };
  return { width: 640, height: 360, calls, getContext: () => ctx };
}

test('a layer plays one clip at a time, starts on the beat and stops on a second tap', async () => {
  const clips = [];
  let wait = 0;
  const player = createClipPlayer({
    load: async () => {
      const c = fakeClip();
      clips.push(c);
      return c;
    },
    delay: () => wait,
  });
  const grid = defaultClipGrid();
  grid.layers[0].slots[0] = asset('a');
  grid.layers[0].slots[1] = asset('b');
  grid.layers[0].blend = 'lighter';
  grid.layers[0].opacity = 0.5;
  assert.equal(await player.trigger(grid, 0, 5), false, 'an empty slot does nothing');

  wait = 500;
  assert.equal(await player.trigger(grid, 0, 0, 1000), true);
  assert.deepEqual(player.state()[0], { slot: 0, waiting: true });
  const canvas = fakeCanvas();
  player.draw(canvas, grid, { now: 1200 });
  assert.equal(canvas.calls.length, 0, 'waits for the next beat');
  player.draw(canvas, grid, { now: 1500 });
  assert.equal(clips[0].video.currentTime, 0);
  assert.equal(clips[0].video.loop, true);
  assert.equal(clips[0].video.plays, 1);
  assert.deepEqual(canvas.calls[0].args.slice(1), [0, 0, 640, 360]);
  assert.equal(canvas.calls[0].alpha, 0.5);
  assert.equal(canvas.calls[0].blend, 'lighter');
  assert.deepEqual(player.state()[0], { slot: 0, waiting: false });

  // Another clip on the same layer replaces it; blackout draws nothing.
  wait = 0;
  await player.trigger(grid, 0, 1, 2000);
  assert.equal(clips[0].disposed, true);
  const black = fakeCanvas();
  player.draw(black, grid, { now: 2000, black: true });
  assert.equal(black.calls.length, 0);

  // Freeze pauses the clip; a second tap stops the layer.
  player.setFrozen(true);
  assert.equal(clips[1].video.paused, true);
  player.setFrozen(false);
  assert.equal(clips[1].video.paused, false);
  assert.equal(await player.trigger(grid, 0, 1), false);
  assert.equal(player.state()[0], null);
  assert.equal(clips[1].disposed, true);
});

test('a clip removed from its slot stops, and a missing clip is reported', async () => {
  const errors = [];
  const player = createClipPlayer({ load: async (a) => (a.hash === hash('c') ? null : fakeClip()), onError: (e) => errors.push(e.message) });
  const grid = defaultClipGrid();
  grid.layers[1].slots[2] = asset('a');
  grid.layers[2].slots[0] = asset('c', 'gone.webm');
  await player.trigger(grid, 1, 2);
  assert.ok(player.active());
  grid.layers[1].slots[2] = null;
  player.sync(grid);
  assert.equal(player.active(), false);
  assert.equal(await player.trigger(grid, 2, 0), false);
  assert.match(errors[0], /gone\.webm is not stored in this browser/);
  assert.equal(player.active(), false);
});
