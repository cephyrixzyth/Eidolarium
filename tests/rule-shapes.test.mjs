import assert from 'node:assert/strict';
import test from 'node:test';
import { EXAMPLES, checkRules, grow, parseDrawing, parseLetters, usesLetters } from '../rule-shapes.js';
import { ruleDefaults, ruleLab, validateRules } from '../rule-lab.js';

const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, a + ' is not ' + b));

test('every example grows, the same way each time', () => {
  for (const [name, text] of Object.entries(EXAMPLES)) {
    const a = grow(text, { seed: 3 }),
      b = grow(text, { seed: 3 });
    assert.ok(a.order.length > 40, name + ' ' + a.order.length);
    assert.deepEqual(a.box, b.box);
    assert.ok(a.box.every(Number.isFinite), name);
    assert.ok(a.nodes.every((n, i) => n.parent < i));
    validateRules({ ...ruleDefaults(), text });
  }
  assert.notDeepEqual(grow(EXAMPLES['Old oak'], { seed: 1 }).box, grow(EXAMPLES['Old oak'], { seed: 2 }).box);
});

test('changes add up in order: curly in the usual order, square as written', () => {
  const at = (text) => grow(text).nodes.at(-1).world;
  near(at('start A rule A { SQUARE { r 90 x 2 s 3 } }'), [0, 3, -3, 0, 2, 0]);
  near(at('start A rule A { SQUARE [ r 90 x 2 s 3 ] }'), [0, 3, -3, 0, 0, 2]);
  near(at('rule A { B { x 1 s 2 } } rule B { CIRCLE { y 1 s 0.5 1 } }'), [1, 0, 0, 2, 1, 2]);
  near(at('rule A { SQUARE { flip 0 } }'), [1, 0, 0, -1, 0, 0]);
  near(at('rule A { SQUARE { s (1 + 2*2) x (-6/3) } }'), [5, 0, 0, 5, -2, 0]);
});

test('repeats, colours, paper, depth and limits', () => {
  const four = grow('rule A { 4* { x 2 hue 10 } { SQUARE { } CIRCLE { y 1 b 0.5 a -0.5 } } }');
  assert.equal(four.order.length, 8);
  assert.deepEqual(four.box, [-0.5, -0.5, 6.5, 1.5]);
  const last = four.nodes[four.order.at(-1)].c;
  assert.deepEqual([last.hue, last.bright, last.alpha], [30, 0.5, 0.5]);
  assert.equal(grow('background { b -1 } rule A { SQUARE {} }').paper.bright, 0);
  const layers = grow('rule A { SQUARE { z 1 } CIRCLE { } }');
  assert.deepEqual(layers.order.map((i) => layers.nodes[i].shape), ['CIRCLE', 'SQUARE']);
  // Never-ending rules stop at the limit; shrinking ones by themselves.
  assert.equal(grow('rule A { SQUARE {} A { x 1 } }', { most: 500 }).order.length, 500);
  assert.ok(grow('rule A { SQUARE {} A { x 1 s 0.5 } }').order.length < 15);
  assert.throws(() => grow('rule A { A { } }'), /draw nothing/);
  assert.throws(() => grow('rule A { A { x 1 } A { x 2 } }'), /draw nothing/);
});

test('weights choose, in both ways of writing', () => {
  const count = (text, shape) => {
    let n = 0;
    for (let seed = 1; seed <= 400; seed++) n += grow(text, { seed }).nodes.some((x) => x.shape === shape);
    return n / 400;
  };
  assert.ok(Math.abs(count('rule A 3 { SQUARE {} } rule A { CIRCLE {} }', 'SQUARE') - 0.75) < 0.08);
  assert.ok(Math.abs(count('start X\nsteps 1\nX 1 -> F\nX 3 -> FL', 'LEAF') - 0.75) < 0.08);
});

test('letters are rewritten and walked', () => {
  assert.ok(usesLetters('F -> FF') && !usesLetters('rule A { SQUARE { x -1 } } // a -> b'));
  const s = grow('start F\nangle 90\nsteps 1\nF -> F+F-[F]fF');
  assert.equal(s.order.length, 4);
  const ends = s.order.map((i) => s.nodes[i].world.slice(4).map(Math.round));
  assert.deepEqual(ends.map((e) => e.map((v) => v + 0)), [[0, 0], [0, 1], [-1, 1], [-1, 2]]);
  const w = s.order.map((i) => s.nodes[i].wide);
  assert.ok(w[2] < w[0] && w[3] === w[0]);
  assert.equal(grow('start F\nsteps 2\nF -> FF', { more: 1 }).order.length, 8);
  assert.equal(parseLetters('axiom: F\nangle = 30\nF → F F').rules.get('F')[0].to, 'FF');
  // A line that would explode stops growing.
  assert.ok(grow('start F\nsteps 20\nF -> FFFFFFFF').order.length === 5000);
});

test('mistakes are named with their line', () => {
  assert.throws(() => parseDrawing('rule A {\n  SQUARE { wobble 3 }\n}'), /Line 2: Unknown change “wobble”/);
  assert.throws(() => parseDrawing('rule A {\n B { } }'), /Line 2: There is no rule for “B”/);
  assert.throws(() => parseDrawing('rule A { SQUARE {'), /end too early|Expected/);
  assert.throws(() => parseDrawing('hello'), /Line 1/);
  assert.throws(() => parseLetters('start F\nangle wide\nF -> F'), /Line 2/);
  assert.throws(() => parseLetters('F -> F'), /start/);
  assert.throws(() => checkRules(' '), /Write some rules/);
  assert.throws(() => validateRules({ text: 'rule A { path { } }' }), /not known here/);
  // Files written for the same grammar.
  const g = parseDrawing('startshape T\nbackground { hue 30 }\nshape T\nrule 50% { SQUARE [ rotate 3 brightness 0.4 size 2 ] }\nrule { CIRCLE { sat 1 } }');
  assert.deepEqual([g.start, g.rules.get('T').map((r) => r.weight)], ['T', [50, 1]]);
});

test('the engine offers its moving values', () => {
  assert.equal(ruleLab.id, 'rules');
  assert.ok(ruleLab.motionTargets.some((t) => t.id === 'grown'));
});
