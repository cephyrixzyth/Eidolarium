// Save the last seconds: the program is encoded all the time while this is on,
// and only the last seconds are kept in memory. Saving writes those to a video,
// from the last key picture before them.
import { createWebmMuxer } from './webm-mux.js';
import { recordSize, startLiveRecording } from './recording.js';

// Drop-in for the recorder's muxer that forgets what is older than keepMs.
export function createReplaySink(keepMs, tracks) {
  let blocks = [];
  const newest = () => blocks.reduce((t, b) => Math.max(t, b.time), 0);
  // The key picture to start from so that at least `ms` are shown, if there are as many.
  function startOf(ms) {
    const from = newest() - ms;
    let at = null;
    for (const b of blocks) if (b.video && b.key && (at === null || b.time <= from)) at = b.time;
    return at;
  }
  return {
    addVideo(data, timestamp, key) {
      blocks.push({ video: true, data, time: timestamp / 1000, key });
      if (!key) return;
      const at = startOf(keepMs);
      if (at !== null) blocks = blocks.filter((b) => b.time >= at);
    },
    addAudio(data, timestamp) {
      blocks.push({ video: false, data, time: timestamp / 1000, key: true });
    },
    // How many milliseconds are held.
    get held() {
      const at = startOf(keepMs);
      return at === null ? 0 : newest() - at;
    },
    // The last `ms` as a video, or null when nothing was drawn yet.
    cut(ms = keepMs, tail = 33) {
      const at = startOf(ms);
      if (at === null) return null;
      const muxer = createWebmMuxer(tracks);
      for (const b of blocks) {
        if (b.time < at) continue;
        if (b.video) muxer.addVideo(b.data, (b.time - at) * 1000, b.key);
        else muxer.addAudio(b.data, (b.time - at) * 1000);
      }
      return muxer.finish(newest() - at + tail);
    },
    finish: () => null,
  };
}

const HEARD = new Set(['mic', 'track', 'url', 'system', 'ndi', 'link', 'desktop', 'audiotheca']);

// getOptions() gives { seconds, sound, fps, bitrate, size }; seconds 0 is off.
export function createReplay({ getCanvas, input, getOptions, notify, start = startLiveRecording }) {
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d', { alpha: false });
  let session = null,
    sink = null,
    runs = '', // the options the session was started with
    starting = false,
    failedAt = -Infinity,
    nextFrame = 0;
  function draw() {
    const frame = getCanvas();
    const k = Math.min(canvas.width / frame.width, canvas.height / frame.height);
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(frame, (canvas.width - frame.width * k) / 2, (canvas.height - frame.height * k) / 2, frame.width * k, frame.height * k);
  }
  function stop() {
    session?.abort();
    session = sink = null;
    runs = '';
  }
  async function begin(options, key) {
    starting = true;
    let made = null;
    try {
      [canvas.width, canvas.height] = recordSize(getCanvas(), options.size);
      draw();
      const got = await start({
        canvas,
        fps: options.fps,
        bitrate: options.bitrate,
        format: 'auto',
        input,
        withAudio: options.sound,
        limit: Infinity,
        createMuxer: (tracks) => (made = createReplaySink(options.seconds * 1000, tracks)),
        onLimit() {},
        onError() {
          // The graphics driver or the sound device went away: start afresh.
          stop();
          failedAt = performance.now();
        },
      });
      if (!got) throw new Error('This browser cannot keep the last seconds. Use a current Chrome or Edge.');
      session = got;
      sink = made;
      runs = key;
    } catch (e) {
      failedAt = performance.now() + 60000;
      notify(e.message);
    } finally {
      starting = false;
    }
  }
  return {
    // Every frame of the program.
    render(now = performance.now()) {
      if (starting) return;
      const options = getOptions();
      if (!options.seconds) {
        if (session) stop();
        return;
      }
      const sound = options.sound && HEARD.has(input.mode);
      const key = [options.seconds, sound, options.fps, options.bitrate, options.size].join();
      if (key !== runs) {
        if (now - failedAt < 5000 || !getCanvas()?.width) return;
        if (session) stop();
        begin({ ...options, sound }, key);
        return;
      }
      if (now < nextFrame) return;
      const period = 1000 / options.fps;
      nextFrame = Math.max(now, nextFrame + period);
      draw();
      session.frame(now);
    },
    get held() {
      return (sink?.held || 0) / 1000;
    },
    // The last `seconds` as a video blob, or null when there is nothing yet.
    save: (seconds) => sink?.cut(seconds * 1000) || null,
    dispose: stop,
  };
}
