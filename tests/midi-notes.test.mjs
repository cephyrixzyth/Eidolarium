import test from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_COLOURS, NOTE_STYLES, cleanNotes, createNoteStore, createPressLog, drawNotes, keyPlaces, midiPress, noteLabel, notesBetween, readMidiFile } from '../midi-notes.js';
import { defaultOverlay, validateOverlays } from '../overlays.js';

const chunk = (name, bytes) => [...name].map((c) => c.charCodeAt(0)).concat([0, 0, bytes.length >> 8, bytes.length & 255], bytes);
const file = (division, ...tracks) => new Uint8Array([...chunk('MThd', [0, 1, 0, tracks.length, division >> 8, division & 255]), ...tracks.flatMap((t) => chunk('MTrk', t))]);

test('a MIDI file is read: tempo changes, running status, notes that never end', () => {
  const tempo = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0x60, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, 0, 0xff, 0x2f, 0]; // 120, then 60 bpm after a quarter
  const notes = [0, 0x90, 60, 100, 0x60, 60, 0, 0, 0x91, 64, 80, 0x81, 0x40, 0x81, 64, 0, 0, 0x90, 67, 1, 0x60, 0xff, 0x2f, 0];
  // 96 ticks a quarter: 0.5 s for the first one, then a second each. 0x81 0x40 is 192 ticks.
  assert.deepEqual(readMidiFile(file(96, tempo, notes)), [0, 50, 60, 100, 1, 50, 200, 64, 80, 1, 250, 100, 67, 1, 1]);
  // 25 frames of 40 ticks: a tick is a millisecond.
  assert.deepEqual(readMidiFile(file(0xe728, [0, 0x90, 60, 1, 0x83, 0x74, 0x80, 60, 0])), [0, 50, 60, 1, 0]);
  assert.throws(() => readMidiFile(new Uint8Array(20)), /not a MIDI file/);
  assert.throws(() => readMidiFile(file(96, tempo)), /no notes/);
  // Cut short or damaged: what could be read is kept, and nothing hangs.
  const whole = file(96, tempo, notes);
  for (let n = 14; n < whole.length; n++) {
    try {
      assert.equal(readMidiFile(whole.slice(0, n)).length % 5, 0);
    } catch (e) {
      assert.match(e.message, /MIDI file/);
    }
  }
});

test('saved notes are checked, and found by time', () => {
  const list = [0, 50, 60, 100, 0, 100, 50, 62, 100, 0];
  assert.deepEqual(cleanNotes([...list, 1, 1, 200, 1, 1, 5]), list);
  assert.deepEqual(cleanNotes('x'), []);
  assert.deepEqual(notesBetween(list, 0.6, 1), [{ n: 62, v: 100, c: 0, from: 1, to: 1.5 }]);
});

test('live notes: held, let go, and kept by the pedal', () => {
  const s = createNoteStore();
  assert.equal(s.hear([0x90, 60, 100], 1000), true);
  assert.deepEqual(s.recent(1500), [{ n: 60, v: 100, c: 0, from: -0.5, to: null }]);
  s.hear([0xb0, 64, 127], 1500);
  s.hear([0x90, 60, 0], 2000);
  assert.equal(s.recent(2500)[0].to, null, 'the pedal is down');
  s.hear([0xb0, 64, 0], 3000);
  assert.equal(s.recent(3500)[0].to, -0.5);
  assert.deepEqual(s.recent(9000, 3), []);
  s.hear([0x92, 40, 9], 9000);
  s.hear([0xb2, 123, 0], 9100);
  assert.equal(s.recent(9100)[1].to, 0);
  assert.equal(s.hear([0xb0, 7, 3], 9200), false);
});

test('a keyboard: seven white keys share the width, black ones lie between', () => {
  const keys = keyPlaces(60, 71);
  assert.equal([...keys.values()].filter((k) => !k.black).length, 7);
  assert.ok(Math.abs(keys.get(71).x + keys.get(71).w - 1) < 1e-9);
  assert.ok(keys.get(61).x > keys.get(60).x && keys.get(61).x < keys.get(62).x);
  assert.equal([...keyPlaces(61, 70).keys()][0], 60, 'starts with a white key');
  assert.deepEqual([60, 61, 21].map(noteLabel), ['C4', 'C♯4', 'A0']);
});

test('every style draws live and file notes without moving when there is nothing', () => {
  const calls = [];
  const ctx = new Proxy({ globalAlpha: 1 }, { get: (t, k) => (k in t ? t[k] : (...a) => calls.push([k, a])), set: (t, k, v) => ((t[k] = v), true) });
  const played = createNoteStore();
  played.hear([0x90, 60, 100], 0);
  for (const [style] of NOTE_STYLES)
    for (const [colours] of NOTE_COLOURS) {
      const [o] = validateOverlays([{ ...defaultOverlay('notes'), style, colours, labels: true, notes: [0, 100, 64, 90, 0], images: ['data:image/png;base64,AAAA'] }]);
      const box = { x: 500, y: 300, w: 1000, h: 600, color: '#ffffff', font: (px) => px + 'px x', picture: () => ({ naturalWidth: 10, naturalHeight: 10 }) };
      calls.length = 0;
      assert.equal(drawNotes(ctx, o, { ...box, played: played.recent(300), songTime: 0.5 }), true, style);
      assert.ok(calls.some(([k]) => /fill|stroke|draw/.test(k)), style);
      assert.ok(calls.every(([, a]) => a.every((v) => typeof v !== 'number' || Number.isFinite(v))), style + ' ' + colours);
      assert.equal(drawNotes(ctx, { ...o, notes: undefined }, { ...box, played: [], songTime: null }), false, style);
      assert.equal(ctx.globalAlpha, 1, style);
    }
});

test('both overlays are kept, without what does not belong to them', () => {
  for (const kind of ['notes', 'keys']) {
    const [o] = validateOverlays([defaultOverlay(kind)]);
    assert.deepEqual(validateOverlays([o]), [o]);
  }
  const [o] = validateOverlays([{ ...defaultOverlay('notes'), low: 60, high: 61, notes: [0, 1, 60, 1, 0], file: 'a.mid', follow: 'x', style: 'x' }]);
  assert.deepEqual([o.high, o.follow, o.style, o.file], [71, 'shown', 'rise', 'a.mid']);
});

test('pressed keys and turned knobs', () => {
  const log = createPressLog(2);
  log.add('A', 0);
  log.add('CC 1', 100, '10 %');
  log.add('CC 1', 500, '20 %');
  assert.deepEqual(log.recent(600, 2).map((e) => e.label + e.detail), ['A', 'CC 120 %']);
  log.add('B', 2100);
  assert.deepEqual(log.recent(2400, 2).map((e) => e.label), ['CC 1', 'B']);
  assert.deepEqual(midiPress([0x90, 60, 1]), ['C4', '']);
  assert.equal(midiPress([0x90, 60, 0]), null);
  assert.deepEqual(midiPress([0xb3, 7, 127]), ['CC 7', '100 %']);
});
