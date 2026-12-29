// What the chat of a live stream sets off (stream_chat.py reads it): rules that are
// saved with the show, and how the chat looks on the picture. Pure, without a page.
import { readDeed, wrapText } from './guests.js';

export const MAX_CHAT_RULES = 24;
export const CHAT_EVENTS = [
  ['word', 'Somebody writes'],
  ['reward', 'Channel points are spent'],
  ['bits', 'Bits are cheered'],
  ['money', 'A Super Chat arrives'],
  ['joined', 'Somebody subscribes or gives a subscription'],
  ['raid', 'A raid arrives'],
];
export const CHAT_PEOPLE = [
  ['all', 'Everybody'],
  ['members', 'Subscribers and moderators'],
  ['crew', 'Moderators only'],
];
const COUNTED = new Set(['bits', 'money', 'joined', 'raid']);
/** Old news, such as what came while the studio was away, sets nothing off. */
const TOO_OLD = 10;
const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const within = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const known = (list, v) => list.some(([k]) => k === v);

export const countsSomething = (when) => COUNTED.has(when);
export function validateChatRules(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_CHAT_RULES).flatMap((r) => {
    if (!r || typeof r !== 'object') return [];
    const when = known(CHAT_EVENTS, r.when) ? r.when : 'word';
    const out = { when, does: line(r.does, 140), wait: Math.round(within(r.wait, 0, 3600, 10) * 10) / 10, on: r.on !== false };
    if (when === 'word') out.word = line(r.word, 60);
    if (when === 'reward') out.reward = line(r.reward, 60);
    if (COUNTED.has(when)) out.least = Math.round(within(r.least, 0, 1e6, 1) * 100) / 100;
    if (known(CHAT_PEOPLE, r.who) && r.who !== 'all') out.who = r.who;
    return [out];
  });
}

/** What follows the word when a message begins with it, or null. */
export function afterWord(text, word) {
  const t = String(text).trim(),
    w = word.toLowerCase();
  if (!w || !t.toLowerCase().startsWith(w)) return null;
  const rest = t.slice(word.length);
  return !rest || /^[\s:,.!?]/.test(rest) ? rest.replace(/^[\s:,.!?]+/, '') : null;
}
function matches(rule, msg) {
  if (rule.who === 'crew' && !msg.crew) return null;
  if (rule.who === 'members' && !msg.member && !msg.crew) return null;
  if (rule.when === 'word') return msg.what && msg.what !== 'bits' && msg.what !== 'money' ? null : afterWord(msg.text, rule.word);
  if (msg.what !== rule.when) return null;
  if (rule.when === 'reward') return !rule.reward || rule.reward === msg.reward ? msg.text : null;
  return msg.amount >= rule.least ? msg.text : null;
}
/** Puts the words of a message in what a rule does: {name}, {text} and {amount}. */
export const fillDeed = (does, msg, text) =>
  does.replace(/\{(name|text|amount)\}/g, (_, k) => line(k === 'name' ? msg.name : k === 'text' ? text : msg.money || String(msg.amount ?? ''), 200)).trim();

