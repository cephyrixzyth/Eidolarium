import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarks, markCells, markLines, markText } from '../track-marks.js';

const W = 96,
  H = 54;
// Grey ground with squares: [x, y, size, brightness].
const view = (squares, ground = 60) => {
  const d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = squares.find(([a, b, n]) => x >= a && x < a + n && y >= b && y < b + n);
      d.set([0, 1, 2].map(() => (s ? s[3] : ground)).concat(255), (y * W + x) * 4);
    }
  return d;
};

test('what moves is marked and keeps its number, what stands still is not', () => {
  const m = createMarks();
  const o = { what: 'moves', level: 0.5, least: 0.003, most: 12, dt: 1 / 30 };
  let list = [];
  const ids = new Set();
  for (let i = 0; i < 60; i++) {
    list = m.see(view([[5 + i, 10, 8, 220], [70, 30, 10, 220]]), W, H, o);
    // The place it started from is marked too, until it is seen to be empty.
    if (i > 35) assert.equal(list.length, 1), ids.add(list[0].id);
  }
  assert.equal(ids.size, 1);
  assert.ok(Math.abs(list[0].x - 68 / W) < 0.02, 'mark at ' + list[0].x);
  assert.ok(Math.abs(list[0].y - (1 - 14 / H)) < 0.05);
  for (let i = 0; i < 40; i++) list = m.see(view([[64, 10, 8, 220], [70, 30, 10, 220]]), W, H, o);
  assert.equal(list.length, 0, 'gone once it stands still');
});

test('bright and dark parts, the smallest and the most', () => {
  const squares = [[10, 10, 10, 240], [50, 20, 8, 240], [80, 40, 2, 240]];
  const at = (o) => {
    const m = createMarks();
    let list;
    for (let i = 0; i < 12; i++) list = m.see(view(squares, 90), W, H, { level: 0.5, least: 0.005, most: 12, dt: 1 / 30, ...o });
    return list;
  };
  assert.equal(at({ what: 'bright' }).length, 2);
  assert.equal(at({ what: 'bright', least: 0.0005 }).length, 3);
  assert.equal(at({ what: 'bright', most: 1 }).length, 1);
  assert.deepEqual(at({ what: 'bright' })[0].box.map((x) => +x.toFixed(3)), [10 / W, 10 / H, 10 / W, 10 / H].map((x) => +x.toFixed(3)));
  assert.equal(at({ what: 'dark' }).length, 1, 'the ground is one dark part');
  assert.equal(markCells(view([[0, 0, 5, 255]], 0), null, { what: 'bright', level: 0 }).front.some(Boolean), false);
});

test('lines and text', () => {
  const marks = [[0.1, 0.5], [0.2, 0.5], [0.3, 0.5], [0.9, 0.5]].map(([x, y], i) => ({ x, y, id: i + 1, size: 0.0123 }));
  assert.deepEqual(markLines(marks, 'none'), []);
  assert.deepEqual(markLines(marks, 'chain'), [[0, 1], [1, 2], [2, 3]]);
  assert.equal(markLines(marks, 'all').length, 6);
  assert.deepEqual(markLines(marks, 'near').map(String), ['0,1', '0,2', '1,2', '2,3', '1,3']);
  assert.equal(markText(marks[0], 'number'), '01');
  assert.equal(markText(marks[0], 'all'), '01  0.100  0.500  1.2 %');
  assert.equal(markText(marks[0], 'none'), '');
});
