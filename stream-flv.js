// The program as H.264 and AAC in FLV tags, made by this browser (WebCodecs), for
// the launcher's own RTMP sender (rtmp.py). Nothing is encoded a second time.
import { contextClock, liveEncoderSupported } from './recording.js';

const AUDIO = 8,
  VIDEO = 9;
// One stream's tags wait this long for the other's, so that they leave in order.
const HOLD_MS = 1000;
const KEY_US = 2e6;
// Without a sound input the stream carries silence: many services refuse a stream with no sound.
const SILENCE = Uint8Array.of(0x21, 0x00, 0x49, 0x90, 0x02, 0x19, 0x00, 0x23, 0x80);
const SILENCE_CONFIG = Uint8Array.of(0x12, 0x10); // AAC-LC, 44100 Hz, stereo
const SILENCE_MS = (1024 / 44100) * 1000;

/** One FLV tag: head bytes, then the data, at a time in milliseconds. */
export function flvTag(type, ms, head, data) {
  const size = head.length + data.length,
    out = new Uint8Array(size + 15),
    view = new DataView(out.buffer),
    t = Math.max(0, Math.round(ms));
  view.setUint32(0, ((type << 24) | size) >>> 0);
  view.setUint32(4, (((t & 0xffffff) << 8) | ((t >>> 24) & 255)) >>> 0);
  out.set(head, 11);
  out.set(data, 11 + head.length);
  view.setUint32(11 + size, 11 + size);
  return out;
}

/** Puts picture and sound in order of time. take() gives the tags that are ready, as one block or null. */
export function createFlv({ silent = false } = {}) {
  const waiting = { [AUDIO]: [], [VIDEO]: [] };
  let ready = [],
    silence = 0,
    seenKey = false,
    last = 0;
  const release = () => {
    const a = waiting[AUDIO],
      v = waiting[VIDEO];
    const late = (q) => q.length && q.at(-1).ms - q[0].ms > HOLD_MS;
    while ((a.length && v.length) || late(a) || late(v)) {
      const next = !v.length || (a.length && a[0].ms <= v[0].ms) ? a.shift() : v.shift();
      last = Math.max(last, next.ms);
      ready.push(flvTag(next.type, last, next.head, next.data));
    }
  };
  const add = (type, ms, head, data) => {
    waiting[type].push({ type, ms, head, data });
    release();
  };
  if (silent) ready.push(flvTag(AUDIO, 0, [0xaf, 0], SILENCE_CONFIG));
  return {
    videoConfig: (avcc) => add(VIDEO, waiting[VIDEO].at(-1)?.ms ?? last, [0x17, 0, 0, 0, 0], avcc),
    audioConfig: (asc) => add(AUDIO, waiting[AUDIO].at(-1)?.ms ?? last, [0xaf, 0], asc),
    addVideo(data, us, key) {
      if (!seenKey && !key) return;
      seenKey = true;
      if (silent) for (; silence * SILENCE_MS <= us / 1000; silence++) add(AUDIO, silence * SILENCE_MS, [0xaf, 1], SILENCE);
      add(VIDEO, us / 1000, [key ? 0x17 : 0x27, 1, 0, 0, 0], data);
    },
    addAudio: (data, us) => add(AUDIO, us / 1000, [0xaf, 1], data),
    take() {
      if (!ready.length) return null;
      const out = new Uint8Array(ready.reduce((n, t) => n + t.length, 0));
      let at = 0;
      for (const t of ready) {
        out.set(t, at);
        at += t.length;
      }
      ready = [];
      return out;
    },
  };
}

// H.264 levels: number, macroblocks a second, macroblocks a picture.
const LEVELS = [['1f', 108000, 3600], ['28', 245760, 8192], ['2a', 522240, 8704], ['33', 983040, 36864], ['34', 2073600, 36864]];
/** Codec names to try, best picture first: High, Main, then Constrained Baseline. */
export function h264Codecs(width, height, fps) {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  const level = (LEVELS.find(([, rate, size]) => blocks <= size && blocks * fps <= rate) || LEVELS.at(-1))[0];
  return ['6400', '4d00', '42e0'].map((p) => 'avc1.' + p + level);
}

const supported = (Encoder, config) => Encoder.isConfigSupported(config).then((r) => !!r.supported, () => false);
const plain = (b) => (ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength).slice() : new Uint8Array(b).slice());

