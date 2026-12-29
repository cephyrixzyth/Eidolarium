// The sounds a show makes itself: from the picture, from a shader, and music
// written as code. What is kept in the show, and the players.
import { GRID, noteHz, renderPicture, scoreAt, validatePictureSound } from './picture-sound.js';
import { SHADER_SOUND, createShaderSound } from './shader-sound.js';
import { EXAMPLES, eventsBetween, readToneCode } from './tone-code.js';
import { createToneSynth } from './tone-synth.js';

export const MAX_TUNES = 24;
export const MAX_SAMPLES = 32;
const CODE = 20000;
const name = (v, d) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 40) : '') || d;

export function validateSounds(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const tunes = (Array.isArray(r.tunes) ? r.tunes : []).slice(0, MAX_TUNES).filter((t) => t && typeof t.code === 'string').map((t, i) => ({ name: name(t.name, 'Tune ' + (i + 1)), code: t.code.slice(0, CODE) }));
  const samples = (Array.isArray(r.samples) ? r.samples : []).slice(0, MAX_SAMPLES).filter((s) => s && /^[a-z][a-z0-9_]{0,23}$/.test(s.id) && /^[0-9a-f]{64}$/.test(s.hash)).map((s) => ({ id: s.id, hash: s.hash, name: name(s.name, s.id) }));
  return {
    picture: validatePictureSound(r.picture),
    shader: typeof r.shader === 'string' && r.shader.length <= CODE ? r.shader : SHADER_SOUND,
    tunes: tunes.length ? tunes : [{ name: EXAMPLES[0][0], code: EXAMPLES[0][1] }],
    samples: samples.filter((s, i) => samples.findIndex((x) => x.id === s.id) === i),
    follow: r.follow !== false,
  };
}
const PLAIN = JSON.stringify(validateSounds(null));
export const usesSounds = (s) => JSON.stringify(s) !== PLAIN;
/** "music Intro", "music off", "picture on", "shader off", "off" as { what, name, on }, or null. */
export function soundsOrder(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (/^off$/i.test(t)) return { what: 'all', on: false };
  const m = /^(music|picture|shader)(?: (.{1,40}))?$/i.exec(t);
  if (!m) return null;
  const what = m[1].toLowerCase(),
    rest = (m[2] || 'on').toLowerCase();
  if (rest === 'on' || rest === 'off') return { what, on: rest === 'on' };
  return what === 'music' ? { what, on: true, name: m[2] } : null;
}
/** A name for a sound file as it can be written in the code. */
export function sampleId(file, taken = []) {
  const base = file.toLowerCase().replace(/\.[a-z0-9]+$/, '').normalize('NFD').replace(/[^a-z0-9]+/g, '').replace(/^[0-9]+/, '').slice(0, 20) || 'sound';
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = base + i;
  return id;
}

/** Plays the picture. `read(ctx, size)` draws the picture into the small canvas; `beats()` counts beats. */
export function createPicturePlayer({ out, read, beats, keys = () => null }) {
  let node = null,
    ready = null,
    since = 0,
    phase = 0,
    turn = 0;
  const canvas = new OffscreenCanvas(GRID, GRID),
    g = canvas.getContext('2d', { willReadFrequently: true });
  let grid = null;
  const look = (opts) => {
    g.fillStyle = opts.invert ? '#fff' : '#000';
    g.fillRect(0, 0, GRID, GRID);
    if (!read(g, GRID, opts)) return null;
    return (grid = g.getImageData(0, 0, GRID, GRID).data);
  };
  return {
    get on() {
      return !!node;
    },
    get phase() {
      return phase;
    },
    get canvas() {
      return canvas;
    },
    async start() {
      if (node) return;
      const mine = ++turn,
        ctx = out.wake();
      if (!ctx.audioWorklet) throw new Error('Sound from the picture needs localhost or HTTPS.');
      ready ||= ctx.audioWorklet.addModule(new URL('./picture-sound-worklet.js', import.meta.url)).catch((e) => {
        ready = null;
        throw e;
      });
      await ready;
      if (mine !== turn) return;
      node = new AudioWorkletNode(ctx, 'picture-sound', { numberOfInputs: 0, outputChannelCount: [2] });
      node.connect(out.input);
      since = performance.now();
    },
    stop() {
      turn++;
      const old = node;
      node = null;
      old?.port.postMessage({ keys: [] });
      old?.port.postMessage('stop');
      if (old) setTimeout(() => old.disconnect(), 1500);
    },
    /** Every frame while it is on. */
    tick(now, opts) {
      if (!node) return;
      const p = opts.beats ? beats(now) / opts.beats : (now - since) / 1000 / opts.seconds;
      phase = p - Math.floor(p);
      // With the line on the picture, the picture is read before the line is drawn (see).
      if (!(opts.line && opts.from === 'live') && !look(opts)) return;
      if (!grid) return;
      const held = opts.keys ? keys(now) || [] : [0];
      node.port.postMessage(scoreAt(grid, GRID, opts, phase, held));
    },
    /** Reads the picture now. */
    see: look,
    /** The picture as it is now, crossed once, as two planes. */
    render(opts, seconds, rate) {
      if (!look(opts)) throw new Error('There is no picture to read.');
      return renderPicture(grid, GRID, opts, seconds, rate);
    },
  };
}

