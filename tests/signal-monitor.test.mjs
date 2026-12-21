import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMidiRouter } from '../midi.js';
import { createSignalLog, describeMidi, describeOsc, midiKey, noteName } from '../signal-monitor.js';

test('MIDI messages read as words', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(describeMidi([0x99, 36, 100]), 'Note 36 (C2) on, velocity 100 · ch 10');
  assert.equal(describeMidi([0x90, 61, 0]), 'Note 61 (C#4) off · ch 1');
  assert.equal(describeMidi([0xb0, 7, 127]), 'CC 7 = 127 · ch 1');
  assert.equal(describeMidi([0xe2, 0, 64]), 'Pitch bend 0 · ch 3');
  assert.equal(describeMidi([0xc0, 5]), 'Program 5 · ch 1');
  assert.equal(describeMidi([0xf8]), 'Clock');
  assert.equal(describeMidi([0xf1, 0x23]), 'Timecode quarter frame');
});

test('OSC log entries say what they did', () => {
  assert.deepEqual(describeOsc({ address: '/eidolarium/go', args: [], command: 'action' }), { text: '/eidolarium/go', result: '→ action' });
  assert.match(describeOsc({ address: '/eidolarium/nope', args: ['1'], command: null }).result, /^no action/);
  assert.match(describeOsc({ address: '/live/tempo', args: ['120'], command: null }).result, /not a \/eidolarium address/);
});

test('repeats of one control fold into a line with a count, and the list is capped', () => {
  const log = createSignalLog({ limit: 3, merge: 250 });
  log.push('CC 7 = 1', 'not mapped', 0, midiKey([0xb0, 7, 1]));
  log.push('CC 7 = 2', 'not mapped', 100, midiKey([0xb0, 7, 2]));
  assert.equal(log.entries.length, 1);
  assert.deepEqual([log.entries[0].text, log.entries[0].count], ['CC 7 = 2', 2]);
  log.push('CC 7 = 3', 'not mapped', 500, midiKey([0xb0, 7, 3]));
  assert.equal(log.entries.length, 2, 'a pause starts a new line');
  for (let i = 0; i < 5; i++) log.push('n' + i, '', 1000 + i * 300);
  assert.equal(log.entries.length, 3);
  assert.equal(log.entries[0].text, 'n4');
  const before = log.revision;
  log.clear();
  assert.equal(log.entries.length, 0);
  assert.ok(log.revision > before);
});

test('the MIDI router reports what each message did', () => {
  const calls = [];
  const router = createMidiRouter({ setControl: (t, v) => calls.push([t, v]), nextCue: () => calls.push('next') });
  router.use({ intensity: { kind: 'cc', channel: 1, address: 7 }, nextCue: { kind: 'note', channel: 1, address: 36 } });
  assert.equal(router.receive([0xb0, 7, 127]), '→ Intensity 100%');
  assert.equal(router.receive([0x90, 36, 100]), '→ Next cue');
  assert.equal(router.receive([0x90, 36, 100]), 'Next cue (already held)', 'a held note fires once');
  assert.equal(router.receive([0x80, 36, 0]), 'Next cue (release)');
  assert.equal(router.receive([0xb0, 8, 1]), 'not mapped');
  assert.equal(router.receive([0xc0, 1]), 'not used by Eidolarium');
  router.learn('hue');
  assert.equal(router.receive([0x90, 40, 1]), 'Learn is waiting', 'a macro learns only from a CC');
  assert.equal(router.receive([0xb0, 9, 64]), 'learned for Hue');
  assert.deepEqual(calls, [['intensity', 1], 'next']);
});
