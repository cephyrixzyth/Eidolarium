// Audio input failover: when a live audio input stays silent for a while (a
// cable pulled, a mixer muted, a stream gone quiet), switch to a backup input
// and say so. Pure watcher here; app.js does the switching.

// Inputs that can go quiet on their own; a file, the pulse or Silent never fail over.
export const LIVE_AUDIO = new Set(['mic', 'system', 'desktop', 'ndi', 'link', 'audiotheca', 'shared', 'url']);
export const SILENT_LEVEL = 0.012;

export function createSilenceWatch() {
  let mode = null,
    quietSince = 0,
    fired = false;
  return {
    // Returns true once, when `mode` has been silent for `seconds`.
    observe(nextMode, level, now, seconds, backup) {
      if (nextMode !== mode) {
        mode = nextMode;
        quietSince = now;
        fired = false;
      }
      if (level > SILENT_LEVEL) {
        quietSince = now;
        fired = false;
        return false;
      }
      if (fired || !backup || backup === 'off' || backup === mode || !LIVE_AUDIO.has(mode)) return false;
      if (now - quietSince < seconds * 1000) return false;
      fired = true;
      return true;
    },
    reset() {
      mode = null;
      fired = false;
    },
  };
}
