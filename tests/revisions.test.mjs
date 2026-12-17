import test from 'node:test';
import assert from 'node:assert/strict';
import { createRevisions, fingerprint, pruneAuto, cleanRevisionName, MAX_NAMED } from '../revisions.js';

const setup = () => {
  const m = new Map(),
    db = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  const store = { put: async (k, v) => db.set(k, v), get: async (k) => db.get(k), delete: async (k) => db.delete(k) };
  let t = 1000;
  return { db, revisions: createRevisions({ store, storage, now: () => (t += 1000) }) };
};

test('named revisions save, list newest first, restore text, rename and delete', async () => {
  const { db, revisions } = setup();
  await revisions.save('{"a":1}', { name: '  Before soundcheck ', show: 'Gig' });
  const b = await revisions.save('{"a":2}', { name: 'After' });
  assert.deepEqual(revisions.list().map((r) => r.name), ['After', 'Before soundcheck']);
  assert.equal(await revisions.text(b.id), '{"a":2}');
  revisions.rename(b.id, 'Final');
  assert.equal(revisions.list()[0].name, 'Final');
  await revisions.remove(b.id);
  assert.equal(revisions.list().length, 1);
  assert.equal(db.has(b.id), false);
  await assert.rejects(revisions.text(b.id), /no longer/);
  await assert.rejects(revisions.save('x', { name: ' ' }), /name/);
});

test('checkpoints prune to the newest N and never touch named ones', async () => {
  const { db, revisions } = setup();
  await revisions.save('named', { name: 'Keep me' });
  for (let i = 0; i < 5; i++) await revisions.save('c' + i, { auto: true, keepAuto: 3 });
  const list = revisions.list();
  assert.equal(list.filter((r) => r.auto).length, 3);
  assert.equal(list.filter((r) => !r.auto).length, 1);
  assert.equal(db.size, 4);
  assert.equal(revisions.latestPrint(), fingerprint('c4'));
  // Keeping a checkpoint names it.
  revisions.rename(list[0].id, 'Good state');
  assert.equal(revisions.list().find((r) => r.id === list[0].id).auto, false);
});

test('helpers', async () => {
  assert.notEqual(fingerprint('abc'), fingerprint('abd'));
  assert.deepEqual(pruneAuto([{ id: 'a', auto: true, at: 1 }, { id: 'b', auto: true, at: 2 }, { id: 'c', auto: false, at: 0 }], 1), ['a']);
  assert.equal(cleanRevisionName('x'.repeat(80)).length, 60);
  const { revisions } = setup();
  for (let i = 0; i < MAX_NAMED; i++) await revisions.save('s', { name: 'n' + i });
  await assert.rejects(revisions.save('s', { name: 'one more' }), /Delete one/);
});
