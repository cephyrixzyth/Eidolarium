import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runShowPreflight, schedulerCheck } from '../show-preflight.js';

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

test('closed outputs come with a reopen action for each window', async () => {
  const results = await runShowPreflight({
    hashes: [], lookupClip: async () => null,
    outputs: { open: 1, total: 3, closedNames: ['Output 02', 'Output 03'], closedIndexes: [1, 2] },
    network: 0, audioMode: 'off', audioPeak: 0,
  });
  assert.deepEqual(results[1].actions, [
    { kind: 'reopen-output', index: 1, label: 'Reopen Output 02' },
    { kind: 'reopen-output', index: 2, label: 'Reopen Output 03' },
  ]);
  assert.equal(results.length, 3);
});

test('scheduler check reports steady rendering, stalls and a paused loop', async () => {
  const steady = schedulerCheck({ frames: 600, fps: 59.8, worstMs: 21, stalls: 0, sinceLastMs: 10 });
  assert.equal(steady.state, 'ready');
  assert.match(steady.message, /60 fps \(longest frame 21 ms\)/);
  const stalled = schedulerCheck({ frames: 300, fps: 30, worstMs: 480, stalls: 3, sinceLastMs: 10 });
  assert.equal(stalled.state, 'attention');
  assert.match(stalled.message, /3 stall\(s\) over 100 ms \(longest 480 ms\)/);
  assert.equal(schedulerCheck({ frames: 600, fps: 60, worstMs: 20, stalls: 0, sinceLastMs: 10 }, { keepRendering: false }).state, 'info');
  const paused = schedulerCheck({ frames: 0, fps: 0, worstMs: 0, stalls: 0, sinceLastMs: Infinity }, { keepRendering: false, hidden: true });
  assert.match(paused.message, /paused while this window is hidden/);
  const results = await runShowPreflight({
    hashes: [], lookupClip: async () => null, outputs: { open: 0, total: 0 }, network: 0,
    audioMode: 'off', audioPeak: 0, frames: { frames: 600, fps: 60, worstMs: 20, stalls: 0, sinceLastMs: 5 },
  });
  assert.equal(results[3].state, 'ready');
});
