import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runShowPreflight } from '../show-preflight.js';

test('preflight reports missing media, closed routes and silent active inputs', async () => {
  const results = await runShowPreflight({
    hashes: ['ok', 'missing'], lookupClip: async (id) => id === 'ok' ? {} : null,
    outputs: { open: 1, total: 2, closedNames: ['Output 02'] }, network: 0, audioMode: 'ndi', audioPeak: 0,
  });
  assert.deepEqual(results.map((entry) => entry.state), ['attention', 'attention', 'attention']);
  assert.match(results[1].message, /Closed: Output 02\./);
});

test('browser storage failure stays visible and internal pulse is identified', async () => {
  const results = await runShowPreflight({
    hashes: ['one'], lookupClip: async () => { throw new Error('storage blocked'); },
    outputs: { open: 1, total: 1 }, network: 1, audioMode: 'pulse', audioPeak: 1,
  });
  assert.deepEqual(results.map((entry) => entry.state), ['attention', 'ready', 'info']);
});
