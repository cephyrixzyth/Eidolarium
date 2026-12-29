// Overlays: text, clocks, countdowns, tickers, logos, flyers, QR codes, lower
// thirds and scoreboards that lie over any look. Saved with the show and drawn
// on the finished picture. Everything but drawOverlays is pure.
import { codeWindow } from './code-view.js';
import { COVER_STYLES, drawCover } from './cover-art.js';
import { WALL_LAYOUTS, drawGuests } from './guests.js';
import { NOTE_COLOURS, NOTE_STYLES, cleanNotes, drawNotes, drawPresses } from './midi-notes.js';
import { drawMoving, isMove } from './overlay-moves.js';
import { createBoard, drawBoard, isBoard } from './flip-board.js';
import { qrCode } from './qr.js';
import { drawChat } from './stream-chat.js';
import { drawCaptions } from './captions.js';
import { drawKaraoke } from './karaoke-draw.js';
import { createLottieShelf } from './lottie-draw.js';
import { ENDS, cleanColours, cleanLottieFile, cleanWords, placeOf } from './lottie-model.js';
import { validateLang } from './languages.js';

export const MAX_OVERLAYS = 24;
export const MAX_IMAGES = 8;
import { breathAt, cleanBreath, drawBreath, stepsOf } from './breath-guide.js';
import { cleanDraw, drawPrize, entriesOf } from './prize-draw.js';
import { cleanLetters, withLetters } from './letter-style.js';
export const MAX_IMAGE_CHARS = 400_000;
export const KINDS = [
  ['text', 'Text'],
  ['clock', 'Clock'],
  ['countdown', 'Countdown'],
  ['animation', 'Vector animation (Lottie)'],
  ['image', 'Logo or flyers'],
  ['qr', 'QR code'],
  ['lower', 'Lower third'],
  ['score', 'Scoreboard'],
  ['code', 'Live code'],
  ['vote', 'Vote of the audience'],
  ['prize', 'Prize wheel or raffle'],
  ['breath', 'Breathing guide'],
  ['wall', 'Photos and messages of guests'],
  ['notes', 'Notes being played'],
  ['keys', 'Keys and controls being pressed'],
  ['cover', 'Cover art of the track'],
  ['chat', 'Chat of the stream'],
  ['captions', 'Captions'],
  ['karaoke', 'Karaoke'],
];
export const FONTS = [
  ['system-ui, sans-serif', 'Sans serif'],
  ['Georgia, serif', 'Serif'],
  ['ui-monospace, monospace', 'Monospace'],
  ['Impact, Haettenschweiler, sans-serif', 'Condensed bold'],
];
const FILLED = new Set(['title', 'artist', 'album', 'scene', 'cue', 'show', 'bpm', 'time', 'lyric', 'nextlyric', 'chord', 'key', 'camelot', 'mood', 'winner', 'timer', ...Array.from({ length: 8 }, (_, i) => 'timer' + (i + 1))]);
const COLOR = /^#[0-9a-f]{6}$/i;
const IMAGE = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/;
const ID = /^o[a-z0-9]{6,16}$/;
const num = (v, lo, hi, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 1e4) / 1e4)) : d);
const str = (v, max, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);

export const newId = () => 'o' + Math.random().toString(36).slice(2, 12).padEnd(8, '0');
export function defaultOverlay(kind = 'text') {
  const place = { prize: [0.5, 0.5], breath: [0.5, 0.5], text: [0.5, 0.85], clock: [0.9, 0.08], countdown: [0.5, 0.5], image: [0.88, 0.12], qr: [0.9, 0.82], lower: [0.05, 0.82], score: [0.5, 0.08], code: [0.04, 0.08], vote: [0.5, 0.7], wall: [0.5, 0.5], notes: [0.5, 0.5], keys: [0.5, 0.9], cover: [0.12, 0.78], chat: [0.18, 0.55], captions: [0.5, 0.85], karaoke: [0.5, 0.5], animation: [0.5, 0.5] }[kind] || [0.5, 0.5];
  const size = { text: 0.07, prize: 0.8, breath: 0.7, clock: 0.05, countdown: 0.2, image: 0.15, qr: 0.2, lower: 0.055, score: 0.05, code: 0.028, vote: 0.05, wall: 0.9, notes: 1, keys: 0.045, cover: 0.3, chat: 0.032, captions: 0.055, karaoke: 0.09, animation: 0.4 }[kind];
  return { id: newId(), kind, name: KINDS.find(([k]) => k === kind)?.[1] || 'Text', on: false, x: place[0], y: place[1], size };
}

