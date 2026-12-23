// Timecode output: MIDI timecode (quarter frames) and LTC audio, made from the
// show clock or the time of day, for desks, DAWs and other players to follow.
// The frame arithmetic is pure and unit tested; createTimecodeOut does the sending.

import { ltcBits } from './ltc.js';
import { RATES, addressOf, dayFrames, elapsedToFrame } from './show-clock.js';

export const OUT_RATES = [
  ['24', '24 fps'],
  ['25', '25 fps'],
  ['29.97', '29.97 fps drop frame'],
  ['30', '30 fps'],
];
export const rateOf = (id) => RATES[OUT_RATES.findIndex(([v]) => v === id)] || RATES[1];

// The bytes of quarter frame `q`, counted from midnight, four to a frame. Eight of
// them carry the address of the frame the first one falls on.
export function quarterBytes(q, rate) {
  const piece = ((q % 8) + 8) % 8;
  const a = addressOf({ frame: Math.floor(q / 8) * 2, rate });
  const nibble = [
    a.frames & 15, a.frames >> 4, a.seconds & 15, a.seconds >> 4, a.minutes & 15, a.minutes >> 4, a.hours & 15,
    (a.hours >> 4) | (RATES.indexOf(rate) << 1),
  ][piece];
  return [0xf1, (piece << 4) | nibble];
}

// LTC samples for `count` frames from frame number `start`. Every frame ends at the
// level it began with, so blocks join without a seam. Edges are slightly rounded,
// as SMPTE asks, which also keeps them from ringing in cheap interfaces.
export function ltcBlock(start, count, rate, sampleRate, level = 0.5) {
  const perFrame = sampleRate / rate.fps;
  const out = new Float32Array(Math.round(perFrame * count));
  let sign = 1,
    i = 0;
  for (let f = 0; f < count; f++) {
    const bits = ltcBits({ ...addressOf({ frame: (start + f) % dayFrames(rate), rate }), drop: !!rate.drop }, rate.nominal);
    for (let b = 0; b < 80; b++) {
      const begin = (f + b / 80) * perFrame;
      sign = -sign;
      if (bits[b]) {
        const middle = begin + perFrame / 160;
        while (i < middle && i < out.length) out[i++] = sign * level;
        sign = -sign;
      }
      const end = begin + perFrame / 80;
      while (i < end && i < out.length) out[i++] = sign * level;
    }
  }
  return out;
}
// A block length that is a whole number of samples: about half a second.
export function blockFrames(rate, sampleRate) {
  for (let n = Math.ceil(rate.fps / 3); n < 2000; n++) if (Math.abs((n * sampleRate) / rate.fps - Math.round((n * sampleRate) / rate.fps)) < 1e-6) return n;
  return Math.round(rate.fps);
}

const LOOKAHEAD = 250; // ms sent ahead, so a busy moment on the page leaves no gap
const JUMP = 0.12; // s of difference that counts as a relocate

