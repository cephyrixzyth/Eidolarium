import test from 'node:test';
import assert from 'node:assert/strict';
import { createFollower, createStandby, peerText } from '../linked-studios.js';

function fakeStudio(over = {}) {
  const calls = [];
  const state = { show: 'A', cueIndex: 0, sceneId: 's', playing: true, blackout: false, frozen: false, controls: { 'look.dimmer': 1 }, ...over };
  return {
    calls,
    state: () => state,
    takeCue: (i) => (calls.push('cue ' + i), (state.cueIndex = i), ''),
    takeScene: (id) => (calls.push('scene ' + id), (state.sceneId = id), (state.cueIndex = -1), ''),
    toggle: (k) => (calls.push('toggle ' + k), (state[k] = !state[k])),
    setControl: (id, v) => (calls.push(id + '=' + v), (state.controls[id] = v)),
    setMacro: (i, v) => calls.push('macro ' + i + '=' + v),
    setTempo: (b) => calls.push('bpm ' + b),
  };
}
const lead = (over) => ({ show: 'A', cueIndex: 0, sceneId: 's', playing: true, blackout: false, frozen: false, controls: { 'look.dimmer': 1 }, ...over });

test('a follower copies only what differs', () => {
  const studio = fakeStudio();
  const f = createFollower({ studio, now: () => 0 });
  assert.equal(f.follow(lead()), '');
  assert.deepEqual(studio.calls, []);
  f.follow(lead({ cueIndex: 2, blackout: true, controls: { 'look.dimmer': 0.5 }, bpm: 128 }));
  assert.deepEqual(studio.calls, ['cue 2', 'toggle blackout', 'look.dimmer=0.5', 'bpm 128']);
  f.follow(lead({ cueIndex: 2, blackout: true, controls: { 'look.dimmer': 0.5 }, bpm: 128 }));
  assert.equal(studio.calls.length, 4);
});

test('a follower that is a moment ahead is left alone, then put right', () => {
  const studio = fakeStudio();
  let t = 0;
  const f = createFollower({ studio, now: () => t });
  f.follow(lead());
  studio.state().cueIndex = 1; // its own timer went first
  t = 100;
  f.follow(lead());
  assert.deepEqual(studio.calls, []);
  t = 3500;
  f.follow(lead());
  assert.deepEqual(studio.calls, ['cue 0']);
});

test('another show is reported and its cues are not taken', () => {
  const studio = fakeStudio();
  const f = createFollower({ studio, now: () => 0 });
  assert.match(f.follow(lead({ show: 'B', cueIndex: 3, blackout: true })), /another show/);
  assert.deepEqual(studio.calls, ['toggle blackout']);
});

test('without cues the scene is followed', () => {
  const studio = fakeStudio();
  createFollower({ studio, now: () => 0 }).follow(lead({ cueIndex: -1, sceneId: 'other' }));
  assert.deepEqual(studio.calls, ['scene other']);
});

test('a backup takes over once, and stays in charge until told', () => {
  let t = 0;
  const s = createStandby({ now: () => t });
  s.configure('backup', 5);
  assert.ok(s.dark);
  t = 20_000;
  assert.equal(s.tick(), false, 'a lead that was never there gets a minute');
  s.heard();
  t = 24_000;
  assert.equal(s.tick(), false);
  t = 25_100;
  assert.equal(s.tick(), true);
  assert.equal(s.tick(), false);
  assert.ok(!s.dark && !s.listening);
  s.heard();
  assert.ok(!s.dark, 'the lead coming back does not darken it');
  s.standBy();
  assert.ok(s.dark && s.listening);
  s.configure('follow', 5);
  assert.ok(!s.dark && s.listening);
});

test('a backup whose own page stood still reads its messages before it judges', () => {
  let t = 0;
  const s = createStandby({ now: () => t });
  s.configure('backup', 3);
  s.heard();
  t = 500;
  assert.equal(s.tick(), false);
  t = 6000;
  assert.equal(s.tick(), false, 'the page stood still: look again first');
  s.heard();
  t = 6100;
  assert.equal(s.tick(), false);
  t = 12_000;
  assert.equal(s.tick(), false);
  t = 18_000;
  assert.equal(s.tick(), true, 'a slow page still takes over');
});

test('what the lead reads about the others', () => {
  assert.equal(peerText({ ok: false, error: 'No answer.' }), 'No answer.');
  assert.equal(peerText({ ok: true, role: 'backup', live: false, show: 'Gala', cueIndex: 2 }), 'Backup, standing by · Gala · cue 3');
  assert.equal(peerText({ ok: true, role: 'follow', show: 'Gala', cueIndex: -1, scene: 'Prism' }), 'Following · Gala · Prism');
});
