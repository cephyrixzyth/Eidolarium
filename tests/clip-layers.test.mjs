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
  setLayerGroup,
  groupsNear,
  fitRect,
  clipStep,
  cleanClipOptions,
  compactClipOptions,
  addClipLayer,
  addClipColumn,
  removeClipLayer,
  removeClipColumn,
  MAX_CLIP_LAYERS,
  MAX_CLIP_SLOTS,
  CLIP_BLENDS as CLIP_BLENDS_LIST,
  pipBox,
  beatRate,
  loopLag,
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
  assert.deepEqual((({ slot, waiting }) => ({ slot, waiting }))(player.state()[0]), { slot: 0, waiting: true });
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
  assert.deepEqual((({ slot, waiting }) => ({ slot, waiting }))(player.state()[0]), { slot: 0, waiting: false });

  // Another clip on the same layer replaces it; blackout draws nothing.
  wait = 0;
  await player.trigger(grid, 0, 1, 2000);
  const black = fakeCanvas();
  player.draw(black, grid, { now: 2000, black: true });
  assert.equal(clips[0].disposed, true);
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

test('a clip can be stretched to beats, and follows the tempo and the beat', async () => {
  assert.equal(beatRate(4, 8, 120), 1);
  assert.equal(beatRate(4, 4, 120), 2);
  assert.equal(beatRate(600, 1, 120), 16, 'no faster than a browser plays');
  assert.equal(beatRate(0, 4, 120), 1);
  assert.ok(Math.abs(loopLag(3.9, 0.1, 4) - 0.2) < 1e-9);
  assert.ok(Math.abs(loopLag(0.1, 3.9, 4) + 0.2) < 1e-9);
  const clip = fakeClip();
  clip.video.duration = 4;
  const clock = { bpm: 120, beats: 10 };
  const player = createClipPlayer({ load: async () => clip, tempo: () => clock });
  const grid = defaultClipGrid();
  grid.layers[0].slots[0] = { ...asset('a'), opts: { beats: 4 } };
  await player.trigger(grid, 0, 0, 0);
  const at = (now, beats, place) => {
    clock.beats = beats;
    clip.video.currentTime = place;
    player.draw(fakeCanvas(), grid, { now });
    return clip.video.playbackRate;
  };
  at(0, 10, 0);
  assert.equal(at(500, 11, 1), 2, 'in step: four seconds in four beats at 120');
  assert.ok(at(1000, 12, 1.8) > 2, 'behind the beat, so a little faster');
  assert.ok(at(1500, 13, 3.2) < 2, 'ahead of the beat, so a little slower');
  clock.bpm = 60;
  assert.equal(at(2000, 14, 0), 1, 'half the tempo, half the speed');
  grid.layers[0].slots[0].opts = { beats: 8 };
  player.retune(grid);
  assert.equal(at(2500, 14, 0), 0.5);
});

