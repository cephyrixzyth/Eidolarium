// Sound files that play with cues. Each voice is a media element (so a long
// track streams from local storage) behind its own fader, all into one output
// that can go to an audio device of its own and be tapped for the visuals.
import { soundAt } from './show-lanes.js';

export function createCueSounds({ load, notify = () => {}, audioContext = () => new AudioContext(), media = () => new Audio() }) {
  let ctx = null,
    master = null,
    tap = null,
    sink = '',
    volume = 1,
    main = null, // the voice of the running cue
    paused = false,
    warned = false;
  const voices = new Set();
  function ensure() {
    if (ctx) return;
    ctx = audioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
    route();
  }
  function route() {
    if (ctx && typeof ctx.setSinkId === 'function') ctx.setSinkId(sink).catch(() => notify('The chosen output for cue sounds is not available.'));
  }
  async function start(voice) {
    const { sound } = voice;
    let blob;
    try {
      blob = await load(sound);
    } catch (e) {
      blob = null;
    }
    if (voice.over) return;
    if (!blob) return drop(voice, 'The sound "' + sound.name + '" is not on this computer. Choose the file again on its cue.');
    ensure();
    voice.url = URL.createObjectURL(blob);
    const el = (voice.el = media());
    el.preload = 'auto';
    el.src = voice.url;
    el.loop = false;
    voice.gain = ctx.createGain();
    voice.gain.gain.value = 0;
    ctx.createMediaElementSource(el).connect(voice.gain);
    voice.gain.connect(master);
    // Loading took a moment; the cue has moved on by then.
    seek(voice, voice.elapsed + (paused ? 0 : (performance.now() - voice.asked) / 1000));
    if (voice.over) return;
    if (!paused) play(voice);
  }
  function play(voice) {
    if (!voice.el) return;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    voice.el.play().catch((e) => {
      if (voice.over || e?.name === 'AbortError') return;
      if (e?.name !== 'NotAllowedError') return drop(voice, 'The sound "' + voice.sound.name + '" did not play: ' + e.message);
      voice.blocked = true;
      if (!warned) notify('Click anywhere in the studio once, so the browser lets cue sounds play.');
      warned = true;
    });
  }
  function seek(voice, elapsed) {
    voice.elapsed = elapsed;
    const now = soundAt(voice.sound, elapsed);
    if (!now) return drop(voice);
    voice.round = voice.sound.loop ? elapsed - (now.at - (voice.sound.from || 0)) : 0;
    voice.el.currentTime = now.at;
  }
  function drop(voice, message) {
    voice.over = true;
    voices.delete(voice);
    if (main === voice) main = null;
    voice.el?.pause();
    voice.gain?.disconnect();
    if (voice.url) URL.revokeObjectURL(voice.url);
    if (message) notify(message);
  }
  function release(voice, seconds = voice.sound.fadeOut ?? 0.5) {
    if (voice.leaving) return;
    if (!voice.el || !seconds) return drop(voice);
    voice.leaving = { from: performance.now(), ms: seconds * 1000 };
    if (main === voice) main = null;
  }
  function add(sound, elapsed) {
    const voice = { sound, asked: performance.now(), elapsed, el: null };
    voices.add(voice);
    void start(voice);
    return voice;
  }
  return {
    get playing() {
      return [...voices].filter((v) => !v.leaving).map((v) => v.sound.name);
    },
    /** What sounds now, and between which seconds, for the time left. */
    get running() {
      return [...voices].filter((v) => !v.leaving && v.el).map((v) => ({ name: v.sound.name, time: v.el.currentTime, start: v.sound.from || 0, end: v.sound.duration, rate: 1, ends: v.sound.loop ? 'loop' : 'stop', held: v.el.paused }));
    },
    /** Seconds into the running cue by its own sound, or null when it cannot tell. */
    get elapsed() {
      if (!main?.el || main.el.paused || main.el.seeking || main.el.readyState < 3 || main.sound.loop) return null;
      return main.el.currentTime - (main.sound.from || 0);
    },
    /** A cue starts: its sound (or none) takes over; sounds that carry on stay until another starts. */
    take(sound, elapsed = 0) {
      for (const v of [...voices]) if (sound || !v.sound.carry) release(v);
      main = sound ? add(sound, elapsed) : null;
    },
    /** A grouped cue's sound, on top of what plays. */
    also: (sound) => void add(sound, 0),
    locate(elapsed) {
      if (!main) return;
      if (main.el) seek(main, elapsed);
      else {
        main.elapsed = elapsed;
        main.asked = performance.now();
      }
    },
    pause(on) {
      if (on === paused) return;
      paused = on;
      for (const v of voices) {
        if (!v.el) continue;
        if (on) v.el.pause();
        else play(v);
      }
    },
    stop(fade) {
      for (const v of [...voices]) release(v, fade);
      main = null;
    },
    /** Every frame: fades, loops and ends. */
    tick() {
      for (const v of [...voices]) {
        if (!v.el) continue;
        if (v.blocked && ctx.state === 'running') {
          v.blocked = false;
          if (!paused) play(v);
        }
        const from = v.sound.from || 0;
        if (!v.el.seeking) v.elapsed = v.el.currentTime - from + (v.round || 0);
        if (v.sound.loop && (v.el.ended || v.el.currentTime >= v.sound.duration - 0.02)) {
          v.round = (v.round || 0) + v.sound.duration - from;
          v.el.currentTime = from;
          if (!paused) play(v);
        }
        const now = soundAt(v.sound, Math.max(0, v.elapsed));
        const out = v.leaving ? 1 - (performance.now() - v.leaving.from) / v.leaving.ms : 1;
        if (!now || out <= 0 || (v.el.ended && !v.sound.loop)) {
          drop(v);
          continue;
        }
        v.gain.gain.setTargetAtTime(now.level * out, ctx.currentTime, 0.015);
      }
    },
    configure({ device = '', level = 1 } = {}) {
      volume = level;
      if (master) master.gain.value = level;
      if (device === sink) return;
      sink = device;
      route();
    },
    /** The mix as a stream, for the visuals to listen to. */
    stream() {
      ensure();
      void ctx.resume().catch(() => {});
      tap ||= ctx.createMediaStreamDestination();
      master.connect(tap);
      return tap.stream.clone();
    },
    dispose() {
      for (const v of [...voices]) drop(v);
      ctx?.close();
      ctx = null;
    },
  };
}
