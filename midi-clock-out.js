// MIDI clock out: 24 pulses to the beat for drum machines, synths and light controllers,
// taken from the studio's own beat, whatever sets it. Pulses are handed to the browser a
// little early with their times, so a busy page leaves no gap.

const PULSES = 24;
const LOOKAHEAD = 160; // ms
const JUMP = PULSES / 2; // Half a beat apart counts as a new place, not as drift.
const STALL = 1500; // ms the page may have been too busy: the pulses it missed still go out
const CLOCK = 0xf8,
  START = 0xfa,
  STOP = 0xfc;

/**
 * What to send between now and `until`: [{ byte, at }]. `state` is kept by the caller:
 * { next: pulse number, last: time of the last pulse, started: whether Start went out }.
 * `beat` is { beats, bpm, beatsPerBar } at `now`.
 */
export function pulsesUntil(state, beat, now, until, { transport = false, playing = true } = {}) {
  const out = [],
    perPulse = 60000 / (beat.bpm * PULSES),
    here = beat.beats * PULSES,
    timeOf = (n) => now + (n - here) * perPulse,
    bar = PULSES * beat.beatsPerBar;
  if (state.started && (!transport || !playing)) {
    out.push({ byte: STOP, at: now });
    state.started = false;
  }
  // Where the beat was at the last pulse. A page that was busy for a moment sends what it
  // missed at once, so that whoever counts 24 to the beat stays in step.
  const then = here + (Math.max(now - STALL, state.last ?? now) - now) / perPulse;
  if (!Number.isFinite(state.next) || Math.abs(state.next - then) > JUMP) {
    // The first pulse, or the beat was moved. A pattern that runs starts again with the next bar.
    if (state.started) out.push({ byte: STOP, at: now });
    state.started = false;
    state.next = Math.ceil(here);
  }
  for (; timeOf(state.next) < until; state.next++) {
    // Never two pulses closer than 1 ms, also while a small difference is made up.
    const at = Math.max(timeOf(state.next), (state.last ?? -Infinity) + 1, now);
    if (transport && playing && !state.started && ((state.next % bar) + bar) % bar === 0) {
      out.push({ byte: START, at: Math.max(now, at - 1) });
      state.started = true;
    }
    out.push({ byte: CLOCK, at });
    state.last = at;
  }
  return out;
}

/**
 * options() gives { on, port, transport, shift }, beat(time) the beat then,
 * playing() whether the show runs and midiOutputs() the MIDI outputs.
 */
export function createMidiClockOut({ options, beat, playing, midiOutputs, notify = () => {}, now = () => performance.now() }) {
  let timer = 0,
    asked = 0,
    ports = [],
    state = {};
  const send = (list) => list.forEach(({ byte, at }) => ports.forEach((p) => p.send([byte], at)));
  function halt() {
    clearInterval(timer);
    timer = 0;
    if (state.started) send([{ byte: STOP, at: Math.max(now(), state.last || 0) }]);
    state = {};
  }
  function tick() {
    const o = options(),
      t = now();
    send(pulsesUntil(state, beat(t + (o.shift || 0)), t, t + LOOKAHEAD, { transport: o.transport, playing: playing() }));
  }
  return {
    async apply() {
      const mine = ++asked,
        o = options();
      halt();
      ports = [];
      if (!o.on) return;
      try {
        const wanted = (o.port || '').trim().toLowerCase(),
          all = await midiOutputs();
        if (mine !== asked) return;
        ports = all.filter((p) => !wanted || (p.name || '').toLowerCase().includes(wanted));
        if (!ports.length) return notify(wanted ? 'MIDI clock: no MIDI output has “' + o.port.trim() + '” in its name.' : 'MIDI clock: no MIDI output is connected.');
      } catch (e) {
        if (mine === asked) notify('MIDI clock: ' + e.message);
        return;
      }
      timer = setInterval(tick, 40);
      tick();
    },
    get sending() {
      return !!timer;
    },
    dispose() {
      asked++;
      halt();
    },
  };
}
