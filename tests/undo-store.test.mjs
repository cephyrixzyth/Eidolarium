import assert from 'node:assert/strict';
import test from 'node:test';
import { createCueHistory } from '../cue-history.js';
import { createHistoryList } from '../control-history.js';
import { createUndoStore, newestThatFit } from '../undo-store.js';

const memory = () => {
  const m = new Map();
  return { get: async (k) => m.get(k), put: async (k, v) => void m.set(k, v), getItem: (k) => m.get('now ' + k) ?? null, setItem: (k, v) => void m.set('now ' + k, v), removeItem: (k) => void m.delete('now ' + k), m };
};
const visit = (store, saved) => {
  const cues = createCueHistory(),
    controls = createHistoryList();
  return { cues, controls, undo: createUndoStore({ store, storage: store, delay: 0, key: 'undo:x', histories: { cues, controls }, saved: () => saved.text }) };
};

for (const late of [false, true]) test('undo steps come back with the same show, and only with it' + (late ? ', also when the page closes at once' : ''), async () => {
  const store = memory(),
    saved = { text: 'show one' };
  const a = visit(store, saved);
  a.cues.reset([1]);
  await a.undo.restore(null);
  a.cues.track([1, 2]);
  a.cues.track([1, 2, 3]);
  a.cues.undo();
  a.controls.push({ id: 'hue', label: 'Hue', from: '0', to: '5', fromText: '0', toText: '5', at: 1 });
  if (late) a.undo.close();
  else a.undo.touch();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(store.m.has(late ? 'now undo:x' : 'undo:x'), true);

  const b = visit(store, saved);
  b.cues.reset([1, 2]);
  assert.equal(await b.undo.restore('show one'), true);
  assert.equal(b.cues.track([1, 2]), false, 'opening the show is no step');
  assert.deepEqual(b.cues.redo(), [1, 2, 3]);
  b.cues.undo();
  assert.deepEqual(b.cues.undo(), [1]);
  assert.equal(b.controls.undo().from, '0');

  const c = visit(store, saved);
  assert.equal(await c.undo.restore('another show'), false);
  assert.equal(c.cues.canUndo, false);
});

test('damaged steps are left alone', async () => {
  const store = memory();
  for (const text of ['{', '{"show":"4:1"}', 'null']) {
    store.m.set('undo:x', text);
    const v = visit(store, { text: 'show' });
    assert.equal(await v.undo.restore('show'), false);
  }
  const list = createHistoryList();
  assert.equal(list.adopt({ done: [{ id: 5 }, null], undone: 'x' }), false);
});

test('the oldest steps go first when there is no room', () => {
  assert.deepEqual(newestThatFit(['aaaa', 'bbb', 'cc'], 6), { steps: ['bbb', 'cc'], used: 5 });
  assert.deepEqual(newestThatFit(['aaaa'], 0), { steps: [], used: 0 });
});
