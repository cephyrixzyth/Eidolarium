import assert from 'node:assert/strict';
import test from 'node:test';
import { GAMES, createGame, shade } from '../floor-games.js';
import { createSight, sightMap, squareToQuad, through, visitors } from '../floor-sight.js';
import { floorDefaults, floorLab, validateFloor } from '../floor-lab.js';

const BOX = 16 / 9;
const near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) <= d, a + ' is not ' + b);
const quiet = { audio: {}, response: 0, front: null };
const game = (name, more = {}) => createGame({ ...floorDefaults(), game: name, ...more }, BOX);
const run = (g, seconds, people = () => [], more = quiet) => {
  for (let t = 0; t < seconds; t += 1 / 30) g.step(1 / 30, people(t), more);
};
const person = (x, y, dx = 0, dy = 0, size = 0.1) => ({ id: 1, x, y, dx, dy, size });

test('settings are checked and filled in', () => {
  assert.equal(validateFloor({ game: 'ball' }).amount, floorDefaults().amount);
  assert.throws(() => validateFloor({ game: 'chess' }));
  assert.throws(() => validateFloor({ x1: 2 }));
  for (const t of floorLab.motionTargets) assert.ok(t.default >= t.min && t.default <= t.max, t.id);
});

test('a slanted view of the floor is straightened', () => {
  const quad = [[0.2, 0.3], [0.7, 0.25], [0.95, 0.9], [0.1, 0.8]],
    m = squareToQuad(quad);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([x, y], i) => through(m, x, y).forEach((v, k) => near(v, quad[i][k])));
  const whole = sightMap([[0, 0], [1, 0], [1, 1], [0, 1]], false, 4, 2, 4, 2);
  assert.deepEqual([...whole], [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([...sightMap([[0, 0], [1, 0], [1, 1], [0, 1]], true, 4, 2, 4, 2)], [3, 2, 1, 0, 7, 6, 5, 4]);
});

test('someone who walks in is followed, with their speed', () => {
  const sight = createSight(BOX),
    picture = (x) => {
      const gray = new Uint8Array(sight.w * sight.h).fill(40);
      for (let j = 18; j < 26; j++) for (let i = 0; i < 8; i++) gray[j * sight.w + Math.round(x * sight.w) - 4 + i] = 200;
      return gray;
    };
  sight.look(new Uint8Array(sight.w * sight.h).fill(40), 0, 'change');
  let found;
  for (let i = 1; i <= 20; i++) found = sight.look(picture(0.2 + i * 0.02), i / 20, 'change');
  assert.equal(found.people.length, 1);
  const [p] = found.people;
  near(p.x, 0.6, 0.02);
  near(p.y, 22 / 45, 0.02);
  near(p.dx, 0.4 * BOX, 0.12);
  near(p.dy, 0, 0.05);
  assert.equal(sight.look(new Uint8Array(sight.w * sight.h), 5, 'light').people.length, 0);
});

test('every game runs for a minute with pretend visitors and keeps its things in the picture', () => {
  for (const name of Object.keys(GAMES)) {
    const g = game(name);
    run(g, 60, (t) => visitors(t, BOX), { audio: { bass: 0.8, hit: 1, level: 0.6 }, response: 1, front: null });
    const list = g.things.all || g.things.fish || [];
    for (const a of list) assert.ok([a.x, a.y].every(Number.isFinite) && a.x > -0.6 && a.x < BOX + 0.6 && a.y > -0.6 && a.y < 1.6, name);
    assert.ok(list.length <= 900, name);
  }
});

test('the ball is kicked into a goal, and the other side scores', () => {
  const g = game('ball');
  Object.assign(g.things.b, { x: 0.6, y: 0.5, vx: 0, vy: 0 });
  run(g, 2, (t) => [person((0.75 - Math.min(0.4, t * 0.9)) / BOX, 0.5, -0.9)]);
  assert.deepEqual(g.points, [0, 1]);
  near(g.things.b.x, BOX / 2, 0.7);
});
test('bubbles pop and targets are caught', () => {
  const b = game('bubbles'),
    [first] = b.things.all;
  b.step(1 / 30, [person(first.x / BOX, first.y)], quiet);
  assert.ok(b.points[0] + b.points[1] >= 1);
  assert.ok(!b.things.all.includes(first));
  const t = game('targets');
  run(t, 1);
  const [mark] = t.things.all;
  run(t, 0.5, () => [person(mark.x / BOX, mark.y)]);
  assert.ok(!t.things.all.includes(mark));
  assert.ok(t.points[0] + t.points[1] >= 1);
});
test('leaves fly from feet, fish flee, water moves, tiles light up, flowers grow and frost is wiped', () => {
  const leaves = game('leaves'),
    before = leaves.things.all.map((l) => [l.x, l.y]);
  run(leaves, 0.5, () => [person(0.5, 0.5, 1)]);
  const gone = leaves.things.all.filter((l, i) => Math.hypot(l.x - before[i][0], l.y - before[i][1]) > 0.01);
  assert.ok(gone.length && gone.every((l) => Math.hypot(l.x - BOX / 2, l.y - 0.5) < 0.5));
  const water = game('water'),
    [fish] = water.things.fish;
  water.step(1 / 30, [person(fish.x / BOX, fish.y + 0.05)], quiet);
  assert.ok(fish.fear > 0.9);
  assert.ok(water.things.height.some((h) => h < -0.01));
  run(water, 20);
  assert.ok(water.things.height.every((h) => Math.abs(h) < 1.5));
  const tiles = game('tiles');
  tiles.step(1 / 30, [person(0.01, 0.01)], quiet);
  assert.equal(tiles.things.lit[0], 1);
  assert.equal(tiles.things.lit.filter((v) => v > 0).length, 1);
  const flowers = game('flowers');
  run(flowers, 2);
  assert.equal(flowers.things.all.length, 0);
  run(flowers, 2, () => [person(0.25, 0.5)]);
  assert.ok(flowers.things.all.length > 20);
  assert.ok(flowers.things.all.every((f) => Math.hypot(f.x - 0.25 * BOX, f.y - 0.5) < 0.2));
  const wipe = game('wipe'),
    { w, h } = wipe.things,
    middle = Math.floor(h / 2) * w + Math.floor(w / 2);
  run(wipe, 0.1, () => [person(0.5, 0.5)]);
  assert.ok(wipe.things.clear[middle] > 0.9);
  assert.equal(wipe.things.clear[0], 0);
  run(wipe, 12);
  assert.equal(wipe.things.clear[middle], 0);
});
test('colours come from the stops', () => {
  const c = shade([{ at: 0, color: '#000000' }, { at: 1, color: '#ffffff' }]);
  assert.deepEqual([c(0), c(1), c(2)], [[0, 0, 0], [255, 255, 255], [255, 255, 255]]);
});
