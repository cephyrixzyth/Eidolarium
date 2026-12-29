import assert from 'node:assert/strict';
import test from 'node:test';
import { beatCuts, cleanCuts, cleanKit, evenCuts, noteToPiece, peakCuts, pieceOf } from '../video-kit.js';
import { cleanClipOptions, compactClipOptions, createClipPlayer, defaultClipGrid } from '../clip-layers.js';

test('cuts are kept in order and apart, and a clip without cuts has no kit', () => {
  assert.deepEqual(cleanCuts([2, 0, 1, 1.01, -4, 'x']), [0, 1, 2]);
  assert.equal(cleanCuts(Array.from({ length: 200 }, (_, i) => i)).length, 64);
  assert.equal(cleanKit({ cuts: [] }), null);
  assert.equal(compactClipOptions(cleanClipOptions({ kit: null })), undefined);
  assert.deepEqual(cleanClipOptions({ kit: { cuts: [0, 1], play: 'loop' } }).kit, { cuts: [0, 1], play: 'loop', midi: false, note: 36, channel: 0, loud: false });
});

test('where a clip is cut', () => {
  assert.deepEqual(evenCuts(1, 5, 4), [1, 2, 3, 4]);
  assert.deepEqual(beatCuts(0, 2, 120, 1), [0, 0.5, 1, 1.5]);
  const curve = Array.from({ length: 100 }, (_, i) => [i / 20, i === 30 || i === 70 ? 10 : i === 72 ? 9 : 0.5]);
  assert.deepEqual(peakCuts(curve, { start: 0, end: 5 }), [0, 1.5, 3.5], 'two hits close together are one');
  assert.deepEqual(peakCuts(curve.map(([t]) => [t, 0]), { start: 0, end: 5 }), [0]);
});

test('notes and pieces', () => {
  const kit = cleanKit({ cuts: [0, 1, 2], midi: true, note: 60, channel: 2 });
  assert.deepEqual(pieceOf(kit, 1, 9), { index: 1, start: 1, end: 2, play: 'once' });
  assert.equal(pieceOf(kit, 2, 2.5).end, 2.5);
  assert.equal(pieceOf(kit, 3, 9), null);
  assert.deepEqual(noteToPiece(kit, [0x91, 61, 127]), { index: 1, down: true, loud: 1 });
  assert.equal(noteToPiece(kit, [0x91, 61, 0]).down, false);
  assert.equal(noteToPiece(kit, [0x90, 61, 127]), null, 'another channel');
  assert.equal(noteToPiece(kit, [0x91, 63, 127]), null);
  assert.equal(noteToPiece({ ...kit, midi: false }, [0x91, 61, 127]), null);
});

test('a pad plays its piece, and the clip stays ready for the next hit', async () => {
  const video = {
    currentTime: 0, duration: 4, readyState: 4, videoWidth: 64, videoHeight: 36, paused: true, loop: false, playbackRate: 1,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
  };
  let gone = 0,
    drawn = [];
  const ctx = { save() {}, restore() {}, drawImage() { drawn.push(this.globalAlpha); } };
  const canvas = { width: 640, height: 360, getContext: () => ctx };
  const player = createClipPlayer({ load: async () => ({ video, ready: Promise.resolve(), dispose: () => gone++ }), delay: (mode) => (mode === 'now' ? 0 : 500) });
  const grid = defaultClipGrid();
  grid.launch = 'beat'; // for whole clips, not for pads
  const use = (kit) => {
    grid.layers[0].slots[0] = { name: 'a', hash: 'a'.repeat(64), opts: { kit: { cuts: [0, 1, 2, 3], ...kit } } };
    player.retune(grid);
  };
  let now = 1000;
  const frame = (dt = 20) => {
    now += dt;
    if (!video.paused) video.currentTime += dt / 1000;
    drawn = [];
    player.draw(canvas, grid, { now });
  };
  use({ loud: true });
  assert.equal(player.hit(grid, 0, 0, 9), false);
  player.hit(grid, 0, 0, 2, 0.5, now);
  await new Promise((r) => setTimeout(r));
  frame();
  assert.equal(video.currentTime, 2);
  assert.equal(player.state()[0].piece, 2);
  assert.deepEqual(drawn, [0.5], 'a soft hit is faint');
  for (let i = 0; i < 60; i++) frame();
  assert.deepEqual([video.paused, player.state()[0].piece, drawn.length, gone], [true, null, 0, 0], 'clear, but still loaded');
  player.hit(grid, 0, 0, 1, 1, now);
  frame();
  assert.equal(video.currentTime, 1);
  assert.equal(drawn.length, 1);

  use({ play: 'loop' });
  player.hit(grid, 0, 0, 1, 1, now);
  for (let i = 0; i < 120; i++) frame();
  assert.ok(video.currentTime >= 1 && video.currentTime < 2.03 && drawn.length === 1);

  use({ play: 'on' });
  player.hit(grid, 0, 0, 1, 1, now);
  for (let i = 0; i < 70; i++) frame();
  assert.ok(video.currentTime > 2.2 && drawn.length === 1, 'goes on into the next piece');

  use({ play: 'held' });
  player.hit(grid, 0, 0, 3, 1, now);
  frame();
  player.letGoOf(0, 0, 1);
  frame();
  assert.equal(drawn.length, 1, 'letting go of another pad changes nothing');
  player.letGoOf(0, 0, 3);
  frame();
  assert.equal(drawn.length, 0);
});
