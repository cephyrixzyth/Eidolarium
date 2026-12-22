// Projectors around a scheduled show: switched on ahead of time with the shutter
// closed, opened at the start, and closed and put in standby at the end. Sending
// goes through `ask(projector, command)`, which resolves to { ok, reply, message }.

export function createProjectorRun({ projectors, ask, log = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let turn = 0;
  const each = (run) => Promise.all(projectors().filter((p) => p.host).map(run));
  // Asks again until the projector does it, or something newer was asked of all of them.
  async function until(p, command, mine, tries, pause) {
    let r;
    for (let i = 0; i < tries && mine === turn; i++) {
      r = await ask(p, command);
      if (r.ok) return true;
      await wait(pause);
    }
    if (mine === turn) log(p.name + ': ' + (r?.message || 'no answer'));
    return false;
  }
  return {
    async warm() {
      const mine = ++turn;
      await each(async (p) => {
        if (!(await until(p, 'powerOn', mine, 4, 10000))) return;
        // Most projectors refuse the shutter until the lamp is up.
        await until(p, 'shutterClose', mine, 60, 5000);
      });
    },
    async open() {
      const mine = ++turn;
      await each(async (p) => {
        const state = await ask(p, 'power');
        if (!(state.ok && ['1', '3'].includes(state.reply)) && !(await until(p, 'powerOn', mine, 4, 10000))) return;
        await until(p, 'shutterOpen', mine, 60, 5000);
      });
    },
    async close() {
      const mine = ++turn;
      await each(async (p) => {
        await ask(p, 'shutterClose');
        await until(p, 'powerOff', mine, 12, 10000);
      });
    },
  };
}
