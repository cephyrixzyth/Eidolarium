// The rules of the games for floor and wall. Each game is a set of things with
// a step(dt, people, ctx) and a draw(g, ctx). Lengths are in heights of the
// picture: x runs from 0 to ctx.box, y from 0 to 1 downwards. A person is
// { id, x, y, size, dx, dy } in the same measure. No page, so it can be tested.
import { colorAt } from './lab-form.js';

export const GAMES = {
  water: 'Pond: ripples and fish',
  leaves: 'Autumn leaves',
  bubbles: 'Bubbles to pop',
  ball: 'Ball with two goals',
  flowers: 'Flowers grow where you stand',
  stars: 'Stars that gather round you',
  tiles: 'Tiles that light up',
  targets: 'Catch the targets',
  wipe: 'Wipe the picture free',
};
export const SCORED = ['bubbles', 'ball', 'targets'];
const TAU = Math.PI * 2;
const near = (a, b, r) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < r * r;
const reach = (p) => 0.035 + p.size * 0.5;

function chance(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const css = (rgb, a = 1) => 'rgba(' + rgb.join(',') + ',' + a + ')';

function water({ box, random, s }) {
  // The pond: a height for each cell, pulled towards its neighbours.
  const h = 108,
    w = Math.round(h * box);
  let now = new Float32Array(w * h),
    before = new Float32Array(w * h),
    rest = 0,
    drop = 0;
  const press = (x, y, r, k) => {
    const cx = (x / box) * w,
      cy = y * h,
      cr = Math.max(1.5, r * h);
    for (let j = Math.max(1, Math.floor(cy - cr)); j <= Math.min(h - 2, cy + cr); j++)
      for (let i = Math.max(1, Math.floor(cx - cr)); i <= Math.min(w - 2, cx + cr); i++) {
        const d = Math.hypot(i - cx, j - cy) / cr;
        if (d < 1) now[j * w + i] += k * (1 - d);
      }
  };
  const fish = Array.from({ length: Math.round(3 + 14 * s.amount) }, () => ({ x: random() * box, y: random(), a: random() * TAU, fear: 0, c: random(), size: 0.035 + 0.03 * random(), t: random() * 9 }));
  return {
    fish,
    get height() {
      return now;
    },
    step(dt, people, { audio, response }) {
      for (const p of people) press(p.x, p.y, 0.02 + p.size * 0.3, -dt * (1.5 + 9 * Math.min(1.5, Math.hypot(p.dx, p.dy))));
      drop += dt * (0.4 + 5 * response * (audio.hit || 0));
      if (drop > 1) {
        drop = 0;
        press(random() * box, random(), 0.02, -0.5);
      }
      rest = Math.min(0.1, rest + dt);
      for (; rest > 1 / 60; rest -= 1 / 60) {
        for (let j = 1; j < h - 1; j++)
          for (let i = 1; i < w - 1; i++) {
            const k = j * w + i;
            before[k] = ((now[k - 1] + now[k + 1] + now[k - w] + now[k + w]) / 2 - before[k]) * 0.985;
          }
        [now, before] = [before, now];
      }
      for (const f of fish) {
        f.t += dt * (1 + f.fear * 3);
        let turn = 0.6 * Math.sin(f.t * 0.7 + f.c * 20);
        for (const p of people)
          if (near(f, p, 0.12 + p.size)) {
            const away = Math.atan2(f.y - p.y, f.x - p.x);
            turn = Math.sin(away - f.a) * 9;
            f.fear = 1;
          }
        // Back from the bank.
        if (f.x < 0.08 || f.x > box - 0.08 || f.y < 0.08 || f.y > 0.92) turn += Math.sin(Math.atan2(0.5 - f.y, box / 2 - f.x) - f.a) * 4;
        f.fear = Math.max(0, f.fear - dt * 0.7);
        f.a += turn * dt;
        const v = (0.05 + 0.4 * f.fear) * dt * s.pace;
        f.x = Math.min(box + 0.05, Math.max(-0.05, f.x + Math.cos(f.a) * v));
        f.y = Math.min(1.05, Math.max(-0.05, f.y + Math.sin(f.a) * v));
      }
    },
    draw(g, { colour, picture }) {
      const deep = colour(0.03),
        light = colour(0.27),
        shine = colour(1),
        { data, put } = picture(w, h);
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const k = j * w + i,
            sx = (now[k + (i < w - 1 ? 1 : 0)] - now[k - (i ? 1 : 0)]) * 2,
            sy = (now[k + (j < h - 1 ? w : 0)] - now[k - (j ? w : 0)]) * 2,
            m = Math.min(1, Math.max(0, 0.35 + 0.25 * (j / h) + sx * 0.6 + sy * 0.6)),
            gloss = Math.min(1, Math.max(0, sx + sy - 0.12) * 2.2);
          for (let c = 0; c < 3; c++) data[k * 4 + c] = deep[c] + (light[c] - deep[c]) * m + (shine[c] - light[c]) * gloss;
          data[k * 4 + 3] = 255;
        }
      put();
      for (const f of fish) {
        const wag = Math.sin(f.t * 9) * 0.35;
        g.save();
        g.translate(f.x, f.y);
        g.rotate(f.a);
        g.scale(f.size, f.size);
        g.fillStyle = 'rgba(0,0,0,.22)';
        g.beginPath();
        g.ellipse(0.1, 0.35, 0.9, 0.3, 0, 0, TAU);
        g.fill();
        g.fillStyle = css(colour(0.48 + 0.45 * f.c), 0.92);
        g.beginPath();
        g.ellipse(0, 0, 0.9, 0.34, 0, 0, TAU);
        g.fill();
        g.beginPath();
        g.moveTo(-0.7, 0);
        g.quadraticCurveTo(-1.2, wag * 0.5, -1.7, wag + 0.4);
        g.lineTo(-1.45, wag * 0.8);
        g.lineTo(-1.7, wag - 0.4);
        g.quadraticCurveTo(-1.2, wag * 0.5, -0.7, 0);
        g.fill();
        g.restore();
      }
    },
  };
}

