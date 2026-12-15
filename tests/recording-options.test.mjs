import assert from 'node:assert/strict';
import test from 'node:test';
import { RECORD_TYPES, contextClock, recordSize } from '../recording.js';
import { adaptScale, scaledSize } from '../perf-hud.js';
import { wrapLines } from '../master-fx.js';

test('recording size keeps the program aspect', () => {
  assert.deepEqual(recordSize({ width: 1280, height: 720 }, 'program'), [1280, 720]);
  assert.deepEqual(recordSize({ width: 1280, height: 720 }, '1080'), [1920, 1080]);
  assert.deepEqual(recordSize({ width: 1080, height: 1920 }, '720'), [406, 720]);
  assert.deepEqual(recordSize({ width: 1920, height: 1080 }, 'half'), [960, 540]);
  assert.ok(RECORD_TYPES.h264.every((t) => t.startsWith('video/')));
});

test('render scale and adaptive steps', () => {
  assert.deepEqual(scaledSize([1280, 720], 0.5), [640, 360]);
  assert.deepEqual(scaledSize([1920, 1080], 1), [1920, 1080]);
  assert.equal(adaptScale(1, 1, 30, 16.7), 0.9);
  assert.equal(adaptScale(0.5, 1, 30, 16.7), 0.5);
  assert.equal(adaptScale(0.8, 1, 5, 16.7), 0.9);
  assert.equal(adaptScale(1, 1, 5, 16.7), 1);
});

test('text wraps to width', () => {
  const ctx = { measureText: (s) => ({ width: s.length * 10 }) };
  assert.deepEqual(wrapLines(ctx, 'one two three four', 90), ['one two', 'three', 'four']);
  assert.deepEqual(wrapLines(ctx, 'a\nb', 90), ['a', 'b']);
});

test('the recording clock follows the audio processing clock, not a stale reading of it', () => {
  // The context runs 5 s ahead of the page clock; its readings arrive in 10 ms steps.
  const context = { currentTime: 0 };
  let page = 0;
  const seconds = contextClock(context, () => page);
  const read = (ms, stale = 0) => {
    page = ms;
    context.currentTime = 5 + ms / 1000 - stale;
    return seconds(ms);
  };
  assert.ok(Math.abs(read(1000) - 6) < 1e-9);
  // A reading that is one device buffer old does not pull the mapping back.
  assert.ok(Math.abs(read(1020, 0.01) - 6.02) < 1e-3);
  // A frame drawn a little earlier than "now" maps by its own time.
  assert.ok(Math.abs(seconds(1000) - 6) < 1e-3);
  // Slow drift between the clocks is followed in both directions.
  context.currentTime = 5.03 + 2;
  page = 2000;
  assert.ok(Math.abs(seconds(2000) - 7.03) < 1e-9);
  for (let ms = 2100; ms <= 32000; ms += 100) {
    page = ms;
    context.currentTime = 5 + ms / 1000;
    seconds(ms);
  }
  assert.ok(Math.abs(seconds(32000) - 37) < 1e-3);
  // After the context stood still (suspended device), the mapping is taken afresh.
  page = 40000;
  context.currentTime = 37.5;
  assert.ok(Math.abs(seconds(40000) - 37.5) < 1e-9);
});
