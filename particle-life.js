// Particle life: coloured dots of a few kinds. Every kind likes or dislikes every
// other, not always in return, and small creatures come out of it. Pure numbers,
// no page needed. The world is `box` wide and 1 high, and its edges join.

export const RULES = {
  chance: 'By chance',
  equal: 'By chance, always in return',
  chain: 'Each follows the next one',
  snakes: 'Snakes',
  cells: 'Cells with a core',
  own: 'My own table',
};
export const MOST_KINDS = 6;

export function randomFrom(seed) {
  let n = seed >>> 0;
  return () => {
    n = (n + 0x6d2b79f5) >>> 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The table: row i, column j says how much kind i is drawn to kind j, from −1 to 1.
export function rulesFor({ rules, kinds, seed, own }) {
  const random = randomFrom(seed * 7919 + 3),
    out = new Float32Array(kinds * kinds);
  for (let i = 0; i < kinds; i++)
    for (let j = 0; j < kinds; j++) {
      const ahead = (j - i + kinds) % kinds;
      let v = random() * 2 - 1;
      if (rules === 'equal' && j < i) v = out[j * kinds + i];
      if (rules === 'chain') v = ahead === 0 ? 0.6 : ahead === 1 ? 0.7 : ahead === kinds - 1 ? -0.25 : -0.05;
      if (rules === 'snakes') v = ahead === 0 ? 1 : ahead === 1 ? 0.25 : 0;
      if (rules === 'cells') v = i === j ? (i ? -0.15 : 0.9) : j === 0 ? 0.75 - 0.2 * i : i === 0 ? 0.35 : -0.35 + 0.25 * random();
      if (rules === 'own') v = own[i * MOST_KINDS + j];
      out[i * kinds + j] = v;
    }
  return out;
}

export function createLife({ count, kinds, seed, box }) {
  const random = randomFrom(seed),
    x = new Float32Array(count),
    y = new Float32Array(count),
    vx = new Float32Array(count),
    vy = new Float32Array(count),
    kind = new Uint8Array(count),
    next = new Int32Array(count);
  let first = new Int32Array(0);
  for (let i = 0; i < count; i++) {
    x[i] = random() * box;
    y[i] = random();
    kind[i] = i % kinds;
  }
  const shift = random; // the same source of chance goes on, so a render can be repeated
  return {
    x, y, vx, vy, kind,
    // hand: { x, y, pull } in world units; kick: how hard a beat shakes everything.
    step(dt, table, { reach, force, thick, near = 0.3, kick = 0, hand = null }) {
      const cols = Math.max(3, Math.floor(box / reach)),
        rows = Math.max(3, Math.floor(1 / reach)),
        w = box / cols,
        h = 1 / rows;
      if (first.length !== cols * rows) first = new Int32Array(cols * rows);
      first.fill(-1);
      for (let i = 0; i < count; i++) {
        const c = Math.min(cols - 1, Math.floor(x[i] / w)) + cols * Math.min(rows - 1, Math.floor(y[i] / h));
        next[i] = first[c];
        first[c] = i;
      }
      const keep = Math.exp(-dt * thick),
        push = dt * force * reach * thick,
        far = reach * reach;
      for (let i = 0; i < count; i++) {
        const xi = x[i],
          yi = y[i],
          row = kind[i] * kinds,
          cx = Math.min(cols - 1, Math.floor(xi / w)),
          cy = Math.min(rows - 1, Math.floor(yi / h));
        let ax = 0,
          ay = 0;
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++) {
            let j = first[((cx + a + cols) % cols) + cols * ((cy + b + rows) % rows)];
            for (; j >= 0; j = next[j]) {
              let dx = x[j] - xi,
                dy = y[j] - yi;
              if (dx > box / 2) dx -= box;
              else if (dx < -box / 2) dx += box;
              if (dy > 0.5) dy -= 1;
              else if (dy < -0.5) dy += 1;
              const d2 = dx * dx + dy * dy;
              if (d2 >= far || d2 < 1e-12) continue;
              const d = Math.sqrt(d2),
                r = d / reach,
                // Close by, everyone keeps apart; further out the table decides.
                f = r < near ? r / near - 1 : table[row + kind[j]] * (1 - Math.abs(1 + near - 2 * r) / (1 - near));
              ax += (dx / d) * f;
              ay += (dy / d) * f;
            }
          }
        vx[i] = vx[i] * keep + ax * push;
        vy[i] = vy[i] * keep + ay * push;
        if (kick > 0) {
          const turn = shift() * Math.PI * 2,
            hit = kick * shift();
          vx[i] += Math.cos(turn) * hit;
          vy[i] += Math.sin(turn) * hit;
        }
        if (hand) {
          const dx = hand.x - xi,
            dy = hand.y - yi,
            d = Math.hypot(dx, dy) + 0.02;
          if (d < 0.35) {
            const f = (hand.pull * dt * (0.35 - d) * 40) / d;
            vx[i] += dx * f;
            vy[i] += dy * f;
          }
        }
      }
      for (let i = 0; i < count; i++) {
        x[i] = (((x[i] + vx[i] * dt) % box) + box) % box;
        y[i] = (((y[i] + vy[i] * dt) % 1) + 1) % 1;
      }
    },
  };
}
