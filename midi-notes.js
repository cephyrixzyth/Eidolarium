// Notes you can see: what is played on a MIDI keyboard, or stands in a MIDI file, as
// falling bars, rings and more; and the keys and controls being pressed, for lessons
// and streams. Drawn as overlays (overlays.js). Pure except for the drawing.

export const NOTE_STYLES = [
  ['fall', 'Falling bars and a keyboard'],
  ['rise', 'Bars rising from a keyboard'],
  ['roll', 'Piano roll'],
  ['rings', 'Rings'],
  ['bursts', 'Bursts'],
  ['circle', 'Circle of twelve notes'],
  ['pictures', 'A picture for each key'],
  ['keyboard', 'Keyboard only'],
];
export const NOTE_COLOURS = [
  ['one', 'One colour'],
  ['note', 'By note'],
  ['channel', 'By channel or track'],
  ['loud', 'By how hard it is played'],
];
export const MAX_NOTES = 8000;
const FIELDS = 5; // start and length in hundredths of a second, note, velocity, channel
const HISTORY = 12_000; // ms
const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const isBlack = (n) => [1, 3, 6, 8, 10].includes(n % 12);
export const noteLabel = (n) => NAMES[n % 12] + (Math.floor(n / 12) - 1);

/** The notes of a MIDI file as one flat list of whole numbers, five for each note, by start. */
export function readMidiFile(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const wrong = () => new Error('This is not a MIDI file.');
  const word = (at) => String.fromCharCode(...data.subarray(at, at + 4));
  if (data.length < 14 || word(0) !== 'MThd') throw wrong();
  const division = view.getUint16(12);
  let at = 8 + view.getUint32(4);
  const tempos = [], // [tick, microseconds a quarter]
    found = []; // [tick on, tick off, note, velocity, channel]
  let track = 0;
  while (at + 8 <= data.length) {
    const kind = word(at),
      end = Math.min(data.length, at + 8 + view.getUint32(at + 4));
    at += 8;
    if (kind === 'MTrk') {
      const held = new Map();
      let tick = 0,
        status = 0;
      const length = () => {
        let v = 0;
        for (let i = 0; i < 4 && at < end; i++) {
          const b = data[at++];
          v = v * 128 + (b & 127);
          if (b < 128) break;
        }
        return v;
      };
      const release = (key, when) => {
        const open = held.get(key)?.shift();
        if (open) open[1] = when;
      };
      while (at < end) {
        tick += length();
        if (data[at] >= 128) status = data[at++];
        if (status === 0xff) {
          const type = data[at++],
            size = length();
          if (type === 0x51 && size === 3 && at + 3 <= end) tempos.push([tick, (data[at] << 16) | (data[at + 1] << 8) | data[at + 2]]);
          at += size;
        } else if (status === 0xf0 || status === 0xf7) at += length();
        else if (status >= 0x80) {
          const kindOf = status >> 4,
            channel = status & 15,
            a = data[at++],
            b = kindOf === 12 || kindOf === 13 ? 0 : data[at++],
            key = channel * 128 + a;
          if (kindOf === 9 && b) {
            const note = [tick, null, a & 127, b & 127, channel || track % 16];
            found.push(note);
            if (!held.has(key)) held.set(key, []);
            held.get(key).push(note);
          } else if (kindOf === 8 || kindOf === 9) release(key, tick);
        } else break; // Not a message: the rest of this track is damaged.
      }
      for (const open of held.values()) for (const n of open) n[1] ??= tick;
      track++;
    }
    at = end;
  }
  if (!found.length) throw new Error('There are no notes in this MIDI file.');
  tempos.sort((x, y) => x[0] - y[0]);
  // Seconds at a tick. With SMPTE time a tick has a fixed length.
  const fixed = division & 0x8000 ? 1 / ((256 - (division >> 8)) * (division & 255 || 1)) : 0;
  const steps = [[0, 0, 500_000]];
  for (const [tick, tempo] of tempos) {
    const last = steps.at(-1);
    steps.push([tick, last[1] + ((tick - last[0]) * last[2]) / 1e6 / (division || 480), tempo]);
  }
  const seconds = (tick) => {
    if (fixed) return tick * fixed;
    let lo = 0,
      hi = steps.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (steps[mid][0] <= tick) lo = mid;
      else hi = mid - 1;
    }
    return steps[lo][1] + ((tick - steps[lo][0]) * steps[lo][2]) / 1e6 / (division || 480);
  };
  return found
    .map(([on, off, n, v, c]) => [Math.round(seconds(on) * 100), Math.max(1, Math.round((seconds(off) - seconds(on)) * 100)), n, v, c])
    .sort((x, y) => x[0] - y[0] || x[2] - y[2])
    .slice(0, MAX_NOTES)
    .flat();
}
/** A saved list with anything damaged left out. */
export function cleanNotes(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i + FIELDS <= Math.min(raw.length, MAX_NOTES * FIELDS); i += FIELDS) {
    const [t, d, n, v, c] = raw.slice(i, i + FIELDS);
    const whole = (x, hi) => Number.isInteger(x) && x >= 0 && x <= hi;
    if (whole(t, 1e7) && whole(d, 1e6) && whole(n, 127) && whole(v, 127) && whole(c, 15)) out.push(t, d, n, v, c);
  }
  return out;
}
/** The notes of a list that sound between two times in seconds, as { n, v, c, from, to }. */
export function notesBetween(list, from, to) {
  const out = [];
  for (let i = 0; i < list.length && list[i] / 100 <= to; i += FIELDS) {
    const start = list[i] / 100,
      end = start + list[i + 1] / 100;
    if (end >= from) out.push({ n: list[i + 2], v: list[i + 3], c: list[i + 4], from: start, to: end });
  }
  return out;
}

