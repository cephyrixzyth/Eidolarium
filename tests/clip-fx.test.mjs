import test from 'node:test';
import assert from 'node:assert/strict';
import { CLIP_FX, FX_GROUPS, MAX_CLIP_FX, activeFx, cleanClipFx, fxMore, fxUniforms, fxValue } from '../clip-fx.js';
import { MORE_FX, readCube, sortSteps } from '../clip-fx-more.js';
import { cleanClipOptions, compactClipOptions, createClipPlayer, gridFrame, validateClipGrid } from '../clip-layers.js';

test('a saved effect chain keeps its order and drops what is not valid', () => {
  const image = 'data:image/png;base64,AAAA';
  assert.deepEqual(
    cleanClipFx([
      { type: 'levels', base: 0.5, ratio: 3 },
      { type: 'constructor' },
      null,
      { type: 'mask', image, invert: true },
      { type: 'mask', image: 'https://example.com/a.png' },
      { type: 'edges', color: 'red', mix: 0.5, blend: 'add', off: true },
      { type: 'slide', x: 'a', anim: { y: { from: 0, to: 9, seconds: 2, mode: 'spin', back: true }, x: { from: 0, to: 1, seconds: 0 } } },
    ]),
    [
      { type: 'levels', ratio: 1 },
      { type: 'mask', invert: true, image },
      { type: 'mask' },
      { type: 'edges', mix: 0.5, blend: 'add', off: true },
      { type: 'slide', anim: { y: { from: 0, to: 1, seconds: 2, mode: 'loop', back: true } } },
    ],
  );
  assert.equal(cleanClipFx(Array(40).fill({ type: 'blur' })).length, MAX_CLIP_FX);
  assert.deepEqual(cleanClipFx('x'), []);
  assert.equal(activeFx([{ type: 'blur' }, { type: 'blur', off: true }, { type: 'blur', mix: 0 }]).length, 1);
});

test('settings can move over time', () => {
  const at = (mode, back, t) => fxValue({ type: 'slide', anim: { x: { from: 0, to: 1, seconds: 2, mode, back } } }, 'x', t);
  assert.equal(at('loop', false, 0.5), 0.25);
  assert.equal(at('loop', true, 0.5), 0.75);
  assert.equal(at('loop', false, 2.5), 0.25);
  assert.equal(at('pingpong', false, 3), 0.5);
  assert.equal(at('pingpong', false, 2), 1);
  assert.ok(at('random', false, 1) >= 0 && at('random', false, 1) <= 1);
  assert.equal(fxValue({ type: 'mirror' }, 'x'), 0.5);
});

test('defaults that should change nothing do not, and trails fade alike at any frame rate', () => {
  assert.deepEqual(fxUniforms({ type: 'levels' }), [0.5, 1, 0, 0]);
  assert.deepEqual(fxUniforms({ type: 'hue' }), [0, 1, 0, 0]);
  assert.deepEqual(fxUniforms({ type: 'channels' }), [1, 1, 1, 1]);
  const two = fxUniforms({ type: 'trails' }, 0, 1 / 60)[0] ** 2;
  assert.ok(Math.abs(fxUniforms({ type: 'trails' }, 0, 1 / 30)[0] - two) < 1e-9);
  for (const type of Object.keys(CLIP_FX))
    for (const numbers of [fxUniforms({ type }), fxMore({ type })]) {
      assert.equal(numbers.length, 4);
      assert.ok(numbers.every(Number.isFinite), type);
    }
});

test('every effect is in the menu once', () => {
  assert.deepEqual(FX_GROUPS.flatMap(([, types]) => types).sort(), Object.keys(CLIP_FX).sort());
});

test('clips, layers and an imported frame keep their effects in the show', () => {
  assert.equal('fx' in cleanClipOptions({}), false);
  assert.equal(compactClipOptions({ fx: [] }), undefined);
  assert.deepEqual(compactClipOptions({ fx: [{ type: 'mirror' }] }), { fx: [{ type: 'mirror' }] });
  const grid = validateClipGrid({ frame: [3200, 1080], layers: [{ blend: 'mask-one', fx: [{ type: 'trails', feedback: 0.5 }] }, { fx: 3 }] });
  assert.equal(grid.layers[0].blend, 'mask-one');
  assert.deepEqual(grid.layers[0].fx, [{ type: 'trails', feedback: 0.5 }]);
  assert.equal('fx' in grid.layers[1], false);
  assert.deepEqual(gridFrame(grid, 1920, 540), { x: 160, y: 0, w: 1600, h: 540, scale: 0.5 });
  assert.equal('frame' in validateClipGrid({ frame: ['a', 1] }), false);
});

