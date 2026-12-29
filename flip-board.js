// Numbers and words on a board: flip clock, departures board, seven segments,
// a panel of lamps, number tubes, and a clock with hands. For overlays.

export const BOARDS = [
  ['', 'Plain letters'],
  ['flip', 'Flip clock'],
  ['board', 'Departures board'],
  ['seven', 'Seven segments'],
  ['dots', 'Panel of lamps'],
  ['nixie', 'Glowing number tubes'],
  ['hands', 'Clock with hands'],
];
export const isBoard = (v, kind) => BOARDS.some(([k]) => k && k === v) && (v !== 'hands' || kind === 'clock');

// What comes past on a departures board, in this order.
const REEL = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:.,-/!?&+%';
const FLAP = 340; // ms for one card of a clock to fall
/** The cards that fall between one letter and the next, the new one last. */
export function flaps(from, to) {
  if (from === to) return [];
  const a = REEL.indexOf(from),
    b = REEL.indexOf(to);
  if (b < 0) return [to];
  const start = a < 0 ? 0 : a,
    out = [];
  for (let i = start; i !== b; ) out.push(REEL[(i = (i + 1) % REEL.length)]);
  return out.length ? out : [to];
}
const lettersOf = (line) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line)].map((s) => s.segment);

/** Remembers what each place shows, and gives where its cards are now. */
export function createBoard() {
  let places = [],
    shape = '';
  return {
    /** Rows of { was, is, part (0 to 1 of the falling card) } for a text at `stamp` ms. */
    at(text, stamp, roll) {
      const lines = (roll ? text.toUpperCase() : text).split('\n').map(lettersOf),
        wide = Math.max(...lines.map((l) => l.length)),
        rows = roll ? lines.map((l) => [...Array(Math.floor((wide - l.length) / 2)).fill(' '), ...l, ...Array(Math.ceil((wide - l.length) / 2)).fill(' ')]) : lines,
        now = rows.map((r) => r.length).join();
      if (now !== shape) {
        // Another size: a departures board starts from empty cards, a clock just stands there.
        shape = now;
        places = rows.map((r) => r.map((c) => (roll ? { to: ' ', from: ' ', path: [], at: stamp } : { to: c, from: c, path: [], at: -1e9 })));
      }
      let moving = false;
      const cells = rows.map((r, y) =>
        r.map((c, x) => {
          const p = places[y][x];
          if (p.to !== c) {
            const shown = this.shown(p, stamp).is;
            p.path = roll ? flaps(shown, c) : [c];
            p.from = shown;
            p.to = c;
            // The cards further on start a moment later, like the real thing.
            p.at = stamp + (roll ? x * 18 + y * 60 : 0);
          }
          const s = this.shown(p, stamp);
          if (s.part < 1) moving = true;
          return s;
        }),
      );
      return { cells, moving };
    },
    shown(p, stamp) {
      if (!p.path.length) return { was: p.to, is: p.to, part: 1 };
      const each = p.path.length > 1 ? Math.min(75, 1700 / p.path.length) : FLAP,
        k = (stamp - p.at) / each;
      if (k >= p.path.length) return { was: p.to, is: p.to, part: 1 };
      if (k < 0) return { was: p.from, is: p.from, part: 0 };
      const i = Math.floor(k);
      return { was: i ? p.path[i - 1] : p.from, is: p.path[i], part: k - i };
    },
  };
}

//  a
// f b
//  g
// e c
//  d
const SEGMENTS = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g', _: 'd', '=': 'gd', '°': 'abfg',
  a: 'abcefg', b: 'cdefg', c: 'adef', d: 'bcdeg', e: 'adefg', f: 'aefg', g: 'acdef', h: 'cefg', i: 'ef', j: 'bcde', k: 'befg', l: 'def', m: 'aceg', n: 'ceg', o: 'cdeg', p: 'abefg', q: 'abcfg', r: 'eg', s: 'acdfg', t: 'defg', u: 'bcdef', v: 'cde', w: 'bdfg', x: 'bcefg', y: 'bcdfg', z: 'abdeg',
};
export const segmentsOf = (c) => SEGMENTS[c.toLowerCase()] ?? '';
const plainLetter = (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const round = (ctx, x, y, w, h, r) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};
function shade(hex, by) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgb(' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(by < 0 ? v * (1 + by) : v + (255 - v) * by)).join() + ')';
}

