import './legacy-names.js'; // First: moves this browser's saved settings to their new names.
import { localSignal, readSignal, copyCode } from './remote.js';
import { setHdr } from './hdr-output.js';
import { createMappedOutput, layoutConfig, validateProjection } from './projection.js';
import {
  defaultNetworkSettings,
  validateNetworkSettings,
  describeSettings,
  describeReport,
  createClock,
  decodedRate,
  createParts,
  MAX_ROUTE,
} from './network-stream.js';
import { createPlayout } from './network-playout.js';
import { createNudge } from './receiver-nudge.js';

const el = (id) => document.getElementById(id);
const canvas = document.querySelector('canvas');
const video = document.querySelector('video');
let painter = createMappedOutput(canvas);
const status = el('state');
const accept = el('accept');
const project = el('project');
let media = null; // opened when a route has surfaces with their own media
let held = false, // the last picture stays up after the connection closed
  session = null,
  rendering = true,
  frameId = 0;

function blank() {
  el('screen').dataset.timing = 'off';
  if (el('screen').dataset.signal === 'live') {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  canvas.style.visibility = 'hidden';
  el('screen').dataset.signal = 'black';
}
// An outage blanks the screen and drops every frame captured before it, so recovery
// waits for fresh video instead of replaying the last pre-outage image.
function interrupt(record) {
  record.playout.clear();
  if (!holding(record)) blank();
}
// Option on this receiver: keep the last picture up while the signal is away
// instead of going black. A stage blackout always wins.
const HOLD_KEY = 'eidolarium.receiver-hold.v1';
let hold = false;
try {
  hold = localStorage.getItem(HOLD_KEY) === '1';
} catch {
  /* Storage is blocked: the option lasts until the page closes. */
}
el('hold').checked = hold;
el('hold').onchange = () => {
  hold = el('hold').checked;
  try {
    localStorage.setItem(HOLD_KEY, hold ? '1' : '0');
  } catch {}
};
const HDR_KEY = 'eidolarium.receiver-hdr.v1';
try {
  el('hdr').checked = localStorage.getItem(HDR_KEY) === '1';
} catch {
  /* As above. */
}
const syncHdr = () => setHdr({ on: el('hdr').checked }, (text) => (el('state').textContent = text));
el('hdr').onchange = () => {
  syncHdr();
  try {
    localStorage.setItem(HDR_KEY, el('hdr').checked ? '1' : '0');
  } catch {}
};
syncHdr();
const holding = (record) => hold && !!record && !record.black && el('screen').dataset.signal === 'live';
// Immediate mode asks the browser for its smallest jitter buffer; a requested
// delay is handled by the playout scheduler instead.
function tuneReceiver(record) {
  const receiver = record.rtpReceiver;
  if (!receiver) return;
  try {
    if ('jitterBufferTarget' in receiver) receiver.jitterBufferTarget = record.settings?.delay ? null : 0;
    else if ('playoutDelayHint' in receiver) receiver.playoutDelayHint = record.settings?.delay ? null : 0;
  } catch {
    /* Older browsers keep their default buffering. */
  }
}
function reset(message, keep = false) {
  const old = session;
  session = null;
  if (!(keep && holding(old))) blank();
  else held = true;
  if (old) {
    clearInterval(old.watcher);
    if (old.callback !== undefined) video.cancelVideoFrameCallback?.(old.callback);
    old.playout.clear();
    old.peer.onconnectionstatechange = null;
    if (old.channel) {
      old.channel.onclose = null;
      old.channel.onmessage = null;
    }
    old.peer.close();
  }
  video.srcObject = null;
  project.disabled = true;
  accept.disabled = false;
  el('answer').value = '';
  el('stream-profile').textContent = '';
  el('measurements').textContent = 'Waiting for decoded video.';
  el('answer-box').hidden = true;
  el('disconnect').hidden = true;
  status.textContent = message;
}
function applyMessage(record, text) {
  if (typeof text !== 'string' || text.length > MAX_ROUTE) return;
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return;
  }
  if (msg?.type === 'part') {
    const whole = record.parts.add(msg);
    if (whole) applyMessage(record, whole);
  } else if (msg?.type === 'route') {
    try {
      const one = layoutConfig();
      one.outputs[0] = msg.output;
      one.grid = msg.grid;
      const valid = validateProjection(one);
      if (!Number.isInteger(msg.index) || msg.index < 0 || msg.index >= 16) return;
      record.map = valid.outputs[0];
      record.grid = valid.grid;
      if (!media && valid.outputs[0].surfaces?.some((v) => v.source.type === 'media'))
        import('./surface-media.js').then((m) => (media ??= m.createSurfaceMedia())).catch(() => {});
      record.index = msg.index;
      record.label = 'Output ' + String(msg.index + 1).padStart(2, '0');
    } catch {
      record.map = null;
      blank();
    }
  } else if (msg?.type === 'pulse' && typeof msg.black === 'boolean') {
    record.lastPulse = performance.now();
    if (record.black !== msg.black) record.playout.clear();
    record.black = msg.black;
    if (Number.isFinite(msg.beat) && msg.bpm > 0 && msg.bpm < 1000) record.beat = { at: msg.beat, bpm: msg.bpm, seen: performance.now() };
    if (record.black) blank();
    if (record.map) {
      project.disabled = false;
      status.textContent =
        record.label + (record.black ? ' · stage blackout' : ' · network signal connected');
    }
  } else if (msg?.type === 'stream-settings') {
    try {
      record.settings = validateNetworkSettings(msg);
      record.playout.clear();
      tuneReceiver(record);
      el('stream-profile').textContent = 'Requested · ' + describeSettings(record.settings);
    } catch {
      /* Keep the last accepted stream settings. */
    }
  } else if (
    msg?.type === 'clock-reply' &&
    record.pendingClock !== null &&
    msg.t0 === record.pendingClock
  ) {
    record.clock.observe(msg.t0, msg.t1, msg.t2, performance.now());
    record.pendingClock = null;
  } else if (msg?.type === 'timing-mark') {
    const now = performance.now(),
      clock = record.clock.best(now);
    if (
      record.map &&
      video.videoWidth &&
      clock &&
      Number.isFinite(msg.target) &&
      Math.abs(msg.target - now - clock.offset) < 5000
    ) {
      record.mark = msg.target;
      const pattern = document.createElement('canvas');
      pattern.width = video.videoWidth;
      pattern.height = video.videoHeight;
      const ctx = pattern.getContext('2d', { alpha: false });
      const [x, y, w, h] = record.map.crop.map((n, i) => n * (i % 2 ? pattern.height : pattern.width));
      ctx.fillStyle = '#101010';
      ctx.fillRect(0, 0, pattern.width, pattern.height);
      ctx.strokeStyle = 'white';
      ctx.lineWidth = Math.max(2, Math.min(w, h) * 0.035);
      ctx.strokeRect(x + w * 0.06, y + h * 0.06, w * 0.88, h * 0.88);
      ctx.fillStyle = 'white';
      ctx.fillRect(x + w * 0.32, y + h * 0.465, w * 0.36, h * 0.07);
      ctx.fillRect(x + w * 0.465, y + h * 0.32, w * 0.07, h * 0.36);
      record.markFrame = pattern;
    }
  } else if (msg?.type === 'end') reset('The stage disconnected. Pair again for another session.');
}