function leaves({ box, random, s }) {
  const all = Array.from({ length: Math.round(60 + 340 * s.amount) }, () => ({ x: random() * box, y: random(), a: random() * TAU, vx: 0, vy: 0, va: 0, up: 0, c: random(), k: 0.02 + 0.025 * random(), kind: Math.floor(random() * 3) }));
  return {
    all,
    step(dt, people, { audio, response }) {
      const stay = Math.exp(-dt * 2.6);
      for (const l of all) {
        for (const p of people) {
          const r = 0.03 + reach(p) * 1.2;
          if (!near(l, p, r)) continue;
          const v = Math.min(2, Math.hypot(p.dx, p.dy)),
            d = Math.hypot(l.x - p.x, l.y - p.y) || 0.001,
            push = (0.25 + v * 2.4) * (1 - d / r) * dt * 9;
          l.vx += ((l.x - p.x) / d) * push * 0.6 + p.dx * push * 0.5;
          l.vy += ((l.y - p.y) / d) * push * 0.6 + p.dy * push * 0.5;
          l.va += (l.c - 0.5) * push * 40;
          l.up = Math.min(1, l.up + push);
        }
        const beat = response * (audio.hit || 0) * dt * 0.5;
        l.vx += (random() - 0.5) * beat * 6;
        l.vy += (random() - 0.5) * beat * 6;
        l.x += l.vx * dt * s.pace;
        l.y += l.vy * dt * s.pace;
        l.a += l.va * dt;
        l.vx *= stay;
        l.vy *= stay;
        l.va *= stay;
        l.up *= stay;
        // The wind brings in a leaf for each that is blown away, and slowly fills the gaps.
        if (l.x < -0.1 || l.x > box + 0.1 || l.y < -0.1 || l.y > 1.1) Object.assign(l, { x: random() * box, y: random() < 0.5 ? -0.05 : 1.05, vx: (random() - 0.5) * 0.5, vy: 0 });
        if (l.y < 0) l.vy += dt * 0.6;
        if (l.y > 1) l.vy -= dt * 0.6;
      }
    },
    draw(g, { colour, floor }) {
      floor(0, 0.12);
      for (const l of all) {
        const size = l.k * (1 + 0.6 * l.up);
        for (const shade of [true, false]) {
          g.save();
          g.translate(l.x + (shade ? 0.004 + 0.02 * l.up : 0), l.y + (shade ? 0.005 + 0.025 * l.up : 0));
          g.rotate(l.a);
          g.scale(size, size * (0.75 + 0.25 * Math.cos(l.a * 2 + l.up * 6)));
          g.fillStyle = shade ? 'rgba(0,0,0,.28)' : css(colour(0.3 + 0.7 * l.c));
          g.beginPath();
          g.moveTo(-1, 0);
          if (l.kind) {
            g.quadraticCurveTo(-0.2, -0.75 - 0.15 * l.kind, 1, 0);
            g.quadraticCurveTo(-0.2, 0.75 + 0.15 * l.kind, -1, 0);
          } else
            for (let i = 0; i <= 10; i++) {
              const w = Math.PI - (i / 10) * TAU,
                r = i % 2 ? 0.45 : 1;
              g.lineTo(Math.cos(w) * r, Math.sin(w) * r * 0.9);
            }
          g.fill();
          if (!shade) {
            g.strokeStyle = 'rgba(0,0,0,.25)';
            g.lineWidth = 0.07;
            g.beginPath();
            g.moveTo(-1.3, 0);
            g.lineTo(0.8, 0);
            g.stroke();
          }
          g.restore();
        }
      }
    },
  };
}

