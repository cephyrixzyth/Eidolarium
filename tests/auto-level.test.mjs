import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTO_BANDS, LEVELS_KEY, createAutoLevel, createLevelStore, createLoudness } from '../auto-level.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
// A song whose bands swing between two loudnesses twice a second.
function play(auto, mode, lo, hi, seconds, from = 0) {
  const seen = [];
  for (let i = 1; i <= seconds * 30; i++) {
    const t = from + i / 30,
      x = lo + (hi - lo) * (0.5 + 0.5 * Math.sin(t * Math.PI * 4));
    const signal = Object.fromEntries(AUTO_BANDS.map((b) => [b, x]));
    auto.apply(signal, mode, t);
    if (i > (seconds - 2) * 30) seen.push(signal.bass);
  }
  return [Math.min(...seen), Math.max(...seen)];
}

test('the loudness that is not exceeded most of the time', () => {
  const l = createLoudness();
  for (let i = 0; i < 1000; i++) l.add((i % 100) / 100, 0.01);
  assert.ok(Math.abs(l.at(0.5) - 0.5) < 0.05 && Math.abs(l.at(0.95) - 0.95) < 0.03);
  l.loosen(2);
  assert.ok(Math.abs(l.heard - 2) < 1e-6 && Math.abs(l.at(0.5) - 0.5) < 0.05);
});

test('quiet and loud songs end up alike', () => {
  const quiet = play(createAutoLevel({ store: createLevelStore(null) }), 'even', 0.02, 0.15, 10),
    loud = play(createAutoLevel({ store: createLevelStore(null) }), 'even', 0.1, 0.75, 10);
  assert.ok(quiet[1] > 0.85 && loud[1] > 0.85, quiet + ' ' + loud);
  assert.ok(Math.abs(quiet[1] - loud[1]) < 0.08);
  // By hand nothing changes.
  assert.deepEqual(play(createAutoLevel({ store: createLevelStore(null) }), 'off', 0.02, 0.15, 10).map((v) => Math.round(v * 100)), [2, 15]);
});

test('a song that stays loud moves more in full', () => {
  const even = play(createAutoLevel({ store: createLevelStore(null) }), 'even', 0.6, 0.8, 10),
    full = play(createAutoLevel({ store: createLevelStore(null) }), 'full', 0.6, 0.8, 10);
  assert.ok(even[1] - even[0] < 0.3);
  assert.ok(full[1] - full[0] > 0.45, full.join());
});

test('silence is not made louder, and room noise only so much', () => {
  const auto = createAutoLevel({ store: createLevelStore(null) });
  assert.ok(play(auto, 'full', 0, 0.01, 10)[1] <= 0.0101);
  assert.ok(play(auto, 'even', 0.013, 0.02, 10, 10)[1] <= 0.17);
});

test('a song that was heard before starts settled', () => {
  const storage = memory(),
    store = createLevelStore(storage);
  const auto = createAutoLevel({ store });
  auto.song('Quiet one');
  play(auto, 'even', 0.02, 0.15, 25);
  auto.song('Loud one');
  play(auto, 'even', 0.1, 0.8, 5, 25);
  auto.song('Quiet one');
  assert.equal(JSON.parse(storage.getItem(LEVELS_KEY)).length, 1, 'five seconds are too few to keep');
  const signal = { level: 0.15, bass: 0.15 };
  auto.apply(signal, 'even', 31);
  assert.ok(signal.bass > 0.8, String(signal.bass));
  storage.setItem(LEVELS_KEY, '[["x",[1]],7]');
  assert.equal(store.get('x'), null);
});

test('readers of the same moment get the same answer', () => {
  const auto = createAutoLevel({ store: createLevelStore(null) });
  play(auto, 'even', 0.02, 0.15, 5);
  const a = auto.apply({ level: 0.1, bass: 0.1 }, 'even', 9),
    b = auto.apply({ level: 0.1, bass: 0.1 }, 'even', 9);
  assert.equal(a.bass, b.bass);
});
