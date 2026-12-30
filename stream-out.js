// Live streaming of the program: RTMP through the launcher (stream_out.py), SRT
// through its ffmpeg, or WHIP straight from this browser over WebRTC.
//
// For RTMP the browser makes H.264 and AAC, which the launcher sends on as they are.
// For SRT, and where the browser cannot make those two, it encodes picture and sound together with
// MediaRecorder and posts half-second pieces to the launcher in order. When the
// stream drops, a fresh recorder starts, because only the first piece of a
// recording carries what ffmpeg needs to read the rest.
import { openFlvEncoder } from './stream-flv.js';
import { shareSize } from './video-share.js';

const RETRY_SECONDS = [2, 5, 10, 20, 30];
// A stream that ran this long counts as healthy again: retries start over.
const STEADY_MS = 60_000;
const PIECE_MS = 500;
const FLV_PIECE_MS = 200;
const TYPES = ['video/x-matroska;codecs=h264,opus', 'video/webm;codecs=h264,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export function streamProblem(v) {
  const url = String(v['stream.url'] || '').trim();
  if (!url) return 'Enter the server address in Settings first.';
  const kind = v['stream.kind'];
  const wanted = { rtmp: /^rtmps?:\/\/[^\s/]/i, srt: /^srt:\/\/[^\s/]/i, whip: /^https?:\/\/[^\s/]/i }[kind];
  if (!wanted?.test(url)) return { rtmp: 'An RTMP address starts with rtmp:// or rtmps://.', srt: 'An SRT address starts with srt://.', whip: 'A WHIP address starts with https:// or http://.' }[kind] || 'Choose how to stream.';
  if (/\s/.test(url + String(v['stream.key'] || '').trim())) return 'The address and the key must not contain spaces.';
  return '';
}

export function clockText(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n) => String(n).padStart(2, '0');
  return (s >= 3600 ? Math.floor(s / 3600) + ':' : '') + two(Math.floor(s / 60) % 60) + ':' + two(s % 60);
}

// Puts H.264 first, which most WHIP servers pass on without converting it.
export function h264First(codecs) {
  const h264 = codecs.filter((c) => /\/h264$/i.test(c.mimeType));
  return [...h264, ...codecs.filter((c) => !h264.includes(c))];
}

// Resolves once the offer holds this computer's addresses, or after `ms`.
export function gathered(peer, ms = 3000) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => peer.iceGatheringState === 'complete' && done();
    const timer = setTimeout(done, ms);
    peer.addEventListener('icegatheringstatechange', check);
  });
}

