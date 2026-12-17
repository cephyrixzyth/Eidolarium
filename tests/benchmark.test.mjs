import test from 'node:test';
import assert from 'node:assert/strict';
import { benchmarkCsv, frameStats, pickScenes, runBenchmark, verdict } from '../benchmark.js';

test('frame stats give fps, the 95th percentile and stutters', () => {
  const gaps = [...Array(95).fill(16.7), 20, 20, 20, 50, 100];
  const s = frameStats(gaps, [2, 4]);
  assert.equal(s.frames, 100);
  assert.equal(s.fps, Math.round((1000 * 100) / gaps.reduce((a, b) => a + b, 0) * 10) / 10);
  assert.equal(s.p95Ms, 20);
  assert.equal(s.worstMs, 100);
  assert.equal(s.slow, 2);
  assert.equal(s.workMs, 3);
  assert.deepEqual(frameStats([]), { frames: 0, fps: 0, p95Ms: 0, worstMs: 0, slow: 0, workMs: 0 });
});

test('verdicts', () => {
  assert.equal(verdict(frameStats(Array(60).fill(1000 / 60))), 'smooth');
  assert.equal(verdict(frameStats(Array(60).fill(25))), 'usable');
  assert.equal(verdict(frameStats(Array(60).fill(50))), 'too slow');
  assert.equal(verdict(frameStats(Array(60).fill(1000 / 30)), 30), 'smooth');
});

test('scenes come from the cue list once each, or one per family', () => {
  const a = { id: 'a', family: 'Fluid' },
    b = { id: 'b', family: 'Fluid' },
    c = { id: 'c', family: 'Glitch' };
  const byId = (id) => ({ a, b, c })[id] || null;
  assert.deepEqual(pickScenes('cues', { cues: [{ scene: 'b' }, { scene: 'x' }, { scene: 'b' }, { scene: 'a' }], sceneById: byId }), [b, a]);
  assert.deepEqual(pickScenes('families', { catalog: [a, b, c] }), [a, c]);
});

test('runBenchmark measures each scene and reports failures', async () => {
  let listener = null;
  const shown = [];
  const rows = await runBenchmark([{ id: 'ok', name: 'OK' }, { id: 'bad', name: 'Bad' }], {
    show: (scene) => {
      if (scene.id === 'bad') throw new Error('no WebGL');
      shown.push(scene.id);
    },
    listen: (fn) => {
      listener = fn;
      return () => (listener = null);
    },
    wait: async () => {
      for (let i = 0; i < 10 && listener; i++) listener(1000 / 60, 3);
    },
  });
  assert.deepEqual(shown, ['ok']);
  assert.equal(rows[0].frames, 10);
  assert.equal(rows[0].verdict, 'smooth');
  assert.equal(rows[1].verdict, 'failed: no WebGL');
  const csv = benchmarkCsv(rows, { width: 3840, height: 2160, graphics: 'Test, GPU' });
  assert.match(csv, /^# graphics: Test, GPU\nscene,family,width/);
  assert.match(csv, /\nOK,,3840,2160,60,16.7,16.7,0,10,3,smooth\n/);
});
