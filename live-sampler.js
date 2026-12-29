// Live sampler: records the program for a number of bars into a video clip,
// which then goes into the next empty clip slot as a loop. Recording uses the
// browser's MediaRecorder on the program canvas (VP8/VP9 WebM).

export const SAMPLE_LENGTHS = [
  ['0', 'A still'],
  ['1', '1 bar'],
  ['2', '2 bars'],
  ['4', '4 bars'],
  ['8', '8 bars'],
];

// Seconds for `bars` at `bpm` and `beatsPerBar`, capped at two minutes.
export function sampleSeconds(bars, bpm, beatsPerBar = 4) {
  const b = Math.max(20, Math.min(300, Number(bpm) || 120));
  return Math.min(120, (Number(bars) * beatsPerBar * 60) / b);
}

// The first empty slot, scanning layer by layer (row-major), or null.
export function firstEmptySlot(grid) {
  for (let layer = 0; layer < grid.layers.length; layer++) {
    const slot = grid.layers[layer].slots.findIndex((s) => !s);
    if (slot >= 0) return [layer, slot];
  }
  return null;
}

/** A canvas that keeps the picture `canvas` shows now. It is painted again and again, as a recorder takes only new pictures. */
export function heldCanvas(canvas) {
  const still = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }),
    copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }),
    ctx = still.getContext('2d');
  copy.getContext('2d').drawImage(canvas, 0, 0);
  ctx.drawImage(copy, 0, 0);
  const timer = setInterval(() => ctx.drawImage(copy, 0, 0), 40);
  return { canvas: still, stop: () => clearInterval(timer) };
}

const TYPES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

// Records `canvas` for `seconds`; resolves to a File. onProgress(0..1).
export function recordCanvas(canvas, seconds, { fps = 30, name = 'Sample', onProgress = () => {} } = {}) {
  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function')
    return Promise.reject(new Error('This browser cannot record the program.'));
  const type = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 8e6 } : undefined);
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const tick = setInterval(() => onProgress(Math.min(1, (performance.now() - start) / (seconds * 1000))), 100);
    recorder.onerror = (e) => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
      reject(e.error || new Error('Recording failed.'));
    };
    recorder.onstop = () => {
      clearInterval(tick);
      stream.getTracks().forEach((t) => t.stop());
      onProgress(1);
      const blob = new Blob(chunks, { type: 'video/webm' });
      if (!blob.size) return reject(new Error('Nothing was recorded.'));
      resolve(new File([blob], name + '.webm', { type: 'video/webm' }));
    };
    recorder.start(250);
    setTimeout(() => recorder.state !== 'inactive' && recorder.stop(), seconds * 1000);
  });
}
