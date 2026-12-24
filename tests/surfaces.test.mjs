import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutConfig, validateProjection } from '../projection.js';
import { playlistStep } from '../surface-media.js';
import {
  alignSurfaces, arrayCopies, cleanGroups, cleanSurface, fillGeometry, flattenPath, followArrays, linkedArray, groupLevel, newSurface, outlineOf, pictureMatrix,
  ribbon, SHAPES, snapBox, spanCrops, splitSurface, surfaceBounds, transformSurface, triangulate,
} from '../surfaces.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' differs from ' + b);
const box = (x, y, w, h, more = {}) => cleanSurface({ name: 'box', corners: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], ...more });

test('surfaces are saved with their output, and an output without any adds nothing', () => {
  const show = layoutConfig('pair');
  assert.ok(!('surfaces' in validateProjection(show).outputs[0]));
  show.outputs[1].surfaces = SHAPES.map(([shape], i) => newSurface(shape, i));
  show.outputs[1].surfaces[0].outline = { width: 0.01, colour: '#ff0000', effect: 'runner', beats: 2, length: 0.3 };
  show.outputs[1].surfaces[1].group = 'windows';
  show.outputs[1].surfaceGroups = { windows: { effect: 'chase', beats: 4, order: 'bounce' } };
  const back = validateProjection(JSON.parse(JSON.stringify(show)));
  assert.deepEqual(back, show);
  assert.notEqual(back.outputs[1].surfaces[0], show.outputs[1].surfaces[0]);
});

test('bad surfaces are refused', () => {
  for (const bad of [
    { corners: [[0, 0], [1, 1], [1, 0], [0, 1]] },
    { shape: 'star' },
    { crop: [0.5, 0, 0.8, 1] },
    { opacity: 2 },
    { shape: 'path', path: [{ p: [0, 0] }] },
    { source: { type: 'media', items: [{ name: 'x', data: 'https://example.com/a.png', width: 1, height: 1 }] } },
    { source: { type: 'colour', colour: 'red;' } },
    { outline: { effect: 'spin' } },
    { track: { to: 'cat' } },
  ])
    assert.throws(() => cleanSurface({ ...newSurface(), ...bad }), JSON.stringify(bad));
  assert.throws(() => cleanGroups({ a: { effect: 'chase', beats: 0 } }));
});

test('outlines follow their shape and curved edges', () => {
  const round = outlineOf(newSurface('ellipse'));
  for (const [x, y] of round) near(Math.hypot((x - 0.5) / 0.2, (y - 0.5) / 0.2), 1, 1e-6);
  const bowed = surfaceBounds({ ...box(0.2, 0.2, 0.4, 0.4), shape: 'path', path: outlineOf({ ...box(0.2, 0.2, 0.4, 0.4), bows: [0.25, 0, 0, 0] }).map((p) => ({ p })) });
  near(bowed.y, 0.1, 0.002);
  const curve = flattenPath([{ p: [0, 0], out: [0, 0.5] }, { p: [1, 0], in: [1, 0.5] }], false);
  near(curve[8][1], 0.375);
});

test('drawn shapes are cut into triangles that cover their area, whichever way they were drawn', () => {
  const L = [[0, 0], [0.6, 0], [0.6, 0.2], [0.2, 0.2], [0.2, 0.6], [0, 0.6]];
  for (const points of [L, [...L].reverse()]) {
    const t = triangulate(points);
    assert.equal(t.length, 12);
    let area = 0;
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [points[t[i]], points[t[i + 1]], points[t[i + 2]]];
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    }
    near(area, 0.2);
  }
  assert.equal(fillGeometry(newSurface('line')), null);
});

test('a ribbon keeps its width on a wide output', () => {
  const r = ribbon([[0, 0.5], [1, 0.5]], 0.1, false, 2);
  assert.deepEqual(r.map((p) => p.slice(0, 2).map((v) => +v.toFixed(6))), [[0, 0.45], [0, 0.55], [1, 0.45], [1, 0.55]]);
  const up = ribbon([[0.5, 0], [0.5, 1]], 0.1, false, 2);
  near(Math.abs(up[0][0] - up[1][0]), 0.05);
});

test('fit modes keep the picture in proportion', () => {
  const at = (m, u, v) => [m[0] * u + m[1] * v + m[2], m[3] * u + m[4] * v + m[5]];
  // A 2:1 surface with a square picture.
  const cover = pictureMatrix('cover', null, 2, 1);
  at(cover, 0, 0).forEach((v, i) => near(v, [0, 0.25][i]));
  const contain = pictureMatrix('contain', null, 2, 1);
  at(contain, 0, 0).forEach((v, i) => near(v, [-0.5, 0][i]));
  at(pictureMatrix('stretch', { zoom: 2 }, 2, 1), 0, 0).forEach((v) => near(v, 0.25));
  // A quarter turn puts the picture's bottom left at the surface's top left.
  at(pictureMatrix('stretch', { turn: 90 }, 1, 1), 0, 0).forEach((v, i) => near(v, [0, 1][i]));
  at(pictureMatrix('stretch', { x: 0.25 }, 1, 1), 0.25, 0).forEach((v, i) => near(v, [0, 0][i]));
});

test('a spanned group shares one picture by position', () => {
  const list = [box(0, 0, 0.2, 0.5, { group: 'g', span: true }), box(0.6, 0.5, 0.4, 0.5, { group: 'g', span: true }), box(0, 0, 1, 1)];
  const crops = spanCrops(list);
  assert.equal(crops.size, 2);
  crops.get(1).forEach((v, i) => near(v, [0.6, 0.5, 0.4, 0.5][i]));
});

