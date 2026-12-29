import test from 'node:test';
import assert from 'node:assert/strict';
import { WORD_MOVES, arrivals, drawMovingWords, isWordMove, wordPose } from '../word-moves.js';

function sheet() {
  const drawn = [];
  const ctx = new Proxy({ globalAlpha: 1 }, {
    get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: s.length * 10 }) : (...a) => (k === 'fillText' || k === 'translate' || k === 'scale') && drawn.push([k, ...a, t.fillStyle])),
    set: (t, k, v) => ((t[k] = v), true),
  });
  return { ctx, drawn, words: () => drawn.filter(([k]) => k === 'fillText').map((d) => d[1]) };
}
const draw = (style, now, more = {}) => {
  const s = sheet();
  const moves = drawMovingWords(s.ctx, { lines: ['one two', 'three'], at: [0, 500, 1000], now, style, x: 500, y: 200, lh: 24, size: 20, align: 'center', color: '#fff', accent: '#f00', w: 1000, h: 500, ...more });
  return { ...s, moves };
};
test('words arrive on the beat, faster in a long line', () => {
  assert.deepEqual(arrivals(3, 100, 120), [100, 600, 1100]);
  assert.deepEqual(arrivals(9, 0, 120).slice(0, 3), [0, 250, 500]);
  assert.deepEqual(arrivals(2, 0, NaN), [0, 500]);
});
test('every style shows each word from the moment it arrives, and ends up readable', () => {
  for (const [style] of WORD_MOVES.filter(([v]) => isWordMove(v) && !['fill', 'single', 'scatter'].includes(v))) {
    assert.equal(wordPose(style, { age: -0.01 }), null, style);
    const p = wordPose(style, { age: 3, beat: 0.9 });
    assert.ok(p.alpha > 0.99 && Math.abs(p.x) < 0.2 && Math.abs(p.y) < 0.4 && Math.abs(p.turn) < 0.1 && Math.abs(p.sx - 1) < 0.2, style + JSON.stringify(p));
    const said = draw(style, 600).words().join('');
    assert.ok(said.includes('t') && !said.includes('three'), style + ': ' + said);
    assert.equal(draw(style, 9000).words().join('').replace(/ /g, '').replace(/(one|two)\1+/g, '$1'), 'onetwothree', style);
  }
});
test('the newest word has its own colour', () => {
  const d = draw('swing', 700).drawn.filter(([k]) => k === 'fillText');
  assert.deepEqual(d.map((x) => [x[1], x.at(-1)]), [['one', '#fff'], ['two', '#f00']]);
});
test('one word at a time, and words that fill with colour', () => {
  assert.deepEqual(draw('single', 700).words(), ['two']);
  assert.deepEqual(draw('fill', 0).words(), ['one', 'two', 'three']);
  assert.deepEqual(draw('fill', 250).words(), ['one', 'one', 'two', 'three']);
  assert.deepEqual(draw('fill', 9000).words(), ['one', 'two', 'three']);
});
test('scattered words stay on the picture', () => {
  const s = sheet();
  drawMovingWords(s.ctx, { lines: [Array(40).fill('word').join(' ')], at: Array(40).fill(0), now: 1000, style: 'scatter', x: 0, y: 0, lh: 24, size: 20, align: 'left', color: '#fff', w: 1000, h: 500 });
  for (const [k, x, y] of s.drawn) if (k === 'translate') assert.ok(x > 20 && x < 980 && y > 40 && y < 470);
});
test('letters fly apart when the line leaves', () => {
  assert.equal(draw('break', 9000, { leaving: 0.5 }).words().length, 11);
  assert.equal(draw('drop', 9000).moves, false);
  assert.equal(draw('drop', 700).moves, true);
});