export function validateOverlays(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_OVERLAYS).flatMap((o) => {
    if (!o || typeof o !== 'object' || !KINDS.some(([k]) => k === o.kind) || !ID.test(o.id) || seen.has(o.id)) return [];
    seen.add(o.id);
    const d = defaultOverlay(o.kind);
    const out = { id: o.id, kind: o.kind, name: str(o.name, 40).trim() || d.name, on: o.on === true, x: num(o.x, 0, 1, d.x), y: num(o.y, 0, 1, d.y), size: num(o.size, 0.01, 1, d.size) };
    if (num(o.opacity, 0, 1, 1) !== 1) out.opacity = num(o.opacity, 0, 1, 1);
    if (num(o.fade, 0, 10, 0.4) !== 0.4) out.fade = num(o.fade, 0, 10, 0.4);
    if (COLOR.test(o.color) && o.color.toLowerCase() !== '#ffffff') out.color = o.color.toLowerCase();
    if (COLOR.test(o.back)) out.back = o.back.toLowerCase();
    if (FONTS.some(([f]) => f === o.font) && o.font !== FONTS[0][0]) out.font = o.font;
    if (o.light === true) out.light = true;
    if (num(o.turned, -180, 180, 0)) out.turned = num(o.turned, -180, 180, 0);
    Object.assign(out, cleanLetters(o));
    for (const way of ['enter', 'leave']) if (isMove(o[way]) && o[way] !== 'fade') out[way] = o[way];
    if (num(o.stays, 0.2, 60, 2) !== 2) out.stays = num(o.stays, 0.2, 60, 2);
    if (o.thrown === true) out.thrown = true;
    if (o.kind === 'image' && o.burns === true) out.burns = true;
    if (o.kind === 'text') {
      out.text = str(o.text, 4000);
      if (num(o.every, 0, 3600, 0)) out.every = num(o.every, 0, 3600, 0);
      if (o.shuffle === true) out.shuffle = true;
      if (o.ticker === true) Object.assign(out, { ticker: true, speed: num(o.speed, 0.02, 2, 0.15) });
    }
    if (['text', 'clock', 'countdown'].includes(o.kind) && isBoard(o.board, o.kind) && !out.ticker) out.board = o.board;
    if (o.kind === 'clock') {
      if (o.seconds === true) out.seconds = true;
      if (o.sweeps === true && out.board === 'hands') out.sweeps = true;
      if (['12', '24'].includes(o.hours)) out.hours = o.hours;
      if (goodZone(o.zone)) out.zone = o.zone;
    }
    if (o.kind === 'countdown') {
      out.until = /^\d{1,2}:\d{2}$|^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(o.until) ? o.until : '00:00';
      if (str(o.done, 200)) out.done = str(o.done, 200);
    }
    if (o.kind === 'notes') {
      out.width = num(o.width, 0.1, 1, 1);
      out.style = NOTE_STYLES.some(([v]) => v === o.style) ? o.style : 'rise';
      out.colours = NOTE_COLOURS.some(([v]) => v === o.colours) ? o.colours : 'note';
      out.low = Math.round(num(o.low, 0, 115, 36));
      out.high = Math.max(out.low + 11, Math.round(num(o.high, 12, 127, 96)));
      if (num(o.seconds, 0.5, 12, 3) !== 3) out.seconds = num(o.seconds, 0.5, 12, 3);
      if (o.labels === true) out.labels = true;
      if (o.live === false) out.live = false;
      const notes = cleanNotes(o.notes);
      if (notes.length) Object.assign(out, { notes, file: str(o.file, 80), follow: o.follow === 'song' ? 'song' : 'shown' });
      if (num(o.offset, -60, 60, 0)) out.offset = num(o.offset, -60, 60, 0);
    }
    if (o.kind === 'keys' && num(o.seconds, 0.5, 12, 2) !== 2) out.seconds = num(o.seconds, 0.5, 12, 2);
    if (o.kind === 'cover') {
      out.style = COVER_STYLES.some(([v]) => v === o.style) ? o.style : 'square';
      if (o.still === true) out.still = true;
    }
    if (o.kind === 'image' || o.kind === 'notes') {
      out.images = (Array.isArray(o.images) ? o.images : []).filter((i) => typeof i === 'string' && i.length <= MAX_IMAGE_CHARS && IMAGE.test(i)).slice(0, MAX_IMAGES);
      if (o.kind === 'image' && num(o.every, 1, 3600, 8) !== 8) out.every = num(o.every, 1, 3600, 8);
      if (o.kind === 'notes' && !out.images.length) delete out.images;
    }
    if (o.kind === 'code' && Math.round(num(o.rows, 3, 40, 18)) !== 18) out.rows = Math.round(num(o.rows, 3, 40, 18));
    if (o.kind === 'captions') {
      out.width = num(o.width, 0.1, 1, 0.8);
      if (validateLang(o.lang)) out.lang = validateLang(o.lang);
      if (Math.round(num(o.lines, 1, 6, 2)) !== 2) out.lines = Math.round(num(o.lines, 1, 6, 2));
      if (num(o.seconds, 0, 60, 6) !== 6) out.seconds = num(o.seconds, 0, 60, 6);
    }
    if (o.kind === 'animation') {
      const file = cleanLottieFile(o.file);
      if (file) Object.assign(out, { file, colours: cleanColours(o.colours), words: cleanWords(o.words) });
      out.ends = Object.hasOwn(ENDS, o.ends) ? o.ends : 'loop';
      out.speed = num(o.speed, 0.05, 4, 1);
    }
    if (o.kind === 'karaoke') {
      out.width = num(o.width, 0.1, 1, 0.9);
      out.high = num(o.high, 0.1, 1, 0.85);
      for (const key of ['sung', 'sung2']) if (COLOR.test(o[key])) out[key] = o[key].toLowerCase();
      if (o.clear === true) out.clear = true;
      for (const key of ['notes', 'nextLine', 'points', 'queue', 'video']) if (o[key] === false) out[key] = false;
    }
    if (o.kind === 'chat') {
      out.width = num(o.width, 0.1, 1, 0.32);
      out.high = num(o.high, 0.1, 1, 0.6);
      if (num(o.seconds, 0, 600, 30) !== 30) out.seconds = num(o.seconds, 0, 600, 30);
      if (o.events === true) out.events = true;
    }
    if (o.kind === 'vote' || o.kind === 'wall') out.width = num(o.width, 0.1, 1, o.kind === 'vote' ? 0.6 : 0.9);
    if (o.kind === 'wall') {
      out.layout = WALL_LAYOUTS.some(([v]) => v === o.layout) ? o.layout : 'grid';
      if (o.show === 'photos' || o.show === 'messages') out.show = o.show;
      if (num(o.every, 1, 3600, 6) !== 6) out.every = num(o.every, 1, 3600, 6);
      if (Math.round(num(o.count, 1, 40, 12)) !== 12) out.count = Math.round(num(o.count, 1, 40, 12));
    }
    if (o.kind === 'breath') Object.assign(out, cleanBreath(o));
    if (o.kind === 'prize') Object.assign(out, cleanDraw(o));
    if (o.kind === 'qr') out.text = str(o.text, 213);
    if (o.kind === 'lower') Object.assign(out, { title: str(o.title, 120), subtitle: str(o.subtitle, 160) });
    if (o.kind === 'score') Object.assign(out, { home: str(o.home, 40, 'Home'), away: str(o.away, 40, 'Away'), homeScore: Math.round(num(o.homeScore, 0, 999, 0)), awayScore: Math.round(num(o.awayScore, 0, 999, 0)) });
    return [out];
  });
}

