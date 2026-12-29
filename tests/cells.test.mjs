import test from 'node:test';
import assert from 'node:assert/strict';
import { AIR, RULES, SAND, WALL, WATER, createSlime, readRule, stepLife, stepLine, stepSand } from '../cell-worlds.js';
import { WORLDS, cellDefaults, validateCells } from '../cell-lab.js';

const field = (rows) => Uint8Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0)),
  picture = (cells, w) => Array.from({ length: cells.length / w }, (_, y) => [...cells.slice(y * w, y * w + w)].map((c) => (c ? '#' : '.')).join(''));

test('rules are read as they are usually written', () => {
  assert.deepEqual(readRule('b3/s23'), { born: 8, stays: 12, states: 2 });
  assert.equal(readRule('B2/S/3').states, 3);
  assert.equal(readRule('B2/S345/C4').states, 4);
  for (const wrong of ['', 'life', 'B9/S1', 'B3', 'B3/S23/1', 'B3/S23/99']) assert.equal(readRule(wrong), null, wrong);
  for (const [k, [, rule]] of Object.entries(RULES)) if (k !== 'own') assert.ok(readRule(rule), k);
});

test('a blinker blinks, and a glider flies over the edge and comes back', () => {
  const life = readRule('B3/S23'),
    run = (start, w, n) => {
      let [a, b] = [start, new Uint8Array(start.length)];
      const age = new Uint8Array(start.length);
      for (let i = 0; i < n; i++) stepLife(a, b, age, w, start.length / w, life), ([a, b] = [b, a]);
      return { cells: a, age };
    };
  assert.deepEqual(picture(run(field(['.....', '.....', '.###.', '.....', '.....']), 5, 1).cells, 5), ['.....', '..#..', '..#..', '..#..', '.....']);
  const glider = field(['.#......', '..#.....', '###.....', '........', '........', '........', '........', '........']);
  assert.deepEqual(run(glider.slice(), 8, 32).cells, glider);
  const block = run(field(['....', '.##.', '.##.', '....']), 4, 9);
  assert.equal(block.age[5], 9, 'cells that stay grow old');
});

test('fading cells count for nothing and go out', () => {
  const brain = readRule('B2/S/3');
  let [a, b] = [field(['....', '.##.', '....', '....']), new Uint8Array(16)];
  stepLife(a, b, new Uint8Array(16), 4, 4, brain);
  assert.deepEqual([b[5], b[6]], [2, 2]);
  assert.equal(b[1], 1);
  stepLife(b, a, new Uint8Array(16), 4, 4, brain);
  assert.equal(a[5], 0);
});

test('rule 90 draws the triangle', () => {
  let row = new Uint8Array(15);
  row[7] = 1;
  const rows = [row];
  for (let i = 0; i < 3; i++) stepLine(rows.at(-1), (row = new Uint8Array(15)), 90), rows.push(row);
  assert.deepEqual(rows.map((r) => [...r].map((c) => (c ? '#' : '.')).join('')), ['.......#.......', '......#.#......', '.....#...#.....', '....#.#.#.#....']);
});

test('sand piles up, sinks in water, stops at walls, and none is lost', () => {
  const [w, h] = [9, 9],
    cell = new Uint8Array(w * h),
    tint = new Uint8Array(w * h);
  let r = 0;
  const random = () => (r = (r * 7 + 0.37) % 1);
  for (let x = 2; x < 7; x++) cell[6 * w + x] = WALL;
  for (let i = 0; i < 6; i++) (cell[4] = SAND), stepSand(cell, tint, w, h, i, random);
  for (let i = 0; i < 30; i++) stepSand(cell, tint, w, h, i, random);
  assert.equal(cell.filter((c) => c === SAND).length, 6);
  assert.equal(cell.filter((c) => c === WALL).length, 5);
  assert.ok(cell.slice(5 * w, 6 * w).filter((c) => c === SAND).length >= 3, 'a heap on the wall');
  const pool = new Uint8Array(3 * 4);
  pool.fill(WATER, 6);
  pool[1] = SAND;
  for (let i = 0; i < 6; i++) stepSand(pool, new Uint8Array(12), 3, 4, i, random);
  assert.ok(pool.slice(9).includes(SAND), 'it sinks');
  assert.equal(pool.filter((c) => c === WATER).length, 6);
  assert.equal(pool.filter((c) => c === AIR).length, 5);
});

test('slime gathers on its own trail', () => {
  let a = 1;
  const random = () => ((a = (a * 16807) % 2147483647) - 1) / 2147483646,
    slime = createSlime(1500, 96, 64, random);
  for (let i = 0; i < 150; i++) slime.step({ angle: 0.6, turn: 0.5, far: 7, speed: 1, stay: 0.9 });
  const sorted = [...slime.trail].sort((x, y) => y - x),
    sum = sorted.reduce((x, y) => x + y);
  assert.ok(sorted.slice(0, sorted.length / 5).reduce((x, y) => x + y) / sum > 0.55, 'most of it lies on a fifth of the place');
  assert.ok(slime.walkers.every(Number.isFinite));
});

test('settings are kept, and a rule that is not one is refused', () => {
  for (const world of Object.keys(WORLDS)) assert.deepEqual(validateCells(cellDefaults(world)), cellDefaults(world));
  assert.throws(() => validateCells({ ...cellDefaults(), own: 'B3S23' }), /B3\/S23/);
});