/** Draws the text on a board around x, y. Returns true while a card falls or a lamp fades. */
export function drawBoard(ctx, o, text, { x, y, size, color, font, stamp, clock, board, most }) {
  const kind = o.board,
    back = o.back || (kind === 'nixie' ? '#1a120c' : '#16181d');
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (kind === 'hands') {
    const r = size * 1.5,
      d = new Date(clock),
      s = d.getSeconds() + (o.sweeps ? d.getMilliseconds() / 1000 : 0),
      m = d.getMinutes() + s / 60,
      hours = (d.getHours() % 12) + m / 60;
    if (o.back) {
      ctx.fillStyle = o.back;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.08, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineCap = 'round';
    ctx.lineWidth = r * 0.03;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.08, 0, 2 * Math.PI);
    ctx.stroke();
    const line = (turn, from, to, wide) => {
      const a = turn * 2 * Math.PI - Math.PI / 2;
      ctx.lineWidth = r * wide;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * from, y + Math.sin(a) * r * from);
      ctx.lineTo(x + Math.cos(a) * r * to, y + Math.sin(a) * r * to);
      ctx.stroke();
    };
    for (let i = 0; i < 60; i++) line(i / 60, i % 5 ? 0.97 : 0.88, 1, i % 5 ? 0.012 : 0.04);
    line(hours / 12, -0.12, 0.55, 0.07);
    line(m / 60, -0.12, 0.85, 0.045);
    if (o.seconds) {
      ctx.strokeStyle = ctx.fillStyle = '#ff4d4d';
      line(s / 60, -0.2, 0.92, 0.016);
    }
    ctx.beginPath();
    ctx.arc(x, y, r * 0.05, 0, 2 * Math.PI);
    ctx.fill();
    return !!o.seconds;
  }
  if (kind === 'dots') return drawLamps(ctx, text, { x, y, size, color, back, font, most });
  const roll = kind === 'board',
    { cells, moving } = board.at(text, stamp, roll),
    small = (c) => !roll && (c === ':' || c === '.' || c === ',' || c === ' '),
    cw = size * (kind === 'seven' ? 0.78 : 0.86),
    ch = size * (kind === 'nixie' ? 1.7 : 1.34),
    gap = size * (kind === 'seven' ? 0.12 : roll ? 0.05 : 0.08),
    widthOf = (row) => row.reduce((n, c) => n + (small(c.is) ? cw * 0.42 : cw) + gap, -gap),
    wide = Math.max(...cells.map(widthOf)),
    // A long line is made to fit the picture.
    fit = Math.min(1, most / (wide || 1));
  ctx.translate(x, y);
  ctx.scale(fit, fit);
  if (kind === 'seven') {
    const h = cells.length * (ch + gap) + size * 0.3;
    ctx.fillStyle = back;
    round(ctx, -wide / 2 - size * 0.3, -h / 2, wide + size * 0.6, h, size * 0.12);
    ctx.fill();
  }
  cells.forEach((row, r) => {
    const cy = (r - (cells.length - 1) / 2) * (ch + gap);
    let left = -widthOf(row) / 2;
    for (const c of row) {
      const w = small(c.is) ? cw * 0.42 : cw,
        cx = left + w / 2;
      left += w + gap;
      if (kind === 'seven') segment(ctx, c.is, cx, cy, size, color);
      else if (kind === 'nixie') tube(ctx, c, cx, cy, w, ch, size, o.color || '#ff9a3c', back);
      else if (small(c.is)) {
        ctx.fillStyle = color;
        ctx.font = font(size);
        if (c.is === ':') for (const at of [-0.22, 0.22]) ctx.beginPath(), ctx.arc(cx, cy + at * size, size * 0.075, 0, 2 * Math.PI), ctx.fill();
        else if (c.is !== ' ') ctx.fillText(c.is, cx, cy);
      } else card(ctx, c, cx, cy, w, ch, size, color, back, font);
    }
  });
  return moving;
}