/** Fills in {title}, {artist}, {album}, {scene}, {cue}, {show}, {bpm}, {time}, {lyric}, {nextlyric}, {chord}, {key}, {camelot}, {mood}, {timer} and the names of live data. */
export const fillIn = (text, data) => String(text).replace(/\{([a-z][a-z0-9_]{0,23})\}/g, (whole, k) => (Object.hasOwn(data, k) ? (data[k] ?? '') : FILLED.has(k) ? '' : whole));

/** Which of `count` things is shown after `ms`; with shuffle, a fixed order that does not repeat one twice running. */
export function turn(count, every, ms, shuffle = false) {
  if (count < 2 || !every) return 0;
  const k = Math.floor(ms / (every * 1000));
  if (!shuffle) return k % count;
  const round = Math.floor(k / count);
  const order = (seed) => {
    const list = Array.from({ length: count }, (_, i) => i);
    let s = (seed + 1) * 2654435761;
    for (let i = count - 1; i > 0; i--) {
      s = Math.imul(s ^ (s >>> 15), 2246822519) >>> 0;
      const j = s % (i + 1);
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  const now = order(round);
  if (round && order(round - 1)[count - 1] === now[0]) now.push(now.shift());
  return now[k % count];
}

/** Milliseconds until "HH:MM" (today, or tomorrow once it is over an hour past) or a date and time; never below 0. */
export function timeLeft(until, now) {
  if (until.includes('T')) return Math.max(0, new Date(until).getTime() - now);
  const at = new Date(now);
  const [h, m] = until.split(':').map(Number);
  at.setHours(h, m, 0, 0);
  // Stays at zero for an hour, so a countdown to the start does not jump to tomorrow.
  if (now - at.getTime() > 3600_000) at.setDate(at.getDate() + 1);
  return Math.max(0, at.getTime() - now);
}
export function countText(ms) {
  const s = Math.ceil(ms / 1000),
    two = (v) => String(v).padStart(2, '0');
  const days = Math.floor(s / 86400),
    h = Math.floor(s / 3600) % 24,
    m = Math.floor(s / 60) % 60;
  if (days) return days + ' d ' + two(h) + ':' + two(m) + ':' + two(s % 60);
  return h ? h + ':' + two(m) + ':' + two(s % 60) : m + ':' + two(s % 60);
}
/** 'rtl' when the first letter belongs to a script written from right to left. */
export const direction = (text) => (/^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u.test(text) ? 'rtl' : 'ltr');

/** A place whose time a clock can show, such as Asia/Tokyo. */
export function goodZone(zone) {
  if (typeof zone !== 'string' || !zone || zone.length > 40) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
/** The same moment as the clocks on the wall in that place show it. */
export function thereNow(now, zone) {
  if (!zone) return now;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(new Date(now)).map((x) => [x.type, Number(x.value)]));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, new Date(now).getMilliseconds()).getTime();
}
/** What a text, clock or countdown says right now. */
export function wording(o, { now, since, data }) {
  if (o.kind === 'clock') return new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(o.seconds && { second: '2-digit' }), ...(o.hours && { hourCycle: o.hours === '12' ? 'h12' : 'h23' }), ...(o.zone && { timeZone: o.zone }) });
  if (o.kind === 'countdown') {
    const left = timeLeft(o.until, now);
    return left || !o.done ? countText(left) : fillIn(o.done, data);
  }
  if (o.ticker) return fillIn(o.text.split('\n').filter((l) => l.trim()).join('   ·   '), data);
  if (!o.every) return fillIn(o.text, data);
  const lines = o.text.split('\n').filter((l) => l.trim());
  return fillIn(lines[turn(lines.length, o.every, now - since, o.shuffle)] || '', data);
}