/** Remembers what is played live. Times are in milliseconds; a held note has to = null. */
export function createNoteStore() {
  let notes = [];
  const pedal = new Map(); // channel -> notes let go while the pedal is down
  const end = (note, stamp) => (note.to ??= Math.max(stamp, note.from + 1));
  return {
    hear(bytes, stamp) {
      const kind = bytes[0] >> 4,
        c = bytes[0] & 15,
        n = bytes[1];
      if (kind === 9 && bytes[2]) {
        const again = notes.find((x) => x.to === null && x.n === n && x.c === c);
        if (again) end(again, stamp);
        notes = notes.filter((x) => x.to === null || stamp - x.to < HISTORY).slice(-1000);
        notes.push({ n, c, v: bytes[2], from: stamp, to: null });
      } else if (kind === 8 || kind === 9) {
        const held = notes.find((x) => x.to === null && x.n === n && x.c === c);
        if (held && pedal.has(c)) pedal.get(c).add(held);
        else if (held) end(held, stamp);
        else return false;
      } else if (kind === 11 && n === 64) {
        if (bytes[2] >= 64) pedal.has(c) || pedal.set(c, new Set());
        else {
          for (const x of pedal.get(c) || []) end(x, stamp);
          pedal.delete(c);
        }
      } else if (kind === 11 && (n === 120 || n === 123)) {
        for (const x of notes) if (x.c === c) end(x, stamp);
        pedal.delete(c);
      } else return false;
      return true;
    },
    /** The notes of the last seconds, their times in seconds, now = 0. */
    recent: (stamp, seconds = HISTORY / 1000) =>
      notes.filter((x) => x.to === null || stamp - x.to < seconds * 1000).map((x) => ({ n: x.n, v: x.v, c: x.c, from: (x.from - stamp) / 1000, to: x.to === null ? null : (x.to - stamp) / 1000 })),
    clear() {
      notes = [];
      pedal.clear();
    },
  };
}

/** The place of every key between two notes: { x, w, black } in shares of the width. */
export function keyPlaces(low, high) {
  while (isBlack(low)) low--;
  while (isBlack(high)) high++;
  let whites = 0;
  const keys = new Map();
  for (let n = low; n <= high; n++) {
    if (isBlack(n)) keys.set(n, { x: whites - 0.3, w: 0.6, black: true });
    else keys.set(n, { x: whites++, w: 1, black: false });
  }
  for (const k of keys.values()) {
    k.x /= whites;
    k.w /= whites;
  }
  return keys;
}

