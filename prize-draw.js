// Prize wheels and raffles: who takes part, who wins, and how the wheel turns.
// The winner is drawn first, by the browser's secure random numbers; the wheel then
// comes to rest on it. So nothing about how it is drawn can favour anybody.
export const MAX_ENTRIES = 5000;
export const MAX_LIST = 12_000; // letters of a typed list
export const DRAW_STYLES = [
  ['wheel', 'Wheel'],
  ['names', 'Names running past'],
];
const LINE = /^(.*?)\s*[x×*]\s*(\d{1,4})$/i;
const clip = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** One line for each entry; "Ada x 3" has three chances. */
export function readEntries(text) {
  return String(text || '')
    .split('\n')
    .flatMap((line) => {
      const t = clip(line, 80),
        many = LINE.exec(t);
      const name = many?.[1] ? many[1] : t,
        weight = many?.[1] ? Number(many[2]) : 1;
      return name && weight ? [{ key: name, name, weight }] : [];
    })
    .slice(0, MAX_ENTRIES);
}
/** The guests who joined by phone (guests.py) as entries. */
export const guestEntries = (raffle, names) =>
  (raffle?.entries || []).map(([number, name]) => ({ key: raffle.id + ' ' + number, guest: number, name: names && name ? number + ' · ' + name : String(number), weight: 1 }));

/** A fair number from 0 up to, but not, 1. */
export const chance = () => {
  const [a, b] = crypto.getRandomValues(new Uint32Array(2));
  return ((a >>> 5) * 67108864 + (b >>> 6)) / 9007199254740992;
};
/** The place in the list that wins, by the weights; -1 for an empty list. */
export function pickEntry(entries, random = chance) {
  const all = entries.reduce((a, e) => a + e.weight, 0);
  if (!all) return -1;
  let at = random() * all;
  for (let i = 0; i < entries.length; i++) if ((at -= entries[i].weight) < 0) return i;
  return entries.length - 1;
}
/** Where the slices of a wheel begin, in turns, with 1 at the end. */
export function slices(entries) {
  const all = entries.reduce((a, e) => a + e.weight, 0) || 1;
  let at = 0;
  return [0, ...entries.map((e) => (at += e.weight) / all)];
}
/** Which slice lies at `at` turns. */
export function sliceAt(edges, at) {
  const t = ((at % 1) + 1) % 1;
  let low = 0,
    high = edges.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (edges[mid] <= t) low = mid;
    else high = mid - 1;
  }
  return low;
}
/** How far a wheel has turned after `p` (0 to 1) of its time: it starts at once and rolls out slowly. */
export const rollOut = (p) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3.2;

/** The entries that can still win. */
export function entriesOf(o, raffle) {
  const list = o.from === 'guests' ? guestEntries(raffle, o.names) : readEntries(o.entries),
    gone = new Set(o.takeOut ? o.gone : []);
  return gone.size ? list.filter((e) => !gone.has(e.key)) : list;
}
/** What a draw keeps with the show. */
export function cleanDraw(o) {
  const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 100) / 100)) : d);
  const out = { style: DRAW_STYLES.some(([v]) => v === o.style) ? o.style : 'wheel', entries: typeof o.entries === 'string' ? o.entries.slice(0, MAX_LIST) : '', spins: num(o.spins, 1, 60, 7) };
  if (o.from === 'guests') out.from = 'guests';
  if (o.names === true) out.names = true;
  if (o.takeOut === true) out.takeOut = true;
  if (o.confetti === false) out.confetti = false;
  if (clip(o.then, 140)) out.then = clip(o.then, 140);
  const gone = (Array.isArray(o.gone) ? o.gone : []).filter((k) => typeof k === 'string' && k).map((k) => k.slice(0, 80)).slice(-MAX_ENTRIES);
  if (out.takeOut && gone.length) out.gone = gone;
  return out;
}

