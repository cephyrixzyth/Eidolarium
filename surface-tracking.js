// Moves surfaces with something the camera sees: a printed marker, or a
// performer's head, hands or body. The camera is lined up with the output once
// (four projected dots, camera-map.js), so camera positions become output
// positions. Runs only while a shown surface follows something.
import { keepCamera } from './media-camera.js';
import { placedCorners, project, squareToQuad } from './output-depth.js';
import { findMarkers, invert3, multiply3, quadToQuad } from './shape-finder.js';
import { mapSurface } from './surfaces.js';

export const FOLLOWS = [
  ['person:head', 'A person’s head'],
  ['person:left', 'A person’s left hand'],
  ['person:right', 'A person’s right hand'],
  ['person:body', 'A person’s body'],
];
// Where the four lining-up dots sit on the output.
export const DOTS = [
  [0.1, 0.1],
  [0.9, 0.1],
  [0.9, 0.9],
  [0.1, 0.9],
];
// Camera picture to the plane surfaces are placed on (before the corner pins).
export function cameraMatrix(output) {
  if (!output.cameraDots) return null;
  const toOutput = quadToQuad(output.cameraDots, DOTS);
  const back = invert3(squareToQuad(placedCorners(output.corners, output.rotate)));
  return toOutput && back && multiply3(back, toOutput);
}

const box = (x, y, w, h) => [
  [x - w / 2, y - h / 2],
  [x + w / 2, y - h / 2],
  [x + w / 2, y + h / 2],
  [x - w / 2, y + h / 2],
];
// The four corners, in camera units, of the part of a person being followed.
export function personQuad(points, what, aspect = 16 / 9) {
  if (!points || points.length < 25) return null;
  const [l, r] = [points[11], points[12]];
  const wide = Math.max(0.03, Math.hypot(l.x - r.x, (l.y - r.y) / aspect));
  if (what === 'head') {
    const ears = [points[0], points[7], points[8]];
    return box(ears.reduce((n, p) => n + p.x, 0) / 3, ears.reduce((n, p) => n + p.y, 0) / 3, wide * 0.6, wide * 0.8 * aspect);
  }
  if (what === 'left' || what === 'right') {
    // The knuckles are a little past the wrist.
    const [wrist, hand] = what === 'left' ? [points[15], points[19]] : [points[16], points[20]];
    return box((wrist.x + hand.x) / 2, (wrist.y + hand.y) / 2, wide * 0.4, wide * 0.4 * aspect);
  }
  const hips = [points[23], points[24]];
  const top = (l.y + r.y) / 2,
    low = Math.max(top + 0.05, (hips[0].y + hips[1].y) / 2);
  return box((l.x + r.x + hips[0].x + hips[1].x) / 4, (top + low) / 2, wide, low - top);
}

const middle = (q) => [0, 1].map((k) => q.reduce((n, p) => n + p[k], 0) / 4);
// The surface as it is while its target is at `seen` (four output points).
export function follow(surface, seen) {
  const { from, whole } = surface.track;
  if (!from || !seen) return surface;
  if (whole) {
    const m = quadToQuad(from, seen);
    return m ? mapSurface(surface, (p) => project(m, p)) : surface;
  }
  const a = middle(from),
    b = middle(seen);
  return mapSurface(surface, ([x, y]) => [x + b[0] - a[0], y + b[1] - a[1]]);
}
// Eases towards the newest position by the time that passed, so the feel does
// not depend on the frame rate.
export function ease(now, target, smooth, ms) {
  if (!now) return target.map((p) => [...p]);
  const k = smooth ** (ms / 33);
  return now.map((p, i) => p.map((v, a) => v * k + target[i][a] * (1 - k)));
}

