// Data Looper: record the moves of one slider for a number of bars, then play
// them back locked to the bar, over and over. Pure logic for the Performance
// panel; positions are in beats and control positions in 0..1.

export const LOOP_BARS = [1, 2, 4, 8];
export const LOOP_COUNT = 4;
export const LOOP_POINTS = 1024;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// A loop is anchored to the bar the recording starts in, and records for its
// full length from the moment it starts, wrapping into the next bar if needed.
export function startLoop(target, bars, beats, beatsPerBar, position) {
  const per = beatsPerBar || 4;
  const start = Math.floor(beats / per) * per;
  return {
    target,
    bars,
    beatsPerBar: per,
    start,
    length: bars * per,
    points: [[clamp(beats - start, 0, bars * per), clamp(position, 0, 1)]],
    until: beats + bars * per,
    state: 'recording',
  };
}

// Adds a move; returns false once the loop length has passed (recording done).
export function recordMove(loop, beats, position) {
  if (loop.state !== 'recording') return false;
  if (beats >= loop.until) {
    finishLoop(loop);
    return false;
  }
  const at = (((beats - loop.start) % loop.length) + loop.length) % loop.length;
  if (loop.points.length >= LOOP_POINTS) return true;
  const last = loop.points[loop.points.length - 1];
  const p = clamp(position, 0, 1);
  if (last && Math.abs(last[0] - at) < 1e-3) last[1] = p;
  else loop.points.push([at, p]);
  return true;
}

// Recording ends at the loop length, or early when asked: an early stop keeps
// the full length, so the loop still lands on the bar.
export function finishLoop(loop) {
  loop.points.sort((a, b) => a[0] - b[0]);
  delete loop.until;
  loop.state = 'playing';
  return loop;
}

// Control position at a beat position. A move holds until the next one, and
// before the first move of a pass the last move of the previous pass holds.
export function loopValue(loop, beats) {
  const pts = loop.points;
  if (!pts.length) return null;
  const pos = (((beats - loop.start) % loop.length) + loop.length) % loop.length;
  let value = pts[pts.length - 1][1];
  for (const [at, v] of pts) {
    if (at > pos) break;
    value = v;
  }
  return value;
}

// Advances a recording loop to playback once its time is up.
export function stepLoop(loop, beats) {
  if (loop.state === 'recording' && beats >= (loop.until ?? loop.start + loop.length)) finishLoop(loop);
  return loop.state;
}

export function cleanLoops(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((l) => l && typeof l.target === 'string' && /^[A-Za-z][\w-]{0,79}$/.test(l.target) && LOOP_BARS.includes(l.bars))
    .slice(0, LOOP_COUNT)
    .map((l) => {
      const per = clamp(Math.round(Number(l.beatsPerBar) || 4), 2, 12);
      const points = (Array.isArray(l.points) ? l.points : [])
        .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .slice(0, LOOP_POINTS)
        .map(([a, v]) => [clamp(a, 0, l.bars * per), clamp(v, 0, 1)])
        .sort((a, b) => a[0] - b[0]);
      return {
        target: l.target,
        bars: l.bars,
        beatsPerBar: per,
        start: Number.isFinite(l.start) ? l.start : 0,
        length: l.bars * per,
        points,
        state: l.state === 'stopped' ? 'stopped' : 'playing',
      };
    })
    .filter((l) => l.points.length);
}
