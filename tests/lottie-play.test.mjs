import test from 'node:test';
import assert from 'node:assert/strict';
import { along, ellipse, fromFile, measure, rectangle, rounded, star, trimmed } from '../lottie-shapes.js';
import { createPlayer } from '../lottie-play.js';

const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, a + ' is not ' + b);
const box = (c) => {
  const all = c.flatMap((s) => s.v);
  return [0, 1].flatMap((n) => [Math.min(...all.map((p) => p[n])), Math.max(...all.map((p) => p[n]))]);
};

test('Outlines: handles are counted from their corner, in letters of old files from the start', () => {
  const p = { v: [[10, 0], [20, 0]], i: [[-1, 0], [-1, 0]], o: [[1, 0], [1, 0]], c: false };
  assert.deepEqual(fromFile(p).i, [[9, 0], [19, 0]]);
  assert.deepEqual(fromFile(p, true).i, p.i);
  assert.deepEqual(fromFile(null).v, []);
});

test('Shapes have their size, and a part of a line its share', () => {
  assert.deepEqual(box([rectangle([5, 5], [10, 4], 0, false)]), [0, 10, 3, 7]);
  assert.deepEqual(box([ellipse([0, 0], [10, 6], false)]), [-5, 5, -3, 3]);
  assert.equal(star([0, 0], 5, 0, 10, 0, 4, 0, false).v.length, 10);
  const line = fromFile({ v: [[0, 0], [100, 0]], c: false });
  near(along(line).length, 100);
  near(measure([[0, 0], [0, 0], [30, 40], [30, 40]]).length, 50);
  assert.deepEqual(box(trimmed([line], 0.25, 0.75, 0)).map(Math.round), [25, 75, 0, 0]);
  assert.deepEqual(trimmed([line], 0.5, 0.5, 0), []);
  const round = rounded(rectangle([0, 0], [10, 10], 0, false), 2);
  assert.ok(round.v.length === 8 && round.v.every(([x, y]) => Math.abs(x) + Math.abs(y) < 9));
});

// Stands in for a canvas and keeps what is filled, where and in which color.
function paper() {
  const done = [];
  let m = [1, 0, 0, 1, 0, 0];
  const g = { canvas: { width: 100, height: 100 }, globalAlpha: 1, setTransform: (...n) => (m = n), fill: (path) => done.push({ style: g.fillStyle, at: [m[4], m[5]], scale: m[0], path }), fillRect: () => done.push({ style: g.fillStyle, at: [m[4], m[5]], alpha: g.globalAlpha }) };
  for (const k of ['clearRect', 'save', 'restore', 'beginPath', 'rect', 'clip', 'drawImage', 'stroke', 'setLineDash']) g[k] ||= () => {};
  return { g, done };
}
globalThis.Path2D ||= class {
  points = [];
  moveTo(...p) { this.points.push(p); }
  bezierCurveTo(...p) { this.points.push(p.slice(4)); }
  closePath() {}
  rect() {}
};
const solid = (ks, more = {}) => ({ ty: 1, sw: 10, sh: 10, sc: '#ff0000', ip: 0, op: 100, st: 0, ks, ...more });
const file = (layers, more = {}) => ({ v: '5.9.0', w: 100, h: 100, fr: 10, ip: 0, op: 100, layers, ...more });
function drawn(doc, frame, size = 100) {
  const { g, done } = paper();
  createPlayer(doc).draw(g, frame, size, size);
  return done;
}
const moves = (extra = {}) => ({ p: { a: 1, k: [{ t: 0, s: [0, 0], o: { x: 0, y: 0 }, i: { x: 1, y: 1 }, ...extra }, { t: 10, s: [50, 20] }] } });

test('A value goes evenly, eased, at once, along a curve, and stays outside its times', () => {
  const at = (extra, f) => drawn(file([solid(moves(extra))]), f)[0].at.map((v) => Math.round(v * 100) / 100);
  assert.deepEqual(at({}, 5), [25, 10]);
  assert.deepEqual(at({}, 90), [50, 20]);
  assert.deepEqual(at({ h: 1 }, 9), [0, 0]);
  assert.ok(at({ o: { x: 0.8, y: 0 }, i: { x: 1, y: 1 } }, 5)[0] < 12);
  const [x, y] = at({ to: [0, 40], ti: [0, 40] }, 5);
  assert.ok(x > 15 && x < 30 && y > 35, x + ', ' + y);
  assert.deepEqual(at({ to: [50, 20], ti: [50, 20] }, 5), [25, 10], 'handles on the line do not bend it');
  assert.deepEqual(at({ s: undefined, e: [50, 20] }, 10), [50, 20]);
});