export function createSurfaceTracking({ makeBodyTracker = () => import('./camera-ai.js').then((m) => m.createBodyTracker()), detectEvery = 60 } = {}) {
  const seen = new Map(); // target -> four camera points, newest
  const eased = new Map(); // output + target + smoothing -> { quad, at }
  const kinds = new Set(); // 'marker', 'person'
  const grab = document.createElement('canvas');
  const ctx = grab.getContext('2d', { willReadFrequently: true });
  let video = null,
    release = null,
    body = null,
    lastMarkers = 0,
    wantedAt = 0,
    timer = 0;
  function start() {
    if (video) return;
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    release = keepCamera((stream) => {
      if (!video) return;
      video.srcObject = stream;
      if (stream) video.play().catch(() => {});
    });
    timer = setInterval(look, 30);
  }
  function stop() {
    clearInterval(timer);
    release?.();
    if (video) video.srcObject = null;
    video = release = null;
    body?.dispose?.();
    body = null;
    seen.clear();
    eased.clear();
    kinds.clear();
  }
  function look() {
    const now = performance.now();
    // Nothing has asked for a position for a while: let the camera go.
    if (now - wantedAt > 3000) return stop();
    if (!video?.videoWidth || video.readyState < 2) return;
    if (kinds.has('marker') && now - lastMarkers >= detectEvery) {
      lastMarkers = now;
      const k = Math.min(1, 640 / video.videoWidth),
        w = Math.round(video.videoWidth * k),
        h = Math.round(video.videoHeight * k);
      if (grab.width !== w || grab.height !== h) {
        grab.width = w;
        grab.height = h;
      }
      ctx.drawImage(video, 0, 0, w, h);
      for (const m of findMarkers(ctx.getImageData(0, 0, w, h).data, w, h)) seen.set('marker:' + m.id, { quad: m.corners, at: now });
    }
    if (kinds.has('person')) {
      if (!body) {
        body = {}; // loading
        makeBodyTracker().then(
          (t) => (video ? (body = t) : t.dispose()),
          () => {},
        );
      }
      const m = body.update?.(video, now, false);
      if (m?.points) for (const [key] of FOLLOWS) seen.set(key, { quad: personQuad(m.points, key.slice(7), video.videoWidth / video.videoHeight), at: now });
    }
  }
  const want = (to) => {
    wantedAt = performance.now();
    kinds.add(to.split(':')[0]);
    start();
  };
  // A target's place on the output now, or null when it was not seen lately.
  function place(output, to, maxAge = 1000) {
    want(to);
    const s = seen.get(to),
      m = cameraMatrix(output);
    if (!s || !m || performance.now() - s.at > maxAge) return null;
    return s.quad.map((p) => project(m, p));
  }
  // The middle of a target in the camera picture, without any lining up.
  function seenAt(to, maxAge = 1000) {
    want(to);
    const s = seen.get(to);
    return s && performance.now() - s.at <= maxAge ? middle(s.quad) : null;
  }
  return {
    place,
    seenAt,
    // The output's surfaces with the following ones moved. When a target is
    // lost, its surfaces stay where they were last seen.
    apply(output, surfaces) {
      if (!output.cameraDots || !surfaces.some((s) => s.track?.from && !s.hidden)) return surfaces;
      const m = cameraMatrix(output),
        now = performance.now();
      if (!m) return surfaces;
      return surfaces.map((s) => {
        if (!s.track?.from || s.hidden) return s;
        want(s.track.to);
        const hit = seen.get(s.track.to);
        if (!hit) return s;
        const target = hit.quad.map((p) => project(m, p));
        const key = [s.track.to, s.track.smooth, output.cameraDots, output.corners, output.rotate].join('/');
        const last = eased.get(key);
        const quad = last && last.at === now ? last.quad : ease(last?.quad, target, s.track.smooth, last ? now - last.at : 0);
        if (eased.size > 200) eased.clear(); // positions of corners since dragged on
        eased.set(key, { quad, at: now });
        return follow(s, quad);
      });
    },
    dispose: stop,
  };
}
