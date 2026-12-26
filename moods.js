// Moods: a few studio controls held at other values on top of the running cue,
// faded in and out without changing the cue or the controls themselves. Pure
// logic; the card is in performance.js.
export const MOOD_COUNT = 8;
export const MAX_MOOD_FADE = 60;
// The crossfader is a fader the operator holds, so a mood leaves it alone.
export const canMood = (id) => id !== 'perf.crossfader';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Saved moods with only valid values in them. targets: Map of id to { min, max }. */
export function cleanMoods(raw, targets) {
  return Array.from({ length: MOOD_COUNT }, (_, i) => {
    const o = Array.isArray(raw) ? raw[i] : null;
    if (!o || typeof o !== 'object' || !o.values || typeof o.values !== 'object') return null;
    const values = {};
    for (const [id, v] of Object.entries(o.values)) {
      const t = targets.get(id);
      if (t && canMood(id) && Number.isFinite(v)) values[id] = clamp(v, t.min, t.max);
    }
    if (!Object.keys(values).length) return null;
    return {
      name: (typeof o.name === 'string' && o.name.trim().slice(0, 24)) || 'Mood ' + (i + 1),
      fade: Number.isFinite(o.fade) ? clamp(o.fade, 0, MAX_MOOD_FADE) : 1,
      values,
    };
  });
}

/** The controls that were moved: { id: new value }. */
export function movedValues(before, after) {
  const moved = {};
  for (const [id, v] of Object.entries(after)) if (Number.isFinite(v) && Number.isFinite(before[id]) && Math.abs(v - before[id]) > 1e-6) moved[id] = v;
  return moved;
}

/** How far each mood is in, 0 to 1, moving at its own fade time. */
export function createMoodFades() {
  const on = Array(MOOD_COUNT).fill(false),
    level = Array(MOOD_COUNT).fill(0);
  let last = null;
  return {
    on,
    set(i, state, { now = false } = {}) {
      on[i] = state;
      if (now) level[i] = state ? 1 : 0;
    },
    /** Moves the fades on. Returns true while anything changed. */
    tick(now, moods) {
      const dt = last === null ? 0 : Math.max(0, now - last) / 1000;
      last = now;
      let moving = false;
      moods.forEach((o, i) => {
        const goal = on[i] && o ? 1 : 0;
        if (level[i] === goal) return;
        const step = o?.fade ? dt / o.fade : 1;
        level[i] = goal ? Math.min(1, level[i] + step) : Math.max(0, level[i] - step);
        moving = true;
      });
      return moving;
    },
    /** What the moods make of the present values: { id: value }, later ones on top. */
    over(moods, read) {
      const out = {};
      moods.forEach((o, i) => {
        if (!o || !level[i]) return;
        const x = level[i],
          eased = x * x * (3 - 2 * x);
        for (const [id, v] of Object.entries(o.values)) {
          const under = out[id] ?? read(id);
          out[id] = under + (v - under) * eased;
        }
      });
      return out;
    },
  };
}