test('Layers: times, parents, inside others, with their own clock', () => {
  const child = solid({ p: { a: 0, k: [5, 5] } }, { ind: 2, parent: 1, ip: 3, op: 6 }),
    parent = { ty: 3, ind: 1, ip: 0, op: 100, ks: { p: { a: 0, k: [10, 20] }, s: { a: 0, k: [200, 200] } } };
  assert.equal(drawn(file([parent, child]), 2).length, 0);
  assert.deepEqual(drawn(file([parent, child]), 3)[0].at, [20, 30]);
  assert.deepEqual(drawn(file([parent, child]), 3, 200)[0].at, [40, 60], 'on a larger canvas');
  const inside = { ty: 0, refId: 'a', w: 100, h: 100, ip: 0, op: 100, st: 5, ks: {} },
    assets = [{ id: 'a', layers: [solid(moves())] }];
  assert.deepEqual(drawn(file([inside], { assets }), 10)[0].at, [25, 10]);
  assert.deepEqual(drawn(file([{ ...inside, tm: { a: 0, k: 1 } }], { assets }), 40)[0].at, [50, 20]);
  assert.equal(drawn(file([{ ...inside, refId: 'b' }], { assets: [{ id: 'b', layers: [{ ...inside, refId: 'b' }, solid({})] }] }), 10).length, 1, 'one inside itself ends');
});

const group = (...it) => ({ ty: 4, ip: 0, op: 100, ks: {}, shapes: [{ ty: 'gr', it: [...it, { ty: 'tr' }] }] });
const square = { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [10, 10] }, r: { a: 0, k: 0 } };
test('Colors: 0 to 1, in very old files to 255, and past their end no farther', () => {
  const style = (v, k) => drawn(file([group(square, { ty: 'fl', c: { a: 0, k }, o: { a: 0, k: 50 } })], { v }), 0)[0].style;
  assert.equal(style('5.5.0', [1, 0.5, 0]), 'rgba(255,128,0,0.5)');
  assert.equal(style('4.0.0', [255, 0, 51]), 'rgba(255,0,51,0.5)');
  assert.equal(style('5.5.0', [1.4, 0, -0.2]), 'rgba(255,0,0,0.5)');
});

test('Copies stand where the file puts them', () => {
  const repeat = { ty: 'rp', c: { a: 0, k: 3 }, o: { a: 0, k: 0 }, tr: { p: { a: 0, k: [20, 0] } } };
  const xs = drawn(file([group(square, { ty: 'fl', c: { a: 0, k: [1, 1, 1] } }, repeat)]), 0).map((d) => d.at[0]);
  assert.deepEqual(xs.sort((a, b) => a - b), [0, 20, 40]);
});

test('Letters come from the outlines in the file, set left, right or in the middle', () => {
  const letter = { ch: 'A', fFamily: 'F', style: 'R', size: 10, w: 50, data: { shapes: [{ it: [{ ty: 'sh', ks: { k: { v: [[0, 0], [50, 0], [25, -70]], i: [[0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0]], c: true } } }] }] } };
  const words = (j) => file([{ ty: 5, ip: 0, op: 100, ks: {}, t: { d: { k: [{ t: 0, s: { t: 'AA', f: 'f', s: 20, j, tr: 0, lh: 24, fc: [0, 0, 0] } }] }, a: [], p: {}, m: { g: 1, a: { a: 0, k: [0, 0] } } } }], { fonts: { list: [{ fName: 'f', fFamily: 'F', fStyle: 'R' }] }, chars: [letter] });
  const xs = (j) => drawn(words(j), 0).map((d) => Math.round(d.at[0]));
  assert.deepEqual([xs(0), xs(1), xs(2)], [[0, 10], [-20, -10], [-10, 0]]);
});
