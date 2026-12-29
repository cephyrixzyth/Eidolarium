import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARDS, createBoard, flaps, isBoard, segmentsOf } from '../flip-board.js';
import { defaultOverlay, thereNow, validateOverlays, wording } from '../overlays.js';

test('the cards of a departures board come past in order', () => {
  assert.deepEqual(flaps('A', 'D'), ['B', 'C', 'D']);
  assert.deepEqual(flaps('A', 'A'), []);
  assert.deepEqual(flaps('%', 'A'), [' ', 'A'], 'round the end of the reel');
  assert.deepEqual(flaps('A', 'Ж'), ['Ж'], 'a letter that is not on the reel comes at once');
  assert.deepEqual(flaps('Ж', 'A'), ['A']);
});

test('a flip clock turns only the numbers that change', () => {
  const b = createBoard();
  assert.equal(b.at('12:59', 0, false).moving, false, 'it stands there at first');
  const { cells, moving } = b.at('13:00', 1000, false);
  assert.equal(moving, true);
  assert.deepEqual(cells[0].map((c) => c.part < 1), [false, true, false, true, true]);
  const half = b.at('13:00', 1170, false).cells[0][1];
  assert.deepEqual([half.was, half.is, half.part], ['2', '3', 0.5]);
  assert.equal(b.at('13:00', 1400, false).moving, false);
});

test('a departures board clatters to its words and stops', () => {
  const b = createBoard();
  assert.equal(b.at('gate 4\nnow', 0, true).moving, true, 'from empty cards');
  const done = b.at('gate 4\nnow', 5000, true);
  assert.equal(done.moving, false);
  assert.deepEqual(done.cells.map((r) => r.map((c) => c.is).join('')), ['GATE 4', ' NOW  ']);
  // Changed in the middle: it goes on from the card that shows.
  b.at('gate 9\nnow', 5000, true);
  b.at('gate 9\nnow', 5250, true);
  const { cells } = b.at('gate 2\nnow', 5250, true);
  assert.notEqual(cells[0][5].is, '4');
  assert.equal(b.at('gate 2\nnow', 9000, true).cells[0][5].is, '2');
});

test('every number and letter has its segments', () => {
  assert.equal(segmentsOf('8'), 'abcdefg');
  const digits = [...'0123456789'].map((c) => [...segmentsOf(c)].sort().join(''));
  assert.equal(new Set(digits).size, 10, 'no two numbers look the same');
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') assert.ok(segmentsOf(c), c);
  assert.equal(segmentsOf(' '), '');
});

test('boards, hours and places of a clock are kept, and nonsense is not', () => {
  const clock = (x) => validateOverlays([{ ...defaultOverlay('clock'), ...x }])[0];
  const good = clock({ board: 'hands', seconds: true, sweeps: true, hours: '24', zone: 'Asia/Tokyo' });
  assert.deepEqual([good.board, good.sweeps, good.hours, good.zone], ['hands', true, '24', 'Asia/Tokyo']);
  const bad = clock({ board: 'wood', hours: '13', zone: 'Mars/Base' });
  assert.deepEqual([bad.board, bad.hours, bad.zone], [undefined, undefined, undefined]);
  assert.equal(isBoard('hands', 'countdown'), false);
  assert.equal(BOARDS.filter(([v]) => isBoard(v, 'text')).length, 5);
  assert.equal(validateOverlays([{ ...defaultOverlay('text'), text: 'x', ticker: true, board: 'flip' }])[0].board, undefined);
});

test('a clock shows the time of another place', () => {
  const now = Date.UTC(2026, 6, 1, 12, 34, 56);
  assert.match(wording({ kind: 'clock', zone: 'Asia/Tokyo', hours: '24' }, { now }), /^21:34$/);
  assert.match(wording({ kind: 'clock', zone: 'Asia/Tokyo', hours: '12' }, { now }), /^0?9:34/);
  const there = new Date(thereNow(now, 'Asia/Tokyo'));
  assert.deepEqual([there.getHours(), there.getMinutes(), there.getSeconds()], [21, 34, 56]);
  assert.equal(thereNow(now, ''), now);
});
