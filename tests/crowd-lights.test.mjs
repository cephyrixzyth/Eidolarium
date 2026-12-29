import assert from 'node:assert/strict';
import test from 'node:test';
import { PHONE_LOOKS, createPhoneLights, flashEvery, phoneColour, phoneOrder, usesPhoneLights, validatePhoneLights, withHit } from '../crowd-lights.js';
import { cleanSend, parseSendText, sendText } from '../show-control.js';

test('a damaged design is put right', () => {
  assert.equal(usesPhoneLights(validatePhoneLights(null)), false);
  const d = validatePhoneLights({ on: 1, look: 'laser', from: 'x', colours: ['red', '#FF0000', 5], blocks: [' Left ', '', 'Right'] });
  assert.deepEqual(d, { on: false, look: 'pulse', from: 'own', colours: ['#FF0000'], blocks: ['Left', 'Right'] });
});

test('no look flashes more than three times a second', () => {
  assert.deepEqual([90, 180, 181, 360, 400].map(flashEvery), [1, 1, 2, 2, 4]);
  for (const [look] of PHONE_LOOKS)
    for (const bpm of [60, 128, 175, 240, 400]) {
      const design = validatePhoneLights({ look, colours: ['#ffffff', '#000000'] });
      const light = Array.from({ length: 4000 }, (_, i) => phoneColour(design, { beats: ((i / 400) * bpm) / 60, bpm, place: 0.4, seed: 0.4 })[1]);
      // Rises by more than a quarter of full light, counted over ten seconds.
      let low = light[0],
        rising = false,
        count = 0;
      for (const v of light) {
        if (!rising && v - low > 64) {
          count++;
          rising = true;
        }
        if (rising && v < low + 32) rising = false;
        if (!rising) low = Math.min(low, v);
      }
      assert.ok(count <= 31, look + ' at ' + bpm + ' BPM: ' + count + ' in ten seconds');
    }
});

test('phones agree, and their place in the room counts', () => {
  const wave = validatePhoneLights({ look: 'wave', colours: ['#ffffff'] });
  const at = (place, beats) => phoneColour(wave, { beats, bpm: 120, place })[0];
  assert.ok(at(0, 0) > 200 && at(0.5, 0) < 40, 'the wave starts at the first block');
  assert.ok(at(0.5, 2) > 200 && at(0, 2) < 40, 'and is in the middle half a bar later');
  const halves = validatePhoneLights({ look: 'halves', colours: ['#ff0000', '#0000ff'] });
  assert.deepEqual([0.1, 0.9].map((place) => phoneColour(halves, { beats: 0, bpm: 120, place })), [[255, 0, 0], [0, 0, 255]]);
  assert.deepEqual([0.1, 0.9].map((place) => phoneColour(halves, { beats: 1, bpm: 120, place })), [[0, 0, 255], [255, 0, 0]]);
  assert.deepEqual(withHit([0, 0, 0], '#ffffff', 0), [255, 255, 255]);
  assert.deepEqual(withHit([9, 9, 9], '#ffffff', 2), [9, 9, 9]);
});

test('what a cue can tell the phones', () => {
  assert.deepEqual(phoneOrder('off'), { set: { on: false } });
  assert.deepEqual(phoneOrder('Wave #FF0000 #00ff00'), { set: { on: true, look: 'wave', colours: ['#ff0000', '#00ff00'], from: 'own' } });
  assert.deepEqual(phoneOrder('hit'), { hit: '#ffffff' });
  assert.deepEqual(phoneOrder('picture'), { set: { on: true, from: 'picture' } });
  for (const bad of ['', 'laser', 'wave red', 'off now']) assert.equal(phoneOrder(bad), null, bad);
  const send = parseSendText('phones wave #ff0000');
  assert.equal(sendText(cleanSend(send)), 'phones wave #ff0000');
  assert.throws(() => parseSendText('phones laser'));
});

test('the launcher hears of changes, not of every frame', () => {
  const sent = [];
  let design = validatePhoneLights({ on: true }),
    bpm = 120,
    shift = 0,
    level = 1;
  const lights = createPhoneLights({ order: (o) => sent.push(o), design: () => design, beat: (now) => ({ beats: (now / 60000) * bpm + shift, bpm, perBar: 4 }), level: () => level });
  const run = (from, to) => {
    for (let now = from; now < to; now += 16) lights.tick(now);
  };
  run(0, 5000);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].show.look, 'pulse');
  shift = 0.5; // somebody tapped
  run(5000, 6000);
  assert.equal(sent.length, 2);
  level = 0; // blackout
  run(6000, 7000);
  assert.equal(sent.at(-1).show.level, 0);
  design = validatePhoneLights({ on: false });
  run(7000, 30000);
  assert.equal(sent.length, 4);
  assert.equal(sent.at(-1).show, null);
  assert.equal(lights.hit('#ffffff', 30000), true);
  assert.equal(lights.hit('#ffffff', 30200), false);
});
