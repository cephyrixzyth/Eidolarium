// What the audience sends from its phones (guests.py): the vote and what its winner
// does, and how photos, messages and votes are laid out on the picture. Pure, except
// for the client at the end.

export const MAX_CHOICES = 8;
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** What a choice or a rule for the chat does, or null: "cue 3", "song 2", "column 4", "clip 2 5", "scene Name",
 * "mood 2 for 5 s", "do Random scene", "text Hello" or "text Hello for 8 s". Blank does nothing. */
export function readDeed(raw) {
  const t = text(raw, 300);
  const place = /^(cue|song|column)\s+(\d{1,4})$/i.exec(t);
  if (place && Number(place[2]) > 0) return { kind: place[1].toLowerCase(), index: Number(place[2]) - 1 };
  const clip = /^clip\s+(\d{1,2})[\s/]+(\d{1,2})$/i.exec(t);
  if (clip && Number(clip[1]) > 0 && Number(clip[2]) > 0) return { kind: 'clip', layer: Number(clip[1]) - 1, slot: Number(clip[2]) - 1 };
  const passing = /^(mood|text)\s+(.+?)\s+for\s+(\d{1,4}(?:\.\d+)?)\s*(?:s|sec|seconds)?$/i.exec(t);
  if (passing && Number(passing[3]) > 0) return { kind: passing[1].toLowerCase(), name: passing[2], seconds: Number(passing[3]) };
  const named = /^(scene|text|mood|do)\s+(.+)$/i.exec(t);
  return named ? { kind: named[1].toLowerCase(), name: named[2] } : null;
}
/** The vote as it is saved with the show. */
export function validateVote(raw) {
  const v = raw && typeof raw === 'object' ? raw : {};
  const seconds = Math.round(Number(v.seconds));
  return {
    question: text(v.question, 120),
    choices: (Array.isArray(v.choices) ? v.choices : []).slice(0, MAX_CHOICES).map((c) => ({ label: text(c?.label, 60), does: text(c?.does, 140) })),
    seconds: seconds >= 5 && seconds <= 3600 ? seconds : 0,
    results: v.results !== false,
    act: v.act !== false,
    repeat: v.repeat === true,
  };
}
export const usesVote = (v) => !!(v.question || v.choices.length);
/** The choice that won, or -1 when nobody voted. Between equals chance decides. */
export function winner(counts, random = Math.random) {
  const most = Math.max(0, ...counts);
  if (!most) return -1;
  const best = counts.flatMap((n, i) => (n === most ? [i] : []));
  return best[Math.floor(random() * best.length)];
}
/** Hears the state again and again and says once when a vote ends. */
export function watchVotes(onEnd) {
  let running = '';
  return (poll) => {
    const ended = poll && !poll.open && poll.id === running;
    running = poll?.open ? poll.id : '';
    if (ended) onEnd(poll);
  };
}
/** The next few cues, or the songs, as choices. */
export const cueChoices = (titles, from, count = 4) =>
  titles.map((label, i) => ({ label: text(label, 60), does: 'cue ' + (i + 1) })).slice(from, from + count);

// ── On the picture ──
/** The shares of a vote as whole per cents that add up to 100. */
export function shares(counts) {
  const all = counts.reduce((a, b) => a + b, 0);
  if (!all) return counts.map(() => 0);
  const exact = counts.map((n) => (n / all) * 100),
    out = exact.map(Math.floor);
  const order = exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0, left = 100 - out.reduce((a, b) => a + b, 0); k < left; k++) out[order[k][1]]++;
  return out;
}
export const WALL_LAYOUTS = [
  ['grid', 'Grid'],
  ['one', 'One at a time'],
  ['row', 'Moving row'],
];
/** Columns and rows for n cards of the given shape in a box w x h, as large as they fit. */
export function gridFor(n, w, h, shape = 1) {
  let best = { columns: 1, rows: Math.max(1, n), size: 0 };
  for (let columns = 1; columns <= Math.max(1, n); columns++) {
    const rows = Math.ceil(n / columns),
      size = Math.min(w / columns, (h / rows) * shape);
    if (size > best.size) best = { columns, rows, size };
  }
  return best;
}
/** Text broken into lines no wider than `width`; what is left over ends in "…". */
export function wrapText(words, width, most, measure) {
  const lines = [];
  let line = '';
  const cut = (s) => {
    let k = s.length;
    while (k > 1 && measure(s.slice(0, k)) > width) k--;
    return k;
  };
  for (let word of String(words).split(' ')) {
    while (word) {
      const next = line ? line + ' ' + word : word;
      if (measure(next) <= width) {
        line = next;
        break;
      }
      if (line) {
        lines.push(line);
        line = '';
      } else {
        const k = cut(word);
        lines.push(word.slice(0, k));
        word = word.slice(k);
      }
    }
  }
  if (line) lines.push(line);
  if (lines.length <= most) return lines;
  const kept = lines.slice(0, most);
  let last = kept[most - 1];
  while (last && measure(last + '…') > width) last = last.slice(0, -1);
  kept[most - 1] = last + '…';
  return kept;
}