/** Hears the messages and says which deeds to do. Each rule rests for its own time. */
export function createChatRules({ now = () => performance.now() } = {}) {
  const rested = new Map(); // what a rule says -> when it may run again
  return (rules, msg) => {
    if (!(msg.age <= TOO_OLD)) return [];
    const at = now();
    return rules.flatMap((rule) => {
      if (!rule.on || !goodDeed(rule.does)) return [];
      const text = matches(rule, msg);
      if (text === null) return [];
      const key = JSON.stringify([rule.when, rule.word, rule.reward, rule.least, rule.does]);
      if (at < (rested.get(key) ?? -Infinity)) return [];
      rested.set(key, at + rule.wait * 1000);
      return [fillDeed(rule.does, msg, text)];
    });
  };
}
/** Whether a deed can be read, with the words of a message in place. Which action runs is never up to the chat. */
export function goodDeed(does) {
  if (/^\s*(do\s.*)?\{/i.test(does)) return false;
  return ['x', '1'].some((v) => readDeed(does.replace(/\{(name|text|amount)\}/g, v)));
}

/** The messages the studio knows, newest last, and how busy the chat is. */
export function createChatLog({ most = 60, clock = () => Date.now() } = {}) {
  let list = [],
    times = [];
  return {
    get list() {
      return list;
    },
    add(messages) {
      const now = clock();
      list = [...list, ...messages.map((m) => ({ ...m, at: now - m.age * 1000 }))].slice(-most);
      times.push(...messages.map((m) => now - m.age * 1000));
      if (times.length > 5000) times = times.slice(-5000);
    },
    drop(ids) {
      const gone = new Set(ids);
      list = list.filter((m) => !gone.has(m.id));
    },
    clear() {
      list = [];
      times = [];
    },
    /** Messages in the last ten seconds, as messages a minute. */
    pace() {
      const from = clock() - 10_000;
      while (times.length && times[0] < from) times.shift();
      return times.length * 6;
    },
  };
}

const EVENT_WORDS = {
  bits: (m) => m.amount + ' bits',
  money: (m) => m.money,
  joined: (m) => (m.amount > 1 ? 'gave ' + m.amount + ' subscriptions' : 'subscribed'),
  raid: (m) => 'raids with ' + m.amount,
  reward: () => 'spent points',
};
export const aboutMessage = (m) => EVENT_WORDS[m.what]?.(m) || '';

const BRIGHT = ['#ff8a65', '#cfe86a', '#7fd4ff', '#f6a5ff', '#ffd54f', '#8fe3b0', '#ff9db0', '#b7b4ff'];
/** A name's colour: its own when that can be read on dark, otherwise one that stays the same. */
export function nameColour(m) {
  const n = /^#[0-9a-f]{6}$/i.test(m.color) ? parseInt(m.color.slice(1), 16) : -1;
  if (n >= 0 && (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 90) return m.color;
  let h = 0;
  for (const c of m.who || m.name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return BRIGHT[h % BRIGHT.length];
}

/** Draws the chat in the box around x, y, newest at the bottom. True while it moves. */
export function drawChat(ctx, o, { x, y, w, h, size, color, back, font, now, messages }) {
  const stays = (o.seconds ?? 30) * 1000,
    left = x - w / 2,
    top = y - h / 2,
    row = size * 1.3,
    full = ctx.globalAlpha;
  const wanted = messages.filter((m) => (m.text || m.what) && (!o.events || m.what) && (!stays || now - m.at < stays));
  if (!wanted.length) return false;
  let bottom = y + h / 2,
    moving = false;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, w, h);
  ctx.clip();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (let i = wanted.length - 1; i >= 0 && bottom > top; i--) {
    const m = wanted[i],
      age = now - m.at,
      about = aboutMessage(m);
    const pad = size * 0.4,
      head = m.name + (about ? ' ' + about : '') + (m.text ? ': ' : '');
    ctx.font = font(size);
    const lines = wrapText(head + m.text, w - pad * 2, 5, (s) => ctx.measureText(s).width);
    const high = lines.length * row + pad * 0.8,
      come = Math.min(1, age / 250),
      go = stays ? Math.min(1, (stays - age) / 800) : 1;
    if (come < 1 || go < 1) moving = true;
    bottom -= high * come;
    ctx.globalAlpha = full * come * go;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.fillStyle = back || (about ? '#3a2b52' : '#101418');
    ctx.globalAlpha *= 0.72;
    ctx.beginPath();
    ctx.roundRect(left, bottom, Math.min(w, widest + pad * 2), high - size * 0.2, size * 0.3);
    ctx.fill();
    ctx.globalAlpha /= 0.72;
    let before = 0;
    lines.forEach((text, k) => {
      const at = bottom + pad * 0.3 + row * (k + 0.5);
      // The name goes in its own colour, also when it runs over the end of a line.
      const named = Math.max(0, Math.min(text.length, head.trimEnd().length - before));
      before += text.length + 1;
      ctx.fillStyle = nameColour(m);
      ctx.fillText(text.slice(0, named), left + pad, at);
      ctx.fillStyle = color;
      ctx.fillText(text.slice(named), left + pad + ctx.measureText(text.slice(0, named)).width, at);
    });
    bottom -= size * 0.12;
  }
  ctx.restore();
  ctx.globalAlpha = full;
  return moving || stays > 0;
}
