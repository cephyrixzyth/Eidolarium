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
