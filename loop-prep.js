// Loop prep: turns a clip into a seamless loop by crossfading its end into its
// start, then stores the result as a new clip. The output is `fade` seconds
// shorter than the source. Frame f of the output, at time t (length L = D - fade):
//   t < L - fade:  the source at t + fade
//   t ≥ L - fade:  the source at t + fade, crossfading to the source at t - (L - fade)
// so the last frame flows into the first (the source at `fade`). loopPlan is pure.

import { encode } from './image-sequence.js';
import { openClip, seekVideo } from './media-assets.js';

// The source times and mix for every output frame.
export function loopPlan(duration, fade, fps = 30) {
  const D = Math.max(0, duration);
  const f = Math.min(Math.max(0.1, fade), D / 3);
  if (!(D >= 1) || !(f > 0)) throw new Error('The clip is too short to loop (at least one second).');
  const L = D - f;
  const count = Math.max(1, Math.floor(L * fps));
  const frames = [];
  for (let i = 0; i < count; i++) {
    const t = i / fps;
    const into = t - (L - f);
    frames.push(into >= 0 ? { a: t + f, b: into, mix: into / f } : { a: t + f, b: null, mix: 0 });
  }
  return { frames, length: count / fps, fade: f };
}

// Long clips are limited so the browser keeps the frames in memory comfortably.
const MAX_SECONDS = 120;
const MAX_EDGE = 1920;

export async function makeSeamlessLoop(blob, { fade = 1, fps = 30, name = 'Clip', progress, signal } = {}) {
  const a = openClip(blob),
    b = openClip(blob);
  try {
    await Promise.all([a.ready, b.ready]);
    const va = a.video,
      vb = b.video;
    const duration = Math.min(va.duration, MAX_SECONDS);
    const plan = loopPlan(duration, fade, fps);
    const scale = Math.min(1, MAX_EDGE / Math.max(va.videoWidth, va.videoHeight));
    const width = Math.max(2, Math.round((va.videoWidth * scale) / 2) * 2),
      height = Math.max(2, Math.round((va.videoHeight * scale) / 2) * 2);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    async function* frames() {
      for (const step of plan.frames) {
        signal?.throwIfAborted();
        await seekVideo(va, step.a, signal);
        ctx.globalAlpha = 1;
        ctx.drawImage(va, 0, 0, width, height);
        if (step.b !== null) {
          await seekVideo(vb, step.b, signal);
          ctx.globalAlpha = step.mix;
          ctx.drawImage(vb, 0, 0, width, height);
          ctx.globalAlpha = 1;
        }
        yield { image: canvas, duration: 1e6 / fps };
      }
    }
    const out = await encode(frames(), width, height, fps, (n) => progress?.(n / plan.frames.length));
    const base = name.replace(/\.[^.]+$/, '');
    return { ...out, fade: plan.fade, file: new File([out.blob], (base + ' loop.webm').slice(0, 128), { type: 'video/webm' }) };
  } finally {
    a.dispose();
    b.dispose();
  }
}
