// One way out for the sound the studio makes itself (sounds-ui.js): a level, an
// audio device of its own, and a tap so that the visuals can listen.
export function createSoundOut({ notify = () => {}, audioContext = () => new AudioContext({ latencyHint: 'interactive' }) } = {}) {
  let ctx = null,
    master = null,
    guard = null,
    tap = null,
    level = 0.8,
    sink = '';
  const route = () => {
    if (ctx && typeof ctx.setSinkId === 'function') ctx.setSinkId(sink === 'default' ? '' : sink).catch(() => notify('The chosen output for sounds is not available.'));
  };
  return {
    get context() {
      if (ctx) return ctx;
      ctx = audioContext();
      master = ctx.createGain();
      master.gain.value = level;
      // Holds peaks down, so many voices at once do not crackle.
      guard = ctx.createDynamicsCompressor();
      Object.entries({ threshold: -4, knee: 3, ratio: 16, attack: 0.002, release: 0.12 }).forEach(([k, v]) => (guard[k].value = v));
      master.connect(guard).connect(ctx.destination);
      if (sink) route();
      return ctx;
    },
    get input() {
      void this.context;
      return master;
    },
    get running() {
      return ctx?.state === 'running';
    },
    wake() {
      const c = this.context;
      if (c.state === 'suspended') c.resume().catch(() => {});
      return c;
    },
    configure(next) {
      if (Number.isFinite(next.level)) level = Math.min(1.5, Math.max(0, next.level));
      if (master) master.gain.setTargetAtTime(level, ctx.currentTime, 0.02);
      if (next.device !== undefined && String(next.device || '') !== sink) {
        sink = String(next.device || '');
        route();
      }
    },
    /** What comes out, as a stream for the visuals or a recording. */
    stream() {
      this.wake();
      if (!tap) guard.connect((tap = ctx.createMediaStreamDestination()));
      return tap.stream.clone();
    },
    dispose() {
      ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
