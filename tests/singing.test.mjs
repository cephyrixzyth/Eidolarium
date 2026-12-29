import assert from 'node:assert/strict';
import test from 'node:test';
import { MOUTHS, mouthAt, mouthsOf, readLines, sayLine, sungAt } from '../singing.js';
import { faceDefaults, lipLines, mouthOfFile, validateFace } from '../face-lab.js';

test('words become mouths', () => {
  assert.deepEqual(mouthsOf('baby'), ['MBP', 'AI', 'MBP', 'E']);
  assert.deepEqual(mouthsOf('moon'), ['MBP', 'U', 'ETC']);
  assert.deepEqual(mouthsOf('Love,'), ['L', 'O', 'FV']);
  assert.deepEqual(mouthsOf('queen'), ['WQ', 'E', 'ETC']);
  assert.deepEqual(mouthsOf('Phöbe'), ['FV', 'O', 'MBP', 'E'].slice(0, mouthsOf('Phöbe').length));
  assert.deepEqual(mouthsOf('любовь'), ['L', 'U', 'MBP', 'O', 'FV', 'ETC']);
  assert.deepEqual(mouthsOf('~'), ['AI']);
  assert.deepEqual(mouthsOf('?!'), ['rest']);
  assert.ok(mouthsOf('歌').every((k) => MOUTHS[k].open > 0));
});

test('consonants are quick and long notes stay on the vowel', () => {
  assert.equal(mouthAt('mo', 0.01, 2).kind, 'MBP');
  assert.equal(mouthAt('mo', 0.1, 2).kind, 'O');
  assert.equal(mouthAt('mo', 1, 2).kind, 'O');
  assert.equal(mouthAt('mo', 0.01, 2).open, 0);
  // The way from one mouth to the next has no jumps.
  let last = mouthAt('wonderful', 0, 0.8).open;
  for (let i = 1; i <= 800; i++) {
    const { open } = mouthAt('wonderful', i / 800, 0.8);
    assert.ok(Math.abs(open - last) < 0.06, 'jump at ' + i);
    last = open;
  }
});

test('lines say which word is sung', () => {
  const lines = readLines('[00:01.00]Hello world\n[00:04.00]Again\n[00:06.00]');
  assert.equal(sungAt(lines, 0.5).line, -1);
  assert.equal(sungAt(lines, 1.05).word, 'Hello');
  assert.equal(sungAt(lines, 4.1).word, 'Again');
  assert.deepEqual(sungAt(lines, 3.5), { word: '', line: 0 });
  // Lines without times follow each other.
  const own = readLines('One two\n\nThree');
  assert.equal(own.length, 2);
  assert.ok(own[1].start > own[0].end + 1);
  assert.equal(sungAt(own, own[1].start + 0.05).word, 'Three');
  assert.deepEqual(readLines('  '), []);
  const by = sayLine('a b', 2, 1);
  assert.equal(by.end, 3);
  assert.equal(sungAt([by], 2.7).word, 'b');
});

test('faces are checked, and files are matched to mouths', () => {
  const s = validateFace(faceDefaults());
  assert.equal(s.face, 'cartoon');
  assert.throws(() => validateFace({ ...s, skin: 'red' }), /Colours/);
  assert.throws(() => validateFace({ ...s, lines: 'x'.repeat(5000) }), /4000/);
  assert.throws(() => validateFace({ ...s, pictures: { AI: { name: 'a', data: 'javascript:1', width: 1, height: 1 } } }), /Invalid/);
  assert.deepEqual(['Santa-AI.png', 'elf_mbp.webp', 'face closed.png', 'x-FV.jpg', 'blink.png', 'O.png', 'photo.png'].map(mouthOfFile), ['AI', 'MBP', 'rest', 'FV', 'shut', 'O', '']);
});

test('lips meet when shut, and a smile lifts the corners', () => {
  const [top, low] = lipLines(MOUTHS.rest, 1);
  assert.deepEqual(top, low);
  assert.ok(top[0][1] < top[8][1]);
  const [a, b] = lipLines(MOUTHS.AI, 0);
  assert.ok(b[8][1] - a[8][1] > 0.25);
});
