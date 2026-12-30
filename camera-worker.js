// Fetches and decodes a network camera away from the page (stream-input.js starts it). The
// page draws the show in long turns, and pictures that had to wait for it came late and few.
import { createCameraReader, fitWidth } from './camera-decode.js';
import { followFrames, yuvFrame } from './ndi-input.js';
import { cameraSource } from './stream-input.js';

self.onmessage = async ({ data: { address, label, yuv, pictures } }) => {
  const writer = pictures.getWriter();
  let over = false,
    side = null,
    writing = 0;
  writer.closed.catch(() => {}).then(() => (over = true)); // The page stopped the video.
  /** Sends a picture on, at most 1,920 pixels wide. Closes it. */
  function send(picture, width, height) {
    const timestamp = Math.round(performance.now() * 1000);
    let out;
    if (picture instanceof VideoFrame && picture.displayWidth === width && picture.format !== 'I422') out = new VideoFrame(picture, { timestamp });
    else {
      side ||= new OffscreenCanvas(width, height).getContext('2d', { alpha: false });
      if (side.canvas.width !== width || side.canvas.height !== height) [side.canvas.width, side.canvas.height] = [width, height];
      side.drawImage(picture, 0, 0, width, height);
      out = new VideoFrame(side.canvas, { timestamp });
    }
    picture.close();
    // Pictures that the page has no time for are left out, not kept waiting.
    if (writing > 1 || over) return out.close();
    writing++;
    writer.write(out).catch(() => (over = true)).finally(() => writing--);
  }
  let shown = 0;
  const show = (frame) => {
    shown++;
    const { width, height } = frame;
    if (frame.picture) return send(frame.picture, width, height);
    if (frame.yuv) return send(yuvFrame(frame.pixels, width, height), width, height);
    send(new VideoFrame(frame.pixels, { format: 'RGBA', codedWidth: width, codedHeight: height, timestamp: 0 }), width, height);
  };
  const reader = await createCameraReader(null, (picture) => show({ picture, ...fitWidth(picture.displayWidth, picture.displayHeight) }));
  try {
    const source = await cameraSource(address, reader, yuv);
    await followFrames(source.urlFor, label, {
      ...source, decode: reader.decode, show, count: () => shown, ended: () => over,
      onFirst: () => self.postMessage({ say: 'first' }), onStall: (on) => self.postMessage({ say: on ? 'stalled' : 'resumed' }),
    });
  } catch (e) {
    self.postMessage({ say: 'error', message: e.message });
  }
  reader.close();
  writer.close().catch(() => {});
  self.postMessage({ say: 'end' });
};