/** Keeps the draws that turn or have a winner. Times are those of performance.now(). */
export function createDraws({ random = chance, onWin = () => {} } = {}) {
  const draws = new Map();
  return {
    /** Sets off a draw. Returns an error text, or ''. */
    spin(o, entries, now) {
      const was = draws.get(o.id);
      if (was && !was.won) return ''; // it turns already
      const winner = pickEntry(entries, random);
      if (winner < 0) return o.from === 'guests' ? 'Nobody has joined the draw yet.' : 'Nobody is left to draw. Add names, or put the winners back.';
      const edges = slices(entries),
        // Somewhere inside the winner's slice, but not on a line.
        rest = edges[winner] + (edges[winner + 1] - edges[winner]) * (0.12 + 0.76 * random());
      const from = was ? was.rest : 0;
      draws.set(o.id, { entries, edges, winner, from, rest, way: Math.round(o.spins * 0.8) + 2 + ((((rest - from) % 1) + 1) % 1), start: now, seconds: o.spins, won: false });
      return '';
    },
    /** Tells of the draws that have come to rest. True while one turns. */
    tick(now) {
      let turning = false;
      for (const [id, d] of draws) {
        if (d.won) continue;
        if (now - d.start < d.seconds * 1000) turning = true;
        else {
          d.won = true;
          onWin(id, d.entries[d.winner]);
        }
      }
      return turning;
    },
    /** How a draw stands: { entries, edges, at (turns), winner (or -1), since (seconds since it won) }, or null. */
    view(id, now) {
      const d = draws.get(id);
      if (!d) return null;
      const into = (now - d.start) / 1000;
      return { entries: d.entries, edges: d.edges, at: into >= d.seconds ? d.rest : d.from + d.way * rollOut(into / d.seconds), winner: into >= d.seconds ? d.winner : -1, since: into - d.seconds };
    },
    winner(id) {
      const d = draws.get(id);
      return d?.won ? d.entries[d.winner].name : '';
    },
    /** The name that won last, for texts. */
    get latest() {
      let best = null;
      for (const d of draws.values()) if (d.won && (!best || d.start + d.seconds * 1000 > best.start + best.seconds * 1000)) best = d;
      return best ? best.entries[best.winner].name : '';
    },
    forget: (id) => draws.delete(id),
  };
}