function monitor(record) {
  const send = (data) => {
    if (record.channel?.readyState === 'open' && record.channel.bufferedAmount < 32768)
      record.channel.send(JSON.stringify(data));
  };
  const measure = async () => {
    if (session !== record || record.channel?.readyState !== 'open') return;
    const now = performance.now();
    record.pendingClock = now;
    send({ type: 'clock-probe', t0: now });
    if (record.measuring) return;
    record.measuring = true;
    let fps = null;
    try {
      const stats = await record.rtpReceiver?.getStats();
      const stat =
        stats &&
        [...stats.values()].find(
          (s) => s.type === 'inbound-rtp' && s.kind === 'video' && Number.isFinite(s.framesDecoded),
        );
      if (stat) {
        fps = decodedRate(record.lastStat, stat);
        record.lastStat = { timestamp: stat.timestamp, framesDecoded: stat.framesDecoded };
      }
    } catch {
      /* Decoded rate remains unknown if the browser omits inbound statistics. */
    } finally {
      record.measuring = false;
    }
    if (session !== record) return;
    const clock = record.clock.best(performance.now());
    const mode = !record.settings.delay
      ? 'immediate'
      : !record.playout.supported
        ? 'unsupported'
        : !clock
          ? 'locking'
          : record.playout.mode;
    const presentedSample = { timestamp: now, framesDecoded: record.playout.shown };
    const presentedFps = decodedRate(record.lastPresented, presentedSample);
    record.lastPresented = presentedSample;
    const info = {
      width: video.videoWidth,
      height: video.videoHeight,
      fps: fps !== null && fps >= 0 && fps <= 240 ? fps : null,
      presentedFps:
        ['capture', 'arrival'].includes(mode) &&
        presentedFps !== null &&
        presentedFps >= 0 &&
        presentedFps <= 240
          ? presentedFps
          : null,
      rtt: clock?.rtt ?? null,
      mode,
      late:
        record.settings.delay && record.playout.late !== null
          ? Math.min(5000, record.playout.late)
          : null,
    };
    const readout = el('measurements');
    readout.textContent = describeReport(info);
    readout.dataset.mode = mode;
    send({ type: 'receiver-report', ...info });
  };
  if (record.playout.supported) {
    const callback = (now, metadata) => {
      if (session !== record) return;
      if (!record.black && now - record.lastPulse <= 3500)
        record.playout.sample(now, metadata, record.clock.best(now), record.settings);
      record.callback = video.requestVideoFrameCallback(callback);
    };
    record.callback = video.requestVideoFrameCallback(callback);
  }
  record.watcher = setInterval(measure, 1000);
  measure();
}