test('a clip can go on from where it stopped, or begin anywhere', async () => {
  const clips = [];
  const load = async () => {
    const c = fakeClip();
    c.video.duration = 10;
    clips.push(c);
    return c;
  };
  const player = createClipPlayer({ load, random: () => 0.5 });
  const grid = defaultClipGrid();
  const play = async (slot, now) => {
    await player.trigger(grid, 0, slot, now);
    player.draw(fakeCanvas(), grid, { now });
    return clips.at(-1).video;
  };
  grid.layers[0].slots[0] = { ...asset('a'), opts: { from: 'resume', in: 1, trigger: 'normal' } };
  grid.layers[0].slots[1] = { ...asset('b'), opts: { from: 'random', in: 2, out: 6 } };
  const first = await play(0, 0);
  assert.equal(first.currentTime, 1);
  first.currentTime = 7;
  assert.ok(Math.abs((await play(1, 100)).currentTime - 3.9) < 1e-9);
  const again = await play(0, 200);
  assert.equal(again.currentTime, 7, 'goes on from where the other clip took over');
  await play(0, 300);
  assert.equal(again.currentTime, 1, 'tapped again: starts over');
  again.currentTime = 9.95;
  player.stop(0);
  assert.equal((await play(0, 400)).currentTime, 1, 'stopped at its end: starts over');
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

test('clip settings are cleaned, saved only when they differ, and kept by a saved grid', () => {
  assert.deepEqual(cleanClipOptions({ speed: 9, fit: 'zoom', in: 3, out: 2, trigger: 'piano' }).speed, 4);
  const o = cleanClipOptions({ speed: 9, fit: 'zoom', in: 3, out: 2, trigger: 'piano' });
  assert.equal(o.fit, 'fill');
  assert.equal(o.out, 0);
  assert.equal(o.trigger, 'piano');
  assert.deepEqual(compactClipOptions({ speed: 1, fit: 'fit' }), { fit: 'fit' });
  assert.equal(compactClipOptions({}), undefined);
  const grid = validateClipGrid({ layers: [{ slots: [{ ...asset('a'), opts: { end: 'next', speed: 0.5, bogus: 1 } }] }] });
  assert.deepEqual(grid.layers[0].slots[0].opts, { speed: 0.5, end: 'next' });
});

test('fit modes and end actions', () => {
  assert.deepEqual(fitRect('fit', 100, 100, 200, 100), [50, 0, 100, 100]);
  assert.deepEqual(fitRect('stretch', 100, 100, 200, 100), [0, 0, 200, 100]);
  assert.deepEqual(fitRect('original', 100, 50, 200, 100), [50, 25, 100, 50]);
  const w = { start: 1, end: 3 };
  assert.deepEqual(clipStep(2, { ...w, mode: 'loop' }), { time: 2, action: 'play' });
  assert.deepEqual(clipStep(3.1, { ...w, mode: 'loop' }), { time: 1, action: 'loop' });
  assert.equal(clipStep(3, { ...w, mode: 'hold' }).action, 'hold');
  assert.equal(clipStep(3, { ...w, mode: 'next' }).action, 'next');
  assert.equal(clipStep(3, { ...w, mode: 'pingpong' }).action, 'reverse');
  assert.equal(clipStep(0.9, { ...w, mode: 'pingpong', backward: true }).action, 'forward');
});

test('normal clips restart, piano clips stop on release, once-then-next moves on', async () => {
  const clips = [];
  const player = createClipPlayer({ load: async () => (clips.push(fakeClip()), clips[clips.length - 1]) });
  const grid = defaultClipGrid();
  grid.layers[0].slots[0] = { ...asset('a'), opts: { trigger: 'normal', in: 0.5 } };
  grid.layers[0].slots[3] = { ...asset('b'), opts: { trigger: 'piano', end: 'next', speed: 2 } };
  await player.trigger(grid, 0, 0, 0);
  player.draw(fakeCanvas(), grid, { now: 10 });
  assert.equal(clips[0].video.currentTime, 0.5);
  clips[0].video.currentTime = 1.5;
  assert.equal(await player.trigger(grid, 0, 0, 20), true);
  player.draw(fakeCanvas(), grid, { now: 30 });
  assert.equal(clips[0].video.currentTime, 0.5);
  assert.equal(player.state()[0].slot, 0);
  await player.trigger(grid, 0, 3, 40);
  assert.equal(clips[1].video.playbackRate, 2);
  player.release(0, 3, 45);
  assert.equal(player.state()[0], null);
  // Play once then next: at the end of slot 3 the layer moves to slot 0.
  await player.trigger(grid, 0, 3, 50);
  const c = clips[2];
  c.video.duration = 2;
  player.draw(fakeCanvas(), grid, { now: 60 });
  c.video.currentTime = 2;
  player.draw(fakeCanvas(), grid, { now: 70 });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(player.state()[0].slot, 0);
});

test('the grid grows to an imported composition and back', () => {
  // An imported 22 x 10 grid with layer names survives a save and reload.
  const saved = {
    launch: 'now',
    columns: 10,
    layers: Array.from({ length: 22 }, (_, i) => ({
      opacity: 0.5,
      blend: 'lighter',
      name: i === 0 ? '  BACKGROUND 2  ' : undefined,
      slots: i === 21 ? [...Array(9).fill(null), asset('c')] : [],
    })),
  };
  const grid = validateClipGrid(JSON.parse(JSON.stringify(saved)));
  assert.equal(grid.layers.length, 22);
  assert.ok(grid.layers.every((l) => l.slots.length === 10));
  assert.equal(grid.layers[0].name, 'BACKGROUND 2');
  assert.equal(grid.layers[1].name, undefined);
  assert.deepEqual(grid.layers[21].slots[9], asset('c'));
  // Limits: never more than 32 x 32, never fewer than one column.
  const huge = validateClipGrid({ columns: 500, layers: Array(80).fill({}) });
  assert.equal(huge.layers.length, MAX_CLIP_LAYERS);
  assert.equal(huge.layers[0].slots.length, MAX_CLIP_SLOTS);
  assert.equal(validateClipGrid({ columns: 0, layers: [] }).layers[0].slots.length, 1);
  assert.equal(validateClipGrid({ layers: [] }).layers.length, CLIP_LAYERS);

  let g = defaultClipGrid();
  g = addClipLayer(g);
  g = addClipColumn(g);
  assert.equal(g.layers.length, 4);
  assert.ok(g.layers.every((l) => l.slots.length === 9));
  g.layers[1].slots[8] = asset('d');
  assert.equal(removeClipColumn(g), null, 'a column with a clip in it stays');
  assert.equal(removeClipLayer(g, 1), null, 'a layer with a clip in it stays');
  const fewer = removeClipLayer(g, 3);
  assert.equal(fewer.layers.length, 3);
  assert.equal(g.layers.length, 4, 'the original is not changed');
  assert.equal(removeClipLayer(validateClipGrid({ layers: [{}] }), 0), null, 'the last layer stays');
  const full = defaultClipGrid(MAX_CLIP_LAYERS, MAX_CLIP_SLOTS);
  assert.equal(addClipLayer(full), null);
  assert.equal(addClipColumn(full), null);
});

test('a clip on a high layer of a wide grid plays', async () => {
  const player = createClipPlayer({ load: async () => fakeClip() });
  const grid = defaultClipGrid(22, 12);
  grid.layers[20].slots[11] = asset('e');
  assert.equal(await player.trigger(grid, 20, 11, 0), true);
  const state = player.state();
  assert.equal(state.length, 21);
  assert.equal(state[20].slot, 11);
  assert.equal(state[0], null);
  const canvas = fakeCanvas();
  assert.equal(player.draw(canvas, grid, { now: 1 }), true);
  player.stopAll();
  assert.equal(player.active(), false);
});

test('a column launch starts that slot on every layer that takes part', async () => {
  const player = createClipPlayer({ load: async () => fakeClip() });
  const grid = defaultClipGrid();
  grid.layers[0].slots[2] = asset('a');
  grid.layers[1].slots[2] = { ...asset('b'), opts: { column: false } };
  grid.layers[2].slots[2] = asset('c');
  grid.layers[2].slots[5] = asset('d');
  assert.equal(cleanClipOptions({}).column, true);
  assert.deepEqual(compactClipOptions({ column: false }), { column: false });
  await player.trigger(grid, 2, 2, 0);
  assert.equal(player.triggerColumn(grid, 2, { now: 0 }), 1, 'layer 3 already plays it, layer 2 ignores columns');
  await new Promise((r) => setTimeout(r, 0));
  const now = player.state();
  assert.equal(now[0].slot, 2);
  assert.equal(now[1], null);
  assert.equal(now[2].slot, 2, 'a playing clip keeps playing');
  assert.equal(player.triggerColumn(grid, 7, { now: 0 }), 0);
});

test('clip layers offer every canvas blend mode and keep the old ones', () => {
  const ids = () => CLIP_BLENDS_LIST.map(([id]) => id);
  assert.ok(ids().length >= 17);
  for (const old of ['screen', 'lighter', 'source-over', 'multiply', 'overlay', 'difference', 'lighten']) assert.ok(ids().includes(old));
  const grid = defaultClipGrid();
  grid.layers[0].blend = 'soft-light';
  assert.equal(validateClipGrid(JSON.parse(JSON.stringify(grid))).layers[0].blend, 'soft-light');
});

test('picture-in-picture boxes sit at their place with a margin', () => {
  assert.deepEqual(pipBox(1, 'tl', 1000, 500), [0, 0, 1000, 500]);
  assert.deepEqual(pipBox(0.5, 'center', 1000, 500), [250, 125, 500, 250]);
  assert.deepEqual(pipBox(0.25, 'tl', 1000, 500), [20, 20, 250, 125]);
  assert.deepEqual(pipBox(0.25, 'br', 1000, 500), [730, 355, 250, 125]);
  assert.deepEqual(pipBox(0.25, 'r', 1000, 500), [730, 187.5, 250, 125]);
  const o = cleanClipOptions({ size: 0.02, place: 'nowhere' });
  assert.equal(o.size, 0.1);
  assert.equal(o.place, 'center');
  assert.deepEqual(compactClipOptions({ size: 0.3, place: 'br' }), { size: 0.3, place: 'br' });
});

test('a clip that waits for the beat, or cannot be loaded, leaves the one before it on', async () => {
  const clips = [],
    errors = [];
  let wait = 0;
  const player = createClipPlayer({ load: async (a) => (a.hash === hash('c') ? null : (clips.push(fakeClip()), clips.at(-1))), delay: () => wait, onError: (e) => errors.push(e) });
  const grid = defaultClipGrid();
  grid.layers[0].slots = [asset('a'), asset('b'), asset('c'), ...grid.layers[0].slots.slice(3)];
  await player.trigger(grid, 0, 0, 0);
  player.draw(fakeCanvas(), grid, { now: 0 });
  wait = 500;
  await player.trigger(grid, 0, 1, 100);
  const canvas = fakeCanvas();
  player.draw(canvas, grid, { now: 300 });
  assert.equal(canvas.calls[0].args[0], clips[0].video);
  assert.equal(player.layerVideo(0), clips[0].video);
  // Tapped again before the beat: the wait is called off.
  await player.trigger(grid, 0, 1, 320);
  assert.equal(clips[1].disposed, true);
  assert.equal(player.state()[0].slot, 0);
  await player.trigger(grid, 0, 2, 330);
  assert.equal(errors.length, 1);
  assert.equal(player.state()[0].slot, 0);
  await player.trigger(grid, 0, 1, 400);
  player.draw(canvas, grid, { now: 900 });
  assert.equal(clips[0].disposed, true);
  assert.equal(canvas.calls.at(-1).args[0], clips[2].video);
  player.stopAll();
  assert.ok(clips.every((c) => c.disposed));
});

test('a trimmed loop goes round at the end of the file, also with an end past it', async () => {
  for (const opts of [{ in: 0.5 }, { out: 5 }]) {
    const clip = fakeClip();
    clip.video.duration = 2;
    const player = createClipPlayer({ load: async () => clip });
    const grid = defaultClipGrid();
    grid.layers[0].slots[0] = { ...asset('a'), opts };
    await player.trigger(grid, 0, 0, 0);
    player.draw(fakeCanvas(), grid, { now: 0 });
    // What a browser does at the end of the file.
    clip.video.currentTime = 2;
    clip.video.paused = true;
    player.draw(fakeCanvas(), grid, { now: 16 });
    assert.equal(clip.video.currentTime, opts.in || 0);
    assert.equal(clip.video.paused, false);
  }
});

test('a clip held at its end stays there after a freeze', async () => {
  const clip = fakeClip();
  clip.video.duration = 2;
  const player = createClipPlayer({ load: async () => clip });
  const grid = defaultClipGrid();
  grid.layers[0].slots[0] = { ...asset('a'), opts: { end: 'hold' } };
  await player.trigger(grid, 0, 0, 0);
  player.draw(fakeCanvas(), grid, { now: 0 });
  clip.video.currentTime = 2;
  player.draw(fakeCanvas(), grid, { now: 16 });
  player.setFrozen(true);
  player.setFrozen(false);
  assert.equal(clip.video.paused, true);
});

test('layers next to each other make a group; a layer further away cannot join', () => {
  let grid = defaultClipGrid(4);
  grid = setLayerGroup(grid, 1, 'new');
  assert.deepEqual(grid.groups, [{ id: 'g1', name: 'Group 1', opacity: 1, blend: 'through' }]);
  assert.deepEqual(groupsNear(grid, 2).map((g) => g.id), ['g1']);
  assert.deepEqual(groupsNear(grid, 3), []);
  grid = setLayerGroup(grid, 2, 'g1');
  assert.deepEqual(grid.layers.map((l) => l.group), [undefined, 'g1', 'g1', undefined]);
  assert.equal(setLayerGroup(grid, 0, 'g1').layers.filter((l) => l.group).length, 3);
  // Layer 4 is beside layer 3, not beside the first run left when layer 3 goes.
  const split = setLayerGroup(setLayerGroup(grid, 3, 'g1'), 2, '');
  assert.deepEqual(split.layers.map((l) => l.group), [undefined, 'g1', undefined, undefined]);
  const two = setLayerGroup(grid, 0, 'new');
  assert.deepEqual(two.groups.map((g) => g.id), ['g2', 'g1'], 'in the order of the layers');
  const none = setLayerGroup(setLayerGroup(grid, 1, ''), 2, '');
  assert.equal('groups' in none, false);

  grid.groups[0] = { ...grid.groups[0], name: 'Front', opacity: 0.5, blend: 'screen', off: true, fx: [{ type: 'mirror' }] };
  const back = validateClipGrid(JSON.parse(JSON.stringify(grid)));
  assert.deepEqual([back.groups[0].name, back.groups[0].opacity, back.groups[0].blend, back.groups[0].off, back.groups[0].fx.length], ['Front', 0.5, 'screen', true, 1]);
  assert.equal('groups' in validateClipGrid({ groups: [{ id: 'g1' }, null, { id: '<b>' }], layers: [{ group: 'g9' }] }), false);
});

test('a group fades, hides, blends as one picture and launches its own columns', async () => {
  const hash = 'c'.repeat(64);
  const made = [];
  const player = createClipPlayer({
    load: async () => fakeClip(),
    surface: () => {
      const c = fakeCanvas();
      c.getContext().clearRect = () => {};
      c.getContext().canvas = c;
      made.push(c);
      return c;
    },
  });
  let grid = validateClipGrid({ columns: 1, layers: [1, 2, 3].map(() => ({ blend: 'source-over', slots: [{ hash }] })) });
  grid = setLayerGroup(setLayerGroup(grid, 1, 'new'), 2, 'g1');
  assert.equal(player.triggerColumn(grid, 0, { now: 0, group: 'g1' }), 2);
  await new Promise((r) => setTimeout(r));
  assert.equal(player.state()[0], null, 'the layer outside the group stays as it was');
  const frame = (now) => {
    const canvas = fakeCanvas();
    player.draw(canvas, grid, { now });
    return canvas.calls;
  };
  frame(1);
  grid.groups[0].opacity = 0.5;
  assert.deepEqual(frame(2).map((c) => c.alpha), [0.5, 0.5], 'each layer fades by itself');
  assert.equal(made.length, 0);
  grid.groups[0].blend = 'multiply';
  const calls = frame(3);
  assert.deepEqual([calls.length, calls[0].alpha, calls[0].blend, calls[0].args[0]], [1, 0.5, 'multiply', made[0]]);
  assert.deepEqual(made[0].calls.map((c) => c.alpha), [1, 1]);
  grid.groups[0].off = true;
  assert.equal(frame(4).length, 0);
});
