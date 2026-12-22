import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blendAlpha, blendShare, blackLift, lutBytes, movePoints, normalizeDepth, parseCube, placedCorners, smoothMesh, softWeight,
} from '../output-depth.js';
import { layoutConfig, validateProjection } from '../projection.js';
import { regularMesh } from '../projection-advanced.js';
import { createParts, splitMessage } from '../network-stream.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, a + ' differs from ' + b);

test('both sides of an overlap always add up to full light, whatever the curve', () => {
  for (const curve of [1, 1.7, 4])
    for (let t = 0; t <= 1; t += 0.05) near(blendShare(t, curve) + blendShare(1 - t, curve), 1);
  // The default is the ramp shows were made with.
  for (const t of [0, 0.25, 0.5, 1]) near(blendAlpha(t), 1 - t ** (1 / 2.2));
});

test('black lift fills only where fewer projectors overlap', () => {
  assert.deepEqual(blackLift({ left: 0, right: 0, top: 0, bottom: 0 }, { lift: 0.1 }), []);
  const side = blackLift({ left: 0, right: 0.2, top: 0, bottom: 0 }, { lift: 0.1 });
  assert.equal(side.length, 1);
  near(side[0].w, 0.8);
  near(side[0].level, 0.1);
  const wall = blackLift({ left: 0.1, right: 0.1, top: 0, bottom: 0.2 }, { lift: 0.1 });
  // Centre (1 of 4) needs three times the black light, two-projector edges once, corners none.
  assert.equal(wall.length, 4);
  near(wall.find((r) => r.x === 0.1 && r.y === 0).level, 0.1 * 3 ** (1 / 2.2));
  assert.ok(!wall.some((r) => r.x === 0 && r.y > 0.5));
});

test('rotation walks the picture round the corner pins', () => {
  const pins = [[0, 0], [1, 0], [1, 1], [0, 1]];
  assert.deepEqual(placedCorners(pins, 0), pins);
  assert.deepEqual(placedCorners(pins, 90)[0], [1, 0]);
  assert.deepEqual(placedCorners(pins, 180)[0], [1, 1]);
  assert.deepEqual(placedCorners(pins, 270)[0], [0, 1]);
});

test('reads 3D and 1D cube files, with input ranges and comments', () => {
  const rows = [];
  for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) rows.push([1 - r, g, b].join(' '));
  const lut = parseCube('# made up\nTITLE "Flip red"\nLUT_3D_SIZE 2\n' + rows.join('\n'), 'x.cube');
  assert.equal(lut.name, 'Flip red');
  assert.deepEqual([...lutBytes(lut)].slice(0, 6), [255, 0, 0, 0, 0, 0]);
  const half = parseCube('LUT_1D_SIZE 3\n0 0 0\n.25 .25 .25\n.5 .5 .5\n', 'half.cube');
  assert.equal(half.size, 33);
  assert.deepEqual([...lutBytes(half)].slice(-3), [128, 128, 128]);
  assert.throws(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n'), /wrong number/);
  assert.throws(() => parseCube('hello'), /no usable/);
  const show = layoutConfig();
  show.outputs[0].lut = lut;
  assert.deepEqual(validateProjection(JSON.parse(JSON.stringify(show))), show);
  show.outputs[0].lut = { ...lut, size: 3 };
  assert.throws(() => validateProjection(show));
});

test('output extras survive a save, and defaults add nothing', () => {
  const base = layoutConfig('pair');
  Object.assign(base.outputs[0], { rotate: 90, fps: 30, delay: 2, smooth: true, blend: { gamma: 2, curve: 1.5, lift: 0.05 } });
  assert.deepEqual(validateProjection(JSON.parse(JSON.stringify(base))), base);
  assert.deepEqual(normalizeDepth({ rotate: 0, fps: 0, delay: 0, smooth: false, blend: { gamma: 2.2, curve: 1, lift: 0 } }), {});
  for (const bad of [{ rotate: 45 }, { fps: 500 }, { delay: 1.5 }, { delay: 40 }, { blend: { gamma: 9 } }, { maskPicture: 'javascript:1' }, { smooth: 'yes' }])
    assert.throws(() => normalizeDepth(bad));
});

test('a smooth mesh goes through its nodes and leaves a straight mesh straight', () => {
  const flat = smoothMesh(regularMesh(3, 4), 3, 4, 4);
  assert.equal(flat.columns, 9);
  assert.equal(flat.rows, 13);
  regularMesh(9, 13).forEach((p, i) => p.forEach((v, k) => near(flat.points[i][k], v)));
  const mesh = regularMesh();
  mesh[4] = [0.6, 0.4];
  const bent = smoothMesh(mesh, 3, 3, 4);
  assert.deepEqual(bent.points[4 * 9 + 4], [0.6, 0.4]);
});

test('soft selection moves neighbours less and chosen points fully', () => {
  assert.equal(softWeight(0, 0.3), 1);
  assert.equal(softWeight(0.3, 0.3), 0);
  const p = regularMesh(5, 5);
  const moved = movePoints(p, 12, [0.05, 0], { radius: 0.3 });
  near(moved[12][0], 0.55);
  assert.ok(moved[11][0] > 0.25 && moved[11][0] < 0.3);
  assert.deepEqual(moved[0], p[0]);
  const pair = movePoints(p, 12, [0.05, 0], { chosen: new Set([12, 18]) });
  near(pair[18][0], 0.8);
  assert.deepEqual(pair[13], p[13]);
});

test('long routes travel in parts and only whole ones are used', () => {
  const text = JSON.stringify({ type: 'route', big: 'x'.repeat(40000) });
  const parts = splitMessage(text, 1).map((p) => JSON.parse(p));
  assert.equal(parts.length, 3);
  const inbox = createParts();
  assert.equal(inbox.add(parts[0]), null);
  assert.equal(inbox.add(parts[2]), null); // out of order: dropped
  assert.equal(inbox.add(parts[1]), null);
  parts.forEach((p, i) => assert.equal(inbox.add(p), i === 2 ? text : null));
  assert.deepEqual(splitMessage('short', 2), ['short']);
});
