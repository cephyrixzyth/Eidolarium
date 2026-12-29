// The instruments of music written as code: drums, waves and noise made on the
// spot, sound files by name, a filter, echo and a room. Works in a live and in
// an offline audio context.
import { chance } from './pattern.js';
const num = (v, low, high, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== null && v !== '' ? Math.min(high, Math.max(low, Number(v))) : d);
const hz = (note) => 440 * 2 ** ((note - 69) / 12);

export const DRUMS = {
  bd: 'Bass drum', sn: 'Snare', sd: 'Snare', hh: 'Closed hi-hat', oh: 'Open hi-hat', cp: 'Clap', rim: 'Rim', lt: 'Low tom', mt: 'Middle tom', ht: 'High tom', cr: 'Crash', rd: 'Ride', cb: 'Cowbell', sh: 'Shaker', perc: 'Woodblock',
};
export const WAVES = ['sine', 'triangle', 'square', 'sawtooth', 'supersaw', 'pulse', 'white', 'pink', 'brown'];
const OTHER = { saw: 'sawtooth', tri: 'triangle', sqr: 'square', sin: 'sine', kick: 'bd', snare: 'sn', hat: 'hh', clap: 'cp', noise: 'white', bass: 'triangle' };
export const isInstrument = (s) => Object.hasOwn(DRUMS, OTHER[s] || s) || WAVES.includes(OTHER[s] || s);