/** Half a card with half a letter, folded to `fold` (1 flat, 0 on its edge). */
function half(ctx, letter, upper, fold, cx, cy, w, h, size, color, back, font, dark) {
  if (fold <= 0) return;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, fold);
  ctx.beginPath();
  ctx.rect(-w / 2, upper ? -h / 2 : 0, w, h / 2);
  ctx.clip();
  ctx.fillStyle = shade(back, upper ? 0.09 : 0.02);
  round(ctx, -w / 2, -h / 2, w, h, size * 0.09);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = font(size);
  ctx.fillText(letter, 0, size * 0.05, w * 0.92);
  if (dark > 0) {
    ctx.fillStyle = 'rgba(0,0,0,' + dark + ')';
    ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  ctx.restore();
}
function card(ctx, { was, is, part }, cx, cy, w, h, size, color, back, font) {
  const put = (letter, upper, fold, dark = 0) => half(ctx, letter, upper, fold, cx, cy, w, h, size, color, back, font, dark);
  put(is, true, 1, part < 1 ? 0.35 * (1 - part) : 0);
  put(part < 1 ? was : is, false, 1, part < 1 ? 0.25 * part : 0);
  if (part < 0.5) put(was, true, Math.cos(part * Math.PI), part * 0.5);
  else if (part < 1) put(is, false, -Math.cos(part * Math.PI), (1 - part) * 0.4);
  // The slit in the middle, and the axle.
  ctx.fillStyle = 'rgba(0,0,0,.65)';
  ctx.fillRect(cx - w / 2, cy - size * 0.012, w, size * 0.024);
  for (const side of [-1, 1]) ctx.fillRect(cx + side * w * 0.5 - (side > 0 ? size * 0.04 : 0), cy - size * 0.08, size * 0.04, size * 0.16);
}
function segment(ctx, letter, cx, cy, size, color) {
  const on = segmentsOf(plainLetter(letter)),
    w = size * 0.29,
    h = size * 0.5,
    t = size * 0.075,
    lean = (px, py) => [cx + px - (py / size) * size * 0.09, cy + py],
    bar = (x1, y1, x2, y2) => {
      const flat = y1 === y2,
        pts = flat ? [[x1 + t, y1 - t], [x2 - t, y1 - t], [x2, y1], [x2 - t, y1 + t], [x1 + t, y1 + t], [x1, y1]] : [[x1 - t, y1 + t], [x1, y1], [x1 + t, y1 + t], [x1 + t, y2 - t], [x1, y2], [x1 - t, y2 - t]];
      ctx.beginPath();
      pts.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo'](...lean(a, b)));
      ctx.fill();
    };
  ctx.fillStyle = color;
  const alpha = ctx.globalAlpha;
  if (letter === ':' || letter === '.' || letter === ',') {
    for (const at of letter === ':' ? [-0.22, 0.22] : [0.5]) ctx.beginPath(), ctx.arc(...lean(0, at * size), t, 0, 2 * Math.PI), ctx.fill();
    return;
  }
  const s = 0.02 * size,
    places = { a: [-w + s, -h, w - s, -h], b: [w, -h + s, w, -s], c: [w, s, w, h - s], d: [-w + s, h, w - s, h], e: [-w, s, -w, h - s], f: [-w, -h + s, -w, -s], g: [-w + s, 0, w - s, 0] };
  for (const [name, line] of Object.entries(places)) {
    // The dark ones can just be seen.
    ctx.globalAlpha = on.includes(name) ? alpha : alpha * 0.07;
    bar(...line);
  }
  ctx.globalAlpha = alpha;
}
function tube(ctx, { was, is, part }, cx, cy, w, h, size, color, back) {
  const alpha = ctx.globalAlpha,
    dot = is === ':' || is === '.' || is === ' ';
  if (!dot) {
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = back;
    round(ctx, cx - w / 2, cy - h / 2, w, h, w * 0.46);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,190,.28)';
    ctx.lineWidth = size * 0.02;
    ctx.stroke();
    ctx.globalAlpha = alpha * 0.05;
    ctx.fillStyle = color;
    ctx.font = '300 ' + Math.round(size * 1.05) + 'px system-ui, sans-serif';
    for (const c of '38') ctx.fillText(c, cx, cy + size * 0.04);
  }
  const glow = (letter, much) => {
    if (much <= 0 || letter === ' ') return;
    ctx.globalAlpha = alpha * much;
    ctx.shadowColor = color;
    ctx.shadowBlur = size * 0.35;
    ctx.fillStyle = shade(color, 0.45);
    ctx.font = '300 ' + Math.round(size * 1.05) + 'px system-ui, sans-serif';
    for (let i = 0; i < 2; i++) ctx.fillText(letter, cx, cy + size * 0.04);
    ctx.shadowBlur = 0;
  };
  glow(is, part);
  if (part < 1) glow(was, 1 - part);
  ctx.globalAlpha = alpha;
}