/** Draws a vote or the wall inside the box x, y (its middle), w, h. True while it moves. */
export function drawGuests(ctx, o, { x, y, w, h, size, color, back, font, now, since, state, picture }) {
  const left = x - w / 2,
    top = y - h / 2;
  const card = (cx, cy, cw, ch) => {
    ctx.beginPath();
    ctx.roundRect(cx, cy, cw, ch, Math.min(cw, ch) * 0.05);
  };
  if (o.kind === 'vote') {
    const p = state?.poll;
    if (!p) return false;
    const shown = p.results || !p.open,
      part = shares(p.counts),
      most = Math.max(...p.counts);
    const rows = p.options.length + (p.question ? 1.4 : 0),
      row = Math.min(size * 1.9, h / rows);
    ctx.textBaseline = 'middle';
    let at = y - (row * rows) / 2;
    if (p.question) {
      ctx.font = font(row * 0.62);
      ctx.textAlign = 'left';
      ctx.fillStyle = color;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = row * 0.15;
      ctx.fillText(p.question, left, at + row * 0.6, p.left === null ? w : w - row * 2);
      if (p.left !== null && p.open) {
        ctx.textAlign = 'right';
        ctx.fillText(String(Math.max(0, Math.ceil(p.left - (now - state.at) / 1000))), left + w, at + row * 0.6);
      }
      ctx.restore();
      at += row * 1.4;
    }
    p.options.forEach((name, i) => {
      const high = row * 0.84;
      ctx.fillStyle = back || '#101418';
      ctx.globalAlpha *= 0.85;
      ctx.fillRect(left, at, w, high);
      ctx.globalAlpha /= 0.85;
      const won = shown && !p.open && most && p.counts[i] === most;
      if (shown) {
        ctx.fillStyle = color;
        ctx.globalAlpha *= won ? 1 : 0.38;
        ctx.fillRect(left, at, (w * part[i]) / 100, high);
        ctx.globalAlpha /= won ? 1 : 0.38;
      }
      ctx.font = font(row * 0.46);
      const ink = (inside) => {
        ctx.fillStyle = inside ? '#101418' : '#ffffff';
        ctx.textAlign = 'left';
        ctx.fillText(name, left + row * 0.35, at + high * 0.54, w - row * (shown ? 2.1 : 0.7));
        ctx.textAlign = 'right';
        if (shown) ctx.fillText(part[i] + ' %', left + w - row * 0.35, at + high * 0.54);
      };
      ink(false);
      if (won) {
        // Dark letters where they lie on the bright bar.
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, at, (w * part[i]) / 100, high);
        ctx.clip();
        ink(true);
        ctx.restore();
      }
      at += row;
    });
    return p.open && p.left !== null;
  }
  const wanted = o.show === 'photos' ? ['photo'] : o.show === 'messages' ? ['message'] : ['photo', 'message'];
  const items = (state?.items || []).filter((it) => it.ok && wanted.includes(it.kind));
  if (!items.length) return false;
  const one = (it, cx, cy, side) => {
    const pad = side * 0.03,
      in2 = side - pad * 2;
    ctx.fillStyle = back || '#f4f2ea';
    card(cx + pad, cy + pad, in2, in2);
    ctx.fill();
    const dark = back && parseInt(back.slice(1, 3), 16) * 0.3 + parseInt(back.slice(3, 5), 16) * 0.59 + parseInt(back.slice(5, 7), 16) * 0.11 < 128;
    const ink = dark ? '#ffffff' : '#101418';
    const words = [it.text, it.name && (it.text ? '– ' : '') + it.name].filter(Boolean);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (it.kind === 'photo') {
      const p = picture('/api/guests/photo/' + it.id),
        edge = in2 * 0.05,
        bw = in2 - edge * 2,
        bh = in2 * (words.length ? 0.76 : 0.9);
      if (p) {
        // The middle of the photo, filling its frame.
        const k = Math.max(bw / p.naturalWidth, bh / p.naturalHeight),
          sw = bw / k,
          sh = bh / k;
        ctx.drawImage(p, (p.naturalWidth - sw) / 2, (p.naturalHeight - sh) / 2, sw, sh, cx + pad + edge, cy + pad + edge, bw, bh);
      }
      if (words.length) {
        ctx.fillStyle = ink;
        ctx.font = font(in2 * 0.06, 600);
        const lines = wrapText(words.join(' '), bw, 2, (s) => ctx.measureText(s).width);
        lines.forEach((l, i) => ctx.fillText(l, cx + side / 2, cy + pad + in2 * (0.895 + (i - (lines.length - 1) / 2) * 0.072)));
      }
      return;
    }
    ctx.fillStyle = ink;
    let px = in2 * 0.12,
      lines;
    do {
      ctx.font = font(px, 700);
      lines = wrapText(it.text, in2 * 0.86, 12, (s) => ctx.measureText(s).width);
      px *= 0.9;
    } while (lines.length * px * 1.35 > in2 * 0.72 && px > in2 * 0.04);
    px /= 0.9;
    const middle = cy + side / 2 - (it.name ? in2 * 0.06 : 0);
    lines.forEach((l, i) => ctx.fillText(l, cx + side / 2, middle + (i - (lines.length - 1) / 2) * px * 1.25));
    if (it.name) {
      ctx.font = font(in2 * 0.055, 400);
      ctx.fillText(it.name, cx + side / 2, cy + side - pad - in2 * 0.08, in2 * 0.86);
    }
  };
  const every = (o.every ?? 6) * 1000,
    age = Math.max(0, now - since);
  if (o.layout === 'one') {
    const k = Math.floor(age / every),
      into = Math.min(1, (age % every) / 600),
      side = Math.min(w, h),
      full = ctx.globalAlpha;
    if (items.length > 1 && into < 1 && k) one(items[(k - 1) % items.length], x - side / 2, y - side / 2, side);
    ctx.globalAlpha = full * (items.length > 1 && k ? into : 1);
    one(items[k % items.length], x - side / 2, y - side / 2, side);
    ctx.globalAlpha = full;
    return items.length > 1;
  }
  if (o.layout === 'row') {
    const side = h,
      run = Math.max(items.length * side, w + side);
    const moved = ((age / every) * side) % run;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    items.forEach((it, i) => {
      const at = ((((i * side - moved) % run) + run) % run) - side;
      if (at < w) one(it, left + at, top, side);
    });
    ctx.restore();
    return true;
  }
  // The grid shows the newest ones; when there are more, one place changes at a time.
  const n = Math.min(items.length, o.count ?? 12),
    { columns, rows, size: side } = gridFor(n, w, h);
  const turned = items.length > n ? Math.floor(age / every) : 0;
  for (let i = 0; i < n; i++) {
    const round = Math.floor((turned + n - 1 - i) / n);
    const it = items[(((items.length - 1 - i - round * n) % items.length) + items.length) % items.length];
    const row = Math.floor(i / columns),
      inRow = row === rows - 1 ? n - row * columns : columns;
    one(it, x + ((i % columns) - inRow / 2) * side, y + (row - rows / 2) * side, side);
  }
  return items.length > n;
}

/** Talks to the launcher. */
export function createGuests({ bridge, onState = () => {}, onEnd = () => {} }) {
  let state = null;
  const watch = watchVotes(onEnd);
  function receive(next) {
    state = { ...next, at: Date.now() };
    onState(state);
    watch(state.poll);
  }
  return {
    receive,
    get state() {
      return state;
    },
    async ask(order) {
      if (!bridge.available) throw new Error('The guest page needs the launcher.');
      const r = await bridge.post('/api/guests', JSON.stringify(order));
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      receive(data);
    },
  };
}