// position() returns { seconds, running } of the source at this moment, and
// origin() the address of zero; options() the settings below.
// sendArtnet({ frame, rate } or { running: false }) resolves to { ok, error }: the
// launcher sends the frames in between.
export function createTimecodeOut({ options, position, origin, midiOutputs, sendArtnet = null, notify = () => {}, onState = () => {} }) {
  let timer = 0,
    context = null,
    anchor = null, // { at: ms, frame: float } where the running output started
    nextQuarter = 0,
    nextLtc = null, // { time, frame }
    sources = [],
    ports = [],
    sink = null,
    asked = 0,
    toldArtnet = 0, // when the launcher last heard where the output is
    artnetError = '';
  const now = () => performance.now();

  function tellArtnet(body) {
    Promise.resolve(sendArtnet?.(body)).then((r) => {
      const error = r?.error || '';
      if (error && error !== artnetError) notify('Timecode: ' + error);
      artnetError = error;
    }, () => {});
  }
  function stopSending() {
    anchor = null;
    if (toldArtnet) tellArtnet({ running: false });
    toldArtnet = 0;
    nextLtc = null;
    for (const s of sources) {
      try {
        s.stop();
      } catch {}
    }
    sources = [];
    for (const p of ports) p.clear?.();
  }
  function expected(rate, at) {
    return anchor ? anchor.frame + ((at - anchor.at) / 1000) * rate.fps : 0;
  }
  function tick() {
    const o = options();
    const rate = rateOf(o.rate);
    const p = position();
    if (!p.running) {
      if (anchor) stopSending();
      return onState('Stopped with the show');
    }
    const frame = elapsedToFrame(p.seconds + o.offset / 1000, origin(), rate);
    if (frame === null) return onState('The start address does not exist at this frame rate');
    const t = now();
    if (anchor && (anchor.rate !== rate || Math.abs(expected(rate, t) - frame) > JUMP * rate.fps)) stopSending();
    if (!anchor) {
      anchor = { at: t, frame, rate };
      nextQuarter = Math.ceil((frame * 4) / 8) * 8;
    }
    if (o.artnet && (!toldArtnet || t - toldArtnet > 400)) {
      const day = dayFrames(rate);
      tellArtnet({ frame: ((expected(rate, t) % day) + day) % day, rate: o.rate });
      toldArtnet = t;
    }
    if (o.midi) {
      const until = expected(rate, t + LOOKAHEAD) * 4;
      for (; nextQuarter < until; nextQuarter++) {
        const at = anchor.at + ((nextQuarter / 4 - anchor.frame) / rate.fps) * 1000;
        const bytes = quarterBytes(nextQuarter % (dayFrames(rate) * 4), rate);
        for (const port of ports) port.send(bytes, Math.max(at, now()));
      }
    }
    if (o.ltc && context?.state === 'running') {
      const rate48 = context.sampleRate;
      // When what is heard now left the context, so LTC lines up with MIDI and the picture.
      const latency = context.outputLatency || context.baseLatency || 0;
      if (!nextLtc) {
        const startAt = t + 60;
        const first = Math.ceil(expected(rate, startAt));
        nextLtc = { frame: first, time: context.currentTime - latency + (anchor.at + ((first - anchor.frame) / rate.fps) * 1000 - t) / 1000 };
        if (nextLtc.time < context.currentTime) nextLtc.time += 1 / rate.fps, nextLtc.frame++;
      }
      const n = blockFrames(rate, rate48);
      while (nextLtc.time < context.currentTime + LOOKAHEAD / 1000) {
        const samples = ltcBlock(nextLtc.frame % dayFrames(rate), n, rate, rate48, o.level);
        const buffer = context.createBuffer(1, samples.length, rate48);
        buffer.copyToChannel(samples, 0);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.start(Math.max(nextLtc.time, context.currentTime));
        source.onended = () => (sources = sources.filter((s) => s !== source));
        sources.push(source);
        nextLtc.time += samples.length / rate48;
        nextLtc.frame += n;
      }
    }
    onState('', { frame: ((Math.floor(expected(rate, t)) % dayFrames(rate)) + dayFrames(rate)) % dayFrames(rate), rate });
  }
  async function apply() {
    const o = options();
    const mine = ++asked;
    clearInterval(timer);
    stopSending();
    if (!o.midi && !o.ltc && !o.artnet) {
      context?.close().catch(() => {});
      context = null;
      sink = null;
      return onState('');
    }
    if (o.midi) {
      try {
        const all = await midiOutputs();
        if (mine !== asked) return;
        ports = all.filter((x) => !o.midiPort || x.id === o.midiPort);
        if (!ports.length) notify('Timecode: no MIDI output is connected.');
      } catch (e) {
        ports = [];
        notify('Timecode: ' + e.message);
      }
    } else ports = [];
    if (o.ltc) {
      context ||= new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
      if (sink !== o.device && context.setSinkId) await context.setSinkId(o.device).then(() => (sink = o.device), (e) => notify('Timecode: that audio output cannot be used (' + e.message + ').'));
      // Browsers start audio only after a click on the page; until then this waits.
      await context.resume().catch(() => {});
    } else {
      context?.close().catch(() => {});
      context = null;
      sink = null;
    }
    if (mine !== asked) return;
    timer = setInterval(tick, 40);
    tick();
  }
  return {
    apply,
    dispose() {
      asked++;
      clearInterval(timer);
      stopSending();
      context?.close().catch(() => {});
      context = null;
    },
  };
}
