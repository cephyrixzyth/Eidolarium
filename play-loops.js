// The phrase looper: records what is played and repeats it. A loop is as long as
// it was played, to the thousandth, and does not wait for a beat or a bar. Each
// loop runs at its own length, so two of them drift apart and meet again.
import { cleanVoice } from './play-model.js';

export const MAX_LOOPS = 8;
export const MAX_EVENTS = 6000; // All loops together, so a show stays small enough to save.
const MAX_KITS = 32;
export const MIN_MS = 150;
export const MAX_MS = 10 * 60 * 1000;
const THIN_MS = 16;
const unit = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
const short = (v) => Math.round(v * 1e4) / 1e4;

/**
 * Loops from a show: { on, length, kits, events }. An event is
 * [ms, key, x, y, force, kit] for a touch, [ms, key, x, y, force] for a move and [ms, key] for the end.
 */
export function cleanLoops(raw) {
  let room = MAX_EVENTS;
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_LOOPS).flatMap((l) => {
    if (!l || !Array.isArray(l.events) || !Array.isArray(l.kits) || !Number.isFinite(l.length)) return [];
    const length = Math.min(MAX_MS, Math.max(MIN_MS, l.length)),
      kits = l.kits.slice(0, MAX_KITS).map((k) => cleanVoice(k));
    let last = 0;
    const events = l.events.slice(0, room).flatMap((e) => {
      if (!Array.isArray(e) || !Number.isFinite(e[0]) || !Number.isInteger(e[1])) return [];
      last = Math.min(length, Math.max(last, e[0]));
      if (e.length < 4) return [[last, e[1]]];
      const out = [last, e[1], unit(e[2], 0.5), unit(e[3], 0.5), unit(e[4], 0.5)];
      if (e.length > 5) {
        if (!kits[e[5]]) return [];
        out.push(e[5]);
      }
      return [out];
    });
    room -= events.length;
    return events.some((e) => e.length > 5) ? [{ on: l.on !== false, length, kits, events }] : [];
  });
}

/** play: { down(key, x, y, force, voice), move(key, x, y, force), up(key) } */
export function createLoops({ play, now = () => performance.now(), onChange = () => {} }) {
  let loops = [],
    recording = null,
    ids = 0,
    last = null;
  const used = () => loops.reduce((n, l) => n + l.events.length, 0);
  const wrap = (l) => ({ ...l, id: ++ids, at: 0, next: 0, held: new Set() });
  const letGo = (l) => {
    for (const k of l.held) play.up(k);
    l.held.clear();
  };
  function fire(l, e) {
    const key = 'loop' + l.id + ':' + e[1];
    if (e.length > 5) {
      play.down(key, e[2], e[3], e[4], l.kits[e[5]]);
      l.held.add(key);
    } else if (e.length > 2) play.move(key, e[2], e[3], e[4]);
    else {
      play.up(key);
      l.held.delete(key);
    }
  }
  const api = {
    get recording() {
      return !!recording;
    },
    get list() {
      return loops.map((l) => ({ id: l.id, on: l.on, length: l.length, at: l.at / l.length }));
    },
    get full() {
      return loops.length >= MAX_LOOPS || used() >= MAX_EVENTS;
    },
    /** For the show. */
    save: () => loops.map(({ on, length, kits, events }) => ({ on, length, kits, events })),
    load(saved) {
      loops.forEach(letGo);
      recording = null;
      loops = cleanLoops(saved).map(wrap);
    },
    record() {
      if (recording || api.full) return false;
      recording = { from: null, room: MAX_EVENTS - used(), kits: [], events: [], keys: new Map(), moved: new Map() };
      onChange();
      return true;
    },
    /** Ends the recording: the loop is as long as from the first touch until now, and plays at once. */
    close() {
      const r = recording;
      recording = null;
      if (!r?.events.length) {
        onChange();
        return null;
      }
      const length = Math.min(MAX_MS, Math.max(MIN_MS, now() - r.from));
      for (const n of r.keys.values()) r.events.push([Math.round(length), n]);
      const loop = wrap({ on: true, length, kits: r.kits, events: r.events });
      loops.push(loop);
      onChange();
      return loop.id;
    },
    cancel() {
      recording = null;
      onChange();
    },
    // What the hands play, while recording. The clock starts with the first touch.
    down(key, x, y, force, voice) {
      if (!recording) return;
      const r = recording,
        t = now();
      r.from ??= t;
      let kit = r.kits.findIndex((k) => JSON.stringify(k) === JSON.stringify(voice));
      if (kit < 0) kit = r.kits.length < MAX_KITS ? r.kits.push({ ...voice }) - 1 : MAX_KITS - 1;
      if (r.keys.has(key)) api.up(key);
      r.count = (r.count || 0) + 1;
      r.keys.set(key, r.count);
      r.events.push([Math.round(t - r.from), r.count, short(x), short(y), short(force), kit]);
      if (r.events.length >= r.room || t - r.from >= MAX_MS) api.close();
    },
    move(key, x, y, force) {
      const n = recording?.keys.get(key);
      if (n === undefined) return;
      const r = recording,
        t = now();
      if (t - (r.moved.get(key) ?? -Infinity) < THIN_MS) return;
      r.moved.set(key, t);
      r.events.push([Math.round(t - r.from), n, short(x), short(y), short(force)]);
      if (r.events.length >= r.room || t - r.from >= MAX_MS) api.close();
    },
    up(key) {
      const n = recording?.keys.get(key);
      if (n === undefined) return;
      recording.keys.delete(key);
      recording.events.push([Math.round(now() - recording.from), n]);
    },
    toggle(id) {
      const l = loops.find((o) => o.id === id);
      if (!l) return;
      l.on = !l.on;
      if (!l.on) letGo(l);
      Object.assign(l, { at: 0, next: 0 });
      onChange();
    },
    remove(id) {
      const l = loops.find((o) => o.id === id);
      if (!l) return;
      letGo(l);
      loops = loops.filter((o) => o !== l);
      onChange();
    },
    /** Stops sounding without forgetting anything. */
    rest() {
      loops.forEach((l) => {
        letGo(l);
        Object.assign(l, { at: 0, next: 0 });
      });
      last = null;
    },
    tick(speed = 1, t = now()) {
      const dt = last === null ? 0 : Math.min(1000, Math.max(0, t - last)) * speed;
      last = t;
      for (const l of loops) {
        if (!l.on) continue;
        l.at += dt;
        for (let turns = 0; turns < 8; turns++) {
          while (l.next < l.events.length && l.events[l.next][0] <= l.at) fire(l, l.events[l.next++]);
          if (l.at < l.length) break;
          letGo(l);
          l.at = (l.at - l.length) % l.length;
          l.next = 0;
        }
      }
    },
    get running() {
      return loops.some((l) => l.on);
    },
  };
  return api;
}
