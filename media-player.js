import { withMotion } from './lab-form.js';
import { mediaTargets, validateMedia, videoTime } from './media-model.js';
import { prepareImage, prepareClip, onClipStored, openClip, seekVideo } from './media-assets.js';
import { createClipFollower } from './clip-follow.js';
import { keepCamera } from './media-camera.js';
import { createLetterbox } from './letterbox.js';
import { sphereView } from './sphere-view.js';
import { stereoView } from './stereo-view.js';
import { requestFrame } from './frame-request.js';
import { createOfflinePersonMask, createPersonMask, personEffect } from './camera-ai.js';
import { createDepthMap, createOfflineDepthMap, depthEffect } from './depth.js';
import { createFaceTracker, createOfflineFaceTracker, faceEffect } from './face.js';

export async function prepareMedia(raw) {
  const s = validateMedia(raw);
  if (s.source === 'image' && s.image) return { image: await prepareImage(s.image) };
  if (s.source === 'video' && s.clip) {
    try {
      return { clip: await prepareClip(s.clip) };
    } catch (error) {
      return { clip: null, error: error.message };
    }
  }
  return {};
}
function keyAlpha(ctx, w, h, s) {
  const image = ctx.getImageData(0, 0, w, h),
    pixels = image.data;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(s.keyColor.slice(i, i + 2), 16));
  const cb = -0.168736 * r - 0.331264 * g + 0.5 * b,
    cr = 0.5 * r - 0.418688 * g - 0.081312 * b;
  const cut = s.keyTolerance * 255,
    soft = s.keySoftness * 255,
    outer = cut + soft;
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const a = -0.168736 * r - 0.331264 * g + 0.5 * b - cb,
      d = 0.5 * r - 0.418688 * g - 0.081312 * b - cr,
      d2 = a * a + d * d;
    if (d2 <= cut * cut) pixels[i + 3] = 0;
    else if (soft > 0 && d2 < outer * outer) {
      const edge = (Math.sqrt(d2) - cut) / soft;
      pixels[i + 3] *= edge * edge * (3 - 2 * edge);
    }
  }
  ctx.putImageData(image, 0, 0);
}
function paint(ctx, w, h, s, source, t, part = [0, 0, 1, 1]) {
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = s.opacity;
  ctx.translate(w / 2, h / 2);
  ctx.rotate(((s.turn + t * s.spin) * Math.PI) / 180);
  ctx.scale(s.mirror ? -s.zoom : s.zoom, s.zoom);
  if (s.source === 'sprite') {
    const unit = Math.min(w, h);
    ctx.scale(unit, unit);
    ctx.beginPath();
    for (let i = 0; i < s.points.length; i++) {
      const [x, y] = s.points[i];
      if (i) ctx.lineTo(x - 0.5, y - 0.5);
      else ctx.moveTo(x - 0.5, y - 0.5);
    }
    ctx.closePath();
    ctx.fillStyle = s.fill;
    ctx.fill();
    if (s.strokeWidth) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.stroke;
      ctx.lineWidth = s.strokeWidth;
      ctx.stroke();
    }
  } else if (s.source === 'text') {
    const lines = s.text.split('\n'),
      size = Math.min(h * 0.45, (h * 0.9) / lines.length);
    ctx.font = s.fontWeight + ' ' + size + 'px ' + s.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const widest = Math.max(1, ...lines.map((line) => ctx.measureText(line).width)),
      factor = Math.min(1, (w * 0.94) / widest);
    ctx.scale(factor, factor);
    ctx.fillStyle = s.fill;
    ctx.strokeStyle = s.stroke;
    ctx.lineJoin = 'round';
    ctx.lineWidth = size * s.strokeWidth;
    lines.forEach((line, i) => {
      const y = (i - (lines.length - 1) / 2) * size * 1.06;
      if (s.strokeWidth) ctx.strokeText(line, 0, y);
      ctx.fillText(line, 0, y);
    });
  } else if (source) {
    const sw = source.videoWidth || source.naturalWidth || source.width,
      sh = source.videoHeight || source.naturalHeight || source.height;
    if (sw && sh) {
      const [px, py, pw, ph] = [part[0] * sw, part[1] * sh, part[2] * sw, part[3] * sh];
      const ratio = s.fit === 'cover' ? Math.max(w / pw, h / ph) : Math.min(w / pw, h / ph);
      const dw = s.fit === 'stretch' ? w : pw * ratio,
        dh = s.fit === 'stretch' ? h : ph * ratio;
      if (pw === sw && ph === sh) ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh);
      else ctx.drawImage(source, px, py, pw, ph, -dw / 2, -dh / 2, dw, dh);
    }
  }
  ctx.restore();
}
// A browser can report a seek as done before the new picture can be drawn, so a
// paused program would keep the old one. Call this before the seek; the function it
// returns, called after, asks for a redraw once the picture is there. After a
// quarter second it asks anyway, and once more if the picture still comes.
function nextShownFrame(video, target, redraw) {
  let there = !video.requestVideoFrameCallback,
    waiting = null;
  const wait = () => video.requestVideoFrameCallback?.((now, frame) => {
    // The first frame of a clip that just loaded can still come in between.
    if (Math.abs(frame.mediaTime - target) > 0.25 && !there) return wait();
    there = true;
    if (waiting) {
      clearTimeout(waiting);
      redraw();
    }
  });
  wait();
  return () => {
    if (there) return redraw();
    waiting = setTimeout(redraw, 250);
  };
}
// What liveSource gives when the canvas should stay as it is.
const KEEP = Symbol('keep');
export function createMediaPlayer(canvas, raw, initial, { offline = false } = {}) {
  const ctx = canvas.getContext('2d', { alpha: true });
  const scratch = document.createElement('canvas'),
    keyCtx = scratch.getContext('2d', { alpha: true, willReadFrequently: true });
  let s = validateMedia(raw),
    disposed = false,
    generation = 0,
    prepared = {},
    clip = null,
    live = null,
    releaseCamera = null,
    error = '',
    liveSeeking = false,
    settledTarget = NaN,
    follower = null,
    shownClip = false;
  let loading = Promise.resolve(),
    lastTime = 0,
    person = null,
    held = null, // the camera picture that is frozen
    offlinePerson = null,
    depth = null,
    offlineDepth = null,
    face = null,
    offlineFace = null,
    preparingFrame = false,
    letterbox = null,
    part;
  const personOut = document.createElement('canvas'),
    personState = {},
    offlinePersonState = {},
    depthOut = document.createElement('canvas'),
    depthState = {},
    faceOut = document.createElement('canvas'),
    faceState = {};
  const id = (o) =>
    o.source === 'image' ? o.image?.data : o.source === 'video' ? o.clip?.hash : o.source;
  function detach() {
    offlinePerson?.dispose();
    offlinePerson = null;
    offlinePersonState.trail = null;
    offlineDepth?.dispose();
    offlineDepth = null;
    offlineFace?.dispose();
    offlineFace = null;
    follower?.stop();
    follower = null;
    shownClip = false;
    clip?.dispose();
    clip = null;
    liveSeeking = false;
    settledTarget = NaN;
    if (live) {
      live.pause();
      live.srcObject = null;
      live = null;
    }
    releaseCamera?.();
    releaseCamera = null;
    prepared = {};
  }
  async function attach(given) {
    const rev = ++generation;
    detach();
    error = '';
    if (s.source === 'camera') {
      if (offline) return;
      live = document.createElement('video');
      live.muted = true;
      live.playsInline = true;
      const camera = live;
      camera.addEventListener('loadeddata', () => {
        if (!disposed && live === camera) requestFrame();
      });
      releaseCamera = keepCamera((stream) => {
        if (!live) return;
        live.srcObject = stream;
        if (stream) live.play().catch(() => {});
      });
      return;
    }
    try {
      const result = given || (await prepareMedia(s));
      if (disposed || rev !== generation) return;
      prepared = result;
      if (result.clip) {
        clip = openClip(result.clip.blob);
        await clip.ready;
        // Left alone, the clip stops on the picture that is asked for.
        if (!offline && rev === generation) follower = createClipFollower(clip.video, { onLeft: requestFrame });
      }
      if (s.source === 'video' && s.clip && !result.clip)
        error = result.error || 'Relink ' + s.clip.name + ' in the media editor on this computer.';
    } catch (e) {
      if (!disposed && rev === generation) {
        error = e.message;
      }
    }
    // The loaded image, poster or decoded clip replaces whatever the last paused frame drew.
    if (!offline && !disposed && rev === generation) requestFrame();
  }
  loading = attach(initial);
  const maskArrived = () => {
    if ((person || depth) && !disposed) requestFrame();
  };
  if (!offline) globalThis.addEventListener?.('eidolarium-person-mask', maskArrived);
  const unsubscribe = offline ? null : onClipStored((e) => {
    if (s.source === 'video' && s.clip?.hash === e.detail) loading = attach();
  });
  function liveSource(p, time) {
    let source = null;
    if (p.source === 'image') source = prepared.image;
    if (p.source === 'video') {
      const target = videoTime(p, time),
        ready = clip?.video.readyState >= 2;
      const away = follower ? follower.follow(target) : true;
      if (!away) settledTarget = NaN; // It moved on from the last seek.
      // While a seek has no picture yet, the one before stays: the poster would flash up.
      source = ready ? clip.video : shownClip ? KEEP : prepared.clip?.poster;
      shownClip ||= ready;
      if (ready && away && !liveSeeking && !clip.video.seeking) {
        const video = clip.video;
        // A browser may land a seek a few milliseconds off, or fail it; settledTarget stops
        // the redraw that follows from seeking the same target again in a loop.
        if (
          Math.abs(video.currentTime - target) > 0.018 &&
          !(Math.abs(settledTarget - target) < 0.001)
        ) {
          const rev = generation;
          liveSeeking = true;
          const again = () => rev === generation && !disposed && requestFrame();
          const shown = nextShownFrame(video, target, again);
          seekVideo(video, target)
            .catch((e) => {
              if (rev === generation) error = e.message;
            })
            .finally(() => {
              if (rev !== generation || disposed) return;
              liveSeeking = false;
              settledTarget = target;
              // The frame drawn while seeking was stale; draw again once the target frame can be drawn.
              shown();
            });
        }
      }
    }
    if (p.source === 'camera' && live?.srcObject && live.readyState >= 2) source = live;
    if (source === KEEP) return KEEP;
    const stop = p.source === 'camera' && p.freeze > 0.5;
    if (!stop) held = null;
    else if (held) return held;
    const raw = source instanceof HTMLVideoElement ? source : null;
    findBars(p, raw, performance.now());
    if (p.effect !== 'none' && (p.source === 'camera' || p.source === 'video')) {
      // Person effects: nothing is drawn until the person mask is ready, so the
      // background never flashes up while the model loads.
      person ||= createPersonMask();
      const video = source instanceof HTMLVideoElement ? source : null;
      const mask = video ? person.update(video, performance.now(), 0.2 + p.effectSoftness * 0.5) : null;
      source = mask ? personEffect(personOut, video, mask, p, personState) : null;
      // Keep drawing while the model loads, then on every new camera frame.
      if (!mask && !person.error) requestFrame();
    } else if (person) {
      person.dispose();
      person = null;
    }
    if (p.depthEffect !== 'none' && (p.source === 'camera' || p.source === 'video')) {
      // Depth effects, like person effects, draw nothing until the first depth map.
      depth ||= createDepthMap();
      if (raw) depth.update(raw, performance.now(), 0.2 + p.depthSoftness * 0.3);
      const values = depth.values;
      source = values && source ? depthEffect(depthOut, source, values, p, depthState) : null;
      if (!values && !depth.error) requestFrame();
    } else if (depth) {
      depth.dispose();
      depth = null;
    }
    if (p.faceEffect !== 'none' && (p.source === 'camera' || p.source === 'video')) {
      // Face effects draw the picture unchanged until the detector is ready,
      // except Light only the faces, which waits so no face shows unlit.
      face ||= createFaceTracker();
      if (raw) face.update(raw, performance.now(), 0.25 + p.effectSoftness * 0.5);
      if (source && (face.ready || p.faceEffect !== 'spotlight')) source = faceEffect(faceOut, source, face.faces, p, faceState);
      else source = null;
      if (!face.ready && !face.error) requestFrame();
    } else if (face) {
      face.dispose();
      face = null;
    }
    if (stop && source) {
      held = Object.assign(document.createElement('canvas'), { width: source.videoWidth || source.width, height: source.videoHeight || source.height });
      held.getContext('2d').drawImage(source, 0, 0);
      return held;
    }
    return source;
  }
  // Black bars are looked for in the untouched picture, before any effect.
  function findBars(p, video, now) {
    if (!p.autoCrop || (p.source !== 'camera' && p.source !== 'video')) letterbox = part = null;
    else if (video) part = (letterbox ||= createLetterbox()).update(video, now);
    part ||= undefined;
  }
  function draw(time, animated, preparedFrame) {
    if (preparedFrame && (preparedFrame.generation !== generation || preparedFrame.settings !== s))
      throw new Error('The media layer changed during offline rendering.');
    let p = preparedFrame?.motion ?? withMotion(s, mediaTargets, animated);
    let source = preparedFrame ? preparedFrame.source : liveSource(p, time);
    if (source === KEEP) return;
    if (preparedFrame) findBars(p, preparedFrame.source, (preparedFrame.elapsed ?? time) * 1000);
    if (preparedFrame?.mask)
      source = personEffect(personOut, source, preparedFrame.mask, p, offlinePersonState);
    if (preparedFrame?.depth) source = depthEffect(depthOut, source, preparedFrame.depth, p, depthState);
    if (preparedFrame?.faces) source = faceEffect(faceOut, source, preparedFrame.faces, p, faceState);
    const w = canvas.width,
      h = canvas.height;
    let crop = part;
    const look = p.lens !== 'flat' && ((picture, lw, lh) => sphereView(picture, p, lw, lh));
    if (p.packing !== 'mono' && source && ['image', 'video', 'camera'].includes(p.source)) {
      const seen = stereoView(source, p, w, h, look || null);
      if (seen.whole) p = { ...p, fit: 'stretch' };
      source = seen.picture;
      crop = undefined;
    } else if (look && source && ['image', 'video', 'camera'].includes(p.source)) {
      // The view is worked out for the whole layer, so it fills it.
      const seen = look(source, w, h);
      if (seen !== source) {
        p = { ...p, fit: 'stretch' };
        source = seen;
        crop = undefined;
      }
    }
    if (!p.chroma) {
      paint(ctx, w, h, p, source, time, crop);
      return;
    }
    const q = Math.min(1, Math.sqrt(460800 / (w * h))),
      sw = Math.max(1, Math.round(w * q)),
      sh = Math.max(1, Math.round(h * q));
    if (scratch.width !== sw || scratch.height !== sh) {
      scratch.width = sw;
      scratch.height = sh;
    }
    paint(keyCtx, sw, sh, p, source, time, crop);
    keyAlpha(keyCtx, sw, sh, p);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(scratch, 0, 0, w, h);
  }
  async function seekOffline(time, animated, { elapsed = time, signal } = {}) {
    if (preparingFrame) throw new Error('This media layer is already preparing an offline frame.');
    const rev = generation, settings = s;
    const checkCurrent = () => {
      signal?.throwIfAborted();
      if (disposed) throw new Error('The media player was closed.');
      if (rev !== generation || settings !== s)
        throw new Error('The media layer changed during offline rendering.');
    };
    preparingFrame = true;
    try {
      checkCurrent();
      await loading;
      checkCurrent();
      const motion = withMotion(settings, mediaTargets, animated);
      let source = null, mask = null, depthValues = null, faces = null;
      if (motion.source === 'camera')
        throw new Error(
          'Live cameras need a live output. Disable this layer or choose a saved clip for offline rendering.',
        );
      if (motion.source === 'video') {
        if (!clip || clip.video.readyState < 2)
          throw new Error(error || 'Choose or relink the video clip before exporting offline frames.');
        source = clip.video;
        follower?.stop();
        await seekVideo(source, videoTime(motion, time), signal);
        checkCurrent();
        if (motion.effect !== 'none') {
          offlinePerson ||= createOfflinePersonMask();
          mask = await offlinePerson.update(source, elapsed, 0.2 + motion.effectSoftness * 0.5, signal);
          checkCurrent();
        }
        if (motion.depthEffect !== 'none') {
          offlineDepth ||= createOfflineDepthMap();
          await offlineDepth.update(source, elapsed, 0.2 + motion.depthSoftness * 0.3, signal);
          checkCurrent();
          depthValues = offlineDepth.values;
        }
        if (motion.faceEffect !== 'none') {
          offlineFace ||= createOfflineFaceTracker();
          faces = await offlineFace.update(source, elapsed, 0.25 + motion.effectSoftness * 0.5, signal);
          checkCurrent();
        }
      }
      if (motion.source === 'image') {
        source = prepared.image;
        if (!source) throw new Error(error || 'Choose a local image before exporting offline frames.');
      }
      return { generation: rev, settings, motion, source, mask, depth: depthValues, faces, elapsed };
    } finally {
      preparingFrame = false;
    }
  }
  return {
    setSettings(next, given) {
      const prev = s;
      s = validateMedia(next);
      if (prev.source !== s.source || id(prev) !== id(s) || prev.mediaRevision !== s.mediaRevision)
        loading = attach(given);
    },
    render(time = 0, controls = {}, audio = {}, animated, { offlineFrame } = {}) {
      lastTime = time;
      if (!disposed) draw(time, animated, offlineFrame);
    },
    seekOffline,
    async renderOffline(time, controls, audio, animated, frameOptions) {
      const frame = await seekOffline(time, animated, frameOptions);
      frameOptions?.signal?.throwIfAborted();
      draw(time, animated, frame);
    },
    getTelemetry() {
      return {
        source: s.source,
        error: error || person?.error || depth?.error || '',
        person: person ? person.status : null,
        depth: depth ? depth.status : null,
        clipTime: s.source === 'video' ? videoTime(s, lastTime) : null,
        clip:
          s.source === 'video' && s.clip
            ? { name: s.clip.name, time: videoTime(s, lastTime), start: s.trimIn, end: Math.min(s.clip.duration, s.trimOut || s.clip.duration), rate: s.speed, ends: s.loop ? 'loop' : 'hold' }
            : null,
      };
    },
    dispose() {
      disposed = true;
      generation++;
      unsubscribe?.();
      detach();
      globalThis.removeEventListener?.('eidolarium-person-mask', maskArrived);
      person?.dispose();
      person = null;
      depth?.dispose();
      depth = null;
      face?.dispose();
      face = null;
      faceOut.width = faceOut.height = 1;
      personOut.width = personOut.height = 1;
      depthOut.width = depthOut.height = 1;
      scratch.width = 1;
      scratch.height = 1;
    },
  };
}
