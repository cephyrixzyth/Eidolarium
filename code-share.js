// Shader code that several people write at once, while a show is edited together
// (live-show.js). Each text has a name; the shader editor joins one by its name.
import { mergeText } from './show-merge.js';

const listeners = new Set();
let session = null;
export const codeShare = {
  /** Set by the live session: { texts(), write(name, text), edit } or null when it ends. */
  attach(next) {
    session = next;
    this.changed();
  },
  changed: () => listeners.forEach((run) => run()),
  subscribe(run) {
    listeners.add(run);
    return () => listeners.delete(run);
  },
  get active() {
    return !!session;
  },
  get edit() {
    return !!session?.edit;
  },
  names: () => Object.keys(session?.texts() || {}),
  text: (name) => session?.texts()[name],
  write: (name, text) => session?.write(name, text),
  freeName(who) {
    const taken = new Set(this.names());
    for (let i = 1; ; i++) {
      const name = who + (i > 1 ? ' ' + i : '');
      if (!taken.has(name)) return name;
    }
  },
};

/** Where a caret at `at` in `before` belongs once the text reads `after`. */
export function moveCaret(before, after, at) {
  const top = Math.min(before.length, after.length);
  let head = 0;
  while (head < top && before[head] === after[head]) head++;
  if (at <= head) return at;
  let tail = 0;
  while (tail < top - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return at >= before.length - tail ? after.length - (before.length - at) : Math.min(at, after.length - tail);
}

/** Puts the shared text into a text area that may hold newer typing. Returns the text both now agree on. */
export function takeText(area, base, theirs) {
  const mine = area.value,
    next = mine === base ? theirs : mergeText(base, mine, theirs);
  if (next !== mine) {
    const { selectionStart, selectionEnd, scrollTop } = area;
    area.value = next;
    area.setSelectionRange(moveCaret(mine, next, selectionStart), moveCaret(mine, next, selectionEnd));
    area.scrollTop = scrollTop;
  }
  return next;
}
