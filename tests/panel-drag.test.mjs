import assert from 'node:assert/strict';
import test from 'node:test';
import { dropPlace, placeBeside } from '../panel-drag.js';

const row = (id, top) => ({ id, left: 0, top, width: 1000, height: 100 });

test('a panel is dropped above or below a full row', () => {
  const boxes = [row('a', 0), row('b', 120)];
  assert.deepEqual(dropPlace(boxes, 500, 130, 1000), { id: 'b', side: 'before', shares: false });
  assert.deepEqual(dropPlace(boxes, 500, 210, 1000), { id: 'b', side: 'after', shares: false });
  assert.equal(dropPlace(boxes, 500, 900, 1000).side, 'after');
  assert.equal(dropPlace([], 1, 1, 1000), null);
});

test('panels that share a row take a drop on their left or right', () => {
  const boxes = [{ id: 'a', left: 0, top: 0, width: 490, height: 100 }, { id: 'b', left: 510, top: 0, width: 490, height: 300 }];
  assert.deepEqual(dropPlace(boxes, 600, 50, 1000), { id: 'b', side: 'before', shares: true });
  assert.deepEqual(dropPlace(boxes, 900, 50, 1000), { id: 'b', side: 'after', shares: true });
  assert.equal(dropPlace(boxes, 100, 50, 1000).id, 'a');
});

test('a panel is put beside another one', () => {
  const order = ['a', 'b', 'c'];
  assert.deepEqual(placeBeside(order, 'c', 'a', 'before'), ['c', 'a', 'b']);
  assert.deepEqual(placeBeside(order, 'a', 'b', 'after'), ['b', 'a', 'c']);
  assert.equal(placeBeside(order, 'a', 'b', 'before'), order);
  assert.equal(placeBeside(order, 'a', 'a', 'after'), order);
  assert.equal(placeBeside(order, 'x', 'a', 'after'), order);
});
