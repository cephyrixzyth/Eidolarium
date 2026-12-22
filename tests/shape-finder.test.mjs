import assert from 'node:assert/strict';
import test from 'node:test';
import { project, squareToQuad } from '../output-depth.js';
import { findDots, findMarkers, findShapes, invert3, MARKER_IDS, markerBits, markerSvg, orderCorners, quadToQuad, wand } from '../shape-finder.js';

const W = 320, H = 180;
function picture(colourAt) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = colourAt(x, y);
      d.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
    }
  return d;
}
const near = (a, b, e) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < e, a + ' is not near ' + b);

test('the wand traces the area under the pointer and fills its holes', () => {
  const p = picture((x, y) => (x >= 80 && x < 160 && y >= 40 && y < 120 && !(x > 100 && x < 110 && y > 60 && y < 70) ? [200, 40, 40] : [40, 60, 40]));
  const s = wand(p, W, H, [0.4, 0.5]);
  assert.equal(s.points.length, 4);
  orderCorners(s.points).forEach((q, i) => near(q, [[0.25, 0.22], [0.5, 0.22], [0.5, 0.667], [0.25, 0.667]][i], 0.01));
  assert.ok(Math.abs(s.share - (80 * 80) / (W * H)) < 0.002);
});

test('finds separate bright, dark and outlined shapes', () => {
  const two = (on, off) => picture((x, y) => ((x > 30 && x < 90 && y > 30 && y < 90) || Math.hypot(x - 220, y - 100) < 40 ? on : off));
  const bright = findShapes(two([230, 230, 230], [20, 20, 20]), W, H);
  assert.equal(bright.length, 2);
  assert.ok(bright[0].points.length > 8, 'the circle keeps its curve');
  assert.equal(bright[1].points.length, 4);
  assert.equal(findShapes(two([20, 20, 20], [230, 230, 230]), W, H, { mode: 'dark' }).length, 2);
  const lines = picture((x, y) => {
    const d = Math.max(Math.abs(x - 100), Math.abs(y - 90));
    return d > 47 && d < 51 ? [250, 250, 250] : [60, 60, 60];
  });
  assert.equal(findShapes(lines, W, H, { mode: 'edges' }).filter((s) => s.share < 0.3).length, 1);
});

test('four dots are found by their difference and put in order', () => {
  const at = [[50, 40], [260, 30], [280, 150], [40, 160]];
  const dark = picture((x) => [x / 4, 30, 30]);
  const lit = picture((x, y) => (at.some(([a, b]) => Math.hypot(x - a, y - b) < 5) ? [240, 240, 240] : [x / 4, 30, 30]));
  findDots(lit, dark, W, H).forEach((d, i) => near(d, [(at[i][0] + 0.5) / W, (at[i][1] + 0.5) / H], 0.005));
  assert.equal(findDots(dark, dark, W, H), null);
});

test('perspective matrices invert and chain', () => {
  const a = [[0.1, 0.2], [0.8, 0.1], [0.9, 0.9], [0.2, 0.7]], b = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]];
  const m = quadToQuad(a, b);
  a.forEach((p, i) => near(project(m, p), b[i], 1e-9));
  near(project(invert3(m), [0.5, 0.5]), project(quadToQuad(b, a), [0.5, 0.5]), 1e-9);
});

test('a printed marker is read in perspective, at any quarter turn', () => {
  for (const id of [...MARKER_IDS.slice(0, 3), 341, 700].filter((v) => MARKER_IDS.includes(v)))
    for (let turn = 0; turn < 4; turn++) {
      const q = [[100, 30], [205, 45], [195, 150], [90, 135]].map((p) => [p[0] / W, p[1] / H]);
      const own = [0, 1, 2, 3].map((k) => q[(k + turn) % 4]);
      const back = invert3(squareToQuad(own)), bits = markerBits(id);
      const p = picture((x, y) => {
        const [u, v] = project(back, [(x + 0.5) / W, (y + 0.5) / H]);
        if (u < 0 || v < 0 || u >= 1 || v >= 1) return [180 + x / 8, 180, 180];
        const c = Math.floor(u * 7), r = Math.floor(v * 7);
        return c && r && c < 6 && r < 6 && bits[(r - 1) * 5 + c - 1] ? [215, 215, 215] : [25, 25, 25];
      });
      const [m, ...more] = findMarkers(p, W, H);
      assert.equal(m?.id, id, 'id ' + id + ' turned ' + turn);
      assert.equal(more.length, 0);
      m.corners.forEach((c, i) => near(c, own[i], 0.015));
    }
  assert.ok(MARKER_IDS.length > 100);
  assert.match(markerSvg(7), /^<svg/);
});