test('a mask layer is used on the layer below, not drawn; without WebGL it is left out', async () => {
  const run = async (works) => {
    const calls = [];
    const effects = {
      picture: ({ key }) => (works ? (calls.push('picture ' + key), { key }) : null),
      masked: (t, m, strength) => (calls.push('mask ' + t.key + ' with ' + m.key + ' at ' + strength), t),
      show: (t) => (calls.push('show ' + t.key), {}),
      drop() {},
      tidy() {},
      release() {},
    };
    const video = { readyState: 4, videoWidth: 64, videoHeight: 36, currentTime: 0, play: async () => {}, pause() {} };
    const player = createClipPlayer({ load: async () => ({ video: { ...video }, ready: Promise.resolve(), dispose() {} }), effects });
    const hash = 'a'.repeat(64);
    const grid = validateClipGrid({ columns: 1, layers: [{ slots: [{ hash }] }, { blend: 'mask-one', opacity: 0.5, slots: [{ hash }] }] });
    await player.trigger(grid, 0, 0, 0);
    await player.trigger(grid, 1, 0, 0);
    const ctx = { save() {}, restore() {}, drawImage: (source) => calls.push(source.play ? 'video' : 'effects') };
    player.draw({ width: 64, height: 36, getContext: () => ctx }, grid, { now: 10 });
    return calls;
  };
  assert.deepEqual(await run(true), ['picture 0', 'picture 1', 'mask 0 with 1 at 0.5', 'show 0', 'effects']);
  assert.deepEqual(await run(false), ['video']);
});

test('a choice is kept only if it is one of the choices, and does not move', () => {
  assert.deepEqual(cleanClipFx([{ type: 'tube', mask: 'dots' }, { type: 'tube', mask: 'x', anim: { mask: {} } }]), [{ type: 'tube', mask: 'dots' }, { type: 'tube' }]);
});

test('every new effect gives the shader four numbers and four more', () => {
  for (const type of Object.keys(MORE_FX))
    for (const numbers of [fxUniforms({ type }, 1.5, 0.05), fxMore({ type }, 1.5)]) {
      assert.equal(numbers.length, 4, type);
      assert.ok(numbers.every(Number.isFinite), type);
    }
});

test('the steps of pixel sorting sort any row, also one that stops early', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) % 100;
  for (const length of [16, 11, 5]) {
    let row = Array.from({ length }, random);
    const want = [...row].sort((x, y) => x - y);
    for (const partner of sortSteps(4))
      row = row.map((mine, i) => {
        const j = i ^ partner;
        if (j >= length) return mine;
        return i < j ? Math.min(mine, row[j]) : Math.max(mine, row[j]);
      });
    assert.deepEqual(row, want);
  }
  assert.equal(sortSteps(8).length, 36);
});

test('colour tables are read from .cube files', () => {
  const corner = (r, g, b) => [r, g, b].join(' ');
  const rows = [];
  for (const b of [0, 1]) for (const g of [0, 1]) for (const r of [0, 1]) rows.push(corner(b, g, r));
  const swapped = readCube('# red and blue change places\nTITLE "x"\nLUT_3D_SIZE 2\n' + rows.join('\n'));
  const at = (r, g, b) => [...swapped.slice((g * 1024 + b * 32 + r) * 4, (g * 1024 + b * 32 + r) * 4 + 3)];
  assert.deepEqual(at(31, 0, 0), [0, 0, 255]);
  assert.deepEqual(at(0, 31, 0), [0, 255, 0]);
  assert.deepEqual(at(10, 20, 31), [255, Math.round((20 / 31) * 255), Math.round((10 / 31) * 255)]);
  const inverted = readCube('LUT_1D_SIZE 2\n1 1 1\n0 0 0\n');
  assert.deepEqual([...inverted.slice(0, 4)], [255, 255, 255, 255]);
  assert.throws(() => readCube('LUT_3D_SIZE 2\n0 0 0'), /not a \.cube/);
  assert.throws(() => readCube('hello'), /not a \.cube/);
});
