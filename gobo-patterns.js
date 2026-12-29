// Patterns a spotlight throws: every one is drawn in white inside a circle of
// radius 1, by the numbers `count` (how many) and `seed` (which one by chance).

function chance(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const TAU = 2 * Math.PI;
const disc = (g, x, y, r) => (g.beginPath(), g.arc(x, y, r, 0, TAU), g.fill());
const cut = (g, draw) => {
  g.save();
  g.globalCompositeOperation = 'destination-out';
  draw();
  g.restore();
};
const shape = (g, pts) => {
  g.beginPath();
  pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
  g.closePath();
  g.fill();
};
const spin = (g, n, draw) => {
  for (let i = 0; i < n; i++) {
    g.save();
    g.rotate((i / n) * TAU);
    draw(i);
    g.restore();
  }
};
// Places inside the circle that keep their distance from each other.
function scatter(r, n, gap) {
  const out = [];
  for (let k = 0; k < n * 40 && out.length < n; k++) {
    const a = r() * TAU,
      d = Math.sqrt(r()) * 0.98,
      p = [Math.cos(a) * d, Math.sin(a) * d];
    if (out.every(([x, y]) => Math.hypot(x - p[0], y - p[1]) > gap)) out.push(p);
  }
  return out;
}
const star = (g, n, outer, inner) => shape(g, Array.from({ length: n * 2 }, (_, i) => [Math.sin((i * Math.PI) / n) * (i % 2 ? inner : outer), -Math.cos((i * Math.PI) / n) * (i % 2 ? inner : outer)]));
const leaf = (g, long, wide) => {
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(wide, long * 0.25, wide * 0.8, long * 0.7, 0, long);
  g.bezierCurveTo(-wide * 0.8, long * 0.7, -wide, long * 0.25, 0, 0);
  g.fill();
};
const wavy = (g, y, high, waves, phase, thick) => {
  g.lineWidth = thick;
  g.beginPath();
  for (let i = 0; i <= 60; i++) {
    const x = -1.05 + (i / 60) * 2.1;
    g[i ? 'lineTo' : 'moveTo'](x, y + Math.sin(x * waves + phase) * high);
  }
  g.stroke();
};

/** id: [name, how many at first, least, most, draw(g, count, chance)] */
export const PATTERNS = {
  open: ['Open, only the round light', 1, 1, 1, (g) => disc(g, 0, 0, 1)],
  breakup: ['Leaves of a tree', 70, 10, 200, (g, n, r) => {
    for (const [x, y] of scatter(r, n, 1.1 / Math.sqrt(n))) {
      g.save();
      g.translate(x, y);
      g.rotate(r() * TAU);
      leaf(g, (2.3 / Math.sqrt(n)) * (0.7 + r() * 0.6), 0.75 / Math.sqrt(n));
      g.restore();
    }
  }],
  jungle: ['Jungle leaves', 7, 3, 20, (g, n, r) => {
    for (const [x, y] of scatter(r, n, 1.2 / Math.sqrt(n))) {
      g.save();
      g.translate(x, y);
      g.rotate(r() * TAU);
      const long = 2.1 / Math.sqrt(n);
      g.translate(0, -long / 2);
      for (let i = 1; i < 9; i++)
        for (const side of [-1, 1]) {
          g.save();
          g.translate(0, (i / 9) * long);
          g.rotate(side * -1);
          leaf(g, long * 0.48 * Math.sin((i / 9) * 2.7 + 0.25), long * 0.055);
          g.restore();
        }
      g.fillRect(-long * 0.012, 0, long * 0.024, long);
      g.restore();
    }
  }],
  branches: ['Bare branches', 5, 2, 9, (g, n, r) => {
    disc(g, 0, 0, 1);
    cut(g, () => {
      g.lineCap = 'round';
      const grow = (x, y, a, long, wide, deep) => {
        const [u, v] = [x + Math.cos(a) * long, y + Math.sin(a) * long];
        g.lineWidth = wide;
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a + 0.3) * long * 0.5, y + Math.sin(a + 0.3) * long * 0.5, u, v);
        g.stroke();
        if (deep) for (let i = 0; i < 2 + (r() > 0.5); i++) grow(u, v, a + (r() - 0.5) * 1.7, long * (0.6 + r() * 0.25), wide * 0.62, deep - 1);
      };
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + r();
        grow(Math.cos(a) * 1.05, Math.sin(a) * 1.05, a + Math.PI + (r() - 0.5) * 0.6, 0.42, 0.07, 5);
      }
    });
  }],
  flowers: ['Flowers', 9, 1, 30, (g, n, r) => {
    for (const [x, y] of n === 1 ? [[0, 0]] : scatter(r, n, 1.35 / Math.sqrt(n))) {
      g.save();
      g.translate(x, y);
      g.rotate(r() * TAU);
      const size = n === 1 ? 0.95 : 0.72 / Math.sqrt(n);
      spin(g, 6, () => leaf(g, size, size * 0.42));
      cut(g, () => disc(g, 0, 0, size * 0.24));
      disc(g, 0, 0, size * 0.16);
      g.restore();
    }
  }],
  blinds: ['Window blinds', 9, 3, 24, (g, n) => {
    for (let i = 0; i < n; i++) g.fillRect(-1, -1 + (i * 2 + 0.45) / n, 2, 1.1 / n);
    cut(g, () => (g.fillRect(-0.36, -1, 0.02, 2), g.fillRect(0.34, -1, 0.02, 2)));
  }],
  window: ['Window', 3, 1, 8, (g, n) => {
    const [w, h] = [1.1 / n, 1.5 / (n + 1)];
    for (let i = 0; i < n; i++) for (let j = 0; j <= n; j++) g.fillRect(-0.55 + i * w + w * 0.07, -0.75 + j * h + h * 0.07, w * 0.86, h * 0.86);
  }],
  church: ['Church window', 3, 1, 5, (g, n) => {
    const w = 1.5 / n;
    for (let i = 0; i < n; i++) {
      const x = -0.75 + (i + 0.5) * w,
        r = w * 0.44,
        top = -0.1 - (0.3 - Math.abs(i - (n - 1) / 2) * 0.12);
      g.beginPath();
      g.moveTo(x - r, 0.72);
      g.lineTo(x - r, top);
      g.quadraticCurveTo(x - r, top - r * 1.1, x, top - r * 1.9);
      g.quadraticCurveTo(x + r, top - r * 1.1, x + r, top);
      g.lineTo(x + r, 0.72);
      g.fill();
      cut(g, () => {
        g.lineWidth = 0.02;
        for (let k = -8; k < 14; k++) for (const s of [-1, 1]) (g.beginPath(), g.moveTo(x - r, k * r * 0.5), g.lineTo(x + r, k * r * 0.5 + s * r * 2), g.stroke());
      });
    }
  }],
  prison: ['Bars', 6, 2, 16, (g, n) => {
    disc(g, 0, 0, 1);
    cut(g, () => {
      for (let i = 0; i <= n; i++) g.fillRect(-1 + (i * 2) / n - 0.16 / Math.sqrt(n), -1, 0.32 / Math.sqrt(n), 2);
      g.fillRect(-1, -0.5, 2, 0.08);
      g.fillRect(-1, 0.45, 2, 0.08);
    });
  }],
  grid: ['Grid', 7, 2, 20, (g, n) => {
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g.fillRect(-1 + (i * 2 + 0.3) / n, -1 + (j * 2 + 0.3) / n, 1.4 / n, 1.4 / n);
  }],
  honeycomb: ['Honeycomb', 7, 2, 18, (g, n) => {
    const r = 1.15 / n;
    for (let j = -n; j <= n; j++)
      for (let i = -n; i <= n; i++) {
        const x = (i + (j & 1) / 2) * r * Math.sqrt(3),
          y = j * r * 1.5;
        if (Math.hypot(x, y) < 1 + r) shape(g, Array.from({ length: 6 }, (_, k) => [x + Math.sin((k * TAU) / 6) * r * 0.86, y + Math.cos((k * TAU) / 6) * r * 0.86]));
      }
  }],
  dots: ['Dots', 5, 1, 14, (g, n) => {
    for (let ring = 0; ring < n; ring++) {
      const d = n === 1 ? 0 : (ring / (n - 0.4)) * 0.98,
        many = ring ? ring * 6 : 1;
      for (let i = 0; i < many; i++) disc(g, Math.cos((i / many) * TAU + ring * 0.3) * d, Math.sin((i / many) * TAU + ring * 0.3) * d, 0.3 / n);
    }
  }],
  ringdots: ['Ring of dots', 12, 3, 40, (g, n) => spin(g, n, () => disc(g, 0, -0.78, Math.min(0.17, 1.8 / n)))],
  stars: ['Starry sky', 60, 5, 300, (g, n, r) => {
    for (const [x, y] of scatter(r, n, 0.9 / Math.sqrt(n))) {
      g.save();
      g.translate(x, y);
      g.rotate(r());
      const size = 0.02 + 0.055 * r() ** 3;
      star(g, 4, size * 1.6, size * 0.4);
      g.restore();
    }
  }],
  star: ['One star', 5, 3, 24, (g, n) => star(g, n, 0.95, n < 7 ? 0.38 : 0.6)],
  burst: ['Rays', 16, 2, 60, (g, n) => spin(g, n, () => shape(g, [[0, 0], [-Math.sin(Math.PI / n / 2) * 1.2, -1.2], [Math.sin(Math.PI / n / 2) * 1.2, -1.2]]))],
  beams: ['Thin beams from the middle', 24, 3, 90, (g, n) => spin(g, n, (i) => shape(g, [[-0.004, i % 2 ? -0.3 : -0.14], [0.004, i % 2 ? -0.3 : -0.14], [0.022, -1.1], [-0.022, -1.1]]))],
  rings: ['Rings', 5, 1, 20, (g, n) => {
    g.lineWidth = 0.52 / n;
    for (let i = 0; i < n; i++) (g.beginPath(), g.arc(0, 0, (i + 0.62) / n, 0, TAU), g.stroke());
  }],
  spiral: ['Spiral', 3, 1, 12, (g, n) => {
    spin(g, n, () => {
      const pts = [];
      for (let i = 0; i <= 80; i++) pts.push([(i / 80) * 1.1, (i / 80) * 4.4]);
      const half = (0.5 * Math.PI) / n;
      shape(g, [...pts.map(([d, a]) => [Math.cos(a) * d, Math.sin(a) * d]), ...pts.reverse().map(([d, a]) => [Math.cos(a + half * 2) * d, Math.sin(a + half * 2) * d])]);
    });
  }],
  petals: ['Turbine', 9, 3, 30, (g, n) => spin(g, n, () => {
    g.beginPath();
    g.moveTo(0, -0.1);
    g.quadraticCurveTo(0.5, -0.4, 0.15, -1);
    g.quadraticCurveTo(0.12 - 2.2 / n, -0.6, 0, -0.1);
    g.fill();
  })],
  water: ['Water', 11, 4, 30, (g, n, r) => {
    for (let i = 0; i < n; i++) wavy(g, -1 + (2 * (i + 0.5)) / n, 0.6 / n, 5 + r() * 3, r() * TAU, (0.4 + 0.6 * r()) / n);
  }],
  caustics: ['Light on the bottom of a pool', 26, 8, 70, (g, n, r) => {
    // The light gathers in the seams between the cells.
    disc(g, 0, 0, 1);
    const at = scatter(r, n, 1.3 / Math.sqrt(n));
    cut(g, () => {
      for (const c of at) {
        const pts = [];
        for (let i = 0; i < 30; i++) {
          const a = (i / 30) * TAU,
            [u, v] = [Math.cos(a), Math.sin(a)];
          let d = 0.9;
          for (const o of at) {
            if (o === c) continue;
            const [x, y] = [o[0] - c[0], o[1] - c[1]],
              toward = x * u + y * v;
            if (toward > 0) d = Math.min(d, (x * x + y * y) / 2 / toward);
          }
          pts.push([c[0] + u * Math.max(0, d * 0.88 - 0.012), c[1] + v * Math.max(0, d * 0.88 - 0.012)]);
        }
        g.beginPath();
        pts.forEach((p, i) => {
          const next = pts[(i + 1) % 30],
            m = [(p[0] + next[0]) / 2, (p[1] + next[1]) / 2];
          if (i) g.quadraticCurveTo(...p, ...m);
          else g.moveTo(...m);
        });
        g.closePath();
        g.fill();
      }
    });
  }],
  bubbles: ['Bubbles', 26, 4, 90, (g, n, r) => {
    for (const [x, y] of scatter(r, n, 1.25 / Math.sqrt(n))) {
      const size = (0.35 + 0.4 * r()) / Math.sqrt(n);
      disc(g, x, y, size);
      cut(g, () => disc(g, x + size * 0.12, y + size * 0.12, size * 0.74));
    }
  }],
  snow: ['Snowflakes', 8, 1, 24, (g, n, r) => {
    for (const [x, y] of n === 1 ? [[0, 0]] : scatter(r, n, 1.35 / Math.sqrt(n))) {
      g.save();
      g.translate(x, y);
      g.rotate(r());
      const size = n === 1 ? 0.92 : 0.7 / Math.sqrt(n),
        [p, q] = [0.3 + r() * 0.15, 0.6 + r() * 0.2];
      g.lineWidth = size * 0.085;
      g.lineCap = 'round';
      spin(g, 6, () => {
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(0, -size);
        for (const [k, long] of [[p, 0.22], [q, 0.26]]) for (const s of [-1, 1]) (g.moveTo(0, -size * k), g.lineTo(s * size * long, -size * (k + long * 0.8)));
        g.stroke();
      });
      g.restore();
    }
  }],
  clouds: ['Clouds', 5, 1, 14, (g, n, r) => {
    for (const [x, y] of n === 1 ? [[0, 0.1]] : scatter(r, n, 1.2 / Math.sqrt(n))) {
      const s = n === 1 ? 0.75 : 0.62 / Math.sqrt(n);
      for (const [u, v, q] of [[-0.6, 0.1, 0.38], [-0.15, -0.15, 0.52], [0.38, -0.02, 0.44], [0.75, 0.16, 0.3]]) disc(g, x + u * s, y + v * s, q * s);
      g.fillRect(x - 0.62 * s, y, 1.35 * s, 0.46 * s);
    }
  }],
  cracks: ['Broken glass', 11, 4, 30, (g, n, r) => {
    disc(g, 0, 0, 1);
    const turns = Array.from({ length: n }, (_, i) => ((i + r() * 0.7) / n) * TAU);
    cut(g, () => {
      g.lineWidth = 0.022;
      const rings = [0.18, 0.42, 0.72].map((d) => turns.map(() => d * (0.8 + r() * 0.4)));
      g.beginPath();
      turns.forEach((a) => (g.moveTo(0, 0), g.lineTo(Math.cos(a) * 1.1, Math.sin(a) * 1.1)));
      for (const ring of rings) turns.forEach((a, i) => g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * ring[i], Math.sin(a) * ring[i]));
      g.stroke();
    });
  }],
  triangles: ['Triangles', 5, 2, 14, (g, n) => {
    const s = 2 / n,
      h = (s * Math.sqrt(3)) / 2;
    for (let j = -n; j <= n; j++) for (let i = -n - 1; i <= n; i++) {
      const x = i * s + (j & 1 ? s / 2 : 0);
      shape(g, [[x + s * 0.12, (j + 1) * h - h * 0.06], [x + s * 0.88, (j + 1) * h - h * 0.06], [x + s / 2, j * h + h * 0.16]]);
    }
  }],
  arrows: ['Chevrons', 6, 2, 16, (g, n) => {
    for (let i = -n; i < n; i++) {
      const y = (i * 2) / n,
        t = 1 / n;
      shape(g, [[-1, y + 1], [0, y + 0.45], [1, y + 1], [1, y + 1 + t], [0, y + 0.45 + t], [-1, y + 1 + t]]);
    }
  }],
  brush: ['Scratches', 60, 10, 200, (g, n, r) => {
    for (let i = 0; i < n; i++) {
      const [x, y] = [(r() - 0.5) * 2, (r() - 0.5) * 2],
        long = 0.1 + r() * 0.5;
      shape(g, [[x, y], [x + 0.02 + r() * 0.03, y + long * 0.4], [x + long * 0.12, y + long], [x - 0.01, y + long * 0.5]]);
    }
  }],
  heart: ['Heart', 1, 1, 12, (g, n) => {
    const one = (size) => {
      g.beginPath();
      g.moveTo(0, size * 0.85);
      g.bezierCurveTo(-size * 1.35, -size * 0.1, -size * 0.65, -size * 1.05, 0, -size * 0.4);
      g.bezierCurveTo(size * 0.65, -size * 1.05, size * 1.35, -size * 0.1, 0, size * 0.85);
      g.fill();
    };
    if (n === 1) one(0.9);
    else spin(g, n, () => (g.translate(0, -0.66), one(Math.min(0.3, 1.6 / n))));
  }],
  moon: ['Moon', 1, 1, 1, (g) => {
    disc(g, 0, 0, 0.88);
    cut(g, () => disc(g, 0.36, -0.12, 0.76));
  }],
};
export const patternNames = Object.fromEntries(Object.entries(PATTERNS).map(([k, [name]]) => [k, name]));