async function begin() {
  let record;
  try {
    if (session) return;
    const signal = readSignal(el('offer').value, 'offer');
    const peer = new RTCPeerConnection({ iceServers: [] });
    record = {
      peer,
      lastPulse: -Infinity,
      black: true,
      grid: false,
      map: null,
      clock: createClock(),
      settings: defaultNetworkSettings(),
      playout: createPlayout(video),
      parts: createParts(),
      pendingClock: null,
      mark: -Infinity,
    };
    session = record;
    held = false;
    accept.disabled = true;
    el('disconnect').hidden = false;
    blank();
    status.textContent = 'Discovering local routes…';
    peer.ontrack = (event) => {
      if (session !== record || event.track.kind !== 'video') return;
      record.rtpReceiver = event.receiver;
      tuneReceiver(record);
      video.srcObject = event.streams[0] || new MediaStream([event.track]);
      video.play().catch(() => {
        status.textContent = 'Choose Project fullscreen to start video playback.';
      });
      event.track.onmute = () => {
        if (session === record) interrupt(record);
      };
      event.track.onended = () => {
        if (session === record) reset('The video stream ended. Pair again.', true);
      };
    };
    peer.ondatachannel = (event) => {
      const channel = event.channel;
      if (channel.label !== 'eidolarium-mapping' || record.channel) {
        channel.close();
        return;
      }
      record.channel = channel;
      monitor(record);
      channel.onmessage = (e) => {
        if (session === record) applyMessage(record, e.data);
      };
      channel.onclose = () => {
        if (session === record) reset('The network connection closed. Pair again.', true);
      };
    };
    peer.onconnectionstatechange = () => {
      if (session !== record) return;
      if (peer.connectionState === 'failed' || peer.connectionState === 'closed')
        reset('Connection lost. Create a fresh pairing.', peer.connectionState === 'failed');
      else if (peer.connectionState === 'disconnected') {
        record.lastPulse = -Infinity;
        interrupt(record);
        status.textContent = holding(record) ? 'Signal lost. Holding the last picture.' : 'Signal lost. Output is black.';
      }
    };
    await peer.setRemoteDescription(signal.description);
    const answer = await localSignal(peer, 'answer', signal.id, el('address').value);
    if (session !== record) return;
    el('answer').value = answer;
    el('answer-box').hidden = false;
    status.textContent = 'Send the answer to the stage computer.';
  } catch (error) {
    if (!record || session === record) reset(error.message);
  }
}

