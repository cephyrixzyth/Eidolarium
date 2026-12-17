import test from 'node:test';
import assert from 'node:assert/strict';
import { startLoop, recordMove, stepLoop, loopValue, cleanLoops, LOOP_POINTS } from '../data-looper.js';
import { sanitizePerformance } from '../performance-model.js';

test('a recording starts at the bar and plays back moves locked to it', () => {
  const loop = startLoop('fx', 1, 9.5, 4, 0.1); // bar starts at beat 8
  assert.equal(loop.start, 8);
  assert.deepEqual(loop.points, [[1.5, 0.1]]);
  assert.equal(recordMove(loop, 10, 0.5), true);
  assert.equal(recordMove(loop, 11, 0.9), true);
  assert.equal(recordMove(loop, 12.2, 0.3), true, 'wraps into the next bar');
  assert.equal(stepLoop(loop, 13.4), 'recording');
  assert.equal(recordMove(loop, 13.6, 0.7), false, 'one loop length after the start: recording ends');
  assert.equal(loop.state, 'playing');
  // Next bar (12..16) repeats the moves at the same places.
  assert.equal(loopValue(loop, 13.6), 0.1);
  assert.equal(loopValue(loop, 17.6), 0.1);
  assert.equal(loopValue(loop, 14.2), 0.5);
  assert.equal(loopValue(loop, 15.5), 0.9);
  // The wrapped move lands early in the bar.
  assert.equal(loopValue(loop, 12.5), 0.3);
  assert.equal(loopValue(loop, 12.1), 0.9, 'before the first move, the last move holds');
});

test('recording stops by time even without moves, and caps the points', () => {
  const loop = startLoop('x', 2, 0, 4, 0.4);
  assert.equal(stepLoop(loop, 8), 'playing');
  assert.equal(loopValue(loop, 100), 0.4);
  const big = startLoop('y', 8, 0, 4, 0);
  for (let i = 1; i < 3000; i++) recordMove(big, i / 100, (i % 10) / 10);
  assert.ok(big.points.length <= LOOP_POINTS);
});

test('stored loops are cleaned and kept by the performance store', () => {
  const raw = [{ target: 'setting-fx-zoom', bars: 2, beatsPerBar: 4, start: 16, points: [[0, 0.2], [9, 2], ['a', 1]] }, { target: '1bad', bars: 2, points: [[0, 0]] }, { target: 'ok', bars: 3, points: [[0, 0]] }];
  const loops = cleanLoops(raw);
  assert.equal(loops.length, 1);
  assert.deepEqual(loops[0].points, [[0, 0.2], [8, 1]]);
  assert.equal(loops[0].state, 'playing');
  assert.equal(sanitizePerformance({ loops: raw }).loops.length, 1);
  assert.deepEqual(sanitizePerformance(null).loops, []);
});
