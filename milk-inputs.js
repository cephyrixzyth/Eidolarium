// The MilkDrop preset values that can be moved while a preset plays, read from
// its source text: the main per-frame values, and q variables that the preset
// sets to a plain number in its init code. A preset's own per-frame equations
// still run after these, so a value it computes every frame wins.

// [variable, name in the .milk file, label, min, max, default]
const FIELDS = [
  ['zoom', 'zoom', 'Zoom', 0.8, 1.2, 1],
  ['rot', 'rot', 'Rotation', -0.3, 0.3, 0],
  ['warp', 'warp', 'Warp amount', 0, 5, 0.01],
  ['decay', 'fDecay', 'Trail decay', 0.8, 1, 0.98],
  ['gammaadj', 'fGammaAdj', 'Gamma', 0, 8, 1.25],
  ['cx', 'cx', 'Centre X', 0, 1, 0.5],
  ['cy', 'cy', 'Centre Y', 0, 1, 0.5],
  ['dx', 'dx', 'Drift X', -0.05, 0.05, 0],
  ['dy', 'dy', 'Drift Y', -0.05, 0.05, 0],
  ['sx', 'sx', 'Stretch X', 0.9, 1.1, 1],
  ['sy', 'sy', 'Stretch Y', 0.9, 1.1, 1],
  ['echo_alpha', 'fVideoEchoAlpha', 'Echo mix', 0, 1, 0],
  ['echo_zoom', 'fVideoEchoZoom', 'Echo zoom', 0.5, 4, 1],
  ['wave_a', 'fWaveAlpha', 'Wave opacity', 0, 2, 0.8],
  ['wave_scale', 'fWaveScale', 'Wave size', 0, 5, 1],
  ['wave_mystery', 'fWaveParam', 'Wave shape', -1, 1, 0],
  ['wave_x', 'wave_x', 'Wave X', 0, 1, 0.5],
  ['wave_y', 'wave_y', 'Wave Y', 0, 1, 0.5],
  ['wave_r', 'wave_r', 'Wave red', 0, 1, 0.5],
  ['wave_g', 'wave_g', 'Wave green', 0, 1, 0.5],
  ['wave_b', 'wave_b', 'Wave blue', 0, 1, 0.5],
];
const NUMBER = '([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?)';

export function milkInputs(source, prefix = '', labelPrefix = '') {
  const text = String(source ?? '');
  const values = new Map();
  for (const m of text.matchAll(new RegExp('^\\s*(\\w+)\\s*=\\s*' + NUMBER + '\\s*$', 'gim')))
    if (!values.has(m[1].toLowerCase())) values.set(m[1].toLowerCase(), Number(m[2]));
  const out = FIELDS.map(([id, name, label, min, max, d]) => {
    const v = values.get(name.toLowerCase()) ?? d;
    // A preset outside the usual range keeps its own value reachable.
    const lo = Math.min(min, v),
      hi = Math.max(max, v);
    return { id: prefix + id, label: labelPrefix + label, type: 'number', min: lo, max: hi, step: (hi - lo) / 200, default: v };
  });
  const init = [...text.matchAll(/^\s*per_frame_init_\d+\s*=(.*)$/gim)].map((m) => m[1]).join('\n');
  const q = new Map();
  for (const m of init.matchAll(new RegExp('(?:^|[;\\n\\s])q([1-9]|[1-5]\\d|6[0-4])\\s*=\\s*' + NUMBER + '\\s*(?=;|$)', 'gim')))
    q.set(Number(m[1]), Number(m[2]));
  for (const [n, v] of [...q].sort((a, b) => a[0] - b[0])) {
    const reach = Math.max(1, Math.abs(v) * 2);
    out.push({ id: prefix + 'q' + n, label: labelPrefix + 'q' + n, type: 'number', min: v < 0 ? -reach : 0, max: reach, step: reach / 200, default: v });
  }
  return out;
}

const ALLOWED = new Set(FIELDS.map(([id]) => id));
/** Writes live values into Butterchurn's equation runner; anything not in `live` goes back to the preset's own. */
export function createMilkLive() {
  let own = new Map(),
    ownRunner = null;
  return function apply(runner, live) {
    if (!runner?.mdVS) return;
    if (runner !== ownRunner) {
      own = new Map();
      ownRunner = runner;
    }
    if (!live && !own.size) return;
    const home = (id) => (/^q\d+$/.test(id) ? runner.mdVSQInit : ALLOWED.has(id) ? runner.mdVS : null);
    for (const [id, v] of own)
      if (live?.[id] === undefined) {
        home(id)[id] = v;
        own.delete(id);
      }
    for (const [id, v] of Object.entries(live || {})) {
      const at = home(id);
      if (!at || typeof v !== 'number' || !Number.isFinite(v)) continue;
      if (!own.has(id)) own.set(id, at[id]);
      at[id] = v;
    }
  };
}