/** The H.264 settings this browser can encode with, or null. */
export async function streamVideoConfig({ width, height, fps, kbps }) {
  if (!liveEncoderSupported()) return null;
  for (const codec of h264Codecs(width, height, fps)) {
    const config = { codec, width, height, framerate: fps, bitrate: kbps * 1000, bitrateMode: 'constant', latencyMode: 'realtime', avc: { format: 'avc' } };
    if (await supported(VideoEncoder, config)) return config;
  }
  return null;
}

/** Encodes the canvas and the sound input. Null when this browser has no encoder for H.264 or AAC. */
export async function openFlvEncoder({ canvas, fps, kbps, input, onError }) {
  const { width, height } = canvas;
  const videoSettings = await streamVideoConfig({ width, height, fps, kbps });
  if (!videoSettings) return null;
  let closed = false,
    audioEncoder = null,
    pcm = null,
    startFrame = 0,
    running = false,
    lastVideo = -1,
    keyAt = -Infinity;
  const fail = (e) => {
    if (closed) return;
    onError(e);
  };
  try {
    pcm = await input.recordPcm((planes, frame) => {
      if (closed || !running || audioEncoder?.state !== 'configured') return;
      const offset = Math.max(0, startFrame - frame),
        n = planes[0].length - offset;
      if (n <= 0) return;
      const { channels, sampleRate } = pcm,
        data = new Float32Array(n * channels);
      for (let c = 0; c < channels; c++) data.set((planes[c] || planes[0]).subarray(offset), c * n);
      const sound = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round(((frame + offset - startFrame) / sampleRate) * 1e6), data });
      try {
        audioEncoder.encode(sound);
      } catch (e) {
        fail(e);
      } finally {
        sound.close();
      }
    });
  } catch {
    pcm = null; // No sound input: the stream carries silence.
  }
  const flv = createFlv({ silent: !pcm });
  if (pcm) {
    const config = { codec: 'mp4a.40.2', sampleRate: pcm.sampleRate, numberOfChannels: pcm.channels, bitrate: 160000, aac: { format: 'aac' } };
    if (!(await supported(AudioEncoder, config))) {
      pcm.release();
      return null;
    }
    audioEncoder = new AudioEncoder({
      output(chunk, meta) {
        const about = meta?.decoderConfig?.description;
        if (about) flv.audioConfig(plain(about));
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        flv.addAudio(data, Math.max(0, chunk.timestamp));
      },
      error: fail,
    });
    audioEncoder.configure(config);
  }
  const videoEncoder = new VideoEncoder({
    output(chunk, meta) {
      const about = meta?.decoderConfig?.description;
      if (about) flv.videoConfig(plain(about));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      flv.addVideo(data, chunk.timestamp, chunk.type === 'key');
    },
    error: fail,
  });
  videoEncoder.configure(videoSettings);
  const seconds = pcm ? contextClock(pcm.context) : (now) => now / 1000;
  let origin = 0;
  return {
    about: { width, height, rate: pcm?.sampleRate || 44100, channels: pcm?.channels || 2 },
    begin(now = performance.now()) {
      origin = seconds(now);
      if (pcm) startFrame = Math.round(origin * pcm.sampleRate);
      running = true;
    },
    /** Encodes the canvas as it is now. Pictures are left out, never delayed, while the encoder catches up. */
    frame(now = performance.now()) {
      if (closed || !running || videoEncoder.state !== 'configured' || videoEncoder.encodeQueueSize > 2) return;
      const t = Math.round((seconds(now) - origin) * 1e6);
      if (t <= lastVideo || t < 0) return;
      lastVideo = t;
      const keyFrame = t - keyAt >= KEY_US;
      if (keyFrame) keyAt = t;
      const picture = new VideoFrame(canvas, { timestamp: t, duration: Math.round(1e6 / fps) });
      try {
        videoEncoder.encode(picture, { keyFrame });
      } catch (e) {
        fail(e);
      } finally {
        picture.close();
      }
    },
    take: () => flv.take(),
    close() {
      if (closed) return;
      closed = true;
      try {
        pcm?.release();
      } catch {
        /* The sound input may already be gone. */
      }
      for (const encoder of [videoEncoder, audioEncoder]) if (encoder && encoder.state !== 'closed') encoder.close();
    },
  };
}