test('group effects light the right members', () => {
  const chase = { effect: 'chase', beats: 4, order: 'forward' };
  const lit = (g, n, beat) => Array.from({ length: n }, (_, k) => groupLevel(g, k, n, beat));
  assert.deepEqual(lit(chase, 4, 2.5), [0, 0, 1, 0]);
  assert.deepEqual(lit({ ...chase, order: 'bounce' }, 4, 4.5), [0, 0, 0, 1]);
  assert.deepEqual(lit({ ...chase, order: 'out' }, 5, 0.1), [0, 0, 1, 0, 0]);
  assert.deepEqual(lit({ ...chase, order: 'out' }, 4, 3), [1, 0, 0, 1]);
  assert.deepEqual(lit({ ...chase, effect: 'build' }, 4, 1.2), [1, 1, 0, 0]);
  for (let b = 0; b < 40; b++) assert.equal(lit({ ...chase, effect: 'random' }, 4, b).reduce((a, v) => a + v), 1);
  assert.deepEqual(lit(undefined, 2, 1), [1, 1]);
});

test('arranging: align, equal gaps, split, copies and mirroring', () => {
  const row = [box(0, 0, 0.1, 0.1), box(0.15, 0.3, 0.2, 0.1), box(0.9, 0.1, 0.1, 0.1)];
  alignSurfaces(row, 'top').forEach((s) => near(surfaceBounds(s).y, 0));
  near(surfaceBounds(alignSurfaces(row, 'space-x')[1]).x, 0.4);
  const parts = splitSurface(box(0.2, 0.2, 0.4, 0.4), 2, 2);
  assert.equal(parts.length, 4);
  assert.deepEqual(parts[3].crop, [0.5, 0.5, 0.5, 0.5]);
  near(surfaceBounds(parts[3]).x, 0.4);
  parts.forEach(cleanSurface);
  assert.equal(arrayCopies([box(0, 0, 0.1, 0.1)], 'row', 4, 0.2).length, 3);
  const mirrored = arrayCopies([box(0.1, 0.1, 0.2, 0.2)], 'mirror-x', 2, 0)[0];
  cleanSurface(mirrored);
  near(mirrored.corners[0][0], 0.7);
  // A quarter turn keeps true proportions on a wide output.
  const turned = surfaceBounds(transformSurface(box(0.4, 0.4, 0.1, 0.2), { cx: 0.5, cy: 0.5, turn: 90, aspect: 2 }));
  near(turned.w, 0.1);
  near(turned.h, 0.2);
  assert.deepEqual(snapBox({ x: 0.005, y: 0.3, w: 0.1, h: 0.1 }, []), [-0.005, 0]);
});

test('playlists step on time, and a shuffle shows everything once a round', () => {
  assert.equal(playlistStep(3, 25, 10), 2);
  assert.equal(playlistStep(3, 25, 0), 0);
  for (const round of [0, 1, 2]) assert.deepEqual([0, 1, 2, 3].map((i) => playlistStep(4, (round * 4 + i) * 10, 10, true)).sort(), [0, 1, 2, 3]);
});

test('copies follow each other, whichever one is changed', () => {
  const step = { row: 0.2, column: 0.1, ring: 0, fan: 0.1, 'mirror-x': 0, 'mirror-y': 0 };
  for (const kind of Object.keys(step)) {
    const first = box(0.12, 0.1, 0.1, 0.1, { bows: [0.1, 0.2, 0, 0] }), set = linkedArray(first, { kind, count: 3, step: step[kind] }, 'a1').map(cleanSurface);
    assert.equal(set.length, kind.startsWith('mirror') ? 2 : 3);
    // Pull a corner and dim it on the last copy, after a round trip through a file.
    const before = [box(0, 0, 0.05, 0.05), ...JSON.parse(JSON.stringify(set)).map(cleanSurface)], last = before.at(-1);
    const next = followArrays(before, before.map((s) => (s === last ? { ...s, opacity: 0.5, corners: s.corners.map(([x, y], i) => (i ? [x, y] : [x + 0.01, y + 0.02])) } : s)));
    assert.equal(next[0], before[0]);
    assert.ok(next.slice(1).every((s) => s.opacity === 0.5), kind);
    assert.deepEqual(next.map((s) => s.name), before.map((s) => s.name));
    const again = linkedArray(next[1], { kind, count: 3, step: step[kind] }, 'a1');
    next.slice(1).forEach((s, k) => s.corners.flat().forEach((v, i) => near(v, again[k].corners.flat()[i], 1e-9)));
    assert.deepEqual(next[1].bows.map((v) => Math.round(v * 10)), [1, 2, 0, 0]);
  }
  // Each keeps its own part of the picture, and one that is gone stays gone.
  const [a, b, c] = linkedArray(box(0.1, 0.1, 0.1, 0.1), { kind: 'row', count: 3, step: 0.2 }, 'a2').map(cleanSurface);
  const own = { ...c, crop: [0.5, 0, 0.5, 1] }, moved = followArrays([a, own], [{ ...a, crop: [0, 0, 0.5, 1], opacity: 0.2 }, own]);
  assert.deepEqual([moved.length, moved[1].crop, moved[1].opacity], [2, [0.5, 0, 0.5, 1], 0.2]);
  assert.deepEqual(followArrays([a, b], [{ ...a, crop: [0, 0, 0.5, 1] }, b])[1].crop, [0, 0, 0.5, 1]);
  assert.throws(() => cleanSurface({ ...a, array: { ...a.array, k: 3 } }));
});
