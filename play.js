// The instrument as the studio sees it: hands, keys, MIDI notes and a tablet come
// in, the voices sound, loops repeat them, and the program and the other controls
// follow. The panel is in play-ui.js.
import { MAX_EMITTERS, createGrip, createVoices, instrumentOf, keyPlace, midiMove, validatePlay, voiceOf } from './play-model.js';
import { createLoops } from './play-loops.js';
import { createPlayRenderer } from './play-render.js';

const FAR_MS = 3000; // A tablet that goes quiet has let go.

/**
 * get, change: the `play` part of the show. settings: the settings as set; live: with
 * everything that moves them. targets: a Map of what a hand can move besides.
 */
export function createPlay({ get, change, settings, live, targets, invalidate = () => {}, onError = () => {}, onChange = () => {} }) {
  const voices = createVoices(),
    renderer = createPlayRenderer({ onError }),
    grips = [createGrip(), createGrip()],
    far = new Map(); // keys of a tablet -> when it was last heard
  let last = 0,
    gripped = 0,
    pins = 0;
  const loops = createLoops({
    play: {
      down: (key, x, y, force, voice) => voices.down(key, x, y, force, { voice, quiet: true }),
      move: voices.move,
      up: voices.up,
    },
    onChange: () => {
      onChange();
      invalidate();
    },
  });
  const on = () => get().armed;
  // ── Emitters that go on by themselves ──
  let pinned = []; // { key, x, y, force, voice }
  const place = (e) => voices.down(e.key, e.x, e.y, e.force, { voice: e.voice, pinned: true, quiet: true });
  const saveEmitters = () => change({ emitters: pinned.map(({ x, y, force, voice }) => ({ x, y, force, voice })) });
  function load() {
    for (const e of pinned) voices.drop(e.key);
    pinned = get().emitters.map((e) => ({ ...e, key: 'pin' + ++pins }));
    if (on()) pinned.forEach(place);
    loops.load(get().loops);
    invalidate();
  }
  const saveLoops = () => change({ loops: loops.save() });

  const api = {
    voices,
    loops,
    load,
    down(key, x, y, force = 0.5, options = {}) {
      if (!on()) return;
      voices.down(key, x, y, force, options);
      loops.down(key, x, y, force, voiceOf(live()));
      invalidate();
    },
    move(key, x, y, force) {
      if (!voices.move(key, x, y, force)) return;
      loops.move(key, x, y, force ?? 0.5);
      invalidate();
    },
    up(key) {
      voices.up(key);
      loops.up(key);
      invalidate();
    },
    // The other hands let go: keys when the window loses them, notes when a cable is pulled.
    letGo(prefix) {
      for (const v of voices.list) if (!v.released && !v.pinned && String(v.key).startsWith(prefix)) api.up(v.key);
      invalidate();
    },
    sustain(value) {
      voices.sustain(value);
      onChange();
      invalidate();
    },
    /** The emitter near this place, or null. */
    emitterAt(x, y, near = 0.05) {
      return pinned.findLast((e) => Math.hypot(e.x - x, e.y - y) < near)?.key ?? null;
    },
    addEmitter(x, y, force = 0.5) {
      if (!on() || pinned.length >= MAX_EMITTERS) return null;
      const e = { key: 'pin' + ++pins, x, y, force, voice: voiceOf(settings()) };
      pinned.push(e);
      place(e);
      saveEmitters();
      invalidate();
      return e.key;
    },
    moveEmitter(key, x, y, done = false) {
      const e = pinned.find((o) => o.key === key);
      if (!e) return;
      Object.assign(e, { x, y });
      voices.move(key, x, y);
      if (done) saveEmitters();
      invalidate();
    },
    removeEmitter(key) {
      voices.drop(key);
      pinned = pinned.filter((e) => e.key !== key);
      saveEmitters();
      invalidate();
    },
    get emitters() {
      return pinned.length;
    },
    record() {
      if (loops.recording) {
        if (loops.close() !== null) saveLoops();
      } else return loops.record();
      return true;
    },
    toggleLoop(id) {
      loops.toggle(id);
      saveLoops();
    },
    removeLoop(id) {
      loops.remove(id);
      saveLoops();
    },
    /** Off lets go of everything; emitters and loops come back when it is on again. */
    arm(value) {
      if (value === on()) return;
      change({ armed: value });
      last = 0;
      if (value) pinned.forEach(place);
      else {
        loops.cancel();
        loops.rest();
        far.clear();
        voices.clear();
        renderer.clear();
        grips.forEach((g) => g.reset());
      }
      invalidate();
    },
    clear() {
      loops.rest();
      voices.clear();
      renderer.clear();
      grips.forEach((g) => g.reset());
      pinned.forEach(place);
      invalidate();
    },
    clearEmitters() {
      for (const e of pinned) voices.drop(e.key);
      pinned = [];
      saveEmitters();
      invalidate();
    },
    /** Three rows of keys, and Space to hold. True when the key was one of them. */
    key(code, isDown) {
      if (!on()) return false;
      if (code === 'Space') {
        api.sustain(isDown);
        return true;
      }
      const at = keyPlace(code);
      if (!at) return false;
      if (isDown) api.down('key' + code, ...at, 0.6);
      else api.up('key' + code);
      return true;
    },
    midi(bytes) {
      const m = on() && midiMove(bytes, settings()['play.midi']);
      if (!m) return false;
      if (m.do === 'down') api.down(m.key, m.x, m.y, m.force, { channel: m.channel });
      else if (m.do === 'up') api.up(m.key);
      else if (m.do === 'press') voices.press(m.channel, m.key, m.force);
      else if (m.do === 'bend') voices.bend(m.channel, m.x, m.y);
      else if (m.do === 'wheel') voices.wheel(m.force);
      else if (m.do === 'sustain') api.sustain(m.on);
      else if (m.do === 'allUp') api.letGo(m.key);
      invalidate();
      return true;
    },
    /** Touches from a tablet or a script: [[finger, x, y, pressure, 0, 1 down, 0 move or 2 up]]. */
    points(list, now = performance.now()) {
      for (const [finger, x, y, force, , what] of list) {
        const key = 'far' + finger;
        if (what === 2) {
          far.delete(key);
          api.up(key);
          continue;
        }
        if (what === 1 || !far.has(key)) api.down(key, x, y, force);
        else api.move(key, x, y, force);
        far.set(key, now);
      }
    },
    /** What the hand adds to the controls it also moves, once a frame: a Map of offsets. */
    mods(now) {
      const out = new Map(),
        dt = gripped ? Math.min(0.1, (now - gripped) / 1000) : 0;
      gripped = now;
      for (const [key, heard] of far) if (now - heard > FAR_MS) (far.delete(key), api.up(key));
      if (!on()) return out;
      const s = settings(),
        hand = voices.hand;
      for (const [i, id] of [s['play.across'], s['play.up']].entries()) {
        const t = targets.get(id);
        if (!t) {
          grips[i].reset();
          continue;
        }
        const at = grips[i].step(dt, hand ? (i ? 0.5 - hand.y : hand.x - 0.5) : null, s['play.letGo'], s['play.back']);
        if (at) out.set(id, (out.get(id) || 0) + at * 2 * s['play.reach'] * (t.max - t.min));
      }
      return out;
    },
    /** Over the program, once a frame. Says whether something still moves. */
    paint(ctx, w, h, now, audio) {
      if (!on()) return false;
      const dt = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 1 / 60;
      last = now;
      const base = instrumentOf(settings()),
        s = instrumentOf(live());
      loops.tick(live()['play.loopSpeed'], now);
      voices.step(dt, w / h, s, base, audio);
      const seen = renderer.paint(ctx, w, h, voices, s, dt);
      if (!seen && !loops.running) last = 0;
      return seen || loops.running || loops.recording;
    },
  };
  return api;
}
export { validatePlay };
