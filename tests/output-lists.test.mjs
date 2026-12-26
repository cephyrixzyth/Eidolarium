import test from 'node:test';
import assert from 'node:assert/strict';
import { createOutputLists, nextInList, validateOutputLists } from '../output-lists.js';

test('the lists of a show are cleaned when it opens', () => {
  assert.deepEqual(validateOutputLists([{ n: 1, from: 'playlist', name: ' Walls ', scenes: ['a', 'a', 'b c', 'd'], every: 0, unit: 'beats', order: 'x', fade: 99, transition: 'iris' }]), [
    { n: 1, from: 'playlist', every: 1, unit: 'beats', order: 'order', fade: 60, name: 'Walls', scenes: ['a', 'd'], transition: 'iris' },
  ]);
  assert.deepEqual(validateOutputLists([{ n: 0, from: 'top' }, { n: 0, from: 'all' }, { n: 16, from: 'all' }, { n: 2 }, null]), [{ n: 0, from: 'top', every: 20, unit: 's', order: 'order', fade: 2 }]);
  assert.deepEqual(validateOutputLists(undefined), []);
});
test('order and shuffle', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual([nextInList(ids, null, 'order', []), nextInList(ids, 'c', 'order', []), nextInList([], 'c', 'order', [])], ['a', 'a', null]);
  const bag = [],
    played = [];
  for (let i = 0; i < 9; i++) played.push(nextInList(ids, played.at(-1), 'shuffle', bag, () => 0.99));
  for (let i = 0; i < 9; i += 3) assert.deepEqual(played.slice(i, i + 3).sort(), ids);
  assert.ok(played.every((id, i) => id !== played[i - 1]));
});

function stage() {
  const shown = [],
    held = new Set();
  let on = new Map();
  const outputs = {
    follow: (ns) => (on = new Map(ns.map((n) => [n, on.get(n) || null]))),
    following: (n) => on.has(n) && !held.has(n),
    listed: (n) => !!on.get(n),
    step: (n, scene, fade) => (on.set(n, scene), shown.push([n, scene.id, fade])),
  };
  return { outputs, shown, held };
}
const settle = () => new Promise((r) => setTimeout(r));
test('each output steps at its own pace, and waits while a cue has it', async () => {
  const { outputs, shown, held } = stage(),
    failed = [];
  const lists = createOutputLists({ outputs, ids: (l) => l.scenes, load: async (id) => (id === 'gone' ? null : { id, name: id.toUpperCase() }), onError: (n) => failed.push(n) });
  lists.set(validateOutputLists([
    { n: 0, name: 'x', scenes: ['a', 'gone', 'b'], every: 10, fade: 1 },
    { n: 3, name: 'y', scenes: ['c', 'd'], every: 4, unit: 'beats' },
  ]));
  const run = async (dt, beat) => (lists.tick(dt, beat), await settle());
  await run(0, 0);
  assert.deepEqual(shown.splice(0), [[0, 'a', 1], [3, 'c', 2]]);
  await run(5, 3);
  assert.deepEqual(shown, []);
  await run(5, 4); // The missing scene is left out, once.
  await run(0.1, 4.1);
  assert.deepEqual([shown.splice(0), failed, lists.now(0)], [[[3, 'd', 2], [0, 'b', 1]], [0], 'B']);
  held.add(0);
  await run(60, 5);
  assert.deepEqual(shown, []);
  held.clear();
  await run(10, 5.5);
  assert.deepEqual(shown.splice(0), [[0, 'a', 1]]);
  lists.skip(3);
  await settle();
  assert.deepEqual(shown.splice(0), [[3, 'c', 2]]);
  lists.set([]);
  await run(99, 99);
  assert.deepEqual(shown, []);
});
