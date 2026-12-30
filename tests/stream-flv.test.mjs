import test from 'node:test';
import assert from 'node:assert/strict';
import { createFlv, flvTag, h264Codecs, openFlvEncoder } from '../stream-flv.js';

function read(block) {
  const out = [];
  for (let at = 0; at < block.length; ) {
    const size = (block[at + 1] << 16) | (block[at + 2] << 8) | block[at + 3];
    out.push({ type: block[at], ms: ((block[at + 4] << 16) | (block[at + 5] << 8) | block[at + 6]) + block[at + 7] * 2 ** 24, data: [...block.subarray(at + 11, at + 11 + size)] });
    assert.equal(new DataView(block.buffer, block.byteOffset).getUint32(at + 11 + size), size + 11);
    at += size + 15;
  }
  return out;
}

test('a tag keeps its time beyond four and a half hours', () => {
  const [tag] = read(flvTag(9, 0x1234567, [0x17, 1], Uint8Array.of(5, 6)));
  assert.deepEqual(tag, { type: 9, ms: 0x1234567, data: [0x17, 1, 5, 6] });
});

test('picture and sound leave in order of time, from the first key picture on', () => {
  const flv = createFlv();
  flv.videoConfig(Uint8Array.of(1));
  flv.audioConfig(Uint8Array.of(2));
  flv.addVideo(Uint8Array.of(9), 0, false);
  flv.addVideo(Uint8Array.of(10), 33000, true);
  flv.addVideo(Uint8Array.of(11), 66000, false);
  flv.addAudio(Uint8Array.of(20), 21000);
  flv.addAudio(Uint8Array.of(21), 42000);
  flv.addAudio(Uint8Array.of(22), 64000);
  const got = read(flv.take());
  assert.deepEqual(got.slice(0, 2).map((t) => t.data), [[0xaf, 0, 2], [0x17, 0, 0, 0, 0, 1]]);
  assert.deepEqual(got.slice(2).map((t) => [t.ms, t.data.at(-1)]), [[21, 20], [33, 10], [42, 21], [64, 22]]);
  assert.equal(flv.take(), null);
});

test('sound that stays away holds the picture for a second at most', () => {
  const flv = createFlv();
  for (let i = 0; i < 60; i++) flv.addVideo(Uint8Array.of(i), i * 33333, i === 0);
  const got = read(flv.take());
  assert.ok(got.at(-1).ms >= 900 && got.at(-1).ms <= 1000, String(got.at(-1).ms));
});

test('a program without sound carries silence', () => {
  const flv = createFlv({ silent: true });
  for (let i = 0; i <= 30; i++) flv.addVideo(Uint8Array.of(i), i * 33333, i === 0);
  const got = read(flv.take()),
    sound = got.filter((t) => t.type === 8);
  assert.deepEqual(sound[0].data, [0xaf, 0, 0x12, 0x10]);
  assert.ok(sound.length >= 43 && sound.length <= 45, String(sound.length));
  assert.ok(got.every((t, i) => !i || t.ms >= got[i - 1].ms));
});

test('the H.264 level fits the picture', () => {
  assert.deepEqual(h264Codecs(1280, 720, 30), ['avc1.64001f', 'avc1.4d001f', 'avc1.42e01f']);
  assert.equal(h264Codecs(1920, 1080, 30)[0], 'avc1.640028');
  assert.equal(h264Codecs(1920, 1080, 60)[0], 'avc1.64002a');
  assert.equal(h264Codecs(3840, 2160, 60)[0], 'avc1.640034');
});

test('the encoder: settings, key pictures, sound on the same clock, and none where AAC is missing', async (t) => {
  let aac = true;
  const settings = [],
    keys = [];
  class Encoder {
    static isConfigSupported = async (config) => ({ supported: config.codec.startsWith('avc1.4d') || (aac && config.codec === 'mp4a.40.2') });
    constructor(init) {
      Object.assign(this, init, { state: 'unconfigured', encodeQueueSize: 0 });
    }
    configure(config) {
      settings.push(config);
      this.state = 'configured';
      this.first = true;
    }
    encode(input, options) {
      const key = !!options?.keyFrame;
      if (options) keys.push([input.timestamp, key]);
      this.output({ byteLength: 1, timestamp: input.timestamp, type: key ? 'key' : 'delta', copyTo: (b) => (b[0] = 7) }, this.first ? { decoderConfig: { description: Uint8Array.of(1, 2).buffer } } : {});
      this.first = false;
    }
    close() {
      this.state = 'closed';
    }
  }
  class Media {
    constructor(a, b) {
      Object.assign(this, a, b);
    }
    close() {}
  }
  const globals = { VideoEncoder: Encoder, AudioEncoder: Encoder, VideoFrame: Media, AudioData: Media };
  Object.assign(globalThis, globals);
  t.after(() => Object.keys(globals).forEach((k) => delete globalThis[k]));
  let released = 0,
    tap;
  const context = { get currentTime() { return performance.now() / 1000 + 100; } };
  const input = { recordPcm: async (f) => ((tap = f), { context, sampleRate: 48000, channels: 2, release: () => released++ }) };
  const canvas = { width: 1280, height: 720 };
  const e = await openFlvEncoder({ canvas, fps: 30, kbps: 4500, input, onError: assert.fail });
  assert.equal(settings.find((s) => s.width).codec, 'avc1.4d001f');
  assert.equal(settings.find((s) => s.width).bitrate, 4500000);
  assert.deepEqual(e.about, { width: 1280, height: 720, rate: 48000, channels: 2 });
  const now = performance.now();
  e.frame(now);
  assert.equal(keys.length, 0, 'nothing before it begins');
  e.begin(now);
  const start = Math.round((now / 1000 + 100) * 48000);
  for (let i = 0; i < 90; i++) e.frame(now + 1 + i * 33.4);
  for (let i = -1; i < 150; i++) tap([new Float32Array(1024), new Float32Array(1024)], start + i * 1024 + 500);
  assert.equal(keys.filter(([, key]) => key).length, 2);
  const got = read(e.take());
  assert.ok(got.every((x, i) => !i || x.ms >= got[i - 1].ms));
  assert.ok(got.some((x) => x.type === 8) && got.some((x) => x.type === 9));
  e.close();
  assert.equal(released, 1);
  aac = false;
  assert.equal(await openFlvEncoder({ canvas, fps: 30, kbps: 4500, input, onError: assert.fail }), null);
  assert.equal(released, 2);
  const silent = await openFlvEncoder({ canvas, fps: 30, kbps: 4500, input: { recordPcm: async () => { throw new Error('none'); } }, onError: assert.fail });
  assert.equal(silent.about.rate, 44100);
  silent.close();
});
