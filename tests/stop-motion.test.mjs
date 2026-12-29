import assert from 'node:assert/strict';
import test from 'node:test';
import { createTakes, lapsePlan, spell } from '../stop-motion.js';

function setup({ pictures = () => 'picture' } = {}) {
  let id = 0,
    time = 0,
    jobs = [];
  const kept = new Map();
  const store = {
    keys: async () => [...kept.keys()],
    get: async (k) => kept.get(k),
    add: async (b) => (kept.set(++id, b), id),
    remove: async (k) => kept.delete(k),
    clear: async () => kept.clear(),
  };
  const takes = createTakes({ store, grab: async () => pictures(time), now: () => time, later: (fn, ms) => (jobs.push({ fn, at: time + ms }), jobs.at(-1)), cancel: (j) => (jobs = jobs.filter((x) => x !== j)) });
  // Runs the clock forward, letting every promise settle in between.
  const settle = () => new Promise((r) => setImmediate(r));
  const pass = async (seconds) => {
    const end = time + seconds * 1000;
    for (await settle(); ; await settle()) {
      const next = jobs.sort((a, b) => a.at - b.at)[0];
      if (!next || next.at > end) break;
      jobs.shift();
      time = Math.max(time, next.at);
      next.fn();
    }
    time = end;
  };
  return { takes, kept, pass, sleep: (s) => (time += s * 1000) };
}

test('pictures by hand, taken out again and cleared', async () => {
  const { takes, kept } = setup();
  await Promise.all([takes.shoot(), takes.shoot(), takes.shoot()]);
  assert.deepEqual(takes.keys, [1, 2, 3]);
  await takes.remove(2);
  assert.deepEqual(takes.keys, [1, 3]);
  await takes.clear();
  assert.equal(kept.size, 0);
  assert.equal(await setup({ pictures: () => null }).takes.shoot(), false, 'no live video, no picture');
});

test('a time-lapse takes its pictures by the clock and then stops', async () => {
  const { takes, pass, sleep } = setup();
  takes.start({ every: 10, count: 5 });
  await pass(9);
  assert.equal(takes.keys.length, 1, 'the first at once');
  await pass(12);
  assert.equal(takes.keys.length, 3);
  assert.equal(takes.lapse.left, 2);
  // The computer slept: one picture now, not a burst to catch up.
  sleep(300);
  await pass(1);
  assert.equal(takes.keys.length, 4);
  await pass(30);
  assert.equal(takes.keys.length, 5);
  assert.equal(takes.lapse, null);
});

test('while the live video is off it waits, and says so', async () => {
  const { takes, pass } = setup({ pictures: (t) => (t < 25000 ? null : 'picture') });
  takes.start({ every: 10, count: 2 });
  await pass(21);
  assert.equal(takes.lapse.missed, 3);
  await pass(30);
  assert.equal(takes.keys.length, 2);
});

test('the plan in words', () => {
  assert.deepEqual(lapsePlan({ every: 5, count: 121, fps: 12.1 }), { takes: 600, plays: 10 });
  assert.equal(spell(4.26), '4.3 s');
  assert.equal(spell(75), '1 min 15 s');
  assert.equal(spell(600), '10 min');
  assert.equal(spell(5400), '1 h 30 min');
});
