import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanBinding, shapeInput, echoInput, createTakeover, sourceValue, createEdge, isContinuous, isShaped, createEndless, finePair, knobSteps } from '../modulation.js';
import { sanitizePerformance, describeSource } from '../performance-model.js';

test('plain bindings stay plain; shaping fields are kept and clamped', () => {
  assert.deepEqual(cleanBinding({ source: 'cc:1:7', target: 'a' }), { source: 'cc:1:7', target: 'a' });
  assert.deepEqual(cleanBinding({ source: 'cc:1:7', target: 'a', lo: -1, hi: 0.5, invert: true, takeover: 'pickup', curve: 'x*x' }), {
    source: 'cc:1:7', target: 'a', hi: 0.5, invert: true, takeover: 'pickup', curve: 'x*x',
  });
  assert.equal(cleanBinding({ source: 'cc:1:7', target: 'a', curve: 'alert(1)' }).curve, undefined);
  assert.equal(isShaped({ source: 's', target: 't' }), false);
  assert.equal(isShaped({ source: 's', target: 't', invert: true }), true);
});

test('shapeInput applies invert, curve and range; echoInput reverses it', () => {
  const b = { lo: 0.2, hi: 0.6 };
  assert.equal(shapeInput(b, 0), 0.2);
  assert.ok(Math.abs(shapeInput(b, 1) - 0.6) < 1e-9);
  assert.ok(Math.abs(shapeInput({ invert: true }, 0.25) - 0.75) < 1e-9);
  assert.ok(Math.abs(shapeInput({ curve: 'x*x' }, 0.5) - 0.25) < 1e-9);
  assert.ok(Math.abs(echoInput(b, 0.4) - 0.5) < 1e-9);
  assert.ok(Math.abs(echoInput({ invert: true }, 0.25) - 0.75) < 1e-9);
  assert.ok(Math.abs(shapeInput({ lo: 0.9, hi: 0.1 }, 1) - 0.1) < 1e-9, 'a reversed range works');
});

test('pickup waits until the knob reaches the control, then follows', () => {
  const t = createTakeover(0.04);
  assert.equal(t.accept('k', 0.1, 0.8), false);
  assert.equal(t.accept('k', 0.5, 0.8), false);
  assert.equal(t.accept('k', 0.9, 0.8), true, 'crossing the control position catches it');
  assert.equal(t.accept('k', 0.95, 0.9), true, 'then it follows');
  // The control moved on screen: the catch drops until the knob comes back.
  assert.equal(t.accept('k', 0.2, 0.4), false);
  assert.equal(t.accept('k', 0.39, 0.4), true);
});

test('continuous sources read audio, LFOs and the beat', () => {
  assert.equal(sourceValue('audio:bass', { audio: { bass: 0.7 } }), 0.7);
  assert.equal(sourceValue('audio:bass', {}), 0);
  const lfos = [{ on: true, shape: 'saw', sync: '0', rate: 1, depth: 1 }, { shape: 'audio-mid' }];
  const v = sourceValue('lfo:1', { lfos, seconds: 0.25 });
  assert.ok(v >= 0 && v <= 1);
  assert.equal(sourceValue('lfo:2', { lfos, audio: { mid: 0.4 } }), 0.4);
  assert.equal(sourceValue('beat:beat', { beats: 5.25 }), 0.25);
  assert.equal(sourceValue('beat:bar', { beats: 6, beatsPerBar: 4 }), 0.5);
  assert.ok(isContinuous('audio:hit') && !isContinuous('cc:1:1'));
  assert.equal(describeSource('audio:hit'), 'Beat hits');
});

test('endless knobs count steps, and slow turns still move a coarse control', () => {
  assert.deepEqual([1, 5, 127, 123].map((v) => knobSteps('twos', v)), [1, 5, -1, -5]);
  assert.deepEqual([1, 5, 65, 69, 64].map((v) => knobSteps('sign', v)), [1, 5, -1, -5, 0]);
  assert.deepEqual([65, 69, 63, 64].map((v) => knobSteps('offset', v)), [1, 5, -1, 0]);
  assert.equal(finePair('cc:3:39'), 'cc:3:7');
  assert.equal(finePair('cc:3:7'), '');
  assert.equal(finePair('note:3:39'), '');
  const knob = createEndless();
  // A control with ten steps rounds every 1% turn away; the knob keeps count.
  let shown = 0.5;
  for (let i = 0; i < 6; i++) {
    shown = Math.round(knob.turn('k', {}, 1, shown) * 10) / 10;
    knob.landed('k', shown);
  }
  assert.equal(shown, 0.6);
  assert.ok(Math.abs(knob.turn('k', {}, 1, 0.2) - 0.21) < 1e-9, 'moved on screen: goes on from there');
  assert.equal(knob.turn('j', { lo: 0.2, hi: 0.6 }, 90, 0.5), 0.6);
  assert.ok(Math.abs(knob.turn('i', { invert: true, turn: 5 }, 1, 0.5) - 0.45) < 1e-9);
  assert.deepEqual(cleanBinding({ source: 'cc:1:7', target: 'a', knob: 'twos', turn: 5 }), { source: 'cc:1:7', target: 'a', knob: 'twos', turn: 5 });
  assert.deepEqual(cleanBinding({ source: 'cc:1:70', target: 'a', knob: 'fine' }), { source: 'cc:1:70', target: 'a' });
  assert.deepEqual(cleanBinding({ source: 'key:KeyA', target: 'a', knob: 'twos' }), { source: 'key:KeyA', target: 'a' });
});

test('edges fire once per rise above the middle', () => {
  const e = createEdge();
  assert.deepEqual([0.2, 0.6, 0.9, 0.4, 0.3, 0.7].map((v) => e('x', v)), [false, true, false, false, false, true]);
});

test('stored bindings keep shaping, and an audio band can drive several controls', () => {
  const p = sanitizePerformance({
    bindings: [
      { source: 'audio:bass', target: 'a', lo: 0.2 },
      { source: 'audio:bass', target: 'b' },
      { source: 'audio:bass', target: 'b' },
      { source: 'cc:1:7', target: 'c', takeover: 'pickup' },
      { source: 'cc:1:7', target: 'd' },
      { source: 'audio:nope', target: 'e' },
    ],
  });
  assert.deepEqual(p.bindings, [
    { source: 'audio:bass', target: 'a', lo: 0.2 },
    { source: 'audio:bass', target: 'b' },
    { source: 'cc:1:7', target: 'c', takeover: 'pickup' },
  ]);
});
