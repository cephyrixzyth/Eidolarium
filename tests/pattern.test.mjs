import test from 'node:test';
import assert from 'node:assert/strict';
import { euclid, fastcat, pure, readNotation, signal, silence, slowcat } from '../pattern.js';

const r = (x) => Math.round(x * 1000) / 1000;
const show = (p, b = 0, e = 1) => p.starts(b, e).sort((x, y) => x.from - y.from).map((h) => h.value + '@' + r(h.from) + '-' + r(h.to)).join(' ');
const read = (t, b, e) => show(readNotation(t), b, e);

test('steps share a cycle, and brackets share a step', () => {
  assert.equal(read('a b [c d] ~'), 'a@0-0.25 b@0.25-0.5 c@0.5-0.625 d@0.625-0.75');
  assert.equal(read('a@3 b'), 'a@0-0.75 b@0.75-1');
  assert.equal(read('a _ b!2'), 'a@0-0.5 b@0.5-0.75 b@0.75-1');
  assert.equal(read('0 .. 3'), '0@0-0.25 1@0.25-0.5 2@0.5-0.75 3@0.75-1');
  assert.equal(read('a - -3'), 'a@0-0.333 -3@0.667-1');
});
test('faster, slower, in turn and side by side', () => {
  assert.equal(read('a*2 b'), 'a@0-0.25 a@0.25-0.5 b@0.5-1');
  assert.equal(read('<a b>', 0, 3), 'a@0-1 b@1-2 a@2-3');
  assert.equal(read('<a b c>*2', 0, 2), 'a@0-0.5 b@0.5-1 c@1-1.5 a@1.5-2');
  assert.equal(read('[a b]/2', 0, 2), 'a@0-1 b@1-2');
  assert.equal(read('a*<1 2>', 0, 2), 'a@0-1 a@1-1.5 a@1.5-2');
  assert.equal(readNotation('a b, c').starts(0, 1).length, 3);
  assert.equal(read('{a b c}%2', 0, 2), 'a@0-0.5 b@0.5-1 c@1-1.5 a@1.5-2');
});
test('hits spread evenly', () => {
  assert.equal(euclid(3, 8).map(Number).join(''), '10010010');
  assert.equal(readNotation('bd(5,8)').starts(0, 1).length, 5);
  assert.equal(euclid(-3, 8).filter(Boolean).length, 5);
});
test('chance is the same each time and about half', () => {
  const p = readNotation('a*16?'),
    n = p.starts(0, 20).length;
  assert.ok(n > 110 && n < 210, String(n));
  assert.equal(p.starts(0, 20).length, n);
});
test('turning round, shifting and repeating', () => {
  assert.equal(show(readNotation('a b c d').rev()), 'd@0-0.25 c@0.25-0.5 b@0.5-0.75 a@0.75-1');
  assert.equal(show(readNotation('a b').late(0.25)), 'a@0.25-0.75 b@0.75-1.25');
  assert.equal(show(readNotation('a b').ply(2)), 'a@0-0.25 a@0.25-0.5 b@0.5-0.75 b@0.75-1');
  assert.equal(show(signal((t) => Math.floor(t * 4)).segment(4)), '0@0-0.25 1@0.25-0.5 2@0.5-0.75 3@0.75-1');
});
test('an event asked for in pieces starts once', () => {
  const p = slowcat(pure('x'), fastcat(pure('y'), silence)).slow(1.5);
  let n = 0;
  for (let i = 0; i < 600; i++) n += p.starts(i / 100, (i + 1) / 100).length;
  assert.equal(n, p.starts(0, 6).length);
});
test('mistakes are named', () => {
  for (const t of ['[a b', 'a )', '*2', 'a(3', '$']) assert.throws(() => readNotation(t), Error, t);
});
