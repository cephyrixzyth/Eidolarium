import { launcherRestarted } from './ndi-input.js';

const FIRST_AUDIO_MS = 6000;
const START_BUFFER = 0.07;
const MAX_BUFFER = 0.35;

export async function readAudioFrame(response) {
  if (response.status === 204) return null;
  if (!response.ok) throw new Error('The launcher refused audio input (' + response.status + ').');
  const seq = Number(response.headers.get('X-Frame-Seq'));
  const rate = Number(response.headers.get('X-Audio-Sample-Rate'));
  const channels = Number(response.headers.get('X-Audio-Channels'));
  const data = new DataView(await response.arrayBuffer());
  const samples = data.byteLength / (4 * channels);
  if (!Number.isSafeInteger(seq) || seq < 1 || !Number.isInteger(rate) || rate < 8000 || rate > 192000 ||
      (channels !== 1 && channels !== 2) || !Number.isInteger(samples) || samples < 1 || samples > rate / 2)
    throw new Error('Invalid launcher audio frame.');
  const planes = Array.from({ length: channels }, (_, channel) => {
    const plane = new Float32Array(samples);
    for (let i = 0; i < samples; i++) {
      const value = data.getFloat32((channel * samples + i) * 4, true);
      plane[i] = Number.isFinite(value) ? value : 0;
    }
    return plane;
  });
  return { seq, rate, planes };
}

export async function openBridgeAudio(context, path, label, controller, onEnded) {
  const { signal } = controller;
  const node = context.createGain();
  const playing = new Set();
  let seq = 0;
  let nextTime = 0;
  let lastAudio = performance.now();
  let error = '';

  signal.addEventListener('abort', () => {
    for (const block of playing) {
      block.stop();
      block.disconnect();
    }
    playing.clear();
  }, { once: true });

  async function pull() {
    const response = await fetch(path + '&after=' + seq, {
      cache: 'no-store',
      headers: { 'X-Eidolarium-Bridge': '1' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(2000)]),
    });
    if (response.status === 404) throw new Error('Start Eidolarium with the local launcher to use ' + label + '.');
    error = response.headers.get('X-Audio-Error') || '';
    if (launcherRestarted(response, seq)) seq = 0;
    const frame = await readAudioFrame(response);
    signal.throwIfAborted();
    if (!frame || frame.seq <= seq) return false;
    const now = context.currentTime;
    if (nextTime < now) nextTime = now + START_BUFFER;
    seq = frame.seq;
    lastAudio = performance.now();
    if (nextTime > now + MAX_BUFFER) return true;
    const buffer = context.createBuffer(frame.planes.length, frame.planes[0].length, frame.rate);
    frame.planes.forEach((plane, channel) => buffer.copyToChannel(plane, channel));
    const block = context.createBufferSource();
    block.buffer = buffer;
    block.connect(node);
    playing.add(block);
    block.onended = () => {
      playing.delete(block);
      block.disconnect();
    };
    block.start(nextTime);
    nextTime += buffer.duration;
    return true;
  }

  const delay = () => new Promise((resolve) => setTimeout(resolve, 60));
  const deadline = setTimeout(() => controller.abort(), FIRST_AUDIO_MS);
  try {
    while (!(await pull())) {
      if (error) throw new Error(error);
      await delay();
    }
  } catch (err) {
    controller.abort();
    if (err.name === 'AbortError') throw new Error('No audio arrived from ' + label + '.');
    throw err;
  } finally {
    clearTimeout(deadline);
  }

  // Leave time for the caller to connect the output to the analyser.
  setTimeout(async () => {
    while (!signal.aborted) {
      try {
        if (await pull()) continue;
      } catch {
        if (signal.aborted) return;
      }
      if (performance.now() - lastAudio >= FIRST_AUDIO_MS) {
        controller.abort();
        onEnded();
        return;
      }
      await delay();
    }
  }, 0);
  return node;
}
