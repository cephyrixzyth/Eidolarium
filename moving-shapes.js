// Finds the shapes in a small grid of set cells, and keeps a number on each while it moves.
/** Joined areas of at least `least` cells: their middle (0..1, up is up), size and
 * box [x, y, width, height] from the top left, the largest first. With
 * needs, only those with a cell set there too. */
export function findShapes(front, w, h, least = 24, most = 12, { gap = 2, needs = null } = {}) {
  const seen = new Uint8Array(front.length),
    shapes = [];
  for (let i = 0; i < front.length; i++) {
    if (!front[i] || seen[i]) continue;
    const list = [i];
    seen[i] = 1;
    let sx = 0,
      sy = 0,
      x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0;
    for (let k = 0; k < list.length; k++) {
      const x = list[k] % w,
        y = (list[k] / w) | 0;
      sx += x;
      sy += y;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
      // A reach of two cells, so a thin gap does not split a person.
      for (let dy = -gap; dy <= gap; dy++)
        for (let dx = -gap; dx <= gap; dx++) {
          const nx = x + dx,
            ny = y + dy,
            j = ny * w + nx;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && front[j] && !seen[j]) {
            seen[j] = 1;
            list.push(j);
          }
        }
    }
    if (list.length >= least && (!needs || list.some((k) => needs[k]))) shapes.push({ x: (sx / list.length + 0.5) / w, y: 1 - (sy / list.length + 0.5) / h, size: list.length / front.length, box: [x0 / w, y0 / h, (x1 - x0) / w, (y1 - y0) / h] });
  }
  return shapes.sort((a, b) => b.size - a.size).slice(0, most);
}

/** Gives shapes numbers that stay with them while they move. Oldest first. */
export function createFollower({ reach = 0.2, patience = 0.6 } = {}) {
  let known = [],
    next = 1;
  return (shapes, now) => {
    const pairs = [];
    known.forEach((k, a) => shapes.forEach((s, b) => pairs.push([Math.hypot(k.x - s.x, k.y - s.y), a, b])));
    pairs.sort((p, q) => p[0] - q[0]);
    const usedA = new Set(),
      usedB = new Set();
    for (const [d, a, b] of pairs) {
      if (d > reach || usedA.has(a) || usedB.has(b)) continue;
      usedA.add(a);
      usedB.add(b);
      Object.assign(known[a], shapes[b], { at: now });
    }
    known = known.filter((k) => now - k.at < patience);
    shapes.forEach((s, b) => usedB.has(b) || known.push({ ...s, id: next++, at: now, since: now }));
    // Noise comes and goes; a shape counts once it has stayed a moment.
    return known.filter((k) => now - k.since >= 0.2);
  };
}
