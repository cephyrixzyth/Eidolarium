export function startNavigation(current = -1) {
  return { current, past: [], future: [], visited: current < 0 ? [] : [current] };
}

// The list changed under the running show: now(i) is the new place of cue i, or -1.
export function moveNavigation(cursor, now) {
  const move = (list) => list.map(now).filter((i) => i >= 0);
  return { current: cursor.current < 0 ? -1 : now(cursor.current), past: move(cursor.past), future: move(cursor.future), visited: move(cursor.visited) };
}

// A cue's follow action jumps straight to another cue; Back returns along the same path.
export function jumpNavigation(cursor, target) {
  const { current, past, visited } = cursor;
  return {
    current: target,
    past: current < 0 ? [] : [...past.slice(-255), current],
    future: [],
    visited: visited.includes(target) ? visited : [...visited, target],
  };
}

// Keep a short history of actual takes and a separate bag for the current shuffle cycle.
// Return a proposal so a failed deck preparation cannot consume a cue.
// skip(index) leaves out cues that do not play on their own.
export function nextNavigation(cursor, count, order, direction = 1, random = Math.random, skip = () => false) {
  if (!count) return null;
  const { current, past, future } = cursor;
  let { visited } = cursor;
  if (direction < 0) {
    if (!past.length) return null;
    return {
      current: past.at(-1),
      past: past.slice(0, -1),
      future: [...future, current],
      visited,
    };
  }
  let next;
  if (future.length) next = future.at(-1);
  else if (order === 'shuffle') {
    const playable = Array.from({ length: count }, (_, i) => i).filter((i) => !skip(i));
    if (!playable.length) return null;
    const newCycle = playable.every((i) => visited.includes(i));
    const exclude = newCycle ? (playable.length > 1 ? [current] : []) : visited;
    const pool = playable.filter((i) => !exclude.includes(i));
    next = pool[Math.floor(random() * pool.length)];
    visited = newCycle ? [next] : [...visited, next];
  } else {
    next = (current + 1) % count;
    for (let i = 0; i < count && skip(next); i++) next = (next + 1) % count;
  }
  return {
    current: next,
    past: current < 0 ? [] : [...past.slice(-255), current],
    future: future.slice(0, -1),
    visited,
  };
}