// value(k): kind, url, key, kbps, fps and size. `slot` tells the launcher's two streams apart.
export function createStreamOut({ settings, bridge, getCanvas, input, notify = () => {}, onChange = () => {}, value = (k) => settings.get('stream.' + k), slot = 0 }) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  // 'off', 'starting', 'live' or 'waiting' (dropped, about to try again).
  let state = 'off',
    run = null,
    tries = 0,
    retry = 0,
    startedAt = 0,
    error = '',
    lastDraw = 0;
  const change = (next, why = error) => {
    state = next;
    error = why;
    onChange(status());
  };
  const status = () => ({ state, error, seconds: startedAt ? (performance.now() - startedAt) / 1000 : 0 });

  async function post(path, body) {
    const r = await bridge.post(path, JSON.stringify(body));
    const answer = await r.json().catch(() => null);
    if (!r.ok || !answer) throw new Error('The launcher refused the request (' + r.status + ').');
    if (answer.ok === false) throw Object.assign(new Error(answer.error || 'The stream did not start.'), { answered: true });
    return answer;
  }

  function draw() {
    const frame = getCanvas();
    if (frame?.width) ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
  }

  function fitCanvas() {
    const frame = getCanvas();
    const size = shareSize(frame?.width, frame?.height, value('size'));
    canvas.width = size.width;
    canvas.height = size.height;
    draw();
  }

  function openTracks(session) {
    fitCanvas();
    session.stream = canvas.captureStream(session.fps);
    try {
      const audio = input.recordTrack();
      session.release = audio.release;
      session.stream.addTrack(audio.track);
      session.audio = true;
    } catch {
      session.audio = false; // No sound input: the stream carries silence.
    }
  }

  function closeSession(session) {
    session.closed = true;
    clearInterval(session.watch);
    if (session.recorder && session.recorder.state !== 'inactive') session.recorder.stop();
    session.peer?.close();
    session.encoder?.close();
    session.stream?.getTracks().forEach((t) => t.stop());
    try {
      session.release?.();
    } catch {
      /* The audio input may already be gone. */
    }
  }

  function dropped(session, why) {
    if (session.closed || run !== session) return;
    closeSession(session);
    run = null;
    if (session.liveAt && performance.now() - session.liveAt > STEADY_MS) tries = 0;
    const wait = RETRY_SECONDS[tries++];
    if (wait === undefined) {
      startedAt = 0;
      change('off', why);
      notify('The stream stopped. ' + why);
      return;
    }
    change('waiting', why);
    retry = setTimeout(() => begin(), wait * 1000);
  }

  // Sends pieces one after another, and learns from the answers when the server took the first.
  function sender(session, id) {
    let order = Promise.resolve();
    return (piece) => {
      order = order.then(async () => {
        if (session.closed) return;
        const r = await bridge.post('/api/stream-data?slot=' + slot + '&session=' + id, piece, 'application/octet-stream');
        const answer = await r.json();
        if (!answer.ok) throw new Error(answer.error);
        if (!session.liveAt && answer.sent > 0) wentLive(session);
      }).catch((e) => dropped(session, e.message));
    };
  }

  // False when this browser cannot encode H.264 and AAC.
  async function startEncoder(session, values) {
    fitCanvas();
    const encoder = await openFlvEncoder({ canvas, fps: session.fps, kbps: session.kbps, input, onError: (e) => dropped(session, e?.message || 'The browser could not encode the picture.') });
    if (!encoder) return false;
    if (session.closed) return encoder.close(), true;
    session.encoder = encoder;
    const { session: id } = await post('/api/stream-start', { url: values['stream.url'], key: values['stream.key'], kbps: session.kbps, fps: session.fps, flv: true, ...encoder.about, slot });
    if (session.closed) return true;
    const send = sender(session, id);
    encoder.begin();
    draw();
    encoder.frame();
    session.watch = setInterval(() => {
      // A page in the background draws nothing: the last picture keeps the stream going.
      if (performance.now() - lastDraw > 1000) encoder.frame();
      const piece = encoder.take();
      if (piece) send(piece);
    }, FLV_PIECE_MS);
    return true;
  }

  async function startRecorder(session, values) {
    if (values['stream.kind'] === 'rtmp' && (await startEncoder(session, values))) return;
    if (session.closed) return;
    openTracks(session);
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const { session: id } = await post('/api/stream-start', {
      url: values['stream.url'], key: values['stream.key'], kbps: session.kbps, fps: session.fps, audio: session.audio, slot,
    });
    if (session.closed) return;
    // The launcher encodes once more, so the browser's own copy is kept better than the stream.
    const recorder = new MediaRecorder(session.stream, { mimeType, videoBitsPerSecond: Math.max(8e6, session.kbps * 2000), audioBitsPerSecond: 192000 });
    session.recorder = recorder;
    const send = sender(session, id);
    recorder.ondataavailable = (e) => e.data.size && !session.closed && send(e.data);
    recorder.onerror = (e) => dropped(session, e.error?.message || 'The browser could not encode the picture.');
    recorder.start(PIECE_MS);
  }

  async function startWhip(session, values) {
    openTracks(session);
    const peer = new RTCPeerConnection({ bundlePolicy: 'max-bundle' });
    session.peer = peer;
    for (const track of session.stream.getTracks()) {
      const t = peer.addTransceiver(track, { direction: 'sendonly', streams: [session.stream], ...(track.kind === 'video' ? { sendEncodings: [{ maxBitrate: session.kbps * 1000, maxFramerate: session.fps }] } : {}) });
      const codecs = track.kind === 'video' && RTCRtpSender.getCapabilities?.('video')?.codecs;
      if (codecs) t.setCodecPreferences?.(h264First(codecs));
    }
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected') wentLive(session);
      else if (peer.connectionState === 'failed') dropped(session, 'The connection to the server was lost.');
    };
    await peer.setLocalDescription(await peer.createOffer());
    await gathered(peer);
    const token = String(values['stream.key'] || '').trim();
    const answer = await post('/api/whip', { url: values['stream.url'], token, sdp: peer.localDescription.sdp });
    session.end = answer.resource ? () => post('/api/whip', { url: answer.resource, token, end: true }) : null;
    if (session.closed) {
      session.end?.().catch(() => {});
      return;
    }
    await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
    session.watch = setInterval(() => {
      clearInterval(session.watch);
      if (!session.liveAt) dropped(session, 'The server answered but no connection came up.');
    }, 20_000);
  }

  function wentLive(session) {
    if (session.closed || session.liveAt) return;
    session.liveAt = performance.now();
    startedAt ||= session.liveAt;
    change('live', '');
  }

  async function begin() {
    const values = Object.fromEntries(['kind', 'url', 'key', 'kbps', 'fps', 'size'].map((k) => ['stream.' + k, value(k)]));
    const session = { fps: Number(values['stream.fps']) || 30, kbps: Number(values['stream.kbps']) || 4500, closed: false, liveAt: 0 };
    run = session;
    change('starting', '');
    try {
      await (values['stream.kind'] === 'whip' ? startWhip : startRecorder)(session, values);
    } catch (e) {
      if (session.closed) return;
      // A refusal on the first try is a wrong address or key: say so at once.
      if (!startedAt) tries = RETRY_SECONDS.length;
      dropped(session, e.message);
    }
  }

  return {
    start() {
      if (state !== 'off') return '';
      const why = bridge.available ? streamProblem({ 'stream.kind': value('kind'), 'stream.url': value('url'), 'stream.key': value('key') }) : 'Live streaming needs launch.py.';
      if (why) return why;
      tries = 0;
      begin();
      return '';
    },
    stop() {
      clearTimeout(retry);
      const session = run;
      run = null;
      startedAt = 0;
      if (session) {
        closeSession(session);
        if (session.peer) session.end?.().catch(() => {});
        else post('/api/stream-stop', { slot }).catch(() => {});
      }
      if (state !== 'off') change('off', '');
    },
    status,
    // Called once a frame: keeps the streamed canvas on the program.
    frame(now = performance.now()) {
      if (!(run?.stream || run?.encoder)) return;
      const step = 1000 / run.fps;
      if (now - lastDraw < step - 2) return;
      // A late picture does not delay the next ones, or the stream would fall below its rate.
      lastDraw = now - lastDraw > 2 * step ? now : lastDraw + step;
      draw();
      run.encoder?.frame(now);
    },
    dispose() {
      this.stop();
    },
  };
}

// The Go live button and its line of status, next to Record program.
export function mountStreamButton({ button, line, stream, notify, openSettings, label = 'Go live' }) {
  const show = () => {
    const { state, error, seconds } = stream.status();
    const on = state !== 'off';
    button.textContent = on ? 'Stop streaming' : label;
    button.setAttribute('aria-pressed', String(on));
    line.dataset.state = state;
    line.textContent = {
      off: error ? 'Stopped: ' + error : '',
      starting: 'Connecting…',
      live: 'Live for ' + clockText(seconds),
      waiting: 'Dropped, trying again. ' + error,
    }[state];
  };
  button.onclick = () => {
    if (stream.status().state !== 'off') return stream.stop();
    const why = stream.start();
    if (!why) return;
    notify(why);
    openSettings();
  };
  const timer = setInterval(() => stream.status().state === 'live' && show(), 1000);
  show();
  return { show, dispose: () => clearInterval(timer) };
}
