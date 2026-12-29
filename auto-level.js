// Levels that settle by themselves. For each band it keeps count of how loud the
// song has been in the last half minute or so, and stretches the band so that a
// quiet song moves the picture as much as a loud one. What it learned about a
// song is remembered, so next time the song starts settled.

export const AUTO_LEVELS = [
  ['off', 'By hand'],
  ['even', 'Quiet songs as strong as loud ones'],
  ['full', 'The same, and more movement in songs that stay loud'],
];
export const LEVELS_KEY = 'eidolarium.songLevels.v1';
export const AUTO_BANDS = ['level', 'bass', 'mid', 'treble', 'sub', 'lowMid', 'highMid', 'air', 'percussive', 'harmonic', 'drums', 'bassline', 'voice'];
const STEPS = 100,
  MEMORY = 25, // seconds after which a moment counts for a third
  SILENCE = 0.012, // below this nothing plays, and nothing is learned
  TOP = 0.9, // where the loud moments of a song end up
  MAX_GAIN = 8,
  MAX_SONGS = 300;

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));

/** Counts how often each loudness occurs, forgetting slowly. */
export function createLoudness() {
  const counts = new Float32Array(STEPS);
  let total = 0;
  return {
    get heard() {
      return total;
    },
    add(x, seconds) {
      const fade = Math.exp(-seconds / MEMORY);
      total = total * fade + seconds;
      for (let i = 0; i < STEPS; i++) counts[i] *= fade;
      counts[Math.min(STEPS - 1, Math.floor(clamp(x) * STEPS))] += seconds;
    },
    /** The loudness that `share` of the time is not exceeded. */
    at(share) {
      let left = total * share;
      for (let i = 0; i < STEPS; i++) {
        if (left <= counts[i]) return (i + (counts[i] ? left / counts[i] : 0)) / STEPS;
        left -= counts[i];
      }
      return 1;
    },
    /** Counts for no more than `seconds` from now on. */
    loosen(seconds) {
      if (total <= seconds) return;
      const k = seconds / total;
      for (let i = 0; i < STEPS; i++) counts[i] *= k;
      total = seconds;
    },
    clear() {
      counts.fill(0);
      total = 0;
    },
  };
}

/** What is known of songs, the latest first: [name, [quiet, loud] for each band]. */
export function createLevelStore(storage) {
  const read = () => {
    try {
      const list = JSON.parse(storage?.getItem(LEVELS_KEY) || '[]');
      return Array.isArray(list) ? list.filter((e) => typeof e?.[0] === 'string' && Array.isArray(e[1]) && e[1].length === AUTO_BANDS.length && e[1].every((p) => Array.isArray(p) && p.every((v) => v >= 0 && v <= 1))) : [];
    } catch {
      return [];
    }
  };
  return {
    get: (song) => read().find((e) => e[0] === song)?.[1] || null,
    put(song, levels) {
      try {
        storage?.setItem(LEVELS_KEY, JSON.stringify([[song, levels], ...read().filter((e) => e[0] !== song)].slice(0, MAX_SONGS)));
      } catch {
        /* Full or private: it learns the song again next time. */
      }
    },
  };
}

/**
 * apply(signal, mode, t) changes the bands of an analysed moment in place.
 * song(name) says which song plays; '' when that is not known.
 */
export function createAutoLevel({ store = createLevelStore(globalThis.localStorage) } = {}) {
  const loudness = Object.fromEntries(AUTO_BANDS.map((b) => [b, createLoudness()]));
  const out = {};
  let last = NaN,
    name = '',
    heard = 0, // seconds of this song
    settled = 0; // 0 to 1: how far the first seconds have been trusted
  const forget = (seconds) => {
    for (const l of Object.values(loudness)) l.loosen(seconds);
    heard = 0;
  };
  function keep() {
    if (!name || heard < 20) return;
    store.put(name, AUTO_BANDS.map((b) => [0.1, 0.95].map((s) => Math.round(loudness[b].at(s) * 1000) / 1000)));
  }
  return {
    song(next) {
      if (next === name) return;
      keep();
      name = next;
      forget(2);
      const known = name && store.get(name);
      if (!known) return;
      AUTO_BANDS.forEach((b, i) => {
        const [quiet, loud] = known[i];
        loudness[b].clear();
        // As if eight seconds of it had been heard.
        for (let k = 0; k <= 20; k++) loudness[b].add(quiet + ((loud - quiet) * k) / 19, 0.4);
      });
      settled = 1;
    },
    /** A pause was heard: probably another song. */
    pause() {
      keep();
      forget(2);
    },
    apply(signal, mode, t) {
      if (mode === 'off' || !mode) {
        last = NaN;
        return signal;
      }
      if (t !== last) {
        const dt = Number.isFinite(last) ? clamp(t - last, 0, 0.25) : 0;
        last = t;
        const playing = signal.level > SILENCE;
        if (playing && dt) {
          heard += dt;
          settled = Math.min(1, settled + dt / 2);
        }
        for (const b of AUTO_BANDS) {
          const x = signal[b] || 0,
            l = loudness[b];
          if (playing && dt) l.add(x, dt);
          if (!l.heard) {
            out[b] = x;
            continue;
          }
          const loud = l.at(0.95),
            quiet = mode === 'full' ? l.at(0.1) * 0.85 : 0,
            gain = Math.min(MAX_GAIN, TOP / Math.max(0.02, loud - quiet));
          out[b] = x + (clamp((x - quiet) * gain) - x) * settled;
        }
      }
      for (const b of AUTO_BANDS) signal[b] = out[b];
      return signal;
    },
  };
}