function bubbles({ box, random, s, score }) {
  const all = [],
    drops = [];
  const make = (y) => ({ x: random() * box, y, r: 0.03 + 0.06 * random() ** 2, c: random(), t: random() * 9 });
  const most = () => Math.round(6 + 44 * s.amount);
  while (all.length < most()) all.push(make(random()));
  return {
    all,
    step(dt, people, { audio, response }) {
      while (all.length < most()) all.push(make(1.12));
      for (let i = all.length - 1; i >= 0; i--) {
        const b = all[i];
        b.t += dt;
        b.y -= dt * s.pace * (0.05 + 0.03 / (b.r * 14)) * (1 + response * (audio.bass || 0));
        b.x += Math.sin(b.t * 1.3 + b.c * 9) * dt * 0.03;
        const popper = people.find((p) => near(b, p, b.r + reach(p) * 0.8));
        if (popper) {
          score(popper.x < box / 2 ? 0 : 1, 1);
          for (let n = 0; n < 12; n++) {
            const w = (n / 12) * TAU;
            drops.push({ x: b.x + Math.cos(w) * b.r, y: b.y + Math.sin(w) * b.r, vx: Math.cos(w) * 0.5, vy: Math.sin(w) * 0.5, left: 0.5, c: b.c });
          }
        }
        if (popper || b.y < -0.12) all.splice(i, 1);
      }
      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vy += dt * 0.8;
        if ((d.left -= dt) <= 0) drops.splice(i, 1);
      }
    },
    draw(g, { colour, floor }) {
      floor(0, 0.2);
      for (const b of all) {
        const r = b.r * (1 + 0.04 * Math.sin(b.t * 5)),
          fill = g.createRadialGradient(b.x - r * 0.3, b.y - r * 0.4, r * 0.1, b.x, b.y, r);
        fill.addColorStop(0, css(colour(1), 0.35));
        fill.addColorStop(0.7, css(colour(0.3 + 0.6 * b.c), 0.18));
        fill.addColorStop(1, css(colour(0.4 + 0.6 * b.c), 0.75));
        g.fillStyle = fill;
        g.beginPath();
        g.arc(b.x, b.y, r, 0, TAU);
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,.75)';
        g.lineWidth = r * 0.07;
        g.beginPath();
        g.arc(b.x, b.y, r * 0.75, 3.5, 4.4);
        g.stroke();
      }
      for (const d of drops) {
        g.fillStyle = css(colour(0.4 + 0.6 * d.c), d.left * 2);
        g.beginPath();
        g.arc(d.x, d.y, 0.006, 0, TAU);
        g.fill();
      }
    },
  };
}

