// MilkDrop 3 presets have up to sixteen custom waves, sixteen custom shapes and
// the variables q1 to q64. The converter and Butterchurn stop at four, four and
// q32; this carries the rest around them. Used by milk-worker.js and milk.js.

export const SLOTS = 16;
const EACH = 4; // how many the converter reads at a time
const slotLine = /^(\s*)(wavecode|shapecode|wave|shape)_(\d+)_(.*)$/i;
const manyQ = /\bq(?:3[3-9]|[45]\d|6[0-4])\b/i;
const shaderLine = /^\s*(warp|comp)_\d+\s*=/i;

/**
 * Presets holding only the waves and shapes 5 to 16 of a preset, numbered from
 * zero again so the converter reads them: [{ first, source }]. Empty when there are none.
 */
export function extraSlotSources(source) {
  const groups = new Map();
  for (const line of source.split('\n')) {
    const m = slotLine.exec(line);
    const slot = m ? Number(m[3]) : 0;
    if (!m || slot < EACH || slot >= SLOTS) continue;
    const first = slot - (slot % EACH);
    if (!groups.has(first)) groups.set(first, []);
    groups.get(first).push(m[2] + '_' + (slot - first) + '_' + m[4]);
  }
  return [...groups]
    .sort((a, b) => a[0] - b[0])
    .map(([first, rows]) => ({
      first,
      // The converter finds where the equations start by the first such line.
      source: 'MILKDROP_PRESET_VERSION=201\n[preset00]\nfRating=3\nper_frame_1=\n' + rows.join('\n') + '\n',
    }));
}

/** Puts the converted extra waves and shapes behind the first four. */
export function addSlots(preset, groups) {
  const off = () => ({ baseVals: { enabled: 0 } });
  for (const kind of ['waves', 'shapes'])
    for (const { first, preset: part } of groups) {
      if (!part[kind].some((slot) => slot.baseVals.enabled)) continue;
      while (preset[kind].length < first) preset[kind].push(off());
      preset[kind].push(...part[kind]);
    }
  return preset;
}

/** Which shaders of the preset read q33 to q64, and whether anything does. */
export function manyQUse(source) {
  const use = { warp: false, comp: false, any: false };
  for (const line of source.split('\n')) {
    if (!manyQ.test(line)) continue;
    const pass = shaderLine.exec(line)?.[1].toLowerCase();
    if (pass) use[pass] = true;
    use.any = true;
  }
  return use;
}

/** Declares q33 to q64 in front of the shaders that read them, for the converter. */
export function declareManyQ(source, use) {
  const names = Array.from({ length: 32 }, (_, i) => 'float q' + (33 + i) + ';').join(' ');
  const done = new Set();
  return source
    .split('\n')
    .flatMap((line) => {
      const pass = shaderLine.exec(line)?.[1].toLowerCase();
      if (!pass || !use[pass] || done.has(pass)) return [line];
      done.add(pass);
      return [pass + '_1=`' + names, line];
    })
    .join('\n');
}

const HEADER =
  'uniform vec4 stageManyQ[8];\n' +
  Array.from({ length: 32 }, (_, i) => '#define q' + (33 + i) + ' stageManyQ[' + (i >> 2) + '].' + 'xyzw'[i % 4] + '\n').join('');
const declared = /^\s*(?:uniform\s+)?(?:highp\s+)?float q(?:3[3-9]|[45]\d|6[0-4]);[ \t]*$/gm;
/** The same variables for the finished GLSL, in place of declareManyQ's. */
export const withManyQ = (shader) => (shader ? HEADER + shader.replace(declared, '') : shader);

const ALL_Q = Array.from({ length: 64 }, (_, i) => 'q' + (i + 1));
const patched = new WeakSet();
/** Prepares a Butterchurn renderer for the preset it is about to load. */
export function makeRoom(gl, renderer, preset) {
  const size = {
    pixelRatio: renderer.pixelRatio,
    textureRatio: renderer.textureRatio,
    texsizeX: renderer.texsizeX,
    texsizeY: renderer.texsizeY,
    mesh_width: renderer.mesh_width,
    mesh_height: renderer.mesh_height,
    aspectx: renderer.aspectx,
    aspecty: renderer.aspecty,
  };
  for (const [list, wanted] of [
    [renderer.customWaveforms, preset.waves],
    [renderer.customShapes, preset.shapes],
  ])
    while (list.length < Math.min(SLOTS, wanted?.length || 0)) list.push(new list[0].constructor(list.length, gl, size));
  // Every preset gets an equation runner of its own, which knows q1 to q32 by name.
  const runner = Object.getPrototypeOf(renderer.presetEquationRunner);
  if (patched.has(runner)) return;
  patched.add(runner);
  const initialize = runner.initializeEquations;
  runner.initializeEquations = function (globals) {
    if (this.preset.manyQ) this.qs = ALL_Q;
    return initialize.call(this, globals);
  };
}

/** Sends q33 to q64 of every frame to the shaders that read them. */
export function sendManyQ(gl, renderer, preset) {
  if (!preset.manyQ) return;
  const places = ['warp', 'comp'].flatMap((pass) => {
    const program = renderer[pass + 'Shader'].shaderProgram;
    const at = gl.getUniformLocation(program, 'stageManyQ[0]');
    return at === null ? [] : [{ program, at }];
  });
  if (!places.length) return;
  const runner = renderer.presetEquationRunner,
    values = new Float32Array(32),
    run = runner.runFrameEquations;
  runner.runFrameEquations = function (globals) {
    run.call(this, globals);
    for (let i = 0; i < 32; i++) values[i] = this.mdVSFrame['q' + (33 + i)] || 0;
    for (const { program, at } of places) {
      gl.useProgram(program);
      gl.uniform4fv(at, values);
    }
  };
}