/** Roughly where an overlay lies on the picture, for the ways it comes in and goes out. */
function boxOf(o, w, h, picture) {
  const x = o.x * w,
    y = o.y * h,
    size = Math.max(6, o.size * h);
  if (o.kind === 'image' && picture) {
    const pw = o.size * w,
      ph = (pw * picture.naturalHeight) / picture.naturalWidth;
    return { x: x - pw / 2, y: y - ph / 2, w: pw, h: ph };
  }
  if (o.kind === 'animation' && o.file) {
    const pw = o.size * w,
      ph = (pw * o.file.h) / o.file.w;
    return { x: x - pw / 2, y: y - ph / 2, w: pw, h: ph };
  }
  if (['qr', 'cover', 'prize', 'breath'].includes(o.kind)) return { x: x - size / 2, y: y - size / 2, w: size, h: size };
  if (o.kind === 'lower') return { x, y, w: w - x, h: size * 2.6 };
  if (o.kind === 'code') return { x, y: y - size, w: w - x, h: h - y + size };
  const tall = ['chat', 'karaoke'].includes(o.kind) ? o.high * h : ['notes', 'wall', 'vote'].includes(o.kind) ? size : size * 3;
  const wide = (o.width || 1) * w;
  return { x: x - wide / 2, y: y - tall / 2, w: wide, h: tall };
}

