import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSendText, sendText, oscArgs, midiBytes, followTarget, createRehearsal, cleanSend } from '../show-control.js';
import { readCueOptions } from '../cue-timing.js';
import { jumpNavigation, startNavigation } from '../cue-navigation.js';

test('send text round-trips for OSC, MIDI and web requests', () => {
  const osc = parseSendText('/lights/go 1 0.5 "intro scene" @192.168.1.20:8000');
  assert.deepEqual(osc, { kind: 'osc', address: '/lights/go', args: '1 0.5 "intro scene"', host: '192.168.1.20', port: 8000 });
  assert.equal(sendText(osc), '/lights/go 1 0.5 "intro scene" @192.168.1.20:8000');
  assert.deepEqual(parseSendText('/qlab/go'), { kind: 'osc', address: '/qlab/go' });
  assert.deepEqual(parseSendText('cc 2 20 64'), { kind: 'midi', type: 'cc', channel: 2, number: 20, value: 64 });
  assert.deepEqual(parseSendText('note 10 36'), { kind: 'midi', type: 'note', channel: 10, number: 36, value: 127 });
  assert.deepEqual(parseSendText('POST https://example.com/hook?a=1'), { kind: 'http', method: 'POST', url: 'https://example.com/hook?a=1' });
  assert.equal(sendText(parseSendText('http://10.0.0.5/scene/3')), 'http://10.0.0.5/scene/3');
  assert.equal(parseSendText('  '), null);
  assert.throws(() => parseSendText('hello'));
  assert.throws(() => parseSendText('/bad*addr 1'));
  assert.throws(() => parseSendText('note 17 60'));
  assert.throws(() => cleanSend({ kind: 'http', url: 'file:///etc/passwd' }));
});

test('OSC arguments are typed as they read; MIDI bytes carry the channel', () => {
  assert.deepEqual(oscArgs('1 -2 0.5 .25 true "a b" word'), [1, -2, { float: 0.5 }, { float: 0.25 }, 1, 'a b', 'word']);
  assert.deepEqual(midiBytes({ type: 'note', channel: 10, number: 36, value: 100 }), [0x99, 36, 100]);
  assert.deepEqual(midiBytes({ type: 'cc', channel: 1, number: 7, value: 0 }), [0xb0, 7, 0]);
});

test('cues keep their sends, trigger-only flag and jump', () => {
  const c = readCueOptions({ sends: [{ kind: 'osc', address: '/go' }], keepLook: true, jump: 0 });
  assert.deepEqual(c, { sends: [{ kind: 'osc', address: '/go' }], keepLook: true, jump: 0 });
  assert.deepEqual(readCueOptions({ keepLook: false, sends: [] }), {});
  assert.throws(() => readCueOptions({ jump: -1 }));
  assert.throws(() => readCueOptions({ sends: [1, 2, 3, 4, 5] }));
  assert.equal(followTarget({ jump: 2 }, 3), 2);
  assert.equal(followTarget({ jump: 5 }, 3), null, 'a jump past the end of the list is ignored');
  assert.equal(followTarget({}, 3), null);
  const nav = jumpNavigation({ ...startNavigation(3), past: [1, 2] }, 0);
  assert.deepEqual(nav, { current: 0, past: [1, 2, 3], future: [], visited: [3, 0] });
});

test('the rehearsal log measures lateness against the plan and lists missed cues', () => {
  const r = createRehearsal();
  r.take(0, 'Intro', 1000, 'go', 10, 2);
  r.take(1, 'Verse', 13500, 'timer', 20, 0); // planned at 12 s, taken at 12.5 s
  r.take(3, 'Drop', 33500, 'go', null); // cue 3 was skipped
  r.take(4, 'Outro', 90000, 'go', 10); // after a Go-only cue: no plan
  assert.deepEqual(
    r.rows.map((x) => [x.cue, x.how, x.late]),
    [[1, 'go', 0], [2, 'timer', 0.5], [3, 'missed', null], [4, 'go', 0], [5, 'go', null]],
  );
  assert.equal(r.problems(1).length, 1);
  assert.equal(r.problems(0.25).length, 2);
  assert.match(r.csv(), /^cue,label,taken_at_s,planned_at_s,late_s,how\n1,"Intro",0,0,0,go\n2,"Verse",12.5,12,0.5,timer\n/);
  r.reset();
  assert.equal(r.rows.length, 0);
});