function ball({ box, random, s, score }) {
  const b = { x: box / 2, y: 0.5, vx: 0.2, vy: 0.1, r: 0.05, turn: 0 },
    trail = [];
  let flash = 0,
    side = 0,
    wait = 0;
  return {
    b,
    step(dt, people, { audio, response }) {
      flash = Math.max(0, flash - dt);
      if ((wait = Math.max(0, wait - dt))) return;
      b.r = 0.03 + 0.05 * s.amount + 0.012 * response * (audio.hit || 0);
      for (const p of people) {
        const r = b.r + reach(p) * 0.8,
          d = Math.hypot(b.x - p.x, b.y - p.y) || 0.001;
        if (d > r) continue;
        const nx = (b.x - p.x) / d,
          ny = (b.y - p.y) / d,
          kick = Math.max(0.35, (p.dx - b.vx) * nx + (p.dy - b.vy) * ny);
        b.vx += nx * kick * 1.1;
        b.vy += ny * kick * 1.1;
        b.x = p.x + nx * r;
        b.y = p.y + ny * r;
      }
      const v = Math.hypot(b.vx, b.vy),
        most = 2.2 * s.pace;
      if (v > most) {
        b.vx *= most / v;
        b.vy *= most / v;
      }
      const slow = Math.exp(-dt * 0.35);
      b.vx *= slow;
      b.vy *= slow;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.turn += (b.vx * dt) / b.r;
      if (b.y < b.r || b.y > 1 - b.r) {
        b.vy = Math.abs(b.vy) * (b.y < 0.5 ? 1 : -1);
        b.y = Math.min(1 - b.r, Math.max(b.r, b.y));
      }
      const goal = Math.abs(b.y - 0.5) < 0.2;
      if (goal && (b.x < 0 || b.x > box)) {
        side = b.x < 0 ? 1 : 0; // The left goal is the right side's to score in.
        score(side, 1);
        flash = 1.2;
        wait = 1.2;
        Object.assign(b, { x: box / 2, y: 0.5, vx: (random() - 0.5) * 0.4, vy: (random() - 0.5) * 0.4 });
        trail.length = 0;
      } else if (!goal && (b.x < b.r || b.x > box - b.r)) {
        b.vx = Math.abs(b.vx) * (b.x < box / 2 ? 1 : -1);
        b.x = Math.min(box - b.r, Math.max(b.r, b.x));
      }
      trail.push([b.x, b.y]);
      if (trail.length > 16) trail.shift();
    },
    draw(g, { colour, floor }) {
      floor(0.1, 0.18);
      g.strokeStyle = css(colour(0.7), 0.7);
      g.lineWidth = 0.008;
      g.beginPath();
      g.moveTo(box / 2, 0);
      g.lineTo(box / 2, 1);
      g.moveTo(box / 2 + 0.16, 0.5);
      g.arc(box / 2, 0.5, 0.16, 0, TAU);
      g.stroke();
      for (const right of [0, 1]) {
        const lit = flash > 0 && side !== right ? 0.35 + 0.65 * Math.abs(Math.sin(flash * 9)) : 0.35;
        g.fillStyle = css(colour(right ? 0.85 : 0.5), lit);
        g.fillRect(right ? box - 0.035 : 0, 0.3, 0.035, 0.4);
      }
      trail.forEach(([x, y], i) => {
        g.fillStyle = css(colour(0.9), (i / trail.length) * 0.25);
        g.beginPath();
        g.arc(x, y, (b.r * (i + 4)) / 20, 0, TAU);
        g.fill();
      });
      if (wait) return;
      g.save();
      g.translate(b.x, b.y);
      g.scale(b.r, b.r);
      g.fillStyle = css(colour(1));
      g.beginPath();
      g.arc(0, 0, 1, 0, TAU);
      g.fill();
      g.rotate(b.turn);
      g.fillStyle = css(colour(0.2));
      for (let i = 0; i < 6; i++) {
        const w = (i / 5) * TAU,
          r = i < 5 ? 0.68 : 0;
        g.beginPath();
        g.arc(Math.cos(w) * r, Math.sin(w) * r, i < 5 ? 0.17 : 0.27, 0, TAU);
        g.fill();
      }
      g.restore();
    },
  };
}