// ── On the picture ──
const COLOURS = ['#e4572e', '#f3a712', '#4b9e6b', '#2e86ab', '#7b4fa3', '#d64580', '#5a7d2a', '#1f6f78'];
/** The colour of slice i of n: neighbours differ, also where the last meets the first. */
export const sliceColour = (i, n) => COLOURS[n > 1 && i === n - 1 && i % COLOURS.length === 0 ? 3 : i % COLOURS.length];
function shorten(ctx, text, most) {
  if (ctx.measureText(text).width <= most) return text;
  let k = text.length;
  while (k > 1 && ctx.measureText(text.slice(0, k) + '…').width > most) k--;
  return text.slice(0, k) + '…';
}
function confetti(ctx, x, y, size, since) {
  if (since < 0 || since > 5) return false;
  // Each piece is thrown up and falls; where to is worked out from its number, so any
  // moment can be drawn on its own.
  const part = (i, k) => {
    const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const full = ctx.globalAlpha;
  for (let i = 0; i < 140; i++) {
    const angle = -Math.PI / 2 + (part(i, 1) - 0.5) * 2.4,
      speed = size * (0.6 + part(i, 2) * 1.1),
      slow = (1 - Math.exp(-1.6 * since)) / 1.6;
    const px = x + Math.cos(angle) * speed * slow * 1.6 + Math.sin(since * 3 + i) * size * 0.015,
      py = y + Math.sin(angle) * speed * slow * 1.6 + 0.22 * size * since * since;
    ctx.save();
    ctx.globalAlpha = full * Math.min(1, 5 - since);
    ctx.translate(px, py);
    ctx.rotate(i + since * (4 + part(i, 3) * 6));
    ctx.scale(1, Math.cos(since * (6 + part(i, 4) * 8) + i));
    ctx.fillStyle = COLOURS[i % COLOURS.length];
    ctx.fillRect(-size * 0.012, -size * 0.007, size * 0.024, size * 0.014);
    ctx.restore();
  }
  return true;
}
function plate(ctx, text, x, y, size, most, { font, back, color, pop }) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pop, pop);
  ctx.font = font(size);
  let px = size;
  const wide = ctx.measureText(text).width;
  if (wide > most) ctx.font = font((px = Math.max(size * 0.35, (size * most) / wide)));
  const shown = shorten(ctx, text, most),
    w = ctx.measureText(shown).width + px * 1.2;
  ctx.fillStyle = back;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -px * 0.8, w, px * 1.6, px * 0.25);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(shown, 0, px * 0.05);
  ctx.restore();
}
/** Draws the wheel or the running names, `size` high, with the middle at x, y. True while it moves. */
export function drawPrize(ctx, o, { x, y, size, color, font, view, entries }) {
  const list = view?.entries || entries(),
    edges = view?.edges || slices(list),
    at = view?.at || 0,
    n = list.length;
  const won = view ? view.winner : -1,
    since = view?.since ?? -1,
    back = o.back || '#101418';
  ctx.direction = 'ltr';
  const under = n ? sliceAt(edges, at) : -1,
    pop = won < 0 ? 1 : 1 + 0.35 * Math.exp(-4 * since) * Math.cos(10 * since);
  if (o.style === 'names') {
    const row = size / 5,
      wide = size * 1.7;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x - wide / 2, y - size / 2, wide, size, row * 0.3);
    ctx.fillStyle = back;
    ctx.fill();
    ctx.clip();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Names pass at one a row; a slice of any width is one row high.
    const inside = n ? (((at % 1) + 1) % 1 - edges[under]) / (edges[under + 1] - edges[under]) - 0.5 : 0;
    const full = ctx.globalAlpha;
    for (let k = -3; k <= 3 && n; k++) {
      const i = (((under + k) % n) + n) % n,
        off = k - inside * (won >= 0 ? Math.exp(-6 * since) : 1);
      if (Math.abs(off) > 3) continue;
      ctx.globalAlpha = full * Math.max(0, 1 - Math.abs(off) / 3) * (won >= 0 && k ? 0.35 : 1);
      ctx.fillStyle = won >= 0 && !k ? '#ffd23f' : color;
      ctx.font = font(row * (1 - Math.abs(off) * 0.16) * 0.72 * (k ? 1 : pop));
      ctx.fillText(shorten(ctx, list[i].name, wide * 0.92), x, y + off * row * 0.95);
    }
    ctx.globalAlpha = full;
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = Math.max(1, size * 0.008);
    ctx.strokeRect(x - wide * 0.47, y - row * 0.55, wide * 0.94, row * 1.1);
    ctx.restore();
  } else {
    const r = size * 0.44,
      cy = y + size * 0.03;
    ctx.save();
    ctx.translate(x, cy);
    ctx.fillStyle = back;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.06, 0, 7);
    ctx.fill();
    // The mark is at the top, and what lies under it is `at`.
    const angle = (t) => -Math.PI / 2 + (t - at) * 2 * Math.PI;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, angle(edges[i]), n === 1 ? angle(edges[i]) + 2 * Math.PI : angle(edges[i + 1]));
      ctx.closePath();
      ctx.fillStyle = sliceColour(i, n);
      ctx.fill();
      if (won >= 0 && i !== won) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fill();
      }
    }
    // Names along the spokes, where there is room for them.
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < n; i++) {
      const px = Math.min(size * 0.05, (edges[i + 1] - edges[i]) * 2 * Math.PI * r * 0.62);
      if (px < Math.max(6, size * 0.009)) continue;
      ctx.save();
      ctx.rotate(angle((edges[i] + edges[i + 1]) / 2));
      ctx.font = font(px);
      ctx.fillText(shorten(ctx, list[i].name, r * 0.74), r * 0.95, px * 0.05);
      ctx.restore();
    }
    ctx.fillStyle = back;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.13, 0, 7);
    ctx.fill();
    // The mark: it is knocked aside as the slices pass.
    const pace = view && won < 0 ? Math.min(1, (Math.min(...[0, 1].map((k) => Math.abs(((at % 1) + 1) % 1 - edges[under + k]))) * n) * 4) : 1;
    ctx.translate(0, -r * 1.1);
    ctx.rotate((1 - pace) * -0.25);
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(-r * 0.07, -r * 0.04);
    ctx.lineTo(r * 0.07, -r * 0.04);
    ctx.lineTo(0, r * 0.15);
    ctx.fill();
    ctx.restore();
    // A wheel with too many names to read says what passes; and the winner is told in large letters.
    if (won >= 0) plate(ctx, list[won].name, x, cy, size * 0.11, size * 1.25, { font, back, color: '#ffd23f', pop });
    else if (n && view && n > 40) plate(ctx, list[under].name, x, cy, size * 0.06, size * 0.8, { font, back, color, pop: 1 });
  }
  const flying = won >= 0 && o.confetti !== false && confetti(ctx, x, y, size, since);
  return !!view && (won < 0 || since < 2 || flying);
}