export function noteColour(mode, note, base) {
  if (mode === 'note') return 'hsl(' + (note.n % 12) * 30 + ' 90% 62%)';
  if (mode === 'channel') return 'hsl(' + ((note.c * 137.5 + 200) % 360) + ' 85% 62%)';
  if (mode === 'loud') return 'hsl(' + Math.round(220 - (note.v / 127) * 220) + ' 90% ' + Math.round(48 + (note.v / 127) * 18) + '%)';
  return base;
}

/** Draws the notes in the box whose middle is x, y. True while something moves. */
export function drawNotes(ctx, o, { x, y, w, h, color, font, played, songTime, picture }) {
  const span = o.seconds || 3,
    low = o.low ?? 36,
    high = Math.max(low + 11, o.high ?? 96);
  const left = x - w / 2,
    top = y - h / 2;
  // Times in seconds from now; those still to come are above 0.
  const notes = [...played, ...(o.notes?.length && songTime !== null ? notesBetween(o.notes, songTime - 6, songTime + span).map((e) => ({ ...e, from: e.from - songTime, to: e.to - songTime })) : [])].filter((e) => e.n >= low && e.n <= high);
  const moving = notes.length > 0 || (!!o.notes?.length && songTime !== null);
  const paint = (e) => noteColour(o.colours, e, color),
    sounds = (e) => e.from <= 0 && (e.to === null || e.to > 0),
    loud = (e) => 0.35 + (e.v / 127) * 0.65;
  const alpha = ctx.globalAlpha;
  if (['fall', 'rise', 'keyboard'].includes(o.style)) {
    const keys = keyPlaces(low, high),
      deep = o.style === 'keyboard' ? h : Math.min(h * 0.3, (w / keys.size) * 6),
      room = h - deep,
      edge = top + room;
    if (o.style !== 'keyboard') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, w, room);
      ctx.clip();
      for (const e of notes) {
        const k = keys.get(e.n);
        // Falling: the start of a note reaches the keyboard as it is played. Live notes can only rise.
        const rises = o.style === 'rise' || played.includes(e);
        const near = rises ? (e.to === null ? 0 : -e.to) : e.from,
          far = rises ? -e.from : (e.to ?? span);
        const y1 = edge - (Math.max(0, far) / span) * room,
          y2 = edge - (Math.max(0, near) / span) * room;
        if (y2 < top || far < 0) continue;
        ctx.fillStyle = paint(e);
        ctx.globalAlpha = alpha * loud(e);
        ctx.beginPath();
        ctx.roundRect(left + k.x * w + 1, y1, Math.max(2, k.w * w - 2), Math.max(3, y2 - y1), Math.min(k.w * w * 0.3, 8));
        ctx.fill();
      }
      ctx.restore();
      ctx.globalAlpha = alpha;
    }
    const down = new Map(notes.filter(sounds).map((e) => [e.n, e]));
    for (const black of [false, true])
      for (const [n, k] of keys) {
        if (k.black !== black) continue;
        const e = down.get(n);
        ctx.fillStyle = e ? paint(e) : black ? '#15181a' : '#f3f1ea';
        ctx.fillRect(left + k.x * w + (black ? 0 : 0.5), edge, k.w * w - (black ? 0 : 1), deep * (black ? 0.62 : 1));
        if (o.labels && !black && (n % 12 === 0 || e)) {
          ctx.fillStyle = '#15181a';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.font = font(Math.min(k.w * w * 0.5, deep * 0.2), 600);
          ctx.fillText(noteLabel(n), left + (k.x + k.w / 2) * w, edge + deep * 0.93);
        }
      }
    return moving;
  }
  if (o.style === 'roll') {
    // Time runs to the left; the bright line is now.
    const ahead = o.notes?.length ? 0.5 : 0,
      line = left + w * (1 - ahead),
      row = h / (high - low + 1),
      scale = (w * (ahead || 1)) / span;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    for (const e of notes) {
      const from = line + e.from * scale,
        to = line + (e.to ?? 0) * scale;
      if (to < left) continue;
      ctx.fillStyle = paint(e);
      ctx.globalAlpha = alpha * (sounds(e) ? 1 : loud(e) * 0.7);
      ctx.beginPath();
      ctx.roundRect(from, top + (high - e.n) * row, Math.max(3, to - from), Math.max(2, row - 1), row * 0.3);
      ctx.fill();
    }
    ctx.globalAlpha = alpha * 0.6;
    ctx.fillStyle = color;
    ctx.fillRect(line - 1, top, 2, h);
    ctx.restore();
    ctx.globalAlpha = alpha;
    return moving;
  }
  if (o.style === 'circle') {
    const r = Math.min(w, h) * 0.36;
    const strength = Array(12).fill(0),
      last = Array(12).fill(null);
    for (const e of notes) {
      if (e.from > 0) continue;
      const v = loud(e) * (sounds(e) ? 1 : Math.max(0, 1 + e.to / 0.8));
      if (v > strength[e.n % 12]) {
        strength[e.n % 12] = v;
        last[e.n % 12] = e;
      }
    }
    const at = (k) => [x + Math.sin((k / 12) * Math.PI * 2) * r, y - Math.cos((k / 12) * Math.PI * 2) * r];
    // Lines between the notes of a chord.
    const on = strength.flatMap((v, k) => (v > 0.02 ? [k] : []));
    ctx.lineWidth = Math.max(1.5, r * 0.02);
    ctx.strokeStyle = color;
    on.forEach((a, i) =>
      on.slice(i + 1).forEach((b) => {
        ctx.globalAlpha = alpha * Math.min(strength[a], strength[b]) * 0.7;
        ctx.beginPath();
        ctx.moveTo(...at(a));
        ctx.lineTo(...at(b));
        ctx.stroke();
      }),
    );
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let k = 0; k < 12; k++) {
      const [px, py] = at(k),
        v = strength[k];
      ctx.globalAlpha = alpha * (0.25 + v * 0.75);
      ctx.fillStyle = last[k] ? paint(last[k]) : color;
      ctx.beginPath();
      ctx.arc(px, py, r * (0.1 + v * 0.09), 0, Math.PI * 2);
      ctx.fill();
      if (o.labels) {
        ctx.fillStyle = v ? '#101418' : '#ffffff';
        ctx.font = font(r * 0.1, 700);
        ctx.fillText(NAMES[k], px, py);
      }
    }
    ctx.globalAlpha = alpha;
    return moving;
  }
  // Rings, bursts and pictures: every note has its place, low on the left, high on the right.
  const across = (n) => left + ((n - low + 0.5) / (high - low + 1)) * w,
    // Always the same height for the same note, spread by the golden ratio.
    up = (n) => top + h * (0.15 + 0.7 * ((n * 0.618034) % 1));
  for (const e of notes) {
    if (e.from > 0) continue;
    const age = -e.from,
      gone = e.to === null || e.to > 0 ? 0 : -e.to,
      px = across(e.n),
      py = up(e.n),
      big = Math.min(w, h) * 0.12 * (0.5 + e.v / 127);
    if (o.style === 'pictures') {
      const images = o.images || [],
        p = images.length ? picture(images[(e.n - low) % images.length]) : null;
      const level = Math.max(0, 1 - gone / 0.6);
      if (!p || !level) continue;
      // Jumps in, then stays while the key is held.
      const side = big * 2.6 * (1 + 0.35 * Math.exp(-age * 9)) * Math.min(1, age * 14 + 0.3);
      const k = side / Math.max(p.naturalWidth, p.naturalHeight);
      ctx.globalAlpha = alpha * level;
      ctx.drawImage(p, px - (p.naturalWidth * k) / 2, py - (p.naturalHeight * k) / 2, p.naturalWidth * k, p.naturalHeight * k);
      continue;
    }
    ctx.strokeStyle = ctx.fillStyle = paint(e);
    if (o.style === 'bursts') {
      const life = age / 1.2;
      if (life < 1) {
        ctx.globalAlpha = alpha * (1 - life);
        for (let i = 0; i < 14; i++) {
          const turn = i * 2.39996 + e.n,
            far = big * 2.2 * (1 - (1 - life) ** 3) * (0.5 + ((i * 0.618) % 1) * 0.5);
          ctx.beginPath();
          ctx.arc(px + Math.cos(turn) * far, py + Math.sin(turn) * far + life * life * big, Math.max(1, big * 0.11 * (1 - life)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (sounds(e)) {
        ctx.globalAlpha = alpha * loud(e);
        ctx.beginPath();
        ctx.arc(px, py, big * 0.3 * (1 + 0.5 * Math.exp(-age * 8)), 0, Math.PI * 2);
        ctx.fill();
      }
      continue;
    }
    for (let i = 0; i < 3; i++) {
      const life = (age - i * 0.18) / 1.6;
      if (life <= 0 || life >= 1) continue;
      ctx.globalAlpha = alpha * (1 - life) * loud(e);
      ctx.lineWidth = Math.max(1, big * 0.12 * (1 - life));
      ctx.beginPath();
      ctx.arc(px, py, big * (0.2 + life * 2), 0, Math.PI * 2);
      ctx.stroke();
    }
    if (sounds(e)) {
      ctx.globalAlpha = alpha * loud(e);
      ctx.beginPath();
      ctx.arc(px, py, big * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = alpha;
  return moving;
}

// ── Keys and controls on the screen ──
const MOVED = 700; // ms a knob may rest and still count as the same movement
/** The last things pressed or moved. */
export function createPressLog(most = 6) {
  let log = [];
  return {
    add(label, stamp, detail = '') {
      const last = log.find((e) => e.label === label);
      // A key held down or a knob being turned is one entry.
      if (last && stamp - last.at < MOVED) Object.assign(last, { at: stamp, detail });
      else log = [...log, { label, detail, at: stamp }].slice(-most);
    },
    recent: (stamp, seconds) => log.filter((e) => stamp - e.at < seconds * 1000),
  };
}
/** What a MIDI message is called on the screen, or '' for one that is not shown. */
export function midiPress(bytes) {
  const kind = bytes[0] >> 4;
  if (kind === 9 && bytes[2]) return [noteLabel(bytes[1]), ''];
  if (kind === 11) return ['CC ' + bytes[1], Math.round((bytes[2] / 127) * 100) + ' %'];
  if (kind === 12) return ['Program ' + (bytes[1] + 1), ''];
  if (kind === 14) return ['Pitch', Math.round((((bytes[2] << 7) | bytes[1]) / 8192 - 1) * 100) + ' %'];
  return null;
}
/** Draws the entries as key caps in a row, the newest on the right. */
export function drawPresses(ctx, o, { x, y, size, color, back, font, presses, stamp }) {
  const seconds = o.seconds || 2,
    list = presses?.recent(stamp, seconds) || [];
  if (!list.length) return false;
  const pad = size * 0.4,
    gap = size * 0.25,
    high = size * 1.7;
  ctx.font = font(size);
  const caps = list.map((e) => {
    const words = e.label + (e.detail ? '  ' + e.detail : '');
    return { e, words, wide: Math.max(high, ctx.measureText(words).width + pad * 2) };
  });
  let at = x - (caps.reduce((s, c) => s + c.wide + gap, 0) - gap) / 2;
  const alpha = ctx.globalAlpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { e, words, wide } of caps) {
    ctx.globalAlpha = alpha * Math.min(1, (seconds - (stamp - e.at) / 1000) / 0.4);
    ctx.fillStyle = back || '#101418';
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, size * 0.06);
    ctx.beginPath();
    ctx.roundRect(at, y - high / 2, wide, high, size * 0.3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(words, at + wide / 2, y + size * 0.05);
    at += wide + gap;
  }
  ctx.globalAlpha = alpha;
  return true;
}
