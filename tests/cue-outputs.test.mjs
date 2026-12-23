import test from 'node:test';
import assert from 'node:assert/strict';
import { readCueOptions } from '../cue-timing.js';
import { cueScenes, outputChanges, routedOutputs } from '../cue-outputs.js';

test('the outputs of a cue are checked when a show is opened', () => {
  const outputs = [{ n: 1, show: 'scene', scene: 'a', fade: 2, transition: 'iris', extra: 1 }, { n: 0, show: 'black' }];
  assert.deepEqual(readCueOptions({ outputs }).outputs, [{ n: 1, show: 'scene', scene: 'a', fade: 2, transition: 'iris' }, { n: 0, show: 'black' }]);
  assert.equal(readCueOptions({ outputs: [] }).outputs, undefined);
  for (const bad of [[{ n: 16, show: 'black' }], [{ n: 0, show: 'black' }, { n: 0, show: 'hold' }], [{ n: 0 }], [{ n: 0, show: 'black', fade: 90 }], [{ n: 0, show: 'black', transition: 'x' }]])
    assert.throws(() => readCueOptions({ outputs: bad }), /Invalid cue output/);
});

test('what changes on each output', () => {
  const cue = { scene: 'p', outputs: [{ n: 0, show: 'scene', scene: 'a' }, { n: 2, show: 'hold' }] };
  assert.deepEqual(outputChanges(cue, new Map([[0, 'program'], [1, 'black'], [2, 'black']])).map((c) => [c.n, c.key]), [[0, 'scene:a'], [1, 'program']]);
  assert.deepEqual(outputChanges(cue, new Map([[0, 'scene:a'], [1, 'program'], [2, 'black']])), []);
  // A cue that keeps the look leaves the other outputs alone too.
  assert.deepEqual(outputChanges({ keepLook: true, outputs: [{ n: 0, show: 'black' }] }, new Map([[0, 'program'], [1, 'black']])).map((c) => c.n), [0]);
  assert.deepEqual([cueScenes([cue]), [...routedOutputs([cue])]], [['p', 'a'], [0, 2]]);
});

test('a network output with cues of its own streams its own picture', async () => {
  const drawn = [];
  globalThis.document = {
    createElement: () => {
      const canvas = { getContext: () => ({ drawImage: (f) => drawn.push(f.name) }), captureStream: () => ({ getVideoTracks: () => [{}], getTracks: () => [] }) };
      return canvas;
    },
  };
  const { sourcePool } = await import('../network-stream.js');
  const own = { name: 'own', width: 640, height: 360 };
  const pool = sourcePool(() => ({ name: 'program', width: 1280, height: 720 }), (n) => (n === 2 ? own : null));
  const settings = { resolution: '720p', fps: 30 };
  const [a, b, c] = [pool.acquire(settings), pool.acquire(settings, 2), pool.acquire(settings)];
  delete globalThis.document;
  assert.deepEqual([drawn, a === c, a === b, b.output], [['program', 'own'], true, false, 2]);
});
