import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInput } from '../audio.js';

test('shared audio opens its picker immediately and retains the display track until stopped', async (t) => {
  let resume, opened = false;
  const node = { connect() {}, disconnect() {} };
  class Track extends EventTarget {
    stop() { this.stopped = true; }
  }
  const audio = new Track();
  const video = new Track();
  t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected fetch'); });
  const window = globalThis.window;
  const media = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  t.after(() => {
    if (window === undefined) delete globalThis.window;
    else globalThis.window = window;
    if (media) Object.defineProperty(navigator, 'mediaDevices', media);
    else delete navigator.mediaDevices;
  });
  globalThis.window = { AudioContext: class {
    createAnalyser() { return { ...node }; }
    createMediaStreamSource() { return node; }
    resume() { return new Promise((resolve) => { resume = resolve; }); }
  } };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    async getDisplayMedia() {
      opened = true;
      return { getTracks: () => [audio, video], getAudioTracks: () => [audio], getVideoTracks: () => [video] };
    },
  } });
  let ended = false;
  const input = createInput({ pause() {}, removeAttribute() {} }, () => { ended = true; });
  const pending = input.useSystem();
  const openedDuringGesture = opened;
  resume();
  assert.equal(await pending, true);
  assert.equal(openedDuringGesture, true);
  assert.equal(video.stopped, undefined);
  video.dispatchEvent(new Event('ended'));
  assert.equal(input.mode, 'off');
  assert.equal(audio.stopped, true);
  assert.equal(video.stopped, true);
  assert.equal(ended, true);
});

test('a screen or tab capture started as live video hands its sound to the audio input', async (t) => {
  class Track extends EventTarget {
    constructor(kind) { super(); this.kind = kind; }
    stop() { this.stopped = true; }
    clone() { const copy = new Track(this.kind); copy.original = this; return copy; }
  }
  class Stream {
    constructor(tracks) { this.tracks = tracks; }
    getTracks() { return this.tracks; }
    getAudioTracks() { return this.tracks.filter((x) => x.kind === 'audio'); }
    getVideoTracks() { return this.tracks.filter((x) => x.kind === 'video'); }
  }
  const audio = new Track('audio'), video = new Track('video');
  let asked;
  const saved = {
    window: globalThis.window,
    MediaStream: globalThis.MediaStream,
    media: Object.getOwnPropertyDescriptor(navigator, 'mediaDevices'),
  };
  t.after(() => {
    for (const key of ['window', 'MediaStream'])
      if (saved[key] === undefined) delete globalThis[key];
      else globalThis[key] = saved[key];
    if (saved.media) Object.defineProperty(navigator, 'mediaDevices', saved.media);
    else delete navigator.mediaDevices;
  });
  globalThis.MediaStream = Stream;
  globalThis.window = {
    addEventListener() {},
    AudioContext: class {
      createAnalyser() { return { connect() {}, disconnect() {} }; }
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
      async resume() {}
    },
  };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    async getUserMedia() { throw new Error('unexpected camera'); },
    async getDisplayMedia(options) {
      asked = options;
      return new Stream([video, audio]);
    },
  } });
  const { enableCamera, keepCamera, onSharedAudio, stopCamera } = await import('../media-camera.js');
  const input = createInput({ pause() {}, removeAttribute() {} }, () => {});
  const handed = [];
  onSharedAudio(async (next, previous) => {
    handed.push(next);
    if (next) await input.useShared(next);
    else input.releaseShared(previous);
  });
  const release = keepCamera(() => {});
  await enableCamera('screen');
  await new Promise((resolve) => setTimeout(resolve));
  assert.equal(asked.audio, true);
  assert.equal(handed.length, 1);
  assert.equal(handed[0].getAudioTracks()[0].original, audio);
  assert.equal(input.mode, 'system');
  // Choosing another audio source stops only the copy, never the video capture.
  input.set('pulse');
  assert.equal(handed[0].getAudioTracks()[0].stopped, true);
  assert.equal(audio.stopped, undefined);
  assert.equal(video.stopped, undefined);
  await input.useShared(new Stream([audio.clone()]));
  stopCamera();
  assert.equal(handed.at(-1), null);
  assert.equal(video.stopped, true);
  release();
});

test('a microphone plays through the monitor at its level; tab audio does not', async (t) => {
  const links = [];
  const gain = { gain: { value: -1 }, connect(to) { links.push(['monitor', to]); } };
  const destination = { name: 'speakers' };
  const window = globalThis.window;
  const media = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  t.after(() => {
    if (window === undefined) delete globalThis.window;
    else globalThis.window = window;
    if (media) Object.defineProperty(navigator, 'mediaDevices', media);
    else delete navigator.mediaDevices;
  });
  globalThis.window = { AudioContext: class {
    destination = destination;
    createAnalyser() { return { connect() {}, disconnect() {} }; }
    createGain() { return gain; }
    createMediaStreamSource(stream) { return { connect: (to) => links.push([stream.kind, to]), disconnect() {} }; }
    resume() { return Promise.resolve(); }
  } };
  const stream = (kind) => ({ kind, getTracks: () => [], getAudioTracks: () => [new EventTarget()], getVideoTracks: () => [new EventTarget()] });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
    async getUserMedia() { return stream('mic'); },
    async getDisplayMedia() { return stream('tab'); },
  } });
  const input = createInput({ pause() {}, removeAttribute() {} }, () => {});
  input.configure({ monitor: 0.4 });
  assert.equal(await input.useMic(), true);
  assert.equal(gain.gain.value, 0.4);
  assert.ok(links.some(([from, to]) => from === 'monitor' && to === destination));
  assert.ok(links.some(([from, to]) => from === 'mic' && to === gain), 'the microphone feeds the monitor');
  input.configure({ monitor: 2 });
  assert.equal(gain.gain.value, 1);
  await input.useSystem();
  assert.ok(!links.some(([from, to]) => from === 'tab' && to === gain), 'tab audio already plays in its tab');
});