function flowers({ box, random, s }) {
  const all = [];
  let due = 0;
  return {
    all,
    step(dt, people, { audio, response }) {
      due += dt * (8 + 50 * s.amount) * (0.6 + response * (audio.level || 0));
      while (due > 1) {
        due--;
        const p = people[Math.floor(random() * people.length)];
        if (!p) continue;
        const w = random() * TAU,
          r = (0.03 + reach(p)) * Math.sqrt(random()) * 1.3;
        all.push({ x: p.x + Math.cos(w) * r, y: p.y + Math.sin(w) * r, age: 0, life: (6 + 8 * random()) / s.pace, size: 0.014 + 0.035 * random() ** 2, n: 4 + Math.floor(random() * 5), a: random() * TAU, c: random(), leaf: random() < 0.35 });
      }
      for (const f of all) f.age += dt;
      while (all.length > 900) all.shift();
      for (let i = all.length - 1; i >= 0; i--) if (all[i].age > all[i].life) all.splice(i, 1);
    },
    draw(g, { colour, floor, audio, response }) {
      floor(0, 0.1);
      const beat = 1 + 0.18 * response * (audio.hit || 0);
      for (const f of all) {
        const open = Math.min(1, f.age * 1.6),
          shut = Math.min(1, (f.life - f.age) / 1.5),
          k = f.size * open * (2 - open) * beat;
        if (k <= 0) continue;
        g.save();
        g.globalAlpha = shut;
        g.translate(f.x, f.y + (1 - shut) * 0.02);
        g.rotate(f.a + open * 0.6);
        g.scale(k, k);
        if (f.leaf) {
          g.fillStyle = css(colour(0.28 + 0.12 * f.c));
          g.beginPath();
          g.moveTo(-1.2, 0);
          g.quadraticCurveTo(0, -0.8, 1.4, 0);
          g.quadraticCurveTo(0, 0.8, -1.2, 0);
          g.fill();
        } else {
          g.fillStyle = css(colour(0.5 + 0.4 * f.c));
          for (let i = 0; i < f.n; i++) {
            g.rotate(TAU / f.n);
            g.beginPath();
            g.ellipse(0.62, 0, 0.62, 0.85 / Math.sqrt(f.n), 0, 0, TAU);
            g.fill();
          }
          g.fillStyle = css(colour(1));
          g.beginPath();
          g.arc(0, 0, 0.32, 0, TAU);
          g.fill();
        }
        g.restore();
      }
    },
  };
}

