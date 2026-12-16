import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cueScheduleCheck, runShowPreflight, schedulerCheck, tempoCheck } from '../show-preflight.js';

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

test('cue schedule flags cues that move on mid-fade and missing scenes', () => {
  const cues = [
    { scene: 'a', seconds: 30 },
    { scene: 'b', seconds: 2, fade: 4 },
    { scene: 'c', seconds: 20, advance: 'follow' },
    { scene: 'd', seconds: 10, advance: 'manual' },
  ];
  const timing = cueScheduleCheck(cues, { showFade: 3 });
  assert.equal(timing.state, 'attention');
  assert.match(timing.message, /cue 2 holds 2 s but fades for 4 s/);
  const missing = cueScheduleCheck(cues, { showFade: 3, sceneExists: (id) => id !== 'c' });
  assert.match(missing.message, /Cue\(s\) 3 use a scene/);
  cues[1].seconds = 8;
  const ready = cueScheduleCheck(cues, { showFade: 3 });
  assert.equal(ready.state, 'ready');
  // 30 + 8 + the 3 s follow fade = 41 s before cue 4 waits.
  assert.match(ready.message, /Cues 1 to 3 run on their own for 0:41, then cue 4 waits for Go\. 1 cue\(s\) wait for Go\./);
  assert.match(cueScheduleCheck([{ scene: 'a', seconds: 90 }], {}).message, /All 1 cues run on their own \(1:30 per pass\)/);
  assert.equal(cueScheduleCheck([], {}).state, 'info');
});

test('tempo check knows when a followed source has gone quiet', () => {
  assert.equal(tempoCheck({ source: 'tap', bpm: 128 }).message, 'Tempo is tapped or typed (128 BPM).');
  assert.equal(tempoCheck({ source: 'link', bpm: 124.5, lastSeenMs: 400 }).state, 'ready');
  const quiet = tempoCheck({ source: 'djlink', bpm: 126, lastSeenMs: Infinity, quantize: 'bar' });
  assert.equal(quiet.state, 'attention');
  assert.match(quiet.message, /No Pioneer Pro DJ Link in the last 3 s\..*next bar on the last tempo \(126 BPM\)/);
  assert.match(tempoCheck({ source: 'midi', lastSeenMs: 5000 }).message, /MIDI input/);
});

test('clip references name each clip once with where it is used', async () => {
  const { clipReferences, mediaCheck } = await import('../show-preflight.js');
  const a = { name: 'loop.mp4', hash: 'a'.repeat(64), bytes: 1 };
  const b = { name: 'intro.webm', hash: 'b'.repeat(64), bytes: 1 };
  const show = {
    clipGrid: { layers: [{ slots: [null, a] }, { slots: [] }] },
    assets: [{ id: 'x', name: 'Neon', model: { layers: [{ media: { clip: a } }, { media: { clip: b } }] } }],
    scene: 'x',
  };
  const refs = clipReferences(show);
  assert.deepEqual(refs.map((r) => [r.name, r.where]), [
    ['loop.mp4', ['clip layer 1, slot 2', 'scene Neon']],
    ['intro.webm', ['scene Neon']],
  ]);
  const result = await mediaCheck(refs, async (hash) => (hash === a.hash ? {} : null));
  assert.equal(result.state, 'attention');
  assert.match(result.message, /1 video clip\(s\) are missing on this computer: intro\.webm \(scene Neon\)/);
  assert.deepEqual(result.actions, [{ kind: 'relink-clip', hash: b.hash, name: 'intro.webm', label: 'Relink intro.webm' }]);
  assert.equal((await mediaCheck(refs, async () => ({}))).message, 'All 2 referenced clip(s) are available.');
});
