// Montage: videos cut together on a nested timeline. Each piece is a cue that shows
// one video from its own starting point (`from`), so cutting a piece in two, taking
// a bit off either end and moving pieces around never touches the video file.
import { CUE_SECONDS } from './cue-timing.js';
import { laneValue } from './show-lanes.js';
import { newArt, newLayer } from './artwork.js';

const round = (x, n = 1000) => Math.round(x * n) / n;
const COMPOSITION_SECONDS = 600; // the longest composition

/** The composition that shows a stored video once, filling the frame. */
export async function clipModel(clip) {
  const layer = await newLayer('media');
  layer.name = clip.name.slice(0, 96);
  Object.assign(layer.settings, { source: 'video', clip, loop: false, fit: 'cover' });
  return { ...newArt(), duration: Math.min(COMPOSITION_SECONDS, Math.max(1, clip.duration)), loop: false, layers: [layer] };
}
/** The piece that plays a whole video, cut in and out without a fade. */
export const clipCue = (scene, clip, controls) => ({
  scene,
  controls: { ...controls },
  seconds: Math.max(CUE_SECONDS[0], Math.floor(Math.min(COMPOSITION_SECONDS, clip.duration) * 100) / 100),
  label: clip.name.replace(/\.[^.]+$/, '').slice(0, 72),
  fade: 0,
});

/** Cuts cue `index` in two, `at` seconds in: the second goes on where the first stops.
 * Returns { cues, move }; move(i) is where old cue i is now. */
export function splitCue(cues, index, at) {
  const cue = cues[index];
  at = round(at, 100);
  if (!cue || !(at >= CUE_SECONDS[0]) || !(cue.seconds - at >= CUE_SECONDS[0])) throw new Error('Put the playhead inside a cue to cut it in two.');
  if (cues.length >= 256) throw new Error('The cue list holds up to 256 cues.');
  const a = structuredClone(cue),
    b = structuredClone(cue);
  a.seconds = at;
  b.seconds = round(cue.seconds - at, 100);
  b.from = round((cue.from || 0) + at);
  b.fade = 0;
  // What happens when a cue is taken stays with the first half, how it ends with the second.
  for (const key of ['transition', 'curve', 'preWait', 'song', 'songEnd', 'songNote', 'songClock', 'bpm', 'sends', 'moves', 'glide', 'sound', 'notes', 'group', 'marks', 'auto']) delete b[key];
  for (const key of ['jump', 'jumpTimes', 'advance']) delete a[key];
  if (a.sound) a.sound.carry = true;
  const later = (cue.marks || []).filter((m) => m.t >= at).map((m) => ({ ...m, t: round(m.t - at) }));
  a.marks = (cue.marks || []).filter((m) => m.t < at);
  if (!a.marks.length) delete a.marks;
  if (later.length) b.marks = later;
  for (const [target, points] of Object.entries(cue.auto || {})) {
    const here = round(laneValue(points, at));
    const left = points.filter((p) => p.t < at),
      right = points.filter((p) => p.t > at).map((p) => ({ ...p, t: round(p.t - at) }));
    // A straight line is cut exactly; a curve keeps its shape on the side it started on.
    const ease = left.at(-1)?.ease;
    a.auto[target] = [...left, { t: at, v: here }];
    (b.auto ||= {})[target] = [{ t: 0, v: here, ...(ease && { ease }) }, ...right];
  }
  const move = (i) => (i > index ? i + 1 : i);
  const out = cues.flatMap((c, i) => (i === index ? [a, b] : [c])).map((c) => (c.jump === undefined ? c : { ...c, jump: move(c.jump) }));
  return { cues: out, move };
}
