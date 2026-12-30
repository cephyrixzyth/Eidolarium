import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraUnits, createCameraReader, decodableKinds, fitWidth } from '../camera-decode.js';

function answer(kind, codec, units) {
  const parts = units.map(({ seq, key, data }) => {
    const b = Buffer.alloc(9);
    b.writeUInt32BE(seq, 0);
    b[4] = key ? 1 : 0;
    b.writeUInt32BE(data.length, 5);
    return Buffer.concat([b, Buffer.from(data)]);
  });
  return new Response(Buffer.concat(parts), { headers: { 'X-Frame-Format': kind, 'X-Frame-Codec': codec, 'X-Frame-Seq': String(units.at(-1).seq) } });
}
const unit = (seq, key = false) => ({ seq, key, data: [seq] });

test('an answer is taken apart, and one cut short is refused', async () => {
  const buffer = await answer('H264', 'x', [unit(7, true), unit(8)]).arrayBuffer();
  assert.deepEqual(cameraUnits(buffer).map((u) => [u.seq, u.key, [...u.data]]), [[7, true, [7]], [8, false, [8]]]);
  assert.throws(() => cameraUnits(buffer.slice(0, -1)));
});

test('wide pictures are made smaller', () => {
  assert.deepEqual(fitWidth(1280, 720), { width: 1280, height: 720 });
  assert.deepEqual(fitWidth(3840, 2160), { width: 1920, height: 1080 });
});

test('decoding begins at a key picture, starts over after a fault, and gives up on a kind that never works', async (t) => {
  let broken = false,
    open = 0;
  const closed = [];
  class Decoder {
    static isConfigSupported = async ({ codec }) => ({ supported: codec.startsWith('avc1') && codec !== 'avc1.bad' });
    state = 'unconfigured';
    constructor(init) {
      Object.assign(this, init);
      open++;
    }
    configure() {
      this.state = 'configured';
    }
    decode(chunk) {
      if (broken) return void setTimeout(() => this.error(new Error('no')), 1);
      const seq = chunk.timestamp / 1000;
      setTimeout(() => this.output({ displayWidth: 640, displayHeight: 360, seq, close: () => closed.push(seq) }), 1);
    }
    close() {
      this.state = 'closed';
      open--;
    }
  }
  Object.assign(globalThis, { VideoDecoder: Decoder, EncodedVideoChunk: class { constructor(x) { Object.assign(this, x); } }, createImageBitmap: async () => ({ width: 320, height: 180, close() {} }) });
  t.after(() => ['VideoDecoder', 'EncodedVideoChunk', 'createImageBitmap'].forEach((k) => delete globalThis[k]));
  assert.deepEqual(await decodableKinds(), ['JPEG', 'H264']);
  const r = await createCameraReader();
  assert.equal(r.query(), '&coded=JPEG,H264');
  assert.equal(await r.decode(answer('H264', 'avc1.1', [unit(5)])), null);
  assert.equal(r.after(5), 0, 'asks for the key picture');
  let got = await r.decode(answer('H264', 'avc1.1', [unit(4, true)]));
  assert.deepEqual([got.seq, got.picture.seq, got.width], [4, 4, 640]);
  assert.equal(r.after(4), 4);
  got = await r.decode(answer('H264', 'avc1.1', [unit(5)]));
  assert.equal(got.picture.seq, 5);
  assert.equal((await r.decode(answer('JPEG', '', [unit(6)]))).width, 320);
  broken = true;
  for (let i = 0; i < 3; i++) {
    assert.equal(await r.decode(answer('H264', 'avc1.1', [unit(7, true)])), null);
    assert.equal(r.after(7), 0);
  }
  assert.equal(r.query(), '&coded=JPEG');
  r.close();
  assert.equal(open, 0);
  broken = false;
  const other = await createCameraReader();
  assert.equal(await other.decode(answer('H264', 'avc1.bad', [unit(1, true)])), null);
  assert.equal(other.query(), '&coded=JPEG', 'this very stream cannot be decoded');
});
