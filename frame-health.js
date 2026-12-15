// Keeps the last few seconds of render-loop timing so Show preflight can say
// whether the studio is rendering steadily before the doors open.
export function createFrameHealth({ windowMs = 10000, stallMs = 100, now = () => performance.now() } = {}) {
  const stamps = [];
  return {
    record(stamp = now()) {
      stamps.push(stamp);
      const cutoff = stamp - windowMs;
      let drop = 0;
      while (drop < stamps.length - 1 && stamps[drop] < cutoff) drop++;
      if (drop) stamps.splice(0, drop);
    },
    // { frames, fps, worstMs, stalls, sinceLastMs } over the recent window.
    summary(at = now()) {
      const sinceLastMs = stamps.length ? at - stamps[stamps.length - 1] : Infinity;
      if (stamps.length < 2) return { frames: stamps.length, fps: 0, worstMs: 0, stalls: 0, sinceLastMs };
      let worstMs = 0,
        stalls = 0;
      for (let i = 1; i < stamps.length; i++) {
        const gap = stamps[i] - stamps[i - 1];
        if (gap > worstMs) worstMs = gap;
        if (gap > stallMs) stalls++;
      }
      const span = stamps[stamps.length - 1] - stamps[0];
      return { frames: stamps.length, fps: span > 0 ? ((stamps.length - 1) * 1000) / span : 0, worstMs, stalls, sinceLastMs };
    },
  };
}
