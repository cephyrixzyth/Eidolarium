import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeskReader, readDeskEvent, reading, sanitizeMap, standardRows, universesOf } from '../desk-control.js';
import { createMoves, validateMoves } from '../control-moves.js';
import { peakHz, sixteenBands } from '../sound-send.js';
import { bridgeConfig } from '../bridge-client.js';

const desk = (...levels) => readDeskEvent({ universes: { 1: levels.map((v) => v.toString(16).padStart(2, '0')).join('') } });

test('desk channels move controls within their limits', () => {
  const rows = sanitizeMap([
    { from: 'dmx', universe: 1, channel: 1, to: 'look.dimmer', low: 20, high: 60 },
    { from: 'dmx', universe: 1, channel: 2, fine: true, to: 'macro.3' },
    { from: 'dmx', universe: 1, channel: 1, to: 'nonsense' },
  ]);
  assert.equal(rows.length, 2);
  const reader = createDeskReader();
  assert.deepEqual(reader.read(rows, desk(255, 128, 0)), [
    { type: 'set', target: 'look.dimmer', value: 0.6, normalized: true },
    { type: 'macro', index: 2, value: 32768 / 65535 },
  ]);
  assert.deepEqual(reader.read(rows, desk(255, 128, 0)), [], 'nothing moved');
  assert.deepEqual(reader.read(rows, desk(0, 128, 0)).map((c) => c.value), [0.2]);
  assert.equal(reading(rows[0], desk()), null);
});

test('a channel that is already up fires nothing; moving it does', () => {
  const rows = sanitizeMap(['cue', 'go', 'blackout', 'column'].map((to, i) => ({ from: 'dmx', universe: 1, channel: i + 1, to })));
  const reader = createDeskReader();
  assert.deepEqual(reader.read(rows, desk(4, 255, 255, 2)), []);
  assert.deepEqual(reader.read(rows, desk(0, 0, 0, 0)), [{ type: 'action', id: 'blackout', want: false }]);
  assert.deepEqual(reader.read(rows, desk(5, 200, 0, 3)), [{ type: 'cue', index: 4 }, { type: 'action', id: 'nextCue', want: undefined }, { type: 'clip', column: 2 }]);
});

test('trackers move controls by position', () => {
  const rows = sanitizeMap([{ from: 'tracker', tracker: '7', axis: 'z', near: 4, far: -4, to: 'control.hue' }]);
  const got = createDeskReader().read(rows, readDeskEvent({ trackers: { 7: [0, 0, -2] } }));
  assert.deepEqual(got, [{ type: 'set', target: 'control.hue', value: 0.75, normalized: true }]);
});

test('the standard layout and the universes asked for', () => {
  assert.equal(standardRows(3, 10).length, 16);
  assert.equal(standardRows(3, 510).length, 3);
  assert.deepEqual(universesOf(standardRows(3, 10)), [3]);
  assert.deepEqual(bridgeConfig({ 'desk.protocol': 'sacn' }, [3]).desk, { protocol: 'sacn', universes: [3], triggers: false, tracking: 'off', citp: false, hands: false, eyes: false });
});

test('records moves and plays them back in time', () => {
  let t = 1000;
  const played = [];
  const m = createMoves({ play: (c) => played.push(c), now: () => t });
  m.hear({ type: 'cue', index: 1 });
  m.record();
  for (const [at, cmd] of [
    [1100, { type: 'macro', index: 0, value: 0.1, source: 'osc' }],
    [1110, { type: 'macro', index: 0, value: 0.2, source: 'osc' }],
    [1200, { type: 'midi', bytes: [176, 7, 90] }],
    [1200, { type: 'snapshot' }],
  ]) {
    t = at;
    m.hear(cmd);
  }
  t = 1500;
  const take = m.stop('One');
  assert.deepEqual([take.length, take.events], [500, [[100, { type: 'macro', index: 0, value: 0.2 }], [200, { type: 'midi', bytes: [176, 7, 90] }]]]);
  m.start({ ...take, loop: true });
  t = 1650;
  m.tick();
  assert.equal(played.length, 1);
  t = 2020;
  m.tick();
  t = 2110;
  m.tick();
  assert.equal(played.length, 3, 'the loop starts again');
  m.halt();
  t = 3000;
  m.tick();
  assert.equal(played.length, 3);
  m.record();
  assert.equal(m.stop('Empty'), null);
  assert.deepEqual(validateMoves(JSON.parse(JSON.stringify([take]))), [take]);
  assert.deepEqual(validateMoves([{ ...take, id: '<b>' }, null, { id: take.id, events: 4 }]), []);
});

test('music for WLED', () => {
  const log = new Uint8Array(64);
  log[5] = 255;
  assert.deepEqual(sixteenBands(log).slice(0, 3), [0, 1, 0]);
  const bins = new Uint8Array(512);
  bins[10] = 9;
  assert.equal(peakHz(bins, 48000), 469);
});
