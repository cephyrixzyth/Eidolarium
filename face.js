// Face effects for camera and video layers. The MediaPipe face detector
// (BlazeFace short range, Apache-2.0) finds faces on this computer in the same
// worker as person detection (camera-ai-worker.js); nothing is uploaded. The
// effects blur, pixelate or cover each face, ring it, or light only the faces.
// trackFaces and faceRegions are pure so they are unit tested in Node.

import { createModelRunner } from './camera-ai.js';

export const FACE_EFFECTS = [
  ['none', 'None'],
  ['blur', 'Blur faces'],
  ['pixelate', 'Pixelate faces'],
  ['cover', 'Cover faces in the fill colour'],
  ['ring', 'Ring each face in the outline colour'],
  ['spotlight', 'Light only the faces (darken the rest)'],
];

// Follows faces from one detection to the next: each new box eases from the
// nearest old one, so effects glide instead of jumping. Boxes are 0 to 1.
export function trackFaces(previous, detected, ease = 0.5) {
  const used = new Set();
  return detected.map((box) => {
    let best = -1,
      bestD = Infinity;
    previous.forEach((old, i) => {
      if (used.has(i)) return;
      const d = Math.hypot(old.x + old.w / 2 - (box.x + box.w / 2), old.y + old.h / 2 - (box.y + box.h / 2));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0 || bestD > Math.max(box.w, box.h)) return { ...box };
    used.add(best);
    const old = previous[best];
    const mix = (a, b) => a * ease + b * (1 - ease);
    return { x: mix(old.x, box.x), y: mix(old.y, box.y), w: mix(old.w, box.w), h: mix(old.h, box.h), score: box.score };
  });
}

// Ellipses in pixels for a w × h picture, grown by `size` around each face's centre.
// Mirrored layers flip the picture after this, so the boxes need no flip here.
export function faceRegions(faces, w, h, size = 1.3) {
  return faces.map((f) => ({
    cx: (f.x + f.w / 2) * w,
    cy: (f.y + f.h / 2) * h,
    rx: Math.max(2, (f.w * w * size) / 2),
    // Detector boxes stop at the brow; reach a little higher to take in the hair.
    ry: Math.max(2, (f.h * h * size * 1.15) / 2),
  }));
}

export function createFaceTracker({ maxRate = 20 } = {}) {
  let faces = [],
    lastFrame = NaN,
    lastRun = -1e9,
    lastSeen = 0,
    ease = 0.5;
  const runner = createModelRunner('face', (msg) => {
    if (msg.type !== 'faces') return;
    lastSeen = performance.now();
    faces = trackFaces(faces, msg.faces || [], ease);
    globalThis.dispatchEvent?.(new Event('eidolarium-person-mask'));
  }, { size: 320 });
  return {
    update(video, now = performance.now(), smoothing = 0.5) {
      ease = smoothing;
      const frame = video.currentTime;
      if (!(frame === lastFrame || now - lastRun < 1000 / maxRate - 1) && runner.send(video, now)) {
        lastFrame = frame;
        lastRun = now;
      }
      // A face that has not been seen for a second is gone.
      if (faces.length && now - lastSeen > 1000) faces = [];
      return faces;
    },
    get ready() {
      return runner.status === 'ready';
    },
    get faces() {
      return faces;
    },
    get status() {
      return runner.status;
    },
    get error() {
      return runner.error;
    },
    get ms() {
      return runner.ms;
    },
    dispose() {
      runner.dispose();
      faces = [];
    },
  };
}

// Offline renders wait for each frame's faces before drawing it.
export function createOfflineFaceTracker({ workerUrl = new URL('./camera-ai-worker.js', import.meta.url) } = {}) {
  let worker = null,
    loaded = null,
    id = 0,
    faces = [];
  const waiters = new Map();
  function start() {
    worker = new Worker(workerUrl, { type: 'module' });
    worker.onmessage = ({ data }) => {
      const key = data.type === 'ready' || (data.type === 'error' && data.id === undefined) ? 'load' : data.id;
      const waiter = waiters.get(key);
      if (!waiter) return;
      waiters.delete(key);
      if (data.type === 'error') waiter.reject(new Error('Face detection for the saved clip failed: ' + data.message));
      else waiter.resolve(data);
    };
    loaded = new Promise((resolve, reject) => waiters.set('load', { resolve, reject }));
    worker.postMessage({ type: 'load', kind: 'face' });
  }
  return {
    async update(video, elapsed, smoothing = 0.5, signal) {
      if (!worker) start();
      await loaded;
      signal?.throwIfAborted();
      const sw = video.videoWidth || video.width,
        sh = video.videoHeight || video.height;
      const scale = Math.min(1, 320 / Math.max(sw, sh));
      const bitmap = await createImageBitmap(video, { resizeWidth: Math.max(1, Math.round(sw * scale)), resizeHeight: Math.max(1, Math.round(sh * scale)) });
      const n = ++id;
      const result = await new Promise((resolve, reject) => {
        waiters.set(n, { resolve, reject });
        worker.postMessage({ type: 'frame', id: n, stamp: elapsed * 1000, bitmap }, [bitmap]);
      });
      faces = trackFaces(faces, result.faces || [], smoothing);
      return faces;
    },
    get faces() {
      return faces;
    },
    dispose() {
      worker?.terminate();
      worker = null;
      for (const w of waiters.values()) w.reject(new Error('Face detection was closed.'));
      waiters.clear();
    },
  };
}

function ellipse(ctx, r) {
  ctx.beginPath();
  ctx.ellipse(r.cx, r.cy, r.rx, r.ry, 0, 0, Math.PI * 2);
}

// Draws `source` with the face effect into `out`. With no faces in view it
// draws the source unchanged, except Light only the faces, which goes dark.
export function faceEffect(out, source, faces, s, state = {}) {
  const sw = source.videoWidth || source.naturalWidth || source.width,
    sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh) return null;
  const scale = Math.min(1, 960 / sw);
  const w = Math.max(1, Math.round(sw * scale)),
    h = Math.max(1, Math.round(sh * scale));
  if (out.width !== w || out.height !== h) {
    out.width = w;
    out.height = h;
  }
  const ctx = out.getContext('2d');
  const regions = faceRegions(faces, w, h, s.faceSize ?? 1.3);
  ctx.save();
  ctx.globalCompositeOperation = 'copy';
  // At full size the frame is copied exactly; GPU canvases otherwise resample it slightly.
  ctx.imageSmoothingEnabled = scale < 1;
  ctx.drawImage(source, 0, 0, w, h);
  ctx.restore();
  const effect = s.faceEffect;
  if (effect === 'spotlight') {
    // Darken everything, then put the faces back through soft-edged ellipses.
    const lit = state.lit || (state.lit = document.createElement('canvas'));
    lit.width = w;
    lit.height = h;
    const l = lit.getContext('2d');
    l.drawImage(out, 0, 0);
    l.globalCompositeOperation = 'destination-in';
    l.filter = 'blur(' + Math.max(2, w * 0.02).toFixed(1) + 'px)';
    l.fillStyle = '#fff';
    for (const r of regions) {
      ellipse(l, r);
      l.fill();
    }
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.82)';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(lit, 0, 0);
    ctx.restore();
    return out;
  }
  for (const r of regions) {
    ctx.save();
    ellipse(ctx, r);
    if (effect === 'ring') {
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = Math.max(2, (s.strokeWidth || 0.018) * Math.max(w, h) * 0.5);
      ctx.stroke();
      ctx.restore();
      continue;
    }
    ctx.clip();
    if (effect === 'cover') {
      ctx.fillStyle = s.fill;
      ctx.fill();
    } else if (effect === 'blur') {
      ctx.filter = 'blur(' + Math.max(4, r.rx * 0.35).toFixed(1) + 'px)';
      ctx.drawImage(source, 0, 0, w, h);
    } else if (effect === 'pixelate') {
      const cells = 9;
      const tiny = state.tiny || (state.tiny = document.createElement('canvas'));
      const bw = Math.max(1, Math.round((w / (r.rx * 2)) * cells)),
        bh = Math.max(1, Math.round((h / (r.ry * 2)) * cells));
      tiny.width = bw;
      tiny.height = bh;
      tiny.getContext('2d').drawImage(source, 0, 0, bw, bh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tiny, 0, 0, w, h);
    }
    ctx.restore();
  }
  return out;
}
