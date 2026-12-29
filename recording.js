import { createWebmMuxer } from './webm-mux.js';

// Container/codec candidates per format choice, most compatible first.
export const RECORD_TYPES = {
  auto: ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'],
  vp9: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9'],
  av1: ['video/webm;codecs=av01,opus', 'video/webm;codecs=av1,opus', 'video/mp4;codecs=av01,mp4a.40.2', 'video/mp4;codecs=av01'],
  h264: ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=h264,opus'],
};
export const RECORD_SIZES = { program: null, '720': [1280, 720], '1080': [1920, 1080], '2160': [3840, 2160], half: 0.5 };

// Recording size for a program frame: keeps the program aspect inside the chosen height.
export function recordSize(frame, choice) {
  const target = RECORD_SIZES[choice];
  if (!target) return [frame.width, frame.height];
  if (typeof target === 'number')
    return [Math.max(2, Math.round((frame.width * target) / 2) * 2), Math.max(2, Math.round((frame.height * target) / 2) * 2)];
  const k = target[1] / frame.height;
  return [Math.max(2, Math.round((frame.width * k) / 2) * 2), target[1]];
}

const LIMIT_BYTES = 512 * 1024 * 1024;

export function liveEncoderSupported() {
  return typeof VideoEncoder === 'function' && typeof AudioEncoder === 'function' && typeof VideoFrame === 'function';
}

// WebCodecs video candidates for a format choice. H.264 and AV1 stay with
// MediaRecorder, which can write MP4.
export function liveVideoCodecs(format) {
  if (format === 'vp9') return [['vp09.00.10.08', 'V_VP9']];
  if (format === 'auto') return [['vp8', 'V_VP8'], ['vp09.00.10.08', 'V_VP9']];
  return [];
}

// Encoder support checks can take seconds on Windows, where the browser probes
// Media Foundation. Each answer is kept so a check runs once per config, and
// warmLiveRecording() runs them before the Record button is pressed.
const supportChecks = new Map();
function configSupported(Encoder, config) {
  const key = Encoder.name + JSON.stringify(config);
  if (!supportChecks.has(key))
    supportChecks.set(
      key,
      Encoder.isConfigSupported(config).then(
        (r) => !!r.supported,
        () => false,
      ),
    );
  return supportChecks.get(key);
}

// VP8 is encoded by libvpx on the CPU in every current browser, so asking for
// software skips the hardware probe, which can take seconds on Windows.
function videoConfig(codec, width, height, fps, bitrate) {
  const config = { codec, width, height, framerate: fps, bitrate: bitrate || Math.round(width * height * fps * 0.1), latencyMode: 'realtime' };
  if (codec === 'vp8') config.hardwareAcceleration = 'prefer-software';
  return config;
}

export const AUDIO_SAMPLE_RATES = [48000, 44100];
function audioConfig(sampleRate, channels) {
  return { codec: 'opus', sampleRate, numberOfChannels: channels, bitrate: 192000 };
}

// Runs the encoder support checks for a recording size ahead of time.
export function warmLiveRecording({ width, height, fps = 30, bitrate = 0, format = 'auto', sampleRate = 0 }) {
  if (!liveEncoderSupported() || !width || !height) return Promise.resolve();
  const checks = liveVideoCodecs(format).map(([codec]) => configSupported(VideoEncoder, videoConfig(codec, width, height, fps, bitrate)));
  for (const rate of sampleRate ? [sampleRate] : AUDIO_SAMPLE_RATES) checks.push(configSupported(AudioEncoder, audioConfig(rate, 2)));
  return Promise.all(checks).then(() => undefined);
}

// Maps performance.now() milliseconds to the audio context's processing clock
// (context.currentTime), the clock the recording tap stamps its blocks with.
// The output timestamp is not used: it trails the processing clock by the
// output latency (tens of milliseconds on built-in sound, hundreds on Bluetooth
// or some Windows drivers), which would stamp every picture that much ahead of
// its sound.
// currentTime moves in device-buffer steps, so one reading can be a buffer old;
// the largest recent difference to the page clock is the real offset. It is
// given back slowly so long takes follow drift between the two clocks, and it
// is taken afresh after the context stood still (a suspended or switched device).
const CLOCK_DRIFT = 0.002,
  CLOCK_JUMP = 0.25;
