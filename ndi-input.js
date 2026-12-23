// NDI input through the launcher (video_in.py). The launcher receives the NDI
// source and this module pulls its newest frame as raw RGBA, draws it on a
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

export function frameUrl(name, after = 0) {
  return '/api/video-in/frame?source=' + encodeURIComponent(name) + '&after=' + Math.max(0, after | 0);
}

// True when the launcher's newest frame number is below the one this page holds:
// the launcher was restarted and counts from one again. Without starting over,
// the page would wait for the new count to pass the old one (minutes or hours).
export function launcherRestarted(res, seq) {
  const newest = res.status === 204 ? res.headers.get('X-Frame-Seq') : null;
  return newest !== null && newest !== '' && Number(newest) < seq;
}

// Reads one frame response: {seq, width, height, pixels} or null when the
// launcher had nothing newer. Throws on a malformed frame.
export async function readFrame(res) {
  if (res.status === 204) return null;
  if (!res.ok) throw new Error('The launcher refused the video input (' + res.status + ').');
  const width = Number(res.headers.get('X-Frame-Width')),
    height = Number(res.headers.get('X-Frame-Height')),
    seq = Number(res.headers.get('X-Frame-Seq'));
  const pixels = new Uint8ClampedArray(await res.arrayBuffer());
  if (!(width > 0 && height > 0) || pixels.length !== width * height * 4) throw new Error('NDI frame size did not match.');
  return { seq, width, height, pixels };
}

export function openNdiStream(name, options) {
  return openFrameStream((after) => frameUrl(name, after), 'the NDI source ' + name, options);
}

// Pulls raw frames from a launcher endpoint into a canvas and returns its
// live video stream. urlFor(after) builds the request for frames newer than
// the given sequence number. Shared by NDI, Spout, Syphon and depth sensor input.
// No new frame for this long marks a frame-stream input as stalled.
export const STALL_MS = 1000;
export async function openFrameStream(urlFor, label, { fetcher = globalThis.fetch, doc = document, decode = readFrame } = {}) {
  const canvas = doc.createElement('canvas');
  canvas.width = 16;
  canvas.height = 9;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream();
  const track = stream.getVideoTracks()[0];
  let seq = 0,
    error = '';
  const ended = () => track.readyState === 'ended';
  async function pull() {
    const res = await fetcher(urlFor(seq), { cache: 'no-store' });
    error = res.headers.get('X-Video-Error') || '';
    if (launcherRestarted(res, seq)) seq = 0;
    const frame = await decode(res);
    if (!frame || ended()) return false;
    if (canvas.width !== frame.width || canvas.height !== frame.height) {
      canvas.width = frame.width;
      canvas.height = frame.height;
    }
    ctx.putImageData(new ImageData(frame.pixels, frame.width, frame.height), 0, 0);
    seq = frame.seq;
    return true;
  }
  // Wait for the first picture so a wrong or silent source reports at once.
  const deadline = performance.now() + FIRST_FRAME_MS;
  try {
    for (;;) {
      if (await pull()) break;
      if (performance.now() > deadline) throw new Error(error || 'No picture arrived from ' + label + '.');
    }
  } catch (e) {
    track.stop();
    throw e;
  }
  (async () => {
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
        if (stalled) {
          stalled = false;
          track.dispatchEvent?.(new Event('eidolarium-resumed'));
        }
      } else if (!stalled && now - lastFrame > STALL_MS) {
        stalled = true;
        track.dispatchEvent?.(new Event('eidolarium-stalled'));
      }
      if (misses > 2) await new Promise((r) => setTimeout(r, Math.min(1000, misses * 50)));
    }
  })();
  return stream;
}
