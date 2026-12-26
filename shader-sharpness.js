// How large a live shader layer is drawn. It starts at 1280 x 720 or less and grows
// towards the size of its output while the graphics card has time to spare, which is
// measured, not guessed. Without a GPU clock it stays where it started.
export const START = 1280 * 720;
export const MOST = 3840 * 2160;
// Milliseconds of GPU time in a frame, for all the live shader layers together.
export const SPARE = 5,
  TOO_MUCH = 9;
const SAMPLES = 12;
const live = new Map();

/** size() gives the current [width, height]; sample(ms, now) returns true when it changed. */
export function createSharpness(width, height, layers = live) {
  const at = (area) => Math.min(1, Math.sqrt(area / (width * height)));
  const start = at(START);
  let scale = start,
    ceiling = at(MOST),
    times = [];
  const me = {};
  const others = (now) => {
    let sum = 0;
    for (const [k, v] of layers) if (k !== me && now - v.at < 1000) sum += v.ms;
    return sum;
  };
  return {
    size: () => [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))],
    grows: start < ceiling,
    sample(ms, now) {
      times.push(ms);
      if (times.length < SAMPLES) return false;
      const middle = times.sort((a, b) => a - b)[SAMPLES >> 1];
      times = [];
      layers.set(me, { ms: middle, at: now });
      const rest = others(now);
      if (scale > start && middle + rest > TOO_MUCH) {
        // What was too much once is not tried again.
        scale = Math.max(start, scale / 1.4);
        ceiling = scale;
        return true;
      }
      const next = Math.min(ceiling, scale * 1.5);
      if (next <= scale || middle * (next / scale) ** 2 + rest > SPARE) return false;
      scale = next;
      return true;
    },
    dispose: () => layers.delete(me),
  };
}

/** Times one draw at a time on the GPU. null when the browser has no clock for it. */
export function createGpuClock(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return null;
  let query = null,
    running = false;
  return {
    /** Milliseconds of an earlier draw once known, else null. */
    read() {
      if (!query || running || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return null;
      const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(query);
      query = null;
      return gl.getParameter(ext.GPU_DISJOINT_EXT) ? null : ms;
    },
    begin() {
      if (query) return;
      query = gl.createQuery();
      if (!query) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      running = true;
    },
    end() {
      if (running) gl.endQuery(ext.TIME_ELAPSED_EXT);
      running = false;
    },
  };
}
