// Metronome click and beat nudge for the Live stage tempo row.
// The click plays on its own audio output (headphones, say), panned to one
// channel if asked, scheduled a little ahead so it does not follow frame jitter.

export const CLICK_PANS = [
  ['both', 'Both channels'],
  ['left', 'Left channel only'],
  ['right', 'Right channel only'],
];
export const NUDGE_RATE = 0.05; // hold to run the beat 5% early or late

// Shifts the beat anchor while a nudge is held: forward (+1) runs the beat
// ahead, back (-1) holds it back, both without changing the tempo.
export const nudgeAnchor = (anchor, direction, elapsedMs, rate = NUDGE_RATE) => anchor - direction * elapsedMs * rate;

/** The next beat at or after `now`: { index, at } in ms, counted from `anchor`. */
export function nextBeat(now, anchor, beatMs) {
  const index = Math.ceil((now - anchor) / beatMs - 1e-9);
  return { index, at: anchor + index * beatMs };
}

export function createMetronome({ audioContext = () => new AudioContext({ latencyHint: 'interactive' }) } = {}) {
  let ctx = null,
    panner = null,
    gain = null,
    scheduled = -Infinity,
    sink = '',
    pan = 'both',
    level = 0.6;
  function ensure() {
    if (ctx) return ctx;
    ctx = audioContext();
    gain = ctx.createGain();
    panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) panner.connect(gain);
    gain.connect(ctx.destination);
    applySettings();
    return ctx;
  }
  function applySettings() {
    if (!ctx) return;
    gain.gain.value = level;
    if (panner) panner.pan.value = pan === 'left' ? -1 : pan === 'right' ? 1 : 0;
    if (typeof ctx.setSinkId === 'function') ctx.setSinkId(sink === 'default' ? '' : sink).catch(() => {});
  }
  function click(when, accent) {
    const osc = ctx.createOscillator(),
      env = ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1175;
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(accent ? 1 : 0.6, when + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    osc.connect(env);
    env.connect(panner || gain);
    osc.start(when);
    osc.stop(when + 0.06);
  }
  return {
    get running() {
      return !!ctx && ctx.state === 'running';
    },
    configure(opts = {}) {
      if (opts.sink !== undefined) sink = String(opts.sink || '');
      if (opts.pan !== undefined) pan = CLICK_PANS.some(([id]) => id === opts.pan) ? opts.pan : 'both';
      if (opts.level !== undefined) level = Math.min(1, Math.max(0, Number(opts.level) || 0));
      applySettings();
    },
    /** Call every frame while the click is on. Schedules the next beat up to 120 ms ahead. */
    tick(now, anchor, beatMs, beatsPerBar = 4) {
      ensure();
      if (ctx.state === 'suspended') void ctx.resume();
      const next = nextBeat(now, anchor, beatMs);
      if (next.index <= scheduled || next.at - now > 120) return null;
      scheduled = next.index;
      const when = ctx.currentTime + Math.max(0, next.at - now) / 1000;
      const accent = ((next.index % beatsPerBar) + beatsPerBar) % beatsPerBar === 0;
      click(when, accent);
      return { index: next.index, accent };
    },
    /** After a tap, sync or nudge, so the next beat is scheduled afresh. */
    resync() {
      scheduled = -Infinity;
    },
    stop() {
      scheduled = -Infinity;
      if (ctx) void ctx.suspend();
    },
    dispose() {
      if (ctx) void ctx.close();
      ctx = null;
    },
  };
}

export async function audioOutputs(devices = globalThis.navigator?.mediaDevices) {
  try {
    const list = (await devices?.enumerateDevices?.()) || [];
    return list.filter((d) => d.kind === 'audiooutput' && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || 'Audio output ' + (i + 1) }));
  } catch {
    return [];
  }
}