function stars({ box, random, s }) {
  const all = Array.from({ length: Math.round(80 + 420 * s.amount) }, () => ({ x: random() * box, y: random(), vx: 0, vy: 0, c: random(), k: random() }));
  let t = 0,
    seen = [];
  return {
    all,
    step(dt, people, { audio, response }) {
      t += dt * s.pace;
      seen = people;
      const stay = Math.exp(-dt * 1.8);
      for (const a of all) {
        const own = Math.sin(a.y * 7 + t * 0.4 + a.c * 3) * TAU * 0.5;
        a.vx += Math.cos(own) * dt * 0.06;
        a.vy += Math.sin(own) * dt * 0.06;
        for (const p of people) {
          const dx = p.x - a.x,
            dy = p.y - a.y,
            d = Math.hypot(dx, dy) || 0.001,
            ring = 0.05 + p.size * (0.7 + a.k * 0.8);
          if (d > 0.5) continue;
          // Into an orbit: towards the ring, and along it.
          const pull = (d - ring) * 3.2 * dt * (1 - d * 1.6),
            along = dt * 0.5 * (a.c > 0.5 ? 1 : 0.6);
          a.vx += (dx / d) * pull - (dy / d) * along;
          a.vy += (dy / d) * pull + (dx / d) * along;
        }
        const burst = response * (audio.hit || 0) * dt * 1.5;
        a.vx += (random() - 0.5) * burst;
        a.vy += (random() - 0.5) * burst;
        a.vx *= stay;
        a.vy *= stay;
        a.x = (a.x + a.vx * dt * s.pace + box) % box;
        a.y = (a.y + a.vy * dt * s.pace + 1) % 1;
      }
    },
    draw(g, { colour, floor }) {
      floor(0, 0.06);
      g.globalCompositeOperation = 'lighter';
      g.lineWidth = 0.0015;
      // Lines from people to their nearest stars, and from people to people.
      seen.forEach((p, n) => {
        g.strokeStyle = css(colour(0.7), 0.35);
        g.beginPath();
        let lines = 0;
        for (const a of all)
          if (lines < 40 && near(a, p, 0.1 + p.size)) {
            lines++;
            g.moveTo(p.x, p.y);
            g.lineTo(a.x, a.y);
          }
        for (const q of seen.slice(n + 1)) {
          g.moveTo(p.x, p.y);
          g.lineTo(q.x, q.y);
        }
        g.stroke();
      });
      for (const a of all) {
        const v = Math.min(1, Math.hypot(a.vx, a.vy) * 3),
          r = 0.0025 + 0.004 * a.k;
        g.fillStyle = css(colour(0.45 + 0.55 * Math.max(v, a.c * 0.6)), 0.16);
        g.beginPath();
        g.arc(a.x, a.y, r * 3.2, 0, TAU);
        g.fill();
        g.fillStyle = css(colour(0.6 + 0.4 * v), 0.95);
        g.beginPath();
        g.arc(a.x, a.y, r, 0, TAU);
        g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    },
  };
}

function tiles({ box, random, s }) {
  const rows = Math.round(4 + 10 * s.amount),
    cols = Math.max(2, Math.round(rows * box)),
    lit = new Float32Array(rows * cols),
    hue = Float32Array.from({ length: rows * cols }, random),
    rings = [];
  let on = new Set();
  return {
    lit,
    rows,
    cols,
    step(dt, people, { audio, response }) {
      const now = new Set();
      for (const p of people) {
        const c = Math.floor((p.x / box) * cols),
          r = Math.floor(p.y * rows);
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const i = r * cols + c;
        now.add(i);
        lit[i] = 1;
        if (!on.has(i)) {
          hue[i] = (hue[i] + 0.37) % 1;
          rings.push({ c, r, age: 0, hue: hue[i] });
          if (rings.length > 12) rings.shift();
        }
      }
      on = now;
      for (let i = 0; i < lit.length; i++) if (!on.has(i)) lit[i] *= Math.exp(-dt * 1.4 * s.pace);
      for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].age += dt * s.pace) > 1.6) rings.splice(i, 1);
      if (random() < response * (audio.hit || 0) * dt * 12) lit[Math.floor(random() * lit.length)] = 0.8;
    },
    draw(g, { colour, floor }) {
      floor(0, 0.02);
      const w = box / cols,
        h = 1 / rows,
        gap = Math.min(w, h) * 0.05;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          let v = lit[i],
            tone = hue[i];
          for (const ring of rings) {
            const d = Math.abs(Math.hypot(ring.c - c, ring.r - r) - ring.age * 7),
              k = Math.max(0, 1 - d) * (1 - ring.age / 1.6) * 0.8;
            if (k > v) {
              v = k;
              tone = ring.hue;
            }
          }
          g.fillStyle = css(colour(0.14));
          g.fillRect(c * w + gap, r * h + gap, w - gap * 2, h - gap * 2);
          if (v < 0.02) continue;
          g.fillStyle = css(colour(0.4 + 0.6 * tone), v);
          g.fillRect(c * w + gap, r * h + gap, w - gap * 2, h - gap * 2);
        }
    },
  };
}