/** Plays the sound a shader works out, block after block. */
export function createShaderPlayer({ out, make = createShaderSound }) {
  let maker = null,
    timer = 0,
    ends = 0,
    at = 0,
    gain = null,
    state = { note: 60, bpm: 120 };
  const RATE = 32768; // a block of the shader is two seconds
  const playing = new Set();
  function more() {
    const ctx = out.context;
    while (ends < ctx.currentTime + 1.2) {
      const [l, r] = maker.render(at, RATE, { note: noteHz(state.note), bpm: state.bpm }),
        b = ctx.createBuffer(2, l.length, RATE),
        n = ctx.createBufferSource();
      b.copyToChannel(l, 0);
      b.copyToChannel(r, 1);
      n.buffer = b;
      n.connect(gain);
      const when = Math.max(ctx.currentTime + 0.05, ends);
      n.start(when);
      ends = when + l.length / RATE;
      at = (at + l.length) % 2 ** 30;
      playing.add(n);
      n.onended = () => playing.delete(n);
    }
  }
  function hush() {
    clearInterval(timer);
    timer = 0;
    if (!gain) return;
    const [g, ctx] = [gain, out.context];
    g.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
    const old = [...playing];
    setTimeout(() => (old.forEach((n) => n.stop()), g.disconnect()), 200);
    playing.clear();
    gain = null;
  }
  return {
    get on() {
      return !!timer;
    },
    start(code, next = {}) {
      Object.assign(state, next);
      maker ||= make();
      maker.use(code);
      hush();
      const ctx = out.wake();
      gain = ctx.createGain();
      gain.gain.value = 0.8;
      gain.connect(out.input);
      ends = at = 0;
      more();
      timer = setInterval(more, 200);
    },
    stop: hush,
    render(code, seconds, next = {}) {
      maker ||= make();
      maker.use(code);
      const s = { ...state, ...next },
        total = Math.round(seconds * 44100),
        out2 = [new Float32Array(total), new Float32Array(total)];
      for (let i = 0; i < total; i += maker.block)
        maker.render(i, 44100, { note: noteHz(s.note), bpm: s.bpm }).forEach((plane, c) => out2[c].set(plane.subarray(0, Math.min(plane.length, total - i)), i));
      return out2;
    },
  };
}

/** Plays music written as code. `clock()` gives { cycle, cps } of the show's tempo, or null for its own. */
export function createTonePlayer({ out, sample, clock = () => null, onNote = () => {} }) {
  let song = null,
    synth = null,
    timer = 0,
    bus = null,
    from = { time: 0, cycle: 0 },
    cps = 0.5,
    done = 0,
    coming = [];
  const place = (time) => from.cycle + (time - from.time) * cps;
  function step() {
    const ctx = out.context,
      time = ctx.currentTime;
    let here = place(time);
    const show = clock();
    if (show && !song.cps) {
      // Follows the show: a jump at once, a small difference little by little.
      const off = show.cycle - here;
      if (Math.abs(off) > 0.12) done = here = show.cycle;
      else here += off * 0.15;
      cps = show.cps;
    } else cps = song.cps || cps;
    from = { time, cycle: here };
    // A page in the background is woken only once a second.
    const until = here + cps * (document.hidden ? 1.6 : 0.18);
    done = Math.max(done, here - 0.02);
    if (until <= done) return;
    for (const { at, long, value } of eventsBetween(song.pattern, done, until)) {
      const when = Math.max(time + 0.003, time + (at - here) / cps + 0.03);
      if (synth.play(value, when, long / cps, cps)) coming.push({ when, seconds: long / cps, value });
    }
    done = until;
    coming = coming.slice(-256);
  }
  return {
    get on() {
      return !!timer;
    },
    get song() {
      return song;
    },
    get cycle() {
      return timer ? place(out.context.currentTime) : 0;
    },
    /** Reads the code and plays it from here on; what does not read leaves the old music on. */
    start(code) {
      const next = readToneCode(code);
      if (!next.voices) throw new Error('There is nothing to play yet.');
      song = next;
      const ctx = out.wake();
      if (timer) return;
      bus = ctx.createGain();
      bus.connect(out.input);
      synth = createToneSynth(ctx, bus, { sample });
      from = { time: ctx.currentTime, cycle: 0 };
      done = 0;
      const show = clock();
      if (show && !song.cps) done = from.cycle = show.cycle;
      timer = setInterval(step, 25);
      step();
    },
    stop() {
      clearInterval(timer);
      timer = 0;
      coming = [];
      synth?.hush();
      const old = bus;
      bus = null;
      if (old) setTimeout(() => old.disconnect(), 400);
    },
    /** Every frame: tells of the notes that sound now. */
    tick() {
      if (!timer || !coming.length) return;
      const now = out.context.currentTime,
        due = coming.filter((n) => n.when <= now);
      if (!due.length) return;
      coming = coming.filter((n) => n.when > now);
      for (const n of due) onNote(n);
    },
    /** Some cycles as sound, faster than they last. */
    async render(code, cycles, speed) {
      const read = readToneCode(code),
        k = read.cps || speed,
        rate = 44100,
        ctx = new OfflineAudioContext(2, Math.ceil((cycles / k + 2) * rate), rate),
        makes = createToneSynth(ctx, ctx.destination, { sample, most: Infinity });
      for (const { at, long, value } of eventsBetween(read.pattern, 0, cycles, 20000)) makes.play(value, at / k, long / k, k);
      const b = await ctx.startRendering();
      return [b.getChannelData(0), b.getChannelData(1)];
    },
  };
}
