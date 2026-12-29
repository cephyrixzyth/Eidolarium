import assert from 'node:assert/strict';
import test from 'node:test';
import { MOST_KINDS, createLife, rulesFor } from '../particle-life.js';
import { lifeDefaults, lifeLab, validateLife } from '../life-lab.js';
import { SHAPES, FLIGHTS, fly, picturePoints, readSteps, shapePoints, timed } from '../swarm-shapes.js';
import { swarmDefaults, swarmLab, validateSwarm } from '../swarm-lab.js';
import { turnHue } from '../dot-painter.js';

const force = { reach: 0.1, force: 1, thick: 12 };

test('settings are checked and filled in', () => {
  assert.equal(validateLife({ kinds: 3 }).count, lifeDefaults().count);
  assert.throws(() => validateLife({ own: [1] }));
  assert.throws(() => validateLife({ rules: 'none' }));
  assert.equal(validateSwarm({}).shapes, swarmDefaults().shapes);
  assert.throws(() => validateSwarm({ shapes: 'x'.repeat(1001) }));
  assert.throws(() => validateSwarm({ picture: { name: 'a', data: 'https://x', width: 1, height: 1 } }));
  for (const t of [...lifeLab.motionTargets, ...swarmLab.motionTargets]) assert.ok(t.default >= t.min && t.default <= t.max, t.id);
});

test('rules: in return, and the own table', () => {
  const equal = rulesFor({ rules: 'equal', kinds: 4, seed: 9 });
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) assert.equal(equal[i * 4 + j], equal[j * 4 + i]);
  const own = Array(MOST_KINDS ** 2).fill(0);
  own[MOST_KINDS + 0] = -0.5;
  assert.deepEqual([...rulesFor({ rules: 'own', kinds: 2, seed: 1, own })], [0, 0, -0.5, 0]);
});

test('two dots draw near or flee, also across the edge, but never meet', () => {
  for (const [rule, compare] of [[1, (a, b) => a < b], [-1, (a, b) => a > b]]) {
    const life = createLife({ count: 2, kinds: 1, seed: 1, box: 2 });
    life.x.set([0.02, 1.95]);
    life.y.set([0.5, 0.5]);
    const gap = () => Math.min(Math.abs(life.x[0] - life.x[1]), 2 - Math.abs(life.x[0] - life.x[1])),
      before = gap();
    for (let i = 0; i < 120; i++) life.step(1 / 60, [rule], force);
    assert.ok(compare(gap(), before), rule + ': ' + before + ' to ' + gap());
    assert.ok(gap() > 0.02);
  }
});

test('the same seed gives the same creatures', () => {
  const run = () => {
    const life = createLife({ count: 300, kinds: 4, seed: 5, box: 1.6 });
    for (let i = 0; i < 40; i++) life.step(1 / 60, rulesFor({ rules: 'chance', kinds: 4, seed: 5 }), { ...force, kick: 0.1 });
    return life;
  };
  const a = run();
  assert.deepEqual(a.x, run().x);
  assert.ok(a.x.every((v) => v >= 0 && v <= 1.6) && a.y.every((v) => v >= 0 && v <= 1));
});

test('the list of shapes is read line by line', () => {
  assert.deepEqual(readSteps(' Heart \n\npicture\nHello World\n"star"'), [{ shape: 'heart' }, { picture: true }, { word: 'Hello World' }, { word: 'star' }]);
});

test('every shape has a place for every dot', () => {
  for (const name of Object.keys(SHAPES))
    for (const count of [50, 777]) {
      const { p } = shapePoints(name, count);
      assert.equal(p.length, count * 3);
      assert.ok(p.every((v) => Number.isFinite(v) && Math.abs(v) <= 1.51), name);
    }
});

test('a picture keeps its proportions, place and colours', () => {
  // 20 × 10: the left half red, the right half see-through except for a green corner at the bottom.
  const data = new Uint8ClampedArray(20 * 10 * 4);
  for (let y = 0; y < 10; y++)
    for (let x = 0; x < 20; x++) {
      if (x < 10) data.set([255, 0, 0, 255], (y * 20 + x) * 4);
      else if (x > 14 && y > 6) data.set([0, 255, 0, 255], (y * 20 + x) * 4);
    }
  const { p, rgb } = picturePoints(data, 20, 10, 100, true);
  for (let i = 0; i < 100; i++) {
    assert.ok(Math.abs(p[i * 3 + 1]) <= 0.5);
    const red = p[i * 3] < 0;
    assert.deepEqual([...rgb.slice(i * 3, i * 3 + 3)], red ? [255, 0, 0] : [0, 255, 0]);
    if (!red) assert.ok(p[i * 3 + 1] < 0, 'the corner is at the bottom');
  }
});

test('every flight begins and ends in the shapes', () => {
  const a = shapePoints('ball', 200).p,
    b = shapePoints('heart', 200).p,
    chance = Float32Array.from({ length: 600 }, (_, i) => (i * 0.618) % 1),
    out = new Float32Array(600);
  for (const flight of Object.keys(FLIGHTS)) {
    for (const [k, want] of [[0, a], [1, b]]) {
      fly(out, a, b, k, flight, chance, 1);
      assert.ok(out.every((v, i) => Math.abs(v - want[i]) < 1e-5), flight + ' at ' + k);
    }
  }
});

test('holding and flying take turns', () => {
  assert.equal(timed(3, 3, 4, 2), 0);
  assert.ok(Math.abs(timed(5, 3, 4, 2) - 0.5) < 1e-9);
  assert.equal(timed(7, 3, 4, 2), 1);
  assert.ok(Math.abs(timed(17, 3, 4, 2) - 2.5) < 1e-9);
  assert.equal(timed(19, 3, 4, 2), 0);
  assert.equal(timed(50, 1, 4, 2), 0);
});

test('a turned hue keeps greys grey', () => {
  turnHue([90, 90, 90], 0.3).forEach((v) => assert.ok(Math.abs(v - 90) < 1e-6));
  turnHue([255, 0, 0], 1 / 3).forEach((v, i) => assert.ok(Math.abs(v - [0, 255, 0][i]) < 1e-6));
});
