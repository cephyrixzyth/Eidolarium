import test from 'node:test';
import assert from 'node:assert/strict';
import { EXAMPLES, chordNotes, eventsBetween, noteNumber, readToneCode } from '../tone-code.js';

const play = (code, b = 0, e = 1) => eventsBetween(readToneCode(code).pattern, b, e).sort((x, y) => x.at - y.at || (x.value.note ?? 0) - (y.value.note ?? 0));
const notes = (code, b, e) => play(code, b, e).map((h) => h.value.note).join(' ');
const names = (code, b, e) => play(code, b, e).map((h) => h.value.s).join(' ');

test('sounds and notes, with settings that are patterns too', () => {
  assert.equal(names('s("bd [sn hh]*2")'), 'bd sn hh sn hh');
  const h = play('note("c3 e3").sound("sawtooth").lpf("<800 400>").gain(.5)', 1, 2);
  assert.deepEqual(h.map((x) => x.value), [{ note: 48, s: 'sawtooth', lpf: 400, gain: 0.5 }, { note: 52, s: 'sawtooth', lpf: 400, gain: 0.5 }]);
  assert.deepEqual(play('s("bd:3")')[0].value, { s: 'bd', n: 3 });
});
test('scales, chords and transposing', () => {
  assert.equal(notes('n("0 2 7 -1").scale("C4:minor")'), '60 63 72 58');
  assert.equal(notes('note("c3 e3").add("12 7")'), '60 59');
  assert.deepEqual(chordNotes('Am7'), [55, 57, 60, 64]);
  assert.equal(play('chord("<Am7 F>")', 1, 2).length, 3);
  assert.deepEqual(['c', 'c#4', 'Bb2', 61, 'x'].map((v) => noteNumber(v)), [48, 61, 46, 61, null]);
});
test('voices, names, tempo and voices that are off', () => {
  const c = readToneCode('setcpm(120/4)\nconst low = note("c2")\n$: low.sound("sine")\n_$: s("bd")\nhats: s("hh*4")\n// done');
  assert.equal(c.voices, 2);
  assert.equal(c.cps, 0.5);
  assert.equal(eventsBetween(c.pattern, 0, 1).length, 5);
  assert.equal(names('s("bd")\ns("sn")'), 'sn', 'without a label the last line plays');
});
test('ways of changing a pattern', () => {
  assert.equal(names('s("a b").every(2, x => x.rev())', 0, 2), 'b a a b');
  assert.equal(names('s("a b").every(2, rev)', 0, 2), 'b a a b');
  assert.equal(names('s("a b").lastOf(2, fast(2))', 0, 2), 'a b a b a b');
  assert.equal(play('note("c").off(1/4, x => x.add(7))').length, 2);
  assert.deepEqual(play('note("c").jux(rev)').map((h) => h.value.pan), [0, 1]);
  assert.equal(names('s("a b c d").chunk(4, x => x.s("z"))', 1, 2), 'a z c d');
  assert.equal(play('s("x").euclid(3, 8)').length, 3);
  assert.equal(names('s("a b").sometimesBy(1, x => x.ply(2))'), 'a a b b');
  assert.equal(names('seq("x", cat("y", "z"))', 0, 2), 'x y x z');
});
test('signals move a setting', () => {
  const v = play('s("hh*4").pan(saw.range(-1, 1))').map((h) => Math.round(h.value.pan * 100) / 100);
  assert.deepEqual(v, [-1, -0.5, 0, 0.5]);
});
test('a long chain over several lines, and a line that starts a new one', () => {
  assert.equal(names('$: s("a")\n  .fast(2)\n  .rev()\n$: s("b")'), 'a b a');
});
test('mistakes name their line, and nothing else can be reached', () => {
  for (const [code, line] of [['s("bd")\n.nothere(1)', 2], ['s("bd"', 1], ['\n\nfoo("a")', 3], ['note("c").scale("X:y")', 1], ['s("[a")', 1], ['fetch("x")', 1], ['s("a").constructor("b")', 1], ['s("a").__proto__', 1], ['window', 1]])
    assert.throws(() => readToneCode(code), (e) => e.message.startsWith('Line ' + line + ':'), code);
});
test('every example plays', () => {
  for (const [name, code] of EXAMPLES) assert.ok(play(code, 0, 4).length > 3, name);
});