export function contextClock(context, pageNow = () => performance.now()) {
  let offset = -Infinity,
    at = 0;
  return function contextSecondsAt(nowMs) {
    const page = pageNow() / 1000,
      sample = context.currentTime - page;
    offset = sample < offset - CLOCK_JUMP ? sample : Math.max(sample, offset - (page - at) * CLOCK_DRIFT);
    at = page;
    return nowMs / 1000 + offset;
  };
}

// Records the program with WebCodecs so the audio and video share one clock.
// Each video frame is stamped with the audio-context time at which it was drawn
// and each audio block with its context frame, both on the context's processing
// clock, so neither encoder delays nor output latency shift one track against
// the other.
export async function startLiveRecording({ canvas, fps, bitrate, format, input, withAudio, onLimit, onError, timing = {}, limit = LIMIT_BYTES, hold = false, createMuxer = createWebmMuxer }) {
  if (!liveEncoderSupported()) return null;
  const { width, height } = canvas;
  let mark = performance.now();
  const step = (name) => {
    const now = performance.now();
    timing[name] = Math.round(now - mark);
    mark = now;
  };
  let video = null;
  for (const [codec, id] of liveVideoCodecs(format)) {
    const config = videoConfig(codec, width, height, fps, bitrate);
    if (await configSupported(VideoEncoder, config)) {
      video = { config, id };
      break;
    }
  }
  step('videoCheckMs');
  if (!video) return null;
  let failure = null,
    bytes = 0,
    stopped = false,
    audioEncoder = null,
    pcm = null,
    startFrame = 0,
    lastVideo = -1,
    keyAt = -Infinity;

  let muxer = null;
  const fail = (e) => {
    if (failure) return;
    failure = e;
    onError(e);
  };
  const count = (chunk) => {
    bytes += chunk.byteLength;
    if (bytes >= limit && !stopped) onLimit();
  };
  if (withAudio) {
    pcm = await input.recordPcm((planes, frame) => {
      if (stopped || hold || !audioEncoder || audioEncoder.state !== 'configured') return;
      const offset = Math.max(0, startFrame - frame);
      const n = planes[0].length - offset;
      if (n <= 0) return;
      const channels = pcm.channels,
        data = new Float32Array(n * channels);
      for (let c = 0; c < channels; c++) data.set((planes[c] || planes[0]).subarray(offset), c * n);
      const audio = new AudioData({
        format: 'f32-planar',
        sampleRate: pcm.sampleRate,
        numberOfFrames: n,
        numberOfChannels: channels,
        timestamp: Math.round(((frame + offset - startFrame) / pcm.sampleRate) * 1e6),
        data,
      });
      try {
        audioEncoder.encode(audio);
      } catch (e) {
        fail(e);
      } finally {
        audio.close();
      }
    });
    step('audioTapMs');
    if (!pcm) return null;
    const config = audioConfig(pcm.sampleRate, pcm.channels);
    const supported = await configSupported(AudioEncoder, config);
    step('audioCheckMs');
    if (!supported) {
      pcm.release();
      return null;
    }
    muxer = createMuxer({
      video: { codec: video.id, width, height },
      audio: { channels: pcm.channels, sampleRate: pcm.sampleRate },
    });
    audioEncoder = new AudioEncoder({
      output: (chunk) => {
        const b = new Uint8Array(chunk.byteLength);
        chunk.copyTo(b);
        if (chunk.timestamp >= 0) muxer.addAudio(b, chunk.timestamp);
        count(chunk);
      },
      error: fail,
    });
    audioEncoder.configure(config);
  } else {
    muxer = createMuxer({ video: { codec: video.id, width, height } });
  }
  const videoEncoder = new VideoEncoder({
    output: (chunk) => {
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      muxer.addVideo(b, chunk.timestamp, chunk.type === 'key');
      count(chunk);
    },
    error: fail,
  });
  videoEncoder.configure(video.config);
  step('configureMs');
  // Video time is audio-context time when sound is recorded, otherwise the
  // page clock. Both start at zero when recording starts.
  const startedAt = performance.now();
  const seconds = pcm ? contextClock(pcm.context) : (now) => now / 1000;
  let origin = seconds(startedAt);
  if (pcm) startFrame = Math.round(origin * pcm.sampleRate);
  return {
    get state() {
      return stopped ? 'inactive' : 'recording';
    },
    /** Starts a recording made with `hold`, so that several begin at the same moment. */
    begin(now) {
      origin = seconds(now);
      if (pcm) startFrame = Math.round(origin * pcm.sampleRate);
      hold = false;
    },
    // Encodes the recording canvas as it is now. Frames are dropped, never
    // delayed, while the encoder catches up.
    frame(now) {
      if (stopped || hold || failure || videoEncoder.state !== 'configured') return;
      if (videoEncoder.encodeQueueSize > 2) return;
      const t = Math.round((seconds(now) - origin) * 1e6);
      if (t <= lastVideo) return;
      lastVideo = t;
      const key = t - keyAt >= 2e6;
      if (key) keyAt = t;
      const frame = new VideoFrame(canvas, { timestamp: t, duration: Math.round(1e6 / fps) });
      try {
        videoEncoder.encode(frame, { keyFrame: key });
      } catch (e) {
        fail(e);
      } finally {
        frame.close();
      }
    },
    async stop() {
      if (stopped) return null;
      stopped = true;
      pcm?.release();
      try {
        if (videoEncoder.state === 'configured') await videoEncoder.flush();
        if (audioEncoder?.state === 'configured') await audioEncoder.flush();
      } catch (e) {
        fail(e);
      } finally {
        if (videoEncoder.state !== 'closed') videoEncoder.close();
        if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
      }
      if (lastVideo < 0) return null;
      return muxer.finish(lastVideo / 1000 + 1000 / fps);
    },
    abort() {
      stopped = true;
      pcm?.release();
      if (videoEncoder.state !== 'closed') videoEncoder.close();
      if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
    },

  };
}

