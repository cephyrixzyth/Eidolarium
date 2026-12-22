import test from 'node:test';
import assert from 'node:assert/strict';
import { blockFrames, ltcBlock, quarterBytes, rateOf } from '../timecode-out.js';
import { createLtcDecoder } from '../ltc.js';
import { addressOf, clockFromAddress, clockLabel, createChase, createQuarterFrameDecoder, createRateGuess, dayFrames, elapsedToFrame } from '../show-clock.js';

test('MIDI quarter frames read back at every rate, over drop-frame minutes and midnight', () => {
  for (const id of ['24', '25', '29.97', '30']) {
    const rate = rateOf(id);
    for (const from of ['00:00:59:20', '09:59:59:20', '23:59:59:20']) {
      const decoder = createQuarterFrameDecoder();
      const first = Math.ceil((elapsedToFrame(0, from, rate) * 4) / 8) * 8;
      const seen = [];
      for (let q = first; q < first + 160; q++) {
        const clock = decoder.read(quarterBytes(q % (dayFrames(rate) * 4), rate));
        if (clock) seen.push([q, clock]);
      }
      assert.equal(seen.length, 20, id);
      for (const [q, clock] of seen) {
        assert.equal(clock.rate, rate);
        // The decoder adds the two frames that sending took.
        assert.equal(clock.frame, ((q - 7) / 4 + 2) % dayFrames(rate), id + ' ' + clockLabel(clock));
      }
    }
  }
});

test('LTC blocks join without a seam and read back', () => {
  for (const id of ['24', '25', '29.97', '30']) {
    const rate = rateOf(id);
    const n = blockFrames(rate, 48000);
    let frame = elapsedToFrame(0, '00:00:58:00', rate);
    const decoder = createLtcDecoder(48000);
    const got = [];
    for (let b = 0; b < 10; b++) {
      const samples = ltcBlock(frame, n, rate, 48000);
      assert.equal(samples.length, (n * 48000) / rate.fps);
      got.push(...decoder.push(samples));
      frame += n;
    }
    const labels = got.map((f) => addressOf(clockFromAddress(f, f.fps)));
    assert.ok(got.length > 10 * n - 5, id + ': ' + got.length + ' of ' + 10 * n);
    assert.equal(got.at(-1).drop, !!rate.drop);
    const numbers = got.map((f) => clockFromAddress(f, rate.fps).frame);
    for (let i = 1; i < numbers.length; i++) assert.equal(numbers[i], numbers[i - 1] + 1, id + ' at ' + JSON.stringify(labels[i]));
  }
});

test('the frame numbers give the rate, however fast they arrive', () => {
  for (const [nominal, want] of [[24, 24], [25, 25], [30, 30]]) {
    const guess = createRateGuess();
    let rate;
    // Pitched up 8%: by speed alone, 25 fps would read as 27 and be taken for 30.
    for (let i = 0; i < nominal * 3; i++) rate = guess.rate({ frames: i % nominal }, nominal * 1.08);
    assert.equal(rate.fps, want);
  }
});

test('the chase measures the pitch and carries on through a dropout', () => {
  const chase = createChase();
  for (let t = 0; t <= 2000; t += 40) chase.feed(100 + (t / 1000) * 1.05, 1000 + t);
  assert.ok(Math.abs(chase.speed - 1.05) < 0.001);
  assert.ok(Math.abs(chase.coast(5000, 5) - (102.1 + 2.1)) < 0.01);
  assert.equal(chase.coast(9000, 5), null);
  // A relocate does not read as a wild speed.
  chase.feed(500, 3040);
  chase.feed(500.04, 3080);
  assert.ok(chase.speed < 1.2);
});
