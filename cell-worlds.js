// Small worlds of cells: life and its many rules, rules on a line, falling
// sand, and slime mould. Only numbers here; cell-lab.js draws them.

/** Rules in the usual writing: born with / stays with, and how many states it fades through. */
export const RULES = {
  life: ['Game of Life', 'B3/S23', 0.3],
  highlife: ['HighLife, with copying ships', 'B36/S23', 0.3],
  daynight: ['Day and Night', 'B3678/S34678', 0.5],
  maze: ['Maze', 'B3/S12345', 0.03],
  coral: ['Coral', 'B3/S45678', 0.3],
  anneal: ['Slowly melting islands', 'B4678/S35678', 0.5],
  seeds: ['Seeds', 'B2/S', 0.02],
  brain: ["Brian's Brain", 'B2/S/3', 0.06],
  starwars: ['Star Wars', 'B2/S345/4', 0.15],
  fireworks: ['Sparks', 'B2/S345/21', 0.15],
  belousov: ['Spiral waves', 'B23/S0/8', 0.08],
  own: ['My own rule', '', 0.3],
};
/** Reads "B3/S23" or "B2/S345/4"; null when it is not a rule. */
export function readRule(text) {
  const m = /^\s*b([0-8]*)\s*\/\s*s([0-8]*)\s*(?:\/\s*[cg]?(\d{1,2}))?\s*$/i.exec(String(text || ''));
  if (!m) return null;
  const bits = (t) => [...t].reduce((n, d) => n | (1 << Number(d)), 0),
    states = m[3] ? Number(m[3]) : 2;
  return states < 2 || states > 60 ? null : { born: bits(m[1]), stays: bits(m[2]), states };
}

/** One step of a life-like world on a torus: 1 is alive, 2 and more are fading. `age` counts how long a cell lives. */
export function stepLife(from, to, age, w, h, { born, stays, states }) {
  for (let y = 0; y < h; y++) {
    const up = ((y || h) - 1) * w,
      row = y * w,
      down = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const l = (x || w) - 1,
        r = x + 1 === w ? 0 : x + 1,
        n = (from[up + l] === 1) + (from[up + x] === 1) + (from[up + r] === 1) + (from[row + l] === 1) + (from[row + r] === 1) + (from[down + l] === 1) + (from[down + x] === 1) + (from[down + r] === 1),
        i = row + x,
        c = from[i];
      if (c === 0) to[i] = (born >> n) & 1;
      else if (c === 1) to[i] = (stays >> n) & 1 ? 1 : states > 2 ? 2 : 0;
      else to[i] = c + 1 < states ? c + 1 : 0;
      age[i] = to[i] === 1 ? Math.min(255, c === 1 ? age[i] + 1 : 1) : to[i] ? age[i] : 0;
    }
  }
}
/** The next line under a line of cells, by one of the 256 simplest rules. */
export function stepLine(from, to, rule) {
  const n = from.length;
  for (let x = 0; x < n; x++) to[x] = (rule >> ((from[(x || n) - 1] << 2) | (from[x] << 1) | from[(x + 1) % n])) & 1;
}

// Sand: what lies in a cell. The colour of a grain is kept beside it.
export const AIR = 0, SAND = 1, WATER = 2, WALL = 3;
/** One step of falling sand and water. `tick` changes the side it looks at first. */
export function stepSand(cell, tint, w, h, tick, random) {
  const swap = (a, b) => {
    [cell[a], cell[b]] = [cell[b], cell[a]];
    [tint[a], tint[b]] = [tint[b], tint[a]];
  };
  for (let y = h - 2; y >= 0; y--)
    for (let k = 0; k < w; k++) {
      const x = (tick + y) & 1 ? k : w - 1 - k,
        i = y * w + x,
        c = cell[i];
      if (c !== SAND && c !== WATER) continue;
      const free = (j) => cell[j] === AIR || (c === SAND && cell[j] === WATER);
      if (free(i + w)) {
        swap(i, i + w);
        continue;
      }
      const way = random() < 0.5 ? -1 : 1;
      let moved = false;
      for (const d of [way, -way]) {
        if (x + d < 0 || x + d >= w || !free(i + w + d) || cell[i + d] === WALL) continue;
        swap(i, i + w + d);
        moved = true;
        break;
      }
      if (moved || c === SAND) continue;
      // Water runs along until something stops it.
      for (const d of [way, -way]) {
        let far = 0;
        while (far < 5 && x + d * (far + 1) >= 0 && x + d * (far + 1) < w && cell[i + d * (far + 1)] === AIR) far++;
        if (!far) continue;
        swap(i, i + d * far);
        break;
      }
    }
}

/** Slime mould: walkers that follow the trail they leave. */
export function createSlime(count, w, h, random) {
  const p = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = random() * 2 * Math.PI,
      d = Math.sqrt(random()) * h * 0.36;
    p[i * 3] = w / 2 + Math.cos(a) * d;
    p[i * 3 + 1] = h / 2 + Math.sin(a) * d;
    p[i * 3 + 2] = a + Math.PI;
  }
  let trail = new Float32Array(w * h),
    soft = new Float32Array(w * h);
  return {
    get trail() {
      return trail;
    },
    walkers: p,
    /** angle: how far to the side they look, turn: how fast they turn, far: how far ahead, speed: cells a step. */
    step({ angle, turn, far, speed, stay }) {
      const look = (x, y) => trail[((Math.floor(y) + h) % h) * w + ((Math.floor(x) + w) % w)];
      for (let i = 0; i < p.length; i += 3) {
        let [x, y, a] = [p[i], p[i + 1], p[i + 2]];
        const ahead = look(x + Math.cos(a) * far, y + Math.sin(a) * far),
          left = look(x + Math.cos(a - angle) * far, y + Math.sin(a - angle) * far),
          right = look(x + Math.cos(a + angle) * far, y + Math.sin(a + angle) * far);
        if (ahead < left && ahead < right) a += (random() < 0.5 ? -1 : 1) * turn;
        else if (left > right && left > ahead) a -= turn;
        else if (right > left && right > ahead) a += turn;
        x = (x + Math.cos(a) * speed + w) % w;
        y = (y + Math.sin(a) * speed + h) % h;
        p[i] = x;
        p[i + 1] = y;
        p[i + 2] = a;
        trail[Math.floor(y) * w + Math.floor(x)] += 0.35;
      }
      // The trail spreads a little and dries.
      for (let y = 0; y < h; y++) {
        const up = ((y || h) - 1) * w,
          row = y * w,
          down = ((y + 1) % h) * w;
        for (let x = 0; x < w; x++) {
          const l = (x || w) - 1,
            r = x + 1 === w ? 0 : x + 1;
          soft[row + x] = Math.min(6, stay * (trail[row + x] * 0.4 + (trail[row + l] + trail[row + r] + trail[up + x] + trail[down + x]) * 0.15));
        }
      }
      [trail, soft] = [soft, trail];
    },
  };
}