export function createRecording({ getCanvas, input, download, name, notify, getOptions = () => ({}) }) {
  const button = document.getElementById('record-program'),
    withAudio = document.getElementById('record-audio');
  const canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d', { alpha: false });
  let recorder = null,
    live = null,
    starting = false,
    tracks = [],
    framePeriod = 0,
    nextFrame = 0,
    release = null,
    chunks = [],
    count = 0,
    closed = false,
    title = '',
    lastUrl = '';
  const saved = document.createElement('a');
  saved.className = 'secondary';
  saved.hidden = true;
  saved.textContent = 'Download last recording';
  button.after(saved);
  function resetButton() {
    button.disabled = false;
    button.textContent = 'Record program';
    button.setAttribute('aria-pressed', 'false');
    withAudio.disabled = false;
  }
  function releaseTracks() {
    for (const t of tracks) t.stop();
    tracks = [];
    try {
      release?.();
    } catch {
      /* Closing the audio context may already have removed its connection. */
    }
    release = null;
    resetButton();
  }
  function draw() {
    const frame = getCanvas();
    if (!frame.width) return;
    const k = Math.min(canvas.width / frame.width, canvas.height / frame.height);
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      frame,
      (canvas.width - frame.width * k) / 2,
      (canvas.height - frame.height * k) / 2,
      frame.width * k,
      frame.height * k,
    );
  }
  function save(blob, mime) {
    if (closed) return;
    if (!blob?.size) {
      notify('The encoder returned an empty capture. Start another recording and check that the program clock is moving.');
      return;
    }
    const filename = title + ' - program.' + (mime.includes('mp4') ? 'mp4' : 'webm');
    if (lastUrl) URL.revokeObjectURL(lastUrl);
    lastUrl = URL.createObjectURL(blob);
    saved.href = lastUrl;
    saved.download = filename;
    saved.hidden = false;
    download(blob, filename);
  }
  function stopLive() {
    const session = live;
    if (!session || session.state !== 'recording') return;
    button.disabled = true;
    button.textContent = 'Saving recording…';
    session
      .stop()
      .then((blob) => save(blob, 'video/webm'))
      .catch((e) => notify(e?.message || 'The recorder reported an error.'))
      .finally(() => {
        if (live === session) live = null;
        resetButton();
      });
  }
  // Runs the slow encoder checks before Record is pressed, for the size and
  // format the next recording will use.
  function warm() {
    if (live || recorder || starting) return;
    const frame = getCanvas();
    if (!frame?.width) return;
    const { fps = 30, bitrate = 0, format = 'auto', size = 'program' } = getOptions();
    const [width, height] = recordSize(frame, size);
    warmLiveRecording({ width, height, fps, bitrate, format }).catch(() => {});
    if (withAudio.checked) input.prepareRecord?.();
  }
  for (const type of ['pointerenter', 'focus']) button.addEventListener(type, warm);
  withAudio.addEventListener('change', warm);
  button.closest('details')?.addEventListener('toggle', warm);
  (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(warm);
  const supported =
    liveEncoderSupported() || (typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function');
  if (!supported) {
    button.disabled = true;
    button.title = 'Video recording is unavailable in this browser.';
  }
  function startMediaRecorder({ fps, bitrate, format }) {
    const stream = canvas.captureStream(fps);
    tracks = stream.getTracks();
    if (withAudio.checked) {
      const audio = input.recordTrack();
      release = audio.release;
      stream.addTrack(audio.track);
    }
    let type = (RECORD_TYPES[format] || RECORD_TYPES.auto).find((t) => MediaRecorder.isTypeSupported(t));
    if (!type && format !== 'auto') {
      notify('This browser cannot record ' + format.toUpperCase() + '. Using the default format.');
      type = RECORD_TYPES.auto.find((t) => MediaRecorder.isTypeSupported(t));
    }
    const options = {};
    if (type) options.mimeType = type;
    if (bitrate > 0) options.videoBitsPerSecond = bitrate;
    recorder = new MediaRecorder(stream, options);
    chunks = [];
    count = 0;
    recorder.ondataavailable = (e) => {
      if (e.data.size) {
        chunks.push(e.data);
        count += e.data.size;
      }
      if (count >= LIMIT_BYTES && recorder?.state === 'recording') {
        recorder.stop();
        notify('Saving the capture at the 512 MiB recording limit.');
      }
    };
    recorder.onerror = (e) => notify(e.error?.message || 'The recorder reported an error.');
    recorder.onstop = () => {
      const mime = recorder.mimeType || type || 'video/webm';
      recorder = null;
      releaseTracks();
      if (!closed) save(chunks.length ? new Blob(chunks, { type: mime }) : null, mime);
      chunks = [];
    };
    recorder.start(500);
  }
  button.onclick = async () => {
    if (starting) return;
    if (live) return stopLive();
    if (recorder) {
      if (recorder.state !== 'inactive') {
        button.disabled = true;
        button.textContent = 'Saving recording…';
        recorder.stop();
      }
      return;
    }
    const pressedAt = performance.now();
    starting = true;
    button.disabled = true;
    withAudio.disabled = true;
    try {
      const frame = getCanvas();
      const { fps = 30, bitrate = 0, format = 'auto', size = 'program' } = getOptions();
      [canvas.width, canvas.height] = recordSize(frame, size);
      draw();
      title = name();
      framePeriod = 1000 / fps;
      nextFrame = 0;
      const timing = {};
      const session = await startLiveRecording({
        timing,
        canvas,
        fps,
        bitrate,
        format,
        input,
        withAudio: withAudio.checked,
        onLimit: () => {
          notify('Saving the capture at the 512 MiB recording limit.');
          stopLive();
        },
        onError: (e) => {
          notify((e?.message || 'The video encoder failed.') + ' Saving the capture so far.');
          stopLive();
        },
      });
      if (closed) {
        session?.abort();
        return;
      }
      if (session) {
        live = session;
        session.frame(performance.now());
      } else startMediaRecorder({ fps, bitrate, format });
      timing.totalMs = Math.round(performance.now() - pressedAt);
      button.dataset.startupMs = JSON.stringify(timing);
      button.disabled = false;
      button.textContent = 'Stop and save';
      button.setAttribute('aria-pressed', 'true');
    } catch (e) {
      live?.abort();
      live = null;
      recorder = null;
      releaseTracks();
      notify(e.message);
    } finally {
      starting = false;
    }
  };
  return {
    get active() {
      return live?.state === 'recording' || recorder?.state === 'recording';
    },
    render() {
      if (live?.state === 'recording') {
        const now = performance.now();
        if (now < nextFrame) return;
        nextFrame = Math.max(now, nextFrame + framePeriod);
        draw();
        live.frame(now);
        return;
      }
      if (recorder?.state === 'recording') draw();
    },
    dispose() {
      closed = true;
      if (lastUrl) URL.revokeObjectURL(lastUrl);
      if (live) {
        live.abort();
        live = null;
      }
      if (recorder?.state === 'recording') recorder.stop();
      else releaseTracks();
    },
  };
}