/** Draws the overlays. Returns true while something moves by itself. */
export function createOverlayPainter({ onImage = () => {} } = {}) {
  const live = new Map(); // id -> { from, on, since }
  const pictures = new Map();
  const animations = createLottieShelf(onImage);
  const codes = new Map();
  const boards = new Map(); // what the cards of each board show
  let sheet = null; // where an overlay is drawn first, when it comes in by pieces
  function layer(w, h) {
    sheet ||= document.createElement('canvas').getContext('2d');
    if (sheet.canvas.width !== w || sheet.canvas.height !== h) Object.assign(sheet.canvas, { width: w, height: h });
    else sheet.clearRect(0, 0, w, h);
    return sheet;
  }
  function picture(url) {
    let p = pictures.get(url);
    if (!p) {
      p = new Image();
      p.onload = onImage;
      p.src = url;
      if (pictures.size > 120) pictures.delete(pictures.keys().next().value);
      pictures.set(url, p);
    }
    return p.complete && p.naturalWidth ? p : null;
  }
  function code(text) {
    if (!codes.has(text)) {
      let c = null;
      try {
        c = text && qrCode(text);
      } catch {
        c = null;
      }
      if (codes.size > 40) codes.clear();
      codes.set(text, c);
    }
    return codes.get(text);
  }
  function draw(ctx, w, h, o, info) {
    const color = o.color || '#ffffff',
      x = o.x * w,
      y = o.y * h,
      size = Math.max(6, o.size * h);
    const font = (px, weight = o.light ? 400 : 700) => weight + ' ' + Math.round(px) + 'px ' + (o.font || FONTS[0][0]);
    const shadow = () => {
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = size * 0.15;
    };
    if (o.kind === 'notes') {
      const clock = o.follow === 'song' ? info.songTime : (info.now - info.since) / 1000;
      return drawNotes(ctx, o, { x, y, w: o.width * w, h: size, color, font, picture, played: o.live === false ? [] : info.notes?.recent(info.stamp, Math.max(6, o.seconds || 3)) || [], songTime: clock === null || clock === undefined ? null : clock + (o.offset || 0) });
    }
    if (o.kind === 'cover') return drawCover(ctx, o, { x, y, w, h, size, art: info.art, stamp: info.stamp, still: o.still });
    if (o.kind === 'captions') return drawCaptions(ctx, o, { x, y, w: o.width * w, h: (o.lines || 2) * size * 1.3, size, color, back: o.back, font, now: info.now, lines: info.captions || [], rtl: direction });
    if (o.kind === 'karaoke') return drawKaraoke(ctx, o, { x, y, w: o.width * w, h: o.high * h, size, color, font, view: info.karaoke });
    if (o.kind === 'chat') return drawChat(ctx, o, { x, y, w: o.width * w, h: o.high * h, size, color, back: o.back, font, now: info.now, messages: info.chat || [] });
    if (o.kind === 'keys') return drawPresses(ctx, o, { x, y, size, color, back: o.back, font, presses: info.presses, stamp: info.stamp });
    if (o.kind === 'breath') {
      drawBreath(ctx, o, { x, y, size, color, font, seconds: (info.now - info.since) / 1000 });
      return true;
    }
    if (o.kind === 'prize') return drawPrize(ctx, o, { x, y, size, color, font, view: info.draws?.view(o.id, info.stamp), entries: () => entriesOf(o, info.guests?.raffle) });
    if (o.kind === 'vote' || o.kind === 'wall') {
      const vote = o.kind === 'vote';
      return drawGuests(ctx, o, { x, y, w: o.width * w, h: vote ? h * 0.9 : size, size, color: vote && !o.color ? '#cfe86a' : color, back: o.back, font, now: info.now, since: info.since, state: info.guests, picture });
    }
    if (o.kind === 'animation') {
      const art = o.file && animations.get(o.file, o.colours, o.words);
      if (!art) return false;
      const passes = (((info.now - info.since) / 1000) * o.speed) / o.file.seconds,
        pw = o.size * w,
        ph = (pw * o.file.h) / o.file.w,
        c = art.at(placeOf(passes, o.ends), pw, ph);
      if (c) ctx.drawImage(c, x - pw / 2, y - ph / 2, pw, ph);
      return !c || o.ends !== 'hold' || passes < 1;
    }
    if (o.kind === 'image') {
      const p = o.images.length ? picture(o.images[turn(o.images.length, o.every ?? 8, info.now - info.since)]) : null;
      if (!p) return false;
      const pw = o.size * w,
        ph = (pw * p.naturalHeight) / p.naturalWidth;
      ctx.drawImage(p, x - pw / 2, y - ph / 2, pw, ph);
      return false;
    }
    if (o.kind === 'code') {
      const view = info.code;
      if (!view?.text) return false;
      const { lines, caretLine, caretColumn } = codeWindow(view, o.rows || 18);
      ctx.font = Math.round(size) + 'px ui-monospace, Menlo, Consolas, monospace';
      ctx.textBaseline = 'middle';
      ctx.direction = 'ltr';
      const letter = ctx.measureText('m').width,
        row = size * 1.35;
      ctx.shadowBlur = 0;
      lines.forEach((line, i) => {
        const top = y + i * row;
        // A dark strip behind each line, as long as the line, keeps the picture visible.
        if (line.trim()) {
          ctx.fillStyle = o.back || '#000000';
          ctx.globalAlpha *= 0.62;
          ctx.fillRect(x - size * 0.3, top - row / 2, line.length * letter + size * 0.6, row);
          ctx.globalAlpha /= 0.62;
        }
        ctx.fillStyle = color;
        ctx.fillText(line, x, top + size * 0.05);
      });
      // The caret shows while someone is working on the code.
      const working = info.stamp - view.at < 10_000;
      if (working && Math.floor(info.stamp / 500) % 2 === 0) {
        ctx.fillStyle = color;
        ctx.fillRect(x + caretColumn * letter, y + (caretLine - 0.5) * row + size * 0.12, Math.max(2, size * 0.12), size * 1.1);
      }
      return working;
    }
    if (o.kind === 'qr') {
      const m = code(fillIn(o.text, info.data));
      if (!m) return false;
      // Whole pixels for each module, and the quiet border readers need.
      const cell = Math.max(1, Math.floor(size / (m.length + 8))),
        full = cell * (m.length + 8);
      const left = Math.round(Math.min(w - full, Math.max(0, x - full / 2))),
        top = Math.round(Math.min(h - full, Math.max(0, y - full / 2)));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(left, top, full, full);
      ctx.fillStyle = '#000000';
      m.forEach((row, r) => row.forEach((dark, c) => dark && ctx.fillRect(left + (c + 4) * cell, top + (r + 4) * cell, cell, cell)));
      return false;
    }
    if (o.kind === 'lower') {
      const title = fillIn(o.title, info.data),
        subtitle = fillIn(o.subtitle, info.data);
      if (!title && !subtitle) return false;
      ctx.textBaseline = 'middle';
      ctx.font = font(size);
      const tw = ctx.measureText(title).width;
      ctx.font = font(size * 0.6, 400);
      const sw = ctx.measureText(subtitle).width;
      const pad = size * 0.5,
        width = Math.min(w - x, Math.max(tw, sw) + pad * 2.4),
        th = title ? size * 1.5 : 0,
        sh = subtitle ? size * 1.05 : 0;
      // Slides in from the side as it fades in.
      ctx.translate((info.level - 1) * size * 2, 0);
      ctx.fillStyle = o.back || '#101418';
      ctx.globalAlpha *= 0.88;
      ctx.fillRect(x, y, width, th + sh);
      ctx.globalAlpha /= 0.88;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, size * 0.14, th + sh);
      ctx.fillStyle = '#ffffff';
      ctx.font = font(size);
      ctx.fillText(title, x + pad, y + th * 0.54, width - pad * 1.4);
      ctx.globalAlpha *= 0.85;
      ctx.font = font(size * 0.6, 400);
      ctx.fillText(subtitle, x + pad, y + th + sh * 0.42, width - pad * 1.4);
      return false;
    }
    if (o.kind === 'score') {
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      ctx.font = font(size);
      const name = Math.max(size * 3, ctx.measureText(o.home).width, ctx.measureText(o.away).width) + size,
        cell = size * 1.9,
        box = size * 1.7,
        left = x - name - cell;
      const part = (px, pw, text, back, ink) => {
        ctx.fillStyle = back;
        ctx.fillRect(px, y - box / 2, pw, box);
        ctx.fillStyle = ink;
        ctx.fillText(text, px + pw / 2, y + size * 0.05);
      };
      const back = o.back || '#101418';
      part(left, name, o.home, back, '#ffffff');
      part(left + name, cell, String(o.homeScore), color, '#101418');
      part(x, cell, String(o.awayScore), color, '#101418');
      part(x + cell, name, o.away, back, '#ffffff');
      return false;
    }
    const text = wording(o, info);
    if (!text) return false;
    if (o.board) {
      if (!boards.has(o.id)) boards.set(o.id, createBoard());
      const moving = drawBoard(ctx, o, text, { x, y, size, color, font, stamp: info.stamp, clock: thereNow(info.now, o.zone), board: boards.get(o.id), most: w * 0.98 });
      return moving || o.kind === 'countdown' || (o.kind === 'clock' && o.seconds) || !!o.every;
    }
    ctx.font = font(size);
    ctx.textBaseline = 'middle';
    ctx.direction = direction(text);
    ctx.fillStyle = color;
    if (o.ticker) {
      const run = ctx.measureText(text).width + size * 2,
        rtl = ctx.direction === 'rtl';
      const moved = ((((info.now - info.since) / 1000) * o.speed * w) % run) * (rtl ? 1 : -1);
      if (o.back) {
        ctx.fillStyle = o.back;
        ctx.fillRect(0, y - size * 0.75, w, size * 1.5);
        ctx.fillStyle = color;
      } else shadow();
      ctx.textAlign = 'left';
      for (let at = moved - (rtl ? run : 0); at < w; at += run) ctx.fillText(text, at, y);
      return true;
    }
    ctx.textAlign = 'center';
    const lines = text.split('\n');
    const width = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (o.back) {
      ctx.fillStyle = o.back;
      ctx.fillRect(x - width / 2 - size * 0.4, y - size * (0.6 * lines.length + 0.15), width + size * 0.8, size * (1.2 * lines.length + 0.3));
      ctx.fillStyle = color;
    } else shadow();
    lines.forEach((l, i) => ctx.fillText(l, x, y + (i - (lines.length - 1) / 2) * size * 1.2, w));
    return o.kind === 'countdown' || (o.kind === 'clock' && o.seconds) || !!o.every;
  }
  const paint = (ctx, w, h, items, { now = performance.now(), clock = Date.now(), data = {}, code: view = null, guests = null, notes = null, presses = null, songTime = null, art = null, hits = null, chat = null, captions = null, karaoke = null, draws = null } = {}) => {
    let moving = false;
    for (const o of items) {
      let s = live.get(o.id);
      if (!s) live.set(o.id, (s = { on: false, from: -1e9, since: clock }));
      const hit = hits?.on(o.id, now) || 0,
        on = o.on || hit > 0;
      // Thrown again while it is still there: it comes in anew.
      if (hit && hit !== s.hit && s.on && !o.on) Object.assign(s, { on: false, from: -1e9 });
      s.hit = hit;
      if (s.on !== on) {
        const fade = (o.fade ?? 0.4) * 1000;
        // A change in the middle of a fade carries on from where it was.
        const done = fade ? Math.min(1, (now - s.from) / fade) : 1;
        s.from = now - (1 - done) * fade;
        s.on = on;
        if (on && done >= 1) s.since = clock;
      }
      const fade = (o.fade ?? 0.4) * 1000;
      const k = fade ? Math.min(1, (now - s.from) / fade) : 1;
      const level = on ? k : 1 - k,
        move = (on ? o.enter : o.leave) || 'fade';
      if (level <= 0) continue;
      ctx.save();
      const info = { now: clock, since: s.since, data, level: move === 'fade' ? level : 1, code: view, guests, notes, presses, songTime, art, chat, captions, karaoke, draws, stamp: now };
      if (o.turned) {
        ctx.translate(o.x * w, o.y * h);
        ctx.rotate((o.turned * Math.PI) / 180);
        ctx.translate(-o.x * w, -o.y * h);
      }
      let moves = false;
      if (move === 'fade') {
        ctx.globalAlpha = level * (o.opacity ?? 1);
        moves = withLetters(ctx, o, () => draw(ctx, w, h, o, info));
      } else {
        ctx.globalAlpha = o.opacity ?? 1;
        const box = boxOf(o, w, h, o.kind === 'image' && o.images.length ? picture(o.images[turn(o.images.length, o.every ?? 8, clock - s.since)]) : null);
        drawMoving(ctx, move, level, {
          w, h, box,
          layer: () => layer(w, h),
          paint(to) {
            to.save();
            moves = withLetters(to, o, () => draw(to, w, h, o, info));
            to.restore();
          },
        });
      }
      ctx.restore();
      moving = moving || moves || k < 1 || hit > 0;
    }
    for (const id of live.keys()) if (!items.some((o) => o.id === id)) live.delete(id), boards.delete(id);
    return moving;
  };
  /** How full the breath of the first guide on the picture is, 0 to 1. */
  paint.breath = (items, clock = Date.now()) => {
    const o = items.find((x) => x.kind === 'breath' && live.get(x.id)?.on);
    return o ? breathAt(stepsOf(o), (clock - live.get(o.id).since) / 1000).level : 0;
  };
  return paint;
}
