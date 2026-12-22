import { test } from 'node:test';
import assert from 'node:assert/strict';
import { area, contains, contours, extrude, fitShapes, nest, packShapes, parsePath, parseTransform, simplify, svgColor, svgShapes, triangulate, unpackShapes } from '../outline.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' is not ' + b);
const filled = (tris) => tris.reduce((n, t) => n + Math.abs(area(t)), 0);
const el = (tagName, attributes = {}, children = []) => ({ tagName, children, getAttribute: (k) => attributes[k] ?? null });

test('path letters, relative and absolute, with curves and packed arc flags', () => {
  assert.deepEqual(parsePath('M1 2L3,4h2v-1H0V0z')[0], { points: [[1, 2], [3, 4], [5, 4], [5, 3], [0, 3], [0, 0]], closed: true });
  assert.deepEqual(parsePath('m1 1 2 0 0 2z m5 5h1').map((l) => l.points), [[[1, 1], [3, 1], [3, 3]], [[6, 6], [7, 6]]]);
  assert.deepEqual(parsePath('M0 0L1e1-5').at(0).points[1], [10, -5]);
  const circle = parsePath('M-1 0a1 1 0 102 0a1 1 0 10-2 0z')[0].points;
  for (const p of circle) near(Math.hypot(...p), 1);
  near(Math.abs(area(circle)), Math.PI, 0.05);
  const smooth = parsePath('M0 0C0 1 1 1 1 0S2 -1 2 0', 4)[0].points;
  assert.deepEqual(smooth.at(-1), [2, 0]);
  near(smooth[6][1], -0.75);
  const q = parsePath('M0 0Q1 2 2 0T4 0', 2)[0].points;
  assert.deepEqual(q, [[0, 0], [1, 1], [2, 0], [3, -1], [4, 0]]);
  assert.deepEqual(parsePath('nonsense 1 2'), []);
});

test('SVG groups pass on transforms and colours', () => {
  assert.deepEqual(parseTransform('translate(10 5) scale(2)'), [2, 0, 0, 2, 10, 5]);
  const r = parseTransform('rotate(90, 1, 0)');
  near(r[4], 1);
  near(r[5], -1);
  const svg = el('svg', {}, [
    el('defs', {}, [el('rect', { width: '5', height: '5' })]),
    el('g', { transform: 'translate(10,0)', fill: 'red', stroke: '#0f0' }, [el('rect', { x: '1', width: '2', height: '3', style: 'fill: none' }), el('polygon', { points: '0,0 1,0 1,1' })]),
    el('circle', { r: '1', display: 'none' }),
    el('line', { x2: '4', fill: 'none', stroke: 'none' }),
  ]);
  const shapes = svgShapes(svg);
  assert.deepEqual(shapes.map((s) => [s.points[0], s.closed, s.fill, s.line]), [[[11, 0], true, null, '#00ff00'], [[10, 0], true, '#ff0000', '#00ff00']]);
  assert.deepEqual([svgColor('rgb(255, 128, 0)'), svgColor('#abc'), svgColor('none', '#111111'), svgColor('', '#111111'), svgColor('url(#g)', '#222222')], ['#ff8000', '#aabbcc', null, '#111111', '#222222']);
});

test('drawings are centred, thinned out and saved as whole numbers', () => {
  assert.deepEqual(simplify([[0, 0], [1, 0.001], [2, 0], [2, 2]], 0.01), [[0, 0], [2, 0], [2, 2]]);
  const [s] = fitShapes([{ points: [[0, 0], [200, 0], [200, 100], [0, 100]], closed: true, fill: '#ff0000', line: null }]);
  assert.deepEqual(s.points, [[-0.5, -0.25], [0.5, -0.25], [0.5, 0.25], [-0.5, 0.25]]);
  assert.deepEqual(unpackShapes(JSON.parse(JSON.stringify(packShapes([s])))), [s]);
  for (const bad of [null, [], [{ p: [0, 0] }], [{ p: [0, 0, 1.5, 2] }], [{ p: [0, 0, 1, 30000] }], [{ p: [0, 0, 1, 1], f: 'red' }]]) assert.throws(() => unpackShapes(bad), /Invalid drawing/);
  assert.throws(() => fitShapes([{ points: [[1, 1], [1, 1]] }]), /no size/);
  const many = Array.from({ length: 900 }, (_, i) => ({ points: Array.from({ length: 40 }, (_, k) => [i * 3 + Math.cos(k), Math.sin(k) * (i % 7)]), closed: true }));
  const fit = fitShapes(many);
  assert.ok(fit.length <= 600);
  unpackShapes(packShapes(fit));
});

test('tracing finds a ring as an outline with a hole', () => {
  const w = 40, field = new Float32Array(w * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) field[y * w + x] = 6 - Math.abs(Math.hypot(x - 19.5, y - 19.5) - 11);
  const loops = contours(field, w, w, 1);
  assert.equal(loops.length, 2);
  const [g] = nest(loops);
  assert.equal(g.holes.length, 1);
  near(area(g.outer), Math.PI * 16 ** 2, 12);
  near(area(g.holes[0]), -Math.PI * 6 ** 2, 6);
  near(filled(triangulate(g)), area(g.outer) + area(g.holes[0]), 1e-6);
  // Something touching the border still closes.
  const full = contours(new Float32Array(9).fill(1), 3, 3, 0.5);
  assert.equal(full.length, 1);
  assert.ok(contains(full[0], [1, 1]));
});

test('filling covers the outline exactly, whatever its shape', () => {
  const star = Array.from({ length: 20 }, (_, i) => [Math.cos((i * Math.PI) / 10) * (i % 2 ? 0.4 : 1), Math.sin((i * Math.PI) / 10) * (i % 2 ? 0.4 : 1)]);
  const box = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  for (const loops of [[star], [box(0, 0, 10), box(1, 1, 2), box(5, 1, 2), box(1, 6, 3), box(6, 6, 2)], [box(0, 0, 10), box(1, 1, 8), box(3, 3, 2)]]) {
    const groups = nest(loops);
    const want = groups.reduce((n, g) => n + area(g.outer) + g.holes.reduce((m, h) => m + area(h), 0), 0);
    near(groups.reduce((n, g) => n + filled(triangulate(g)), 0), want, 1e-9);
  }
  // Many small round holes in rows, where cuts run through each other's corners.
  const dots = [box(0, 0, 10)];
  for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) dots.push(Array.from({ length: 12 }, (_, i) => [1 + 2 * x + 0.6 * Math.cos((i * Math.PI) / 6), 1 + 2 * y + 0.6 * Math.sin((i * Math.PI) / 6)]));
  const [plate] = nest(dots);
  near(filled(triangulate(plate)), 100 + plate.holes.reduce((n, h) => n + area(h), 0), 1e-6);
  assert.equal(nest([box(0, 0, 10), box(1, 1, 8), box(3, 3, 2)]).length, 2);
});

test('a pushed-out shape is closed and faces outwards', () => {
  const solid = extrude(nest([[[0, 0], [4, 0], [4, 4], [0, 4]], [[1, 1], [2, 1], [2, 2], [1, 2]]]), 2);
  let volume = 0;
  const sides = new Map();
  for (const f of solid.faces) {
    const [a, b, c] = f.map((v) => solid.points[v]);
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    for (let k = 0; k < 3; k++) sides.set(f[k] + '>' + f[(k + 1) % 3], (sides.get(f[k] + '>' + f[(k + 1) % 3]) || 0) + 1);
  }
  near(volume, 30);
  for (const key of sides.keys()) assert.ok(sides.has(key.split('>').reverse().join('>')), 'open side ' + key);
});
