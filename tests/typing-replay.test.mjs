import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_STEPS, change, createTypingPlayer, createTypingRecorder, typingLength, validateTyping } from '../typing-replay.js';

test('one change turns a text into the next', () => {
  for (const [a, b] of [['', 'abc'], ['abc', ''], ['aaa', 'aa'], ['aa', 'aaa'], ['one two', 'one 2 two'], ['same', 'same']]) {
    const [at, cut, text] = change(a, b);
    assert.equal(a.slice(0, at) + text + a.slice(at + cut), b);
  }
});

function recorded() {
  let clock = 1000;
  const r = createTypingRecorder('red', () => clock);
  clock += 1000;
  r.note('red!', 4);
  clock += 500;
  r.note('green', 5);
  r.applied();
  clock += 9500;
  r.note('green', 2);
  r.note('grxeen', 3);
  return r.finish();
}

test('a recording plays its text, caret and applied text by time, also backwards', () => {
  const typing = validateTyping({ ...recorded(), play: true });
  const p = createTypingPlayer(typing);
  assert.deepEqual({ ...p.at(0) }, { text: 'red', caret: 0, applied: 'red', step: 0 });
  assert.equal(p.at(1.2).text, 'red!');
  assert.equal(p.at(1.2).applied, 'red');
  assert.equal(p.at(1.5).applied, 'green');
  assert.deepEqual([p.at(11).text, p.at(11).caret, p.at(11).applied], ['grxeen', 3, 'green']);
  assert.equal(p.at(0.5).text, 'red');
  assert.equal(p.at(99).text, 'grxeen');
});

test('speed, shorter pauses and repeating', () => {
  const typing = validateTyping(recorded());
  assert.equal(typingLength(typing), 11);
  assert.equal(typingLength({ ...typing, speed: 2 }), 5.5);
  assert.equal(typingLength({ ...typing, brisk: true }), 3);
  const p = createTypingPlayer({ ...typing, loop: true });
  assert.equal(p.at(12.9).text, 'grxeen');
  assert.equal(p.at(13).text, 'red');
  assert.equal(p.at(14.5).applied, 'green');
});

test('a damaged recording is refused', () => {
  const good = recorded();
  assert.equal(validateTyping(undefined), null);
  assert.deepEqual(validateTyping(good).steps, good.steps);
  for (const steps of [[], [[5], [4]], [[0, 99]], [[0, 0, 99, 'x']], [[0, 0, 0, 5]], [[0, 1, 1]], [['0']], Array(MAX_STEPS + 1).fill([0])])
    assert.throws(() => validateTyping({ start: 'red', steps }), /recorded typing/);
  assert.throws(() => validateTyping({ ...good, speed: 100 }), /recorded typing/);
});
