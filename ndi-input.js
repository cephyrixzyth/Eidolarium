// NDI input through the launcher (video_in.py). The launcher receives the NDI
// source and this module pulls its newest frame as raw RGBA or YUV, draws it on a
// canvas and hands out the canvas as a live video stream, so camera layers and
// person effects treat it like any other live video.

export const NDI_PREFIX = 'ndi:';
const FIRST_FRAME_MS = 6000;

export function isNdiChoice(choice) {
  return typeof choice === 'string' && choice.startsWith(NDI_PREFIX) && choice.length > NDI_PREFIX.length;
}

export function ndiChoice(name) {
  return NDI_PREFIX + name;
}

// Sources the launcher can see, or [] without the launcher or the NDI runtime.
export async function listNdiSources(fetcher = globalThis.fetch) {
  try {
    const res = await fetcher('/api/video-in/sources', { cache: 'no-store' });
    if (!res.ok) return [];
    const info = await res.json();
    return Array.isArray(info?.sources) ? info.sources.filter((s) => typeof s === 'string' && s) : [];
  } catch {
    return [];
  }
}

export function frameUrl(name, after = 0, yuv = false) {
  return '/api/video-in/frame?source=' + encodeURIComponent(name) + '&after=' + Math.max(0, after | 0) + (yuv ? '&yuv=1' : '');
}

// NDI carries HD colours (BT.709) at every picture size.
export function yuvFrame(pixels, width, height) {
  return new VideoFrame(pixels, {
    format: 'I422',
    codedWidth: width,
    codedHeight: height,
    timestamp: 0,
    colorSpace: { matrix: 'bt709', primaries: 'bt709', transfer: 'bt709', fullRange: false },
  });
}

// Whether this browser draws YUV 4:2:2 pictures, which are half the size of RGBA.
// Browsers offer them on this computer or over HTTPS only.
let yuvWorks;
export function drawsYuv(doc = document) {
  if (yuvWorks !== undefined) return yuvWorks;
  yuvWorks = false;
  try {
    const ctx = doc.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const red = yuvFrame(new Uint8Array([...Array(16).fill(63), ...Array(8).fill(102), ...Array(8).fill(240)]), 4, 4);
    ctx.drawImage(red, 0, 0);
    red.close();
    const [r, g, b] = ctx.getImageData(1, 1, 1, 1).data;
    yuvWorks = r > 230 && g < 25 && b < 25;
  } catch {
    /* RGBA it is. */
  }
  return yuvWorks;
}

// True when the launcher's newest frame number is below the one this page holds:
// the launcher was restarted and counts from one again. Without starting over,
// the page would wait for the new count to pass the old one (minutes or hours).
export function launcherRestarted(res, seq) {
  const newest = res.status === 204 ? res.headers.get('X-Frame-Seq') : null;
  return newest !== null && newest !== '' && Number(newest) < seq;
}

// Reads one frame response: {seq, width, height, pixels, yuv} or null when the
// launcher had nothing newer. Throws on a malformed frame.
export async function readFrame(res) {
  if (res.status === 204) return null;
  if (!res.ok) throw new Error('The launcher refused the video input (' + res.status + ').');
  const width = Number(res.headers.get('X-Frame-Width')),
    height = Number(res.headers.get('X-Frame-Height')),
    seq = Number(res.headers.get('X-Frame-Seq'));
  const yuv = res.headers.get('X-Frame-Format') === 'I422';
  const pixels = new Uint8ClampedArray(await res.arrayBuffer());
  if (!(width > 0 && height > 0) || pixels.length !== width * height * (yuv ? 2 : 4)) throw new Error('NDI frame size did not match.');
  return { seq, width, height, pixels, yuv };
}

export function openNdiStream(name, options) {
  const yuv = drawsYuv(options?.doc);
  return openFrameStream((after) => frameUrl(name, after, yuv), 'the NDI source ' + name, options);
}

// No new frame for this long marks a frame-stream input as stalled.
export const STALL_MS = 1000;
// Pulls frames from a launcher endpoint and shows each until `ended`. Throws when no first
// one comes. `count` tells how many were shown, for a decoder that shows some by itself.
export async function followFrames(urlFor, label, { fetcher = globalThis.fetch, decode = readFrame, firstFrame = FIRST_FRAME_MS, show, count, ended, onFirst = () => {}, onStall = () => {} }) {
  let seq = 0,
    error = '',
    own = 0;
  const all = count || (() => own);
  async function pull() {
    const before = all();
    const res = await fetcher(urlFor(seq), { cache: 'no-store' });
    error = res.headers.get('X-Video-Error') || '';
    if (launcherRestarted(res, seq)) seq = 0;
    const frame = await decode(res);
    if (ended()) {
      frame?.picture?.close();
      return false;
    }
    if (frame) seq = frame.seq; // Also when it was taken but the decoder needs more for a picture.
    if (frame && !frame.waiting) {
      own++;
      show(frame);
    }
    return all() > before;
  }
  // Wait for the first picture so a wrong or silent source reports at once.
  const deadline = performance.now() + firstFrame;
  while (!(await pull())) {
    if (ended()) return;
    if (performance.now() > deadline) throw new Error(error || 'No picture arrived from ' + label + '.');
  }
  onFirst();
  let misses = 0,
    lastFrame = performance.now(),
    stalled = false;
  while (!ended()) {
    try {
      // The launcher holds each request briefly until a newer frame arrives.
      misses = (await pull()) ? 0 : misses + 1;
    } catch {
      misses++;
    }
    // A sender that disappears leaves the track live but frozen: say so, so
    // the live video can switch to its backup (media-camera.js).
    const now = performance.now();
    if (!misses) {
      lastFrame = now;
      if (stalled) onStall((stalled = false));
    } else if (!stalled && now - lastFrame > STALL_MS) onStall((stalled = true));
    if (misses > 2) await new Promise((r) => setTimeout(r, Math.min(1000, misses * 50)));
  }
}
/** Tells the listeners of a video track that its sender fell silent or is back. */
export const tellStall = (track, on) => track.dispatchEvent?.(new Event(on ? 'eidolarium-stalled' : 'eidolarium-resumed'));

// Draws raw frames from a launcher endpoint on a canvas and returns its
// live video stream. urlFor(after) builds the request for frames newer than
// the given sequence number. Shared by NDI, Spout, Syphon and depth sensor input.
export function openFrameStream(urlFor, label, { doc = document, onEnd = () => {}, ...options } = {}) {
  const canvas = doc.createElement('canvas');
  canvas.width = 16;
  canvas.height = 9;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream();
  const track = stream.getVideoTracks()[0];
  function show(frame) {
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width;
      canvas.height = frame.height;
    }
    // Network cameras hand over a decoded picture (camera-decode.js).
    if (frame.picture) {
      ctx.drawImage(frame.picture, 0, 0, frame.width, frame.height);
      frame.picture.close();
    } else if (frame.yuv) {
      const picture = yuvFrame(frame.pixels, frame.width, frame.height);
      ctx.drawImage(picture, 0, 0);
      picture.close();
    } else ctx.putImageData(new ImageData(frame.pixels, frame.width, frame.height), 0, 0);
  }
  return new Promise((resolve, reject) => {
    followFrames(urlFor, label, { ...options, show, ended: () => track.readyState === 'ended', onFirst: () => resolve(stream), onStall: (on) => tellStall(track, on) })
      .catch((e) => {
        track.stop();
        reject(e);
      })
      .finally(onEnd);
  });
}