function draw() {
  if (!rendering) return;
  // First, so that one frame that fails does not end the picture.
  frameId = requestAnimationFrame(draw);
  const s = session;
  const now = performance.now();
  const alive =
    s &&
    s.map &&
    s.peer.connectionState === 'connected' &&
    s.channel?.readyState === 'open' &&
    now - s.lastPulse <= 3500;
  const track = video.srcObject?.getVideoTracks()[0];
  if (alive && !s.black && track && !track.muted && video.readyState >= 2) {
    const clock = s.clock.best(now);
    const timed = s.settings.delay > 0 && s.playout.supported && clock;
    const image = timed ? s.playout.present(now + clock.offset) : video;
    const markTime = clock ? now + clock.offset - s.mark : Infinity;
    const mark = !!(s.markFrame && markTime >= 0 && markTime < 1000 && image);
    if (s.markFrame && markTime >= 1000) s.markFrame = null;
    if (image) {
      const map = nudge.apply(s.map, s.index);
      painter.render(mark ? s.markFrame : image, map, {
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio || 1,
        grid: !mark && s.grid,
        blackout: false,
        beat: s.beat ? s.beat.at + ((now - s.beat.seen) / 60000) * s.beat.bpm : undefined,
        pictureOf: media ? (v) => media.pictureOf(v) : undefined,
      });
      nudge.draw(canvas.getContext('2d'), map);
      canvas.style.visibility = 'visible';
      el('screen').dataset.signal = 'live';
      const timing = mark ? 'mark' : 'off';
      if (el('screen').dataset.timing !== timing) el('screen').dataset.timing = timing;
    } else if (el('screen').dataset.signal !== 'live') blank();
  } else {
    if (s && el('screen').dataset.signal === 'live') s.playout.clear();
    if (s ? !holding(s) : !held) blank();
    if (s && s.channel?.readyState === 'open' && now - s.lastPulse > 3500)
      status.textContent = holding(s) ? 'Stage heartbeat lost. Holding the last picture.' : 'Stage heartbeat lost. Output is black.';
  }
}
async function returnToPairing() {
  nudge.stop();
  document.body.classList.remove('projecting');
  if (document.fullscreenElement) {
    try {
      await document.exitFullscreen();
    } catch {}
  }
}
project.onclick = async () => {
  video.play().catch(() => {});
  document.body.classList.add('projecting');
  try {
    await document.documentElement.requestFullscreen();
  } catch {
    status.textContent = 'Use the browser fullscreen command on the projector display.';
  }
};
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) document.body.classList.remove('projecting');
});
el('screen').ondblclick = returnToPairing;
// Corrections made at the projector, kept on this computer.
const nudge = createNudge({ index: () => (session?.map ? session.index : null), size: () => [canvas.width, canvas.height] });
el('nudge-save').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([nudge.toFile()], { type: 'application/json' }));
  a.download = 'eidolarium-nudge.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
el('nudge-load').onclick = () => el('nudge-file').click();
el('nudge-file').onchange = async () => {
  const file = el('nudge-file').files[0];
  el('nudge-file').value = '';
  if (!file) return;
  try {
    const n = nudge.fromFile(await file.text());
    status.textContent = 'Corrections loaded for ' + n + (n === 1 ? ' output.' : ' outputs.');
  } catch (error) {
    status.textContent = error.message;
  }
};
document.addEventListener('keydown', (event) => {
  if (document.body.classList.contains('projecting') && nudge.key(event)) return event.preventDefault();
  if (event.key === 'Escape' && document.body.classList.contains('projecting')) returnToPairing();
});
el('copy').onclick = () => copyCode(el('answer'), status);
el('disconnect').onclick = () => {
  held = false;
  reset('Disconnected. Paste a fresh offer to pair again.');
};
accept.onclick = begin;
if (!window.RTCPeerConnection || !window.isSecureContext) {
  accept.disabled = true;
  status.textContent = 'Use a WebRTC-capable browser at localhost or HTTPS.';
}
window.addEventListener('pagehide', (event) => {
  rendering = false;
  cancelAnimationFrame(frameId);
  reset('Receiver closed.');
  // A page kept in the back-forward cache keeps its painter so pageshow can resume drawing.
  if (!event.persisted) {
    painter?.dispose();
    painter = null;
  }
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted || rendering) return;
  painter ||= createMappedOutput(canvas);
  rendering = true;
  reset('Paste a fresh offer to pair again.');
  frameId = requestAnimationFrame(draw);
});
// Opened by the studio on a TV or display (Cast selected output): the browser
// carries the pairing codes, and there is nobody here to press a button.
navigator.presentation?.receiver?.connectionList.then((list) => {
  document.body.classList.add('projecting');
  const add = (connection) => {
    const send = (data) => connection.send(JSON.stringify(data));
    connection.addEventListener('message', async (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg?.type !== 'offer' || typeof msg.text !== 'string') return;
        el('offer').value = msg.text;
        await begin();
        send(el('answer').value ? { type: 'answer', text: el('answer').value } : { type: 'problem', text: status.textContent });
      } catch (error) {
        send({ type: 'problem', text: error.message });
      }
    });
    send({ type: 'ready' });
  };
  list.connections.forEach(add);
  list.addEventListener('connectionavailable', (e) => add(e.connection));
});
blank();
draw();