function targets({ box, random, s, score }) {
  const all = [],
    sparks = [];
  let due = 0;
  return {
    all,
    step(dt, people, { audio, response }) {
      due += dt * s.pace * (0.5 + 1.5 * s.amount) * (1 + response * (audio.hit || 0));
      if ((due > 1 || !all.length) && all.length < 3 + 6 * s.amount) {
        due = 0;
        const a = { x: 0.1 + random() * (box - 0.2), y: 0.12 + random() * 0.76, r: 0.06 + 0.03 * random(), c: random(), age: 0, life: (3 + 2 * random()) / s.pace };
        // Not under someone's feet: they are to run for it.
        if (!people.some((p) => near(a, p, a.r + reach(p) + 0.12))) all.push(a);
      }
      for (let i = all.length - 1; i >= 0; i--) {
        const a = all[i];
        a.age += dt;
        const who = a.age > 0.25 && people.find((p) => near(a, p, a.r + reach(p) * 0.6));
        if (who) {
          score(who.x < box / 2 ? 0 : 1, a.age < a.life / 2 ? 2 : 1);
          for (let n = 0; n < 20; n++) {
            const w = random() * TAU,
              v = 0.2 + 0.6 * random();
            sparks.push({ x: a.x, y: a.y, vx: Math.cos(w) * v, vy: Math.sin(w) * v, left: 0.7, c: a.c });
          }
        }
        if (who || a.age > a.life) all.splice(i, 1);
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const d = sparks[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if ((d.left -= dt) <= 0) sparks.splice(i, 1);
      }
    },
    draw(g, { colour, floor }) {
      floor(0, 0.12);
      for (const a of all) {
        const left = 1 - a.age / a.life,
          r = a.r * Math.min(1, a.age * 5);
        for (let i = 3; i > 0; i--) {
          g.fillStyle = css(colour(i % 2 ? 0.5 + 0.4 * a.c : 1));
          g.beginPath();
          g.arc(a.x, a.y, (r * i) / 3, 0, TAU);
          g.fill();
        }
        g.strokeStyle = css(colour(1), 0.8);
        g.lineWidth = 0.008;
        g.beginPath();
        g.arc(a.x, a.y, r + 0.018, -TAU / 4, -TAU / 4 + TAU * left);
        g.stroke();
      }
      for (const d of sparks) {
        g.fillStyle = css(colour(0.5 + 0.5 * d.c), d.left);
        g.fillRect(d.x - 0.005, d.y - 0.005, 0.01, 0.01);
      }
    },
  };
}

function wipe({ box, s }) {
  // How clear each cell of the frost is. The picture below shows through.
  const h = 90,
    w = Math.round(h * box),
    clear = new Float32Array(w * h);
  return {
    clear,
    w,
    h,
    step(dt, people, { front }) {
      const back = dt * 0.12 * s.pace;
      for (let i = 0; i < clear.length; i++) clear[i] = Math.max(0, clear[i] - back);
      const rub = (x, y, r) => {
        const cx = (x / box) * w,
          cy = y * h,
          cr = r * h;
        for (let j = Math.max(0, Math.floor(cy - cr)); j <= Math.min(h - 1, cy + cr); j++)
          for (let i = Math.max(0, Math.floor(cx - cr)); i <= Math.min(w - 1, cx + cr); i++) {
            const d = 1 - Math.hypot(i - cx, j - cy) / cr;
            if (d > 0) clear[j * w + i] = Math.max(clear[j * w + i], Math.min(1, d * 2.5));
          }
      };
      for (const p of people) rub(p.x, p.y, (0.05 + p.size * 0.6) * (0.6 + s.amount));
      // The camera's own cells give the exact shape of an arm or a body.
      if (front)
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++) if (front.cells[Math.floor((j / h) * front.h) * front.w + Math.floor((i / w) * front.w)]) clear[j * w + i] = Math.min(1, clear[j * w + i] + dt * 6);
    },
    draw(g, { colour, picture }) {
      const a = colour(0.75),
        b = colour(1),
        { data, put } = picture(w, h);
      for (let k = 0; k < clear.length; k++) {
        // Frost: a fixed grain, so it looks like ice and does not flicker.
        const n = Math.sin((k % w) * 12.9 + Math.floor(k / w) * 78.2) * 43758.5,
          m = n - Math.floor(n);
        for (let c = 0; c < 3; c++) data[k * 4 + c] = a[c] + (b[c] - a[c]) * m * 0.6;
        data[k * 4 + 3] = 255 * (1 - clear[k]);
      }
      put();
    },
  };
}

const MAKERS = { water, leaves, bubbles, ball, flowers, stars, tiles, targets, wipe };
/** A running game. s: { game, seed, amount, pace }, box: width over height. */
export function createGame(s, box) {
  const points = [0, 0],
    set = { ...s };
  const game = MAKERS[s.game]({ box, random: chance(s.seed), s: set, score: (side, n) => (points[side] += n) });
  return {
    things: game,
    points,
    set: (next) => Object.assign(set, { pace: next.pace }),
    step: (dt, people, more) => game.step(dt, people.map((p) => ({ ...p, x: p.x * box })), more),
    draw: (g, more) => game.draw(g, more),
  };
}
export const shade = (stops) => {
  // A table: the games ask for many colours in each frame.
  const row = Array.from({ length: 256 }, (_, i) => colorAt(stops, i / 255));
  return (t) => row[Math.max(0, Math.min(255, Math.round(t * 255)))];
};