let lampSheet = null;
const lampCache = new Map();
/** Which lamps of a text are on: 14 rows for each line. */
function lampsOf(text, family) {
  const key = family + '\n' + text;
  if (lampCache.has(key)) return lampCache.get(key);
  lampSheet ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const lines = text.split('\n'),
    font = 'bold 13px ' + family;
  lampSheet.font = font;
  const w = Math.min(800, Math.max(1, Math.ceil(Math.max(...lines.map((l) => lampSheet.measureText(l).width))) + 2)),
    h = lines.length * 14;
  Object.assign(lampSheet.canvas, { width: w, height: h });
  lampSheet.font = font;
  lampSheet.textBaseline = 'middle';
  lampSheet.textAlign = 'center';
  lampSheet.fillStyle = '#fff';
  lines.forEach((l, i) => lampSheet.fillText(l, w / 2, i * 14 + 7.5));
  const d = lampSheet.getImageData(0, 0, w, h).data,
    on = new Uint8Array(w * h);
  for (let i = 0; i < on.length; i++) on[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  const made = { w, h, on };
  if (lampCache.size > 60) lampCache.clear();
  lampCache.set(key, made);
  return made;
}
function drawLamps(ctx, text, { x, y, size, color, back, font, most }) {
  const { w, h, on } = lampsOf(text, font(10).split('px ')[1]),
    cell = Math.min(size / 9.5, (most / (w + 4))),
    left = x - (w * cell) / 2,
    top = y - (h * cell) / 2;
  ctx.fillStyle = back;
  round(ctx, left - cell * 2, top - cell * 2, (w + 4) * cell, (h + 4) * cell, cell * 1.5);
  ctx.fill();
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = color;
  for (const lit of [0, 1]) {
    ctx.globalAlpha = lit ? alpha : alpha * 0.1;
    ctx.beginPath();
    for (let i = 0; i < on.length; i++) {
      if (on[i] !== lit) continue;
      const px = left + ((i % w) + 0.5) * cell,
        py = top + (Math.floor(i / w) + 0.5) * cell,
        r = cell * (lit ? 0.42 : 0.34);
      ctx.moveTo(px + r, py);
      ctx.arc(px, py, r, 0, 2 * Math.PI);
    }
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
  return false;
}
