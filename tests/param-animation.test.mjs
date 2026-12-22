import test from 'node:test';
import assert from 'node:assert/strict';
import { ANIM_PRESETS, animId, animSettings, animValue, cleanAnimation, createAnimationClock, validateAnimations, MAX_ANIMATIONS } from '../param-animation.js';

const make = (extra) => cleanAnimation({ key: 'look.hue', mode: 'loop', ease: 'linear', unit: 's', duration: 2, from: 0, to: 1, start: 'free', lock: false, ...extra });

test('animations are cleaned, unique per control and limited', () => {
  assert.equal(cleanAnimation({ key: 'nope' }), null);
  assert.equal(cleanAnimation({ scene: 'user-a', key: 'look.hue' }), null);
  assert.equal(cleanAnimation({ scene: 'user-a', key: 'layer-x/engine.at', axis: 1, duration: -4 }).duration, 0.1);
  assert.equal(validateAnimations([make(), make(), make({ key: 'look.blur' }), null]).length, 2);
  assert.equal(validateAnimations(Array.from({ length: 90 }, (_, i) => make({ key: 'fx.k' + i }))).length, MAX_ANIMATIONS);
  assert.deepEqual(validateAnimations('x'), []);
  for (const [, , s] of ANIM_PRESETS) assert.deepEqual(animSettings(s), s);
});

test('each mode moves as named, inside its range', () => {
  assert.equal(animValue(make(), 0.25), 0.25);
  assert.equal(animValue(make(), 1.25), 0.25);
  assert.equal(animValue(make({ mode: 'pingpong' }), 1.25), 0.75);
  assert.equal(animValue(make({ mode: 'once' }), 5), 1);
  assert.equal(animValue(make({ from: 1, to: 0.5 }), 0.5), 0.75);
  assert.equal(animValue(make({ ease: 'steps' }), 0.3), 1 / 3);
  const r = make({ mode: 'random', from: 0.2, to: 0.6 });
  for (let i = 0; i < 50; i++) {
    const v = animValue(r, i / 7);
    assert.ok(v >= 0.2 && v <= 0.6);
  }
  const jump = make({ mode: 'random', ease: 'steps' });
  assert.equal(animValue(jump, 3.1), animValue(jump, 3.9));
  assert.notEqual(animValue(jump, 3.1), animValue(jump, 4.1));
  assert.ok(Math.abs(animValue(r, 2.9999999) - animValue(r, 3)) < 1e-4, 'glides have no jump');
});

test('free runs at once, cue waits for a cue and restarts on the next', () => {
  const clock = createAnimationClock();
  const free = make(),
    cue = make({ key: 'look.blur', start: 'cue', mode: 'once' });
  const at = (s) => Object.fromEntries(clock.tick([free, cue], s, s * 2).map((r) => [r.anim.key, r]));
  assert.deepEqual(Object.keys(at(10)), ['look.hue']);
  assert.equal(at(11)['look.hue'].value, 0.5);
  clock.cue();
  assert.equal(at(12)['look.blur'].value, 0);
  assert.equal(at(13)['look.blur'].value, 0.5);
  assert.deepEqual([at(20)['look.blur'].value, at(20)['look.blur'].running], [1, false]);
  clock.cue();
  assert.equal(at(21)['look.blur'].value, 0);
  assert.equal(clock.tick([{ ...cue, on: false }], 22, 44).length, 0);
  assert.equal(clock.tick([cue], 23, 46).length, 0, 'switched off and on: waits again');
  clock.play(animId(cue));
  assert.equal(clock.tick([cue], 24, 48)[0].value, 0);
});

test('a locked animation takes its phase from the beat count', () => {
  const clock = createAnimationClock();
  const a = make({ unit: 'beats', duration: 4, lock: true });
  assert.equal(clock.tick([a], 0, 7)[0].value, 0.75);
  const b = make({ unit: 'beats', duration: 4 });
  assert.equal(createAnimationClock().tick([b], 0, 7)[0].value, 0);
});
