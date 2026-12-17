import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistoryList } from '../control-history.js';

test('history merges quick slider moves, keeps toggles apart, and clears redo on a new change', () => {
  const h = createHistoryList(3);
  h.push({ id: 'a', from: '1', to: '2', toText: '2', at: 0 });
  h.push({ id: 'a', from: '2', to: '3', toText: '3', at: 500 });
  h.push({ id: 'a', from: '3', to: '4', toText: '4', at: 5000 });
  h.push({ id: 'b', from: false, to: true, at: 5100, discrete: true });
  h.push({ id: 'b', from: true, to: false, at: 5200, discrete: true });
  const first = h.undo();
  assert.deepEqual([first.id, first.from, first.to], ['b', true, false]);
  assert.equal(h.canRedo, true);
  h.push({ id: 'c', from: 0, to: 1, at: 6000 });
  assert.equal(h.canRedo, false);
  // Limit of three: the oldest merged step for "a" (1 → 3) has dropped off.
  const order = [];
  for (let e; (e = h.undo()); ) order.push(e.id + ':' + e.from + '>' + e.to);
  assert.deepEqual(order, ['c:0>1', 'b:false>true', 'a:3>4']);
  assert.equal(h.redo().id, 'a');
});