function noiseBuffer(ctx, kind) {
  const n = Math.round(ctx.sampleRate * 2),
    b = ctx.createBuffer(1, n, ctx.sampleRate),
    d = b.getChannelData(0);
  let [a, c] = [0, 0];
  for (let i = 0; i < n; i++) {
    const w = chance(i, kind.length) * 2 - 1;
    if (kind === 'brown') d[i] = (a = (a + 0.02 * w) / 1.02) * 3.5;
    else if (kind === 'pink') {
      a = 0.99765 * a + w * 0.099;
      c = 0.963 * c + w * 0.2965;
      d[i] = (a + c + w * 0.1848) * 0.3;
    } else d[i] = w;
  }
  return b;
}
function roomBuffer(ctx, size) {
  const seconds = 0.4 + size * 4,
    n = Math.round(ctx.sampleRate * seconds),
    b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (chance(i, 40 + c) * 2 - 1) * (1 - i / n) ** 3 * Math.min(1, i / 200);
  }
  return b;
}
export function createToneSynth(ctx, out, { sample = () => null, most = 90 } = {}) {
  const noises = {},
    rooms = new Map(),
    echoes = new Map(),
    curves = {};
  let sounding = 0;
  const live = new Set();
  const noise = (kind) => (noises[kind] ||= noiseBuffer(ctx, kind));
  const kept = (map, key, make) => {
    if (!map.has(key)) {
      if (map.size > 5) {
        const [old] = map.keys();
        map.get(old).end.disconnect();
        map.delete(old);
      }
      map.set(key, make());
    }
    return map.get(key).start;
  };
  const room = (size) =>
    kept(rooms, Math.round(size * 5) / 5, () => {
      const c = ctx.createConvolver();
      c.buffer = roomBuffer(ctx, Math.round(size * 5) / 5);
      c.connect(out);
      return { start: c, end: c };
    });
  const echo = (time, back) =>
    kept(echoes, time.toFixed(3) + ':' + back.toFixed(2), () => {
      const d = ctx.createDelay(4),
        f = ctx.createGain(),
        soft = ctx.createBiquadFilter();
      d.delayTime.value = time;
      f.gain.value = back;
      soft.frequency.value = 5000;
      d.connect(soft).connect(f).connect(d);
      soft.connect(out);
      return { start: d, end: soft };
    });
  const bent = (key, f) => (curves[key] ||= Float32Array.from({ length: 1025 }, (_, i) => f(i / 512 - 1)));

  /** One note or hit at a moment of the audio clock, `seconds` long. */
  function play(v, when, seconds, cps = 0.5) {
    if (sounding > most) return false; // a slip in the code must not take the sound down
    const name = OTHER[v.s] || v.s || (v.note !== undefined ? 'triangle' : ''),
      file = v.s && sample(v.s, Math.round(v.n || 0)),
      drum = !file && Object.hasOwn(DRUMS, name);
    if (!file && !drum && !WAVES.includes(name)) return false;
    const note = num(v.note, -24, 140, drum || file ? 60 : 48) + 12 * num(v.octave, -6, 6, 0),
      f = hz(note);
    const loud = num(v.gain, 0, 2, 1) * num(v.velocity, 0, 1, 1);
    if (!loud) return true;
    const long = Math.min(60, seconds * num(v.clip, 0.01, 16, 1));
    const plain = v.decay === undefined && v.sustain === undefined;
    const attack = num(v.attack, 0, 20, 0.004),
      decay = num(v.decay, 0.001, 20, 0.08),
      sustain = num(v.sustain, 0, 1, plain ? 1 : v.decay !== undefined ? 0 : 0.6),
      release = num(v.release, 0.004, 20, 0.05);
    const sources = [];
    const amp = ctx.createGain();
    let end = when + long + release;
    const source = (n, from = when, to = end) => {
      n.start(from);
      n.stop(to + 0.02);
      sources.push(n);
      return n;
    };
    const osc = (type, freq, to = amp, level = 1, from = when, until = end) => {
      const o = ctx.createOscillator(),
        g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, from);
      g.gain.value = level;
      o.connect(g).connect(to);
      source(o, from, until);
      return { o, g };
    };
    const hiss = (kind, to, level, until = end, rate = 1) => {
      const n = ctx.createBufferSource(),
        g = ctx.createGain();
      n.buffer = noise(kind);
      n.loop = true;
      n.playbackRate.value = rate;
      g.gain.value = level;
      n.connect(g).connect(to);
      source(n, when, until);
      return g;
    };
    const filter = (type, freq, q, to) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.setValueAtTime(Math.min(ctx.sampleRate * 0.45, freq), when);
      b.Q.value = q;
      b.connect(to);
      return b;
    };
    const drop = (param, from, seconds2, low = 0.0001) => {
      param.setValueAtTime(from, when);
      param.exponentialRampToValueAtTime(low, when + seconds2);
    };
    if (drum) {
      const tune = 2 ** ((num(v.note, -24, 140, 60) - 60) / 12) * num(v.speed, 0.1, 8, 1),
        stretch = v.decay !== undefined ? decay : null;
      const hit = (s) => (end = when + (stretch ?? s));
      if (name === 'bd') {
        hit(0.5);
        const { o } = osc('sine', 50 * tune);
        o.frequency.setValueAtTime(190 * tune, when);
        o.frequency.exponentialRampToValueAtTime(48 * tune, when + 0.09);
        drop(hiss('white', filter('highpass', 1200, 0.7, amp), 0.25, when + 0.02).gain, 0.25, 0.015);
        drop(amp.gain, 1, end - when);
      } else if (name === 'sn' || name === 'sd') {
        hit(0.22);
        osc('triangle', 185 * tune, amp, 0.5, when, when + 0.12);
        osc('sine', 330 * tune, amp, 0.25, when, when + 0.08);
        hiss('white', filter('highpass', 1500, 0.7, amp), 0.55);
        drop(amp.gain, 0.9, end - when);
      } else if (['hh', 'oh', 'cr', 'rd', 'sh'].includes(name)) {
        hit({ hh: 0.06, oh: 0.35, cr: 1.4, rd: 0.7, sh: 0.09 }[name]);
        const top = filter('highpass', { hh: 8000, oh: 7500, cr: 4500, rd: 6500, sh: 5500 }[name] * Math.sqrt(tune), 0.7, amp);
        hiss('white', top, name === 'rd' ? 0.12 : 0.4);
        if (name !== 'sh') for (const k of [2, 3, 4.16, 5.43, 6.79, 8.21]) osc('square', 40 * 8 * k * tune * (name === 'cr' ? 0.7 : 1), top, name === 'rd' ? 0.09 : 0.05);
        drop(amp.gain, 0.7, end - when);
        if (name === 'sh') {
          amp.gain.cancelScheduledValues(when);
          amp.gain.setValueAtTime(0.0001, when);
          amp.gain.linearRampToValueAtTime(0.6, when + 0.025);
          amp.gain.exponentialRampToValueAtTime(0.0001, end);
        }
      } else if (name === 'cp') {
        hit(0.26);
        hiss('white', filter('bandpass', 1400 * tune, 1.4, amp), 1.6);
        for (const [i, t] of [0, 0.011, 0.023].entries()) {
          amp.gain.setValueAtTime(i === 2 ? 1 : 0.8, when + t);
          amp.gain.exponentialRampToValueAtTime(i === 2 ? 0.0001 : 0.15, i === 2 ? end : when + t + 0.009);
        }
      } else if (name === 'cb') {
        hit(0.3);
        const band = filter('bandpass', 900 * tune, 1.5, amp);
        osc('square', 540 * tune, band, 0.5);
        osc('square', 800 * tune, band, 0.5);
        drop(amp.gain, 0.8, end - when);
      } else if (name === 'rim' || name === 'perc') {
        hit(0.06);
        osc('triangle', (name === 'rim' ? 1700 : 900) * tune);
        osc('sine', (name === 'rim' ? 500 : 1350) * tune, amp, 0.5);
        drop(amp.gain, 0.8, end - when);
      } else {
        hit(0.4);
        const low = { lt: 90, mt: 130, ht: 185 }[name] * tune,
          { o } = osc('sine', low);
        o.frequency.setValueAtTime(low * 1.7, when);
        o.frequency.exponentialRampToValueAtTime(low, when + 0.1);
        drop(amp.gain, 0.95, end - when);
      }
    } else {
      let pitched = [];
      if (file) {
        const n = ctx.createBufferSource(),
          speed = num(v.speed, -8, 8, 1),
          at = file.duration * num(v.begin, 0, 1, 0),
          part = Math.max(0.005, file.duration * num(v.end, 0, 1, 1) - at);
        n.buffer = file;
        n.playbackRate.value = Math.max(0.01, Math.abs(speed)) * (v.note !== undefined ? 2 ** ((note - 60) / 12) : 1);
        n.connect(amp);
        const lasts = part / n.playbackRate.value;
        // A sound file plays to its end, unless the code asks for the length of its step.
        end = when + (v.clip !== undefined ? Math.min(lasts, long) : Math.min(60, lasts));
        n.start(when, at);
        n.stop(end + release + 0.02);
        sources.push(n);
        end += release;
      } else if (['white', 'pink', 'brown'].includes(name)) hiss(name, amp, 0.6);
      else if (name === 'supersaw') {
        const wide = num(v.detune, 0, 2, 0.18);
        for (let i = 0; i < 5; i++) pitched.push(osc('sawtooth', f * 2 ** (((i - 2) * wide) / 24), amp, 0.24).o);
      } else {
        const type = name === 'pulse' ? 'square' : name;
        pitched.push(osc(type, f, amp, type === 'square' ? 0.45 : type === 'sawtooth' ? 0.5 : 0.8).o);
        if (v.detune !== undefined) pitched.push(osc(type, f * 2 ** (num(v.detune, -24, 24, 0) / 12), amp, 0.35).o);
      }
      if (v.noise !== undefined) hiss('white', amp, num(v.noise, 0, 1, 0) * 0.5);
      if (pitched.length && num(v.fm, 0, 100, 0)) {
        const { g } = osc('sine', f * num(v.fmh, 0.01, 32, 1), ctx.createGain(), f * num(v.fm, 0, 100, 0));
        g.gain.setValueAtTime(f * num(v.fm, 0, 100, 0), when);
        if (sustain < 1) g.gain.exponentialRampToValueAtTime(Math.max(0.01, f * 0.1), when + attack + decay);
        for (const o of pitched) g.connect(o.frequency);
      }
      if (pitched.length && num(v.vib, 0, 40, 0)) {
        const { g } = osc('sine', num(v.vib, 0, 40, 0), ctx.createGain(), f * (2 ** (num(v.vibmod, 0, 12, 0.5) / 12) - 1));
        for (const o of pitched) g.connect(o.frequency);
      }
      if (v.penv !== undefined)
        for (const o of pitched) {
          const at = o.frequency.value;
          o.frequency.setValueAtTime(at * 2 ** (num(v.penv, -48, 48, 0) / 12), when);
          o.frequency.exponentialRampToValueAtTime(at, when + num(v.pdecay, 0.001, 10, 0.1));
        }
      const top = file ? 1 : 0.55,
        hold = Math.max(when + 0.001, end - release),
        peak = Math.min(when + attack, hold);
      const reached = Math.min(1, (hold - when) / Math.max(0.0001, attack));
      amp.gain.setValueAtTime(0, when);
      amp.gain.linearRampToValueAtTime(top * reached, peak);
      if (sustain < 1 && hold > peak) {
        // Where the fall has come to when the note is let go.
        const fell = Math.min(1, (hold - peak) / decay),
          level = 1 - (1 - sustain) * fell;
        amp.gain.linearRampToValueAtTime(top * level, Math.min(hold, peak + decay));
        amp.gain.setValueAtTime(top * level, hold);
      } else amp.gain.setValueAtTime(top * reached, hold);
      amp.gain.linearRampToValueAtTime(0, end);
    }
    // ── What the sound goes through ──
    let last = amp;
    const next = (n) => {
      last.connect(n);
      last = n;
      return n;
    };
    const pass = (type, freq, q) => {
      const b = next(ctx.createBiquadFilter());
      b.type = type;
      b.frequency.setValueAtTime(Math.min(ctx.sampleRate * 0.45, freq), when);
      b.Q.value = q;
      return b;
    };
    if (v.lpf !== undefined) {
      const cut = num(v.lpf, 10, 22000, 22000),
        b = pass('lowpass', cut, num(v.lpq, 0, 40, 0.7));
      if (v.lpenv !== undefined) {
        const high = Math.min(ctx.sampleRate * 0.45, cut * 2 ** num(v.lpenv, -8, 8, 0)),
          up = num(v.lpa, 0.001, 20, 0.005);
        b.frequency.exponentialRampToValueAtTime(high, when + up);
        b.frequency.exponentialRampToValueAtTime(cut, when + up + num(v.lpd, 0.005, 20, 0.2));
      }
    }
    if (v.hpf !== undefined) pass('highpass', num(v.hpf, 10, 22000, 10), num(v.hpq, 0, 40, 0.7));
    if (v.bpf !== undefined) pass('bandpass', num(v.bpf, 10, 22000, 1000), num(v.bpq, 0, 40, 1));
    if (num(v.shape, 0, 1, 0)) {
      const k = 1 + 30 * num(v.shape, 0, 1, 0) ** 2,
        w = next(ctx.createWaveShaper());
      w.curve = bent('s' + k.toFixed(1), (x) => Math.tanh(x * k) / Math.tanh(k));
    }
    if (v.crush !== undefined) {
      const steps = 2 ** num(v.crush, 1, 16, 8) / 2,
        w = next(ctx.createWaveShaper());
      w.curve = bent('c' + steps.toFixed(2), (x) => Math.round(x * steps) / steps);
    }
    if (v.pan !== undefined && ctx.createStereoPanner) next(ctx.createStereoPanner()).pan.value = num(v.pan, 0, 1, 0.5) * 2 - 1;
    const level = next(ctx.createGain());
    level.gain.value = loud * 0.6;
    level.connect(out);
    const send = (to, much) => {
      const g = ctx.createGain();
      g.gain.value = much;
      level.connect(g).connect(to);
    };
    if (num(v.room, 0, 1, 0)) send(room(num(v.size, 0, 10, 2) / 10 + 0.1), num(v.room, 0, 1, 0) * 0.5);
    if (num(v.delay, 0, 1, 0)) send(echo(num(v.delaytime, 0.001, 4, Math.min(4, 0.1875 / cps)), num(v.delayfeedback, 0, 0.95, 0.5)), num(v.delay, 0, 1, 0));
    sounding++;
    const all = { sources, level };
    live.add(all);
    let open = sources.length;
    for (const s of sources)
      s.onended = () => {
        if (--open) return;
        sounding--;
        live.delete(all);
        level.disconnect();
      };
    return true;
  }
  return {
    play,
    get sounding() {
      return sounding;
    },
    /** Lets go of everything at once. */
    hush(now = ctx.currentTime) {
      for (const { sources, level } of live) {
        level.gain.cancelScheduledValues(now);
        level.gain.setTargetAtTime(0, now, 0.03);
        for (const s of sources)
          try {
            s.stop(now + 0.2);
          } catch {
            /* it has ended already */
          }
      }
      for (const map of [rooms, echoes]) {
        for (const { end } of map.values()) end.disconnect();
        map.clear();
      }
    },
  };
}
