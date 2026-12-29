import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraws, entriesOf, guestEntries, pickEntry, readEntries, rollOut, sliceAt, sliceColour, slices } from '../prize-draw.js';
import { validateOverlays } from '../overlays.js';
import { parseSendText, sendText } from '../show-control.js';

const prize = (more) => validateOverlays([{ id: 'oabcdef12', kind: 'prize', ...more }])[0];

test('a list of names, some with more chances', () => {
  assert.deepEqual(readEntries('Ada\n\n Ben  x 3\nMax\nCleo*2\nx 4\nZero x 0'), [
    { key: 'Ada', name: 'Ada', weight: 1 },
    { key: 'Ben', name: 'Ben', weight: 3 },
    { key: 'Max', name: 'Max', weight: 1 },
    { key: 'Cleo', name: 'Cleo', weight: 2 },
    { key: 'x 4', name: 'x 4', weight: 1 },
  ]);
  assert.deepEqual(guestEntries({ id: 'r', entries: [[1, 'Ada'], [2, '']] }, false).map((e) => e.name), ['1', '2']);
  assert.deepEqual(guestEntries({ id: 'r', entries: [[1, 'Ada'], [2, '']] }, true).map((e) => e.name), ['1 · Ada', '2']);
});

test('everybody wins as often as their chances say', () => {
  const list = readEntries('Ada\nBen x 3\nCleo'),
    wins = [0, 0, 0];
  for (let i = 0; i < 50_000; i++) wins[pickEntry(list)]++;
  [1, 3, 1].forEach((w, i) => assert.ok(Math.abs(wins[i] / 50_000 - w / 5) < 0.015, String(wins)));
  assert.equal(pickEntry([]), -1);
  assert.equal(pickEntry(list, () => 0.999999999), 2);
});

test('the wheel comes to rest on the winner', () => {
  const o = prize({ entries: 'A\nB x 2\nC\nD', spins: 4 }),
    list = entriesOf(o);
  const told = [];
  const draws = createDraws({ onWin: (id, e) => told.push(e.name) });
  let now = 0,
    before = 0;
  for (let i = 0; i < 200; i++) {
    assert.equal(draws.spin(o, list, now), '');
    assert.equal(draws.tick(now + 3900), true);
    assert.equal(draws.spin(o, list, now + 100), '', 'a second press while it turns changes nothing');
    const start = draws.view(o.id, now);
    assert.ok(Math.abs(((start.at - before + 0.5) % 1) - 0.5) < 1e-9, 'it sets off from where it was');
    const near = draws.view(o.id, now + 3999.999);
    now += 4000;
    assert.equal(draws.tick(now), false);
    const v = draws.view(o.id, now);
    assert.equal(sliceAt(v.edges, v.at), v.winner);
    assert.equal(sliceAt(v.edges, near.at), v.winner, 'and does not jump at the end');
    assert.equal(v.entries[v.winner].name, told.at(-1));
    assert.equal(draws.latest, told.at(-1));
    before = v.at;
  }
  assert.equal(told.length, 200);
  assert.ok(new Set(told).size === 4);
  assert.match(createDraws().spin(o, [], 0), /Nobody is left/);
  assert.equal(rollOut(0), 0);
  assert.equal(rollOut(1), 1);
});

test('slices, colours and winners who leave the list', () => {
  assert.deepEqual(slices(readEntries('A\nB x 3')), [0, 0.25, 1]);
  assert.equal(sliceAt([0, 0.25, 1], -0.1), 1);
  for (let n = 2; n < 40; n++) for (let i = 0; i < n; i++) assert.notEqual(sliceColour(i, n), sliceColour((i + 1) % n, n), n + ' slices');
  assert.deepEqual(entriesOf(prize({ entries: 'A\nB', takeOut: true, gone: ['A'] })).map((e) => e.name), ['B']);
  assert.equal('gone' in prize({ entries: 'A\nB', gone: ['A'] }), false);
  assert.equal(prize({ spins: 900, style: 'odd' }).spins, 60);
});

test('a cue spins the wheel', () => {
  const send = parseSendText('overlay Big wheel spin');
  assert.deepEqual(send, { kind: 'overlay', name: 'Big wheel', on: true, spin: true });
  assert.equal(sendText(send), 'overlay Big wheel spin');
});