export const MOST_POINTS = 6000;
/** Lines drawn by hand: [{ wide, off, at: [x, y, x, y…] }], off = the light is taken away. */
export function validateStrokes(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  let points = 0;
  for (const s of value) {
    const at = Array.isArray(s?.at) ? s.at.map(Number) : [];
    if (at.length < 2 || at.length % 2 || !at.every((v) => Number.isFinite(v) && Math.abs(v) <= 2) || !(s.wide >= 0.005 && s.wide <= 1)) continue;
    points += at.length / 2;
    if (points > MOST_POINTS) break;
    out.push({ wide: Number(s.wide), off: s.off === true, at: at.map((v) => Math.round(v * 1000) / 1000) });
  }
  return out;
}
function handDrawn(g, strokes, copies, mirror) {
  g.lineCap = g.lineJoin = 'round';
  for (const s of strokes) {
    g.globalCompositeOperation = s.off ? 'destination-out' : 'source-over';
    g.lineWidth = s.wide;
    for (let k = 0; k < copies * (mirror ? 2 : 1); k++) {
      g.save();
      g.rotate((Math.floor(mirror ? k / 2 : k) / copies) * TAU);
      if (mirror && k % 2) g.scale(-1, 1);
      g.beginPath();
      g.moveTo(s.at[0], s.at[1]);
      if (s.at.length === 2) g.lineTo(s.at[0] + 0.0001, s.at[1]);
      for (let i = 2; i < s.at.length; i += 2) g.lineTo(s.at[i], s.at[i + 1]);
      g.stroke();
      g.restore();
    }
  }
  g.globalCompositeOperation = 'source-over';
}
function words(g, text, font) {
  const lines = text.split('\n').slice(0, 6);
  // Measured large, because small letters are measured roughly.
  g.font = '700 100px ' + font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const wide = Math.max(...lines.map((l) => g.measureText(l).width), 1) / 100,
    high = lines.length * 1.15,
    size = 1.9 / Math.hypot(wide, high);
  g.scale(size / 100, size / 100);
  lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * 115 + 5));
}
/** Draws one gobo, white on nothing, to fill the canvas. */
export function drawGobo(g, w, { pattern, count, seed, strokes = [], copies = 1, mirror = false, text = '', picture = null, dark = false, inside = false }) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, w);
  g.save();
  g.translate(w / 2, w / 2);
  g.scale(w / 2, w / 2);
  g.beginPath();
  g.arc(0, 0, 0.995, 0, TAU);
  g.clip();
  g.fillStyle = g.strokeStyle = '#fff';
  g.save();
  if (pattern === 'draw') handDrawn(g, strokes, copies, mirror);
  else if (pattern === 'text') words(g, text, 'system-ui, sans-serif');
  else if (pattern === 'picture') {
    if (picture) {
      const [pw, ph] = [picture.naturalWidth || picture.width, picture.naturalHeight || picture.height],
        k = (inside ? 2 / Math.hypot(pw, ph) : 2 / Math.min(pw, ph));
      g.drawImage(picture, (-pw * k) / 2, (-ph * k) / 2, pw * k, ph * k);
    }
  } else {
    const [, , low, high, draw] = PATTERNS[pattern] || PATTERNS.open;
    draw(g, Math.max(low, Math.min(high, Math.round(count))), chance(seed));
  }
  g.restore();
  g.restore();
  if (pattern === 'picture' && picture) {
    // The bright parts let the light through.
    const d = g.getImageData(0, 0, w, w);
    for (let i = 0; i < d.data.length; i += 4) {
      const a = d.data[i + 3] / 255,
        v = (0.2126 * d.data[i] + 0.7152 * d.data[i + 1] + 0.0722 * d.data[i + 2]) * a;
      d.data[i + 3] = v;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = 255;
    }
    g.putImageData(d, 0, 0);
  }
  if (dark) {
    g.save();
    g.globalCompositeOperation = 'xor';
    g.fillStyle = '#fff';
    disc(g, w / 2, w / 2, (w / 2) * 0.995);
    g.restore();
  }
}
