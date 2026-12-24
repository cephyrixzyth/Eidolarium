// Recorded typing in live code: what was typed, when, and when it was applied,
// played back with the scene. A recording is { start, steps }: the text it began
// with, and steps of [ms, at, cut, text] (an edit), [ms, caret] (the caret moved)
// or [ms] (the text was applied). Pure.

export const MAX_STEPS = 20000,
  MAX_TYPING_TEXT = 128000;
const PAUSE = 1500; // ms a long pause is shortened to
export const SPEED = [0.25, 8];

/** The one change that turns `before` into `after`: [at, cut, text]. */
export function change(before, after) {
  const top = Math.min(before.length, after.length);
  let head = 0;
  while (head < top && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < top - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return [head, before.length - head - tail, after.slice(head, after.length - tail)];
}

/** Records from `text` on; now() gives milliseconds. */
export function createTypingRecorder(text, now) {
  const start = text,
    origin = now(),
    steps = [];
  let caret = 0;
  const stamp = () => Math.max(0, Math.round(now() - origin));
  return {
    get full() {
      return steps.length >= MAX_STEPS;
    },
    note(next, at = next.length) {
      if (this.full) return;
      if (next !== text) {
        const edit = change(text, next);
        steps.push([stamp(), ...edit]);
        text = next;
        caret = edit[0] + edit[2].length;
      }
      if (at !== caret && !this.full) {
        steps.push([stamp(), at]);
        caret = at;
      }
    },
    applied() {
      if (!this.full) steps.push([stamp()]);
    },
    finish: () => ({ start, steps }),
  };
}

/** A checked copy of a layer's recording with how it plays, or null. */
export function validateTyping(raw) {
  if (raw === undefined || raw === null) return null;
  const bad = () => new Error('The recorded typing in this shader layer cannot be read.');
  const { start, steps } = raw;
  if (typeof start !== 'string' || start.length > MAX_TYPING_TEXT || !Array.isArray(steps) || !steps.length || steps.length > MAX_STEPS) throw bad();
  let last = 0,
    length = start.length;
  const whole = (n, top) => Number.isInteger(n) && n >= 0 && n <= top;
  const kept = steps.map((step) => {
    if (!Array.isArray(step) || ![1, 2, 4].includes(step.length) || !whole(step[0], 86400000) || step[0] < last) throw bad();
    last = step[0];
    if (step.length === 2 && !whole(step[1], length)) throw bad();
    if (step.length === 4) {
      const [, at, cut, text] = step;
      if (!whole(at, length) || !whole(cut, length - at) || typeof text !== 'string') throw bad();
      length += text.length - cut;
      if (length > MAX_TYPING_TEXT) throw bad();
    }
    return [...step];
  });
  const speed = Number(raw.speed ?? 1);
  if (!Number.isFinite(speed) || speed < SPEED[0] || speed > SPEED[1]) throw bad();
  return { start, steps: kept, play: raw.play === true, loop: raw.loop === true, brisk: raw.brisk === true, speed };
}

// When each step plays, in seconds.
function schedule({ steps, speed, brisk }) {
  let at = 0,
    before = 0;
  return steps.map(([ms]) => {
    at += brisk ? Math.min(PAUSE, ms - before) : ms - before;
    before = ms;
    return at / 1000 / speed;
  });
}
const REST = 2; // seconds the finished text stands before a loop starts again
/** How long a recording takes to play, in seconds. */
export const typingLength = (typing) => schedule(typing).at(-1);

/** Follows a recording: at(seconds) gives { text, caret, applied, step }. */
export function createTypingPlayer(typing) {
  const times = schedule(typing),
    whole = times.at(-1) + REST;
  let next, view;
  const rewind = () => {
    next = 0;
    view = { text: typing.start, caret: 0, applied: typing.start, step: 0 };
  };
  rewind();
  return {
    at(seconds) {
      const t = typing.loop ? ((seconds % whole) + whole) % whole : seconds;
      if (next && times[next - 1] > t) rewind();
      for (; next < times.length && times[next] <= t; next++) {
        const step = typing.steps[next];
        if (step.length === 1) view.applied = view.text;
        else if (step.length === 2) view.caret = step[1];
        else {
          view.text = view.text.slice(0, step[1]) + step[3] + view.text.slice(step[1] + step[2]);
          view.caret = step[1] + step[3].length;
        }
        view.step = next + 1;
      }
      return view;
    },
  };
}
