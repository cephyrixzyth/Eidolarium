// Undo and redo for the cue list. track() is called after anything that may have
// changed the list; when the list differs from the last tracked copy, that copy
// becomes an undo step. Any edit (add, remove, move, rename, timing, transition,
// capture) can be stepped back without each edit having to announce itself.
// Pure logic, unit tested in Node.
import { newestThatFit } from './undo-store.js';

export function createCueHistory(limit = 50) {
  let past = [],
    future = [],
    current = '[]';
  return {
    reset(cues) {
      past = [];
      future = [];
      current = JSON.stringify(cues);
    },
    track(cues) {
      const now = JSON.stringify(cues);
      if (now === current) return false;
      past.push(current);
      if (past.length > limit) past.shift();
      future = [];
      current = now;
      return true;
    },
    /** Somebody else changed the list to `next`. Their change goes into every step, so
     * undoing takes back only what was done here. merge(base, mine, theirs) combines. */
    rebase(next, merge) {
      const was = JSON.parse(current);
      const over = (step) => JSON.stringify(merge(was, JSON.parse(step), next));
      current = JSON.stringify(next);
      past = past.map(over).filter((step, i, all) => step !== (all[i + 1] ?? current));
      future = future.map(over).filter((step, i, all) => step !== (all[i + 1] ?? current));
    },
    undo() {
      if (!past.length) return null;
      future.push(current);
      current = past.pop();
      return JSON.parse(current);
    },
    redo() {
      if (!future.length) return null;
      past.push(current);
      current = future.pop();
      return JSON.parse(current);
    },
    /** The steps for the next visit (undo-store.js), the newest when not all fit. */
    dump(room = Infinity) {
      const done = newestThatFit(past, room),
        undone = newestThatFit(future, room - done.used);
      return { past: done.steps, future: undone.steps };
    },
    /** Takes up kept steps, unless something was changed here already. */
    adopt(kept) {
      const steps = (list) => (Array.isArray(list) ? list : []).filter((s) => typeof s === 'string').slice(-limit);
      if (past.length || future.length) return false;
      for (const s of [...steps(kept?.past), ...steps(kept?.future)]) JSON.parse(s);
      past = steps(kept?.past);
      future = steps(kept?.future);
      return past.length + future.length > 0;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
  };
}
