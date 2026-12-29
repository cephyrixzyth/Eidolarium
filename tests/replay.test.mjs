import test from 'node:test';
import assert from 'node:assert/strict';
import { createReplaySink } from '../replay.js';

const tracks = { video: { codec: 'V_VP8', width: 64, height: 36 }, audio: { channels: 2, sampleRate: 48000 } };
test('keeps the last seconds from a key picture on, and forgets the rest', async () => {
  const sink = createReplaySink(10000, tracks);
  assert.equal(sink.cut(), null);
  for (let t = 0; t <= 60000; t += 100) {
    sink.addVideo(new Uint8Array(50), t * 1000, t % 2000 === 0);
    sink.addAudio(new Uint8Array(10), t * 1000);
  }
  assert.ok(sink.held >= 10000 && sink.held <= 12000, String(sink.held));
  const all = sink.cut(),
    short = sink.cut(3000);
  assert.ok(all.size > short.size);
  // About 10 seconds of pictures and sound, not 60.
  assert.ok(all.size < 13 * 10 * 80, String(all.size));
  // Saving does not use it up.
  assert.equal(sink.cut().size, all.size);
});
test('starts at the first key picture while there is less than asked', () => {
  const sink = createReplaySink(30000, { video: tracks.video });
  sink.addVideo(new Uint8Array(5), 0, true);
  sink.addVideo(new Uint8Array(5), 40000, false);
  assert.equal(sink.held, 40);
  assert.ok(sink.cut().size > 0);
});
