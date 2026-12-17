// Copy and paste between items of the same kind: a cue's timing, a clip's
// settings, a surface's warp. One slot per kind, kept on this computer so a
// value copied in one tab can be pasted in another.
export const CLIPBOARD_KEY = 'prism-stage.clipboard.v1';
const MAX_CHARS = 200000;

export function createClipboard(storage = globalThis.localStorage) {
  const read = () => {
    try {
      const data = JSON.parse(storage?.getItem(CLIPBOARD_KEY) || '{}');
      return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
      return {};
    }
  };
  const listeners = new Set();
  return {
    copy(kind, value) {
      const all = read();
      const text = JSON.stringify(value);
      if (text.length > MAX_CHARS) throw new Error('That is too large to copy.');
      all[kind] = { value: JSON.parse(text), at: Date.now() };
      try {
        storage.setItem(CLIPBOARD_KEY, JSON.stringify(all));
      } catch {
        throw new Error('Browser storage is full.');
      }
      for (const fn of listeners) fn(kind);
    },
    // A fresh copy each time, so pasting twice never shares objects.
    get(kind) {
      const entry = read()[kind];
      return entry ? structuredClone(entry.value) : null;
    },
    has: (kind) => !!read()[kind],
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

// Cue timing: everything on the gear panel that is about how a cue plays,
// not what it shows, where it jumps or what it sends.
export const CUE_TIMING = ['fade', 'curve', 'transition', 'advance', 'preWait', 'seconds'];
export function pickCueTiming(cue) {
  return Object.fromEntries(CUE_TIMING.filter((k) => cue[k] !== undefined).map((k) => [k, cue[k]]));
}
export function applyCueTiming(cue, timing) {
  for (const k of CUE_TIMING) {
    if (k === 'seconds') {
      if (Number.isFinite(timing.seconds)) cue.seconds = timing.seconds;
    } else if (timing[k] === undefined) delete cue[k];
    else cue[k] = timing[k];
  }
  return cue;
}

// Surface warp: corner pins plus the mesh, when there is one.
export function pickWarp(output) {
  const warp = { corners: output.corners.map((p) => [...p]) };
  if (Array.isArray(output.mesh)) {
    warp.mesh = structuredClone(output.mesh);
    if (Array.isArray(output.meshSize)) warp.meshSize = [...output.meshSize];
  }
  return warp;
}
export function validWarp(w) {
  const unit = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= -1 && v <= 2);
  if (!w || !Array.isArray(w.corners) || w.corners.length !== 4 || !w.corners.every(unit)) return false;
  if (w.mesh === undefined) return true;
  return Array.isArray(w.mesh) && w.mesh.every(unit);
}
