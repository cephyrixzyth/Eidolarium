import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { cleanOptions, createSequencePlayer, mixFrame, openSequence, readOrder, readSequenceHeader } from '../light-sequence.js';
import { parseSendText, sendText } from '../show-control.js';

// 40 frames of 25 ms with 12 channels: six from the first on at 5 × the frame, and six
// from the 601st on at 255 less the frame. Made with the reference zstd and zlib.
const ZSTD = fs.readFileSync(new URL('./fixtures/light-sequence.fseq', import.meta.url));
const ZLIB = Buffer.from('UFNFUWQAAAIgAAwAAAAoAAAAGQACBAIABwAAAAAAAAAAAAAANAAAAAoAAABXAAAAHgAAADYAAAAAAAAAAAAAAAAAAAYAAFgCAAYAABcAbWZDOlxzb25nc1xCZWxscy5tcDMAAHicHcErFoAgAAAwioVisVgoFAv3vxkK/nhsC2H6WfiIvKw8bNzsdBKNzMXBSaEyACM4P/14nB3BKRKCAAAAwD9RLBaKhWKhUCwWC8VioVAoFL6IB6DIpXbG3Q2Cvx8bvmz5ELKwYyZiYs9IzEDCmwM9R16ceJLScablQkPGg5w7BTdKrlTUrNAXnBl4nB3BqxWAIAAAwP0XoFgoFouFQrGwBAr+NuFxdyFMPwsfkZeVh42bnU6ikbk4OClUBkfBXB0=', 'base64');
const plain = (frames = 5, channels = 4) => {
  const b = Buffer.alloc(28 + frames * channels);
  b.write('PSEQ', 0);
  b.writeUInt16LE(28, 4);
  b[7] = 1;
  b.writeUInt16LE(28, 8);
  b.writeUInt32LE(channels, 10);
  b.writeUInt32LE(frames, 14);
  b[18] = 50;
  for (let i = 0; i < frames * channels; i++) b[28 + i] = i;
  return b;
};

test('packed files, their places and the song they were made for', async () => {
  for (const [name, bytes] of [['zstd', ZSTD], ['zlib', ZLIB]]) {
    const s = await openSequence(new Blob([bytes]));
    assert.deepEqual([s.channels, s.frames, s.step, s.seconds, s.media], [12, 40, 25, 1, 'Bells.mp3'], name);
    assert.deepEqual(s.spans, [{ start: 0, length: 6, index: 0 }, { start: 600, length: 6, index: 6 }]);
    assert.equal(s.frame(35), null, 'not read yet');
    for (const n of [35, 0, 9, 10, 29, 39]) {
      await s.ready(n);
      assert.deepEqual([...s.frame(n)], [...Array(6).fill(n * 5), ...Array(6).fill(255 - n)], name + ' frame ' + n);
    }
  }
});

test('plain files of version 1, also when cut short', async () => {
  const s = await openSequence(new Blob([plain()]));
  await s.ready(4);
  assert.deepEqual([...s.frame(4)], [16, 17, 18, 19]);
  assert.equal(readSequenceHeader(plain().subarray(0, 28 + 9)).frames, 2);
  assert.throws(() => readSequenceHeader(Buffer.from('RIFF' + 'x'.repeat(60))), /not a light sequence/);
  const three = plain();
  three[7] = 3;
  assert.throws(() => readSequenceHeader(three), /version 3/);
});

test('damage is told once and shows as nothing', async () => {
  const bad = Buffer.from(ZSTD);
  bad.fill(0x55, readSequenceHeader(bad).data);
  const errors = [],
    s = await openSequence(new Blob([bad]), { onError: (e) => errors.push(e) });
  await s.ready(0);
  assert.equal(s.frame(0), null);
  assert.ok(errors.length);
});

test('where the channels go', () => {
  const levels = Uint8Array.from([10, 20, 30, 40, 50, 60]),
    spans = [{ start: 0, length: 3, index: 0 }, { start: 600, length: 3, index: 3 }],
    out = new Map([[4, new Uint8Array(512).fill(25)]]);
  assert.equal(mixFrame(out, levels, spans, { universe: 4, size: 510 }), 6);
  assert.deepEqual([...out.get(4).subarray(0, 4)], [25, 25, 30, 25], 'the higher level counts');
  assert.deepEqual([...out.get(5).subarray(89, 94)], [0, 40, 50, 60, 0]);
  mixFrame(out, levels, spans, { universe: 4, size: 510, skip: 1, instead: true }, 0.5);
  assert.deepEqual([...out.get(4).subarray(0, 3)], [10, 15, 30], 'instead, at half level, without the first channel');
  assert.deepEqual(cleanOptions({ universe: -4, size: 900, repeat: 1 }), { universe: 0, size: 512, skip: 0, instead: false, repeat: false, offset: 0 });
});

test('playing against the clock', async () => {
  const show = await openSequence(new Blob([ZSTD]));
  let ended = 0;
  const p = createSequencePlayer({ onEnd: () => ended++ }),
    at = async (now) => {
      await show.ready(Math.min(39, Math.floor(now / 25) % 40));
      const u = new Map();
      p.mix(u, now);
      return u.get(1)?.[0];
    };
  p.options = { universe: 1, size: 510 };
  p.start(show, 0);
  assert.equal(await at(0), 0);
  assert.equal(await at(260), 50);
  assert.equal(await at(1001), undefined);
  assert.deepEqual([ended, p.playing], [1, false]);
  p.options = { universe: 1, size: 510, repeat: true };
  p.start(show, 0);
  assert.equal(await at(1260), 50);
  assert.equal(ended, 1);
});

test('a cue starts it by name', () => {
  const names = ['Jingle bells', 'Song 2'];
  assert.deepEqual(readOrder('jingle BELLS', names), { name: 'Jingle bells', from: 0 });
  assert.deepEqual(readOrder('Jingle bells 1:30', names), { name: 'Jingle bells', from: 90 });
  assert.deepEqual(readOrder('Song 2', names), { name: 'Song 2', from: 0 });
  assert.deepEqual(readOrder('off', names), { off: true });
  assert.equal(readOrder('Song 3', names), null);
  assert.equal(sendText(parseSendText('sequence Jingle bells 1:30')), 'sequence Jingle bells 1:30');
});
