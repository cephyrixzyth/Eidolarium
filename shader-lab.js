import { OLD_SHADER_DEFINES, OLD_SHADER_NAMES } from './legacy-names.js';
import { feedbackLantern } from './feedback-lantern.js';
import { STARTERS } from './shader-starters.js';
import { CHAIN_STARTERS, chainHelp, chainToIsf, isChain } from './chain-code.js';
import { shaderOrigin, toIsf } from './shader-import.js';
import { mountShaderEditor } from './shader-editor.js';
import { shaderPage } from './shader-page.js';
import { shadertoyReport } from './import-report.js';
import { MAX_TRIES, askModel, modelReady, writeShader } from './ai-shader.js';
import { createTypingPlayer, validateTyping } from './typing-replay.js';
import { showReplay } from './code-view.js';
import { createGpuClock, createSharpness } from './shader-sharpness.js';
import { pointsPad } from './points-pad.js';
import { LOG_BANDS, HISTORY_ROWS } from './audio-analysis.js';

// ISF 2 generator/filter subset. Each offscreen pass owns two textures so it can
// sample the previous frame while writing its next result.
const first = `/*{
  "ISFVSN":"2", "DESCRIPTION":"Feedback ink with a moving light source",
  "INPUTS":[{"NAME":"density","TYPE":"float","MIN":1,"MAX":14,"DEFAULT":5.0},{"NAME":"decay","TYPE":"float","MIN":0.3,"MAX":0.98,"DEFAULT":0.91},{"NAME":"tint","TYPE":"color","DEFAULT":[0.3,0.87,0.72,1]}],
  "PASSES":[{"TARGET":"history","PERSISTENT":true},{}]
}*/
void main() {
  vec2 uv = isf_FragNormCoord;
  vec2 p = (uv - 0.5) * vec2(RENDERSIZE.x/RENDERSIZE.y, 1.0);
  if (PASSINDEX == 0) {
    float a = atan(p.y,p.x);
    float wave = length(p) - 0.23 - 0.08*cos(density*a+TIME) - 0.045*cos(3.0*a-TIME*0.7);
    vec3 light = tint.rgb * exp(-155.0*abs(wave)) * (0.55+0.45*cos(2.0*a+TIME));
    vec2 q = uv-0.5;
    vec3 trail = IMG_NORM_PIXEL(history,0.5+mat2(0.995,0.012,-0.012,0.995)*q).rgb;
    gl_FragColor = vec4(light + decay*trail,1.0);
  } else {
    vec3 c=IMG_THIS_NORM_PIXEL(history).rgb;
    gl_FragColor=vec4(c+vec3(0.36,0.17,0.04)*c.g*c.g,1.0);
  }
}`;
const filter = `/*{"ISFVSN":"2","INPUTS":[{"NAME":"inputImage","TYPE":"image"},{"NAME":"folds","TYPE":"float","MIN":2,"MAX":18,"DEFAULT":7}]}*/
void main(){
  vec2 p=(isf_FragNormCoord-0.5)*vec2(RENDERSIZE.x/RENDERSIZE.y,1.0);
  float sector=6.2831853/folds;
  float ang=abs(mod(atan(p.y,p.x)+TIME*0.08+0.5*sector,sector)-0.5*sector);
  vec2 q=0.5+length(p)*vec2(cos(ang),sin(ang));
  gl_FragColor=IMG_NORM_PIXEL(inputImage,q);
}`;
const types = {
  float: 'float',
  long: 'int',
  bool: 'bool',
  point2D: 'vec2',
  color: 'vec4',
  image: 'sampler2D',
  audioFFT: 'sampler2D',
  audio: 'sampler2D',
};
const reserved = new Set([
  'TIME',
  'TIMEDELTA',
  'RENDERSIZE',
  'FRAMEINDEX',
  'PASSINDEX',
  'DATE',
  'isf_FragNormCoord',
  'eidolariumAudio',
  'eidolariumControls',
  'eidolariumBeat',
  'eidolariumSpectrum',
  'eidolariumSpectrumHistory',
  'eidolariumBlack',
  ...OLD_SHADER_NAMES,
  'main',
  'constructor',
  'prototype',
  '__proto__',
]);
// Chained code (chain-code.js) keeps its own text; the shader is made from it.
const chained = { text: '', isf: '' };
export function isfOf(source) {
  if (!isChain(source)) return source;
  if (chained.text !== source) Object.assign(chained, { isf: chainToIsf(source), text: source });
  return chained.isf;
}
const speedName = (i) => i.NAME + 'Time';
function schema(text) {
  const source = isfOf(text);
  if (typeof source !== 'string' || source.length > 128000)
    throw new Error('An ISF shader must be under 128,000 characters.');
  const header = /^\s*\/\*([\s\S]*?)\*\//.exec(source);
  if (!header) throw new Error('Start the shader with an ISF JSON header.');
  let meta;
  try {
    meta = JSON.parse(header[1]);
  } catch {
    throw new Error('Invalid JSON in shader header.');
  }
  if (
    !meta ||
    typeof meta !== 'object' ||
    Array.isArray(meta) ||
    (meta.ISFVSN !== undefined && String(meta.ISFVSN) !== '2' && String(meta.ISFVSN) !== '2.0') ||
    meta.IMPORTED
  )
    throw new Error('Choose an ISF 2 generator or filter with local inputs.');
  const inputs = meta.INPUTS ?? [],
    passes = meta.PASSES ?? [{}],
    names = new Set();
  const addName = (n) => {
    if (
      typeof n !== 'string' ||
      n.length > 48 ||
      !/^[A-Za-z][A-Za-z0-9_]*$/.test(n) ||
      n.startsWith('gl_') ||
      reserved.has(n) ||
      names.has(n)
    )
      throw new Error('Invalid or duplicate shader input ' + n + '.');
    names.add(n);
  };
  if (
    !Array.isArray(inputs) ||
    inputs.length > 24 ||
    !Array.isArray(passes) ||
    !passes.length ||
    passes.length > 5
  )
    throw new Error('Use up to 24 inputs and five render passes.');
  for (const i of inputs) {
    if (!i || !Object.hasOwn(types, i.TYPE))
      throw new Error('Unsupported shader input type ' + i?.TYPE + '.');
    addName(i.NAME);
  }
  // A float marked SPEED also gives the shader its distance travelled, as <name>Time.
  for (const i of inputs)
    if (i.SPEED) {
      if (i.TYPE !== 'float') throw new Error('Only a float input can be a SPEED.');
      addName(speedName(i));
    }
  if (inputs.some((i) => i.SPLIT && i.TYPE !== 'long')) throw new Error('Only a long input can be a SPLIT.');
  for (let k = 0; k < passes.length; k++) {
    const p = passes[k];
    if (
      !p ||
      typeof p !== 'object' ||
      Array.isArray(p) ||
      Object.keys(p).some((key) => !['TARGET', 'PERSISTENT', 'FLOAT'].includes(key)) ||
      (p.FLOAT !== undefined && typeof p.FLOAT !== 'boolean')
    )
      throw new Error('This renderer supports RGBA8 and FLOAT passes at the canvas resolution.');
    if (k === passes.length - 1) {
      if (p.TARGET) throw new Error('The final pass must draw to the canvas.');
    } else addName(p.TARGET);
  }
  if (
    inputs.filter((i) => i.TYPE === 'image').length > 1 ||
    inputs.filter((i) => types[i.TYPE] === 'sampler2D').length + passes.length - 1 > 12
  )
    throw new Error('Use one lower-layer image input and up to twelve textures.');
  return { inputs, passes, body: source.slice(header[0].length), line: header[0].split('\n').length };
}
// The WebGL 2 shaders for a checked ISF source.
const vertex =
  '#version 300 es\nin vec2 pos;out vec2 isf_FragNormCoord;void main(){isf_FragNormCoord=(pos+1.)*.5;gl_Position=vec4(pos,0.,1.);}';
// A long input marked SPLIT is compiled in, one program for each value in use.
// Direct3D's compiler (Chrome and Edge on Windows) needs far more than four times as
// long for four pictures in one program as for one of them.
const picked = (next, values, anim = {}) =>
  next.inputs
    .filter((i) => i.SPLIT)
    .map((i) => '\n#define ' + i.NAME + ' (' + Math.round(Number(anim[i.NAME] ?? values?.[i.NAME] ?? i.DEFAULT ?? 0)) + ')')
    .join('');
// alone: the page runs without the studio, so distance is speed times time.
function fragmentText(next, picks = '', alone = false) {
  const uniforms = [
    ...next.inputs.map((i) => 'uniform ' + types[i.TYPE] + ' ' + i.NAME + ';'),
    ...next.inputs
      .filter((i) => i.SPEED)
      .map((i) => (alone ? '#define ' + speedName(i) + ' (TIME*' + i.NAME + ')' : 'uniform float ' + speedName(i) + ';')),
    ...next.passes.filter((p) => p.TARGET).map((p) => 'uniform sampler2D ' + p.TARGET + ';'),
  ].join('\n');
  return (
    '#version 300 es\nprecision highp float;precision highp int;in vec2 isf_FragNormCoord;out vec4 outColor;uniform vec2 RENDERSIZE;uniform float TIME,TIMEDELTA;uniform int FRAMEINDEX,PASSINDEX;uniform vec4 DATE,eidolariumAudio,eidolariumControls,eidolariumBeat;uniform sampler2D eidolariumSpectrum,eidolariumSpectrumHistory,eidolariumBlack;\n#define gl_FragColor outColor\n#define IMG_NORM_PIXEL(s,p) texture(s,p)\n#define IMG_THIS_NORM_PIXEL(s) texture(s,isf_FragNormCoord)\n#define IMG_PIXEL(s,p) texture(s,(p)/vec2(textureSize(s,0)))\n#define IMG_SIZE(s) vec2(textureSize(s,0))\n' +
    OLD_SHADER_DEFINES +
    uniforms +
    picks +
    '\n#line ' + next.line + '\n' +
    next.body
  );
}
function inputValue(i, v) {
  const type = i.TYPE;
  if (type === 'bool') {
    v ??= i.DEFAULT ?? false;
    if (typeof v !== 'boolean') throw new Error('Invalid ' + i.NAME);
    return v;
  }
  const count = type === 'point2D' ? 2 : type === 'color' ? 4 : 0;
  const check = (n, lo, hi) => {
    if (
      !Number.isFinite(n) ||
      !Number.isFinite(lo) ||
      !Number.isFinite(hi) ||
      lo > hi ||
      n < lo ||
      n > hi
    )
      throw new Error('Value out of range for ' + i.NAME + '.');
    return n;
  };
  if (count) {
    const defaults = count === 4 ? [1, 1, 1, 1] : [0.5, 0.5];
    const val = v ?? i.DEFAULT ?? defaults;
    if (!Array.isArray(val) || val.length !== count) throw new Error('Invalid ' + i.NAME);
    return val.map((n, k) => check(n, i.MIN?.[k] ?? 0, i.MAX?.[k] ?? 1));
  }
  if (type === 'float' || type === 'long') {
    const lo = i.MIN ?? (type === 'long' ? Math.min(...(i.VALUES || [0])) : 0),
      hi = i.MAX ?? (type === 'long' ? Math.max(...(i.VALUES || [10])) : 1);
    const n = check(v ?? i.DEFAULT ?? lo, lo, hi);
    if (type === 'long' && (!Number.isInteger(n) || (i.VALUES && !i.VALUES.includes(n))))
      throw new Error('Invalid ' + i.NAME + ' choice.');
    return n;
  }
}
function validate(s) {
  const { inputs } = schema(s?.source);
  const values = {};
  for (const i of inputs)
    if (types[i.TYPE] !== 'sampler2D') values[i.NAME] = inputValue(i, s.values?.[i.NAME]);
  const typing = validateTyping(s.typing);
  return { source: s.source, values, ...(typing ? { typing } : {}) };
}
function player(canvas, s, prepared, options = {}) {
  const surface = document.createElement('canvas');
  const sharpness = options.offline ? null : createSharpness(canvas.width, canvas.height);
  let [w, h] = sharpness?.size() ?? [canvas.width, canvas.height];
  surface.width = w;
  surface.height = h;
  const gl = surface.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error('Shader layers require WebGL 2.');
  // Only a single pass can change size as it plays: stored frames would be lost.
  const clock = sharpness?.grows ? createGpuClock(gl) : null;
  function sharpen() {
    const ms = clock.read();
    if (ms === null || !sharpness.sample(ms, performance.now())) return;
    [w, h] = sharpness.size();
    surface.width = w;
    surface.height = h;
  }
  let inputs,
    passes,
    program,
    current,
    coming = null,
    fresh = null,
    buffer,
    framebuffer,
    spectrumTextures,
    lastTime = null,
    frame = 0;
  const textures = new Set(),
    sources = new Map(),
    targets = new Map();
  function dispose() {
    sharpness?.dispose();
    for (const t of textures) gl.deleteTexture(t);
    forget(fresh);
    gl.deleteBuffer(buffer);
    gl.deleteFramebuffer(framebuffer);
    forget(current);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  // FLOAT passes keep values outside 0..1 (simulations, Shadertoy buffers) where
  // the GPU can render to half floats, and fall back to RGBA8 elsewhere.
  const floatTargets = Boolean(gl.getExtension('EXT_color_buffer_float'));
  function texture(width, height, float = false) {
    const t = gl.createTexture();
    textures.add(t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    if (float && floatTargets)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return t;
  }
  function build(source, start) {
    const next = schema(source),
      picks = picked(next, start);
    return { ...next, picks, programs: new Map([[picks, finish(begin(next, picks))]]), source };
  }
  function forget(made) {
    if (coming && made && made === current) {
      for (const sh of coming.shaders) gl.deleteShader(sh);
      gl.deleteProgram(coming.program);
      coming = null;
    }
    made?.programs.forEach((p) => gl.deleteProgram(p));
  }
  // Compiling and linking are only asked for here. finish() waits for the answer.
  function begin(next, picks) {
    const made = { picks, program: gl.createProgram(), shaders: [] };
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragmentText(next, picks)],
    ]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(made.program, sh);
      made.shaders.push(sh);
    }
    gl.bindAttribLocation(made.program, 0, 'pos');
    gl.linkProgram(made.program);
    return made;
  }
  function finish(made) {
    let problem = '';
    if (!gl.getProgramParameter(made.program, gl.LINK_STATUS)) {
      const bad = made.shaders.find((sh) => !gl.getShaderParameter(sh, gl.COMPILE_STATUS));
      problem = String(bad ? gl.getShaderInfoLog(bad) : gl.getProgramInfoLog(made.program)).slice(0, 900) || 'This shader does not compile.';
    }
    for (const sh of made.shaders) gl.deleteShader(sh);
    if (!problem) return made.program;
    gl.deleteProgram(made.program);
    throw new Error(problem);
  }
  // Another value of a SPLIT input needs another program. Live, the picture before it
  // stays and keeps moving until the new one is ready; an export waits for it.
  const parallel = options.offline ? null : gl.getExtension('KHR_parallel_shader_compile');
  function pick(picks) {
    if (coming && (!parallel || gl.getProgramParameter(coming.program, parallel.COMPLETION_STATUS_KHR))) {
      const { picks: name } = coming;
      let made = program;
      try {
        made = finish(coming);
      } catch {}
      coming = null;
      current.programs.set(name, made);
    }
    if (picks === current.picks) return;
    if (!current.programs.has(picks)) {
      if (parallel) {
        coming ??= begin(current, picks);
        return;
      }
      current.programs.set(picks, finish(begin(current, picks)));
    }
    current.picks = picks;
    program = current.programs.get(picks);
    locations.clear();
  }
  // Puts a compiled shader to work. Buffers and input textures of the same name
  // are kept, so feedback, time and simulations carry on through an edit.
  function use(next) {
    const float = (p) => !!p.FLOAT;
    const drop = (t) => {
      textures.delete(t);
      gl.deleteTexture(t);
    };
    const wanted = new Map(next.passes.filter((p) => p.TARGET).map((p) => [p.TARGET, p]));
    for (const [name, t] of targets)
      if (!wanted.has(name) || float(wanted.get(name)) !== t.float) {
        drop(t.read);
        drop(t.write);
        targets.delete(name);
      }
    for (const [name, p] of wanted) {
      const t = targets.get(name) || { read: texture(w, h, p.FLOAT), write: texture(w, h, p.FLOAT), float: float(p) };
      t.persistent = !!p.PERSISTENT;
      targets.set(name, t);
    }
    const images = new Set(next.inputs.filter((i) => types[i.TYPE] === 'sampler2D').map((i) => i.NAME));
    for (const [name, t] of sources)
      if (!images.has(name)) {
        drop(t);
        sources.delete(name);
      }
    for (const name of images) if (!sources.has(name)) sources.set(name, texture(1, 1));
    forget(current);
    current = next;
    ({ inputs, passes } = next);
    program = next.programs.get(next.picks);
    locations.clear();
  }
  const locations = new Map();
  // How far each SPEED input has travelled. Turning the speed changes the pace, never the place.
  const travelled = new Map();
  try {
    use(build(s.source, s.values));
    buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    framebuffer = gl.createFramebuffer();
    spectrumTextures = { eidolariumSpectrum: texture(1, 1), eidolariumSpectrumHistory: texture(1, 1), eidolariumBlack: texture(1, 1) };
  } catch (e) {
    dispose();
    throw e;
  }
  const ctx = canvas.getContext('2d', { alpha: true }),
    bytes = new Uint8Array(512 * 4),
    silence = new Uint8Array(LOG_BANDS * HISTORY_ROWS);
  const u = (n) => {
    if (!locations.has(n)) locations.set(n, gl.getUniformLocation(program, n));
    return locations.get(n);
  };
  // Recorded typing: the shader on screen is the one last applied at this point of
  // the scene. A text that does not compile leaves the picture as it is.
  let replay = s.typing?.play ? createTypingPlayer(s.typing) : null,
    shown = s.source,
    refused = null,
    values = null;
  function follow(time) {
    const view = replay?.at(time);
    if (view && !options.offline) showReplay(replay, view.text, view.caret, performance.now());
    const wanted = view ? view.applied : s.source;
    if (wanted !== shown && wanted !== refused) {
      try {
        use(build(wanted, keptValues(wanted, s)));
        shown = wanted;
        refused = values = null;
      } catch {
        refused = wanted;
      }
    }
    values ??= shown === s.source ? s.values : validate({ source: shown, values: keptValues(shown, s) }).values;
  }
  function clearTarget(t) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  return {
    dispose,
    clearHistory() {
      let cleared = false;
      for (const t of targets.values()) {
        if (!t.persistent) continue;
        clearTarget(t.read);
        clearTarget(t.write);
        cleared = true;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return cleared;
    },
    // A changed source is compiled here; one that fails throws and leaves the
    // running shader as it was.
    canSetSettings(next) {
      forget(fresh);
      fresh = null;
      if (next.source !== s.source) fresh = build(next.source, next.values);
      return true;
    },
    setSettings(next) {
      const replaying = next.typing?.play;
      if (fresh?.source === next.source && !replaying) {
        use(fresh);
        shown = next.source;
        fresh = null;
      }
      const same = JSON.stringify(next.typing) === JSON.stringify(s.typing);
      s = next;
      if (!same) replay = replaying ? createTypingPlayer(next.typing) : null;
      refused = values = null;
    },
    render(time, c, a, anim = {}, environment = {}) {
      follow(time);
      pick(picked(current, values, anim));
      const timed = clock && passes.length === 1;
      if (timed) sharpen();
      const dt = lastTime === null ? 0 : Math.max(0, time - lastTime),
        rewind = lastTime !== null && time < lastTime;
      lastTime = time;
      if (rewind) {
        frame = 0;
        travelled.clear();
      }
      for (const tgt of targets.values()) if (rewind || !tgt.persistent) clearTarget(tgt.read);
      gl.useProgram(program);
      gl.viewport(0, 0, w, h);
      gl.uniform2f(u('RENDERSIZE'), w, h);
      gl.uniform1f(u('TIME'), time);
      gl.uniform1f(u('TIMEDELTA'), dt);
      gl.uniform1i(u('FRAMEINDEX'), frame++);
      const now = new Date();
      gl.uniform4f(
        u('DATE'),
        now.getFullYear(),
        now.getMonth() + 1,
        now.getDate(),
        now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000,
      );
      gl.uniform4f(u('eidolariumAudio'), a.bass || 0, a.mid || 0, a.treble || 0, a.level || 0);
      gl.uniform4f(u('eidolariumControls'), c.intensity, c.scale, c.motion, c.hue);
      // Beat phase, bar phase, tempo in BPM and the decaying hit pulse.
      gl.uniform4f(u('eidolariumBeat'), a.beatPhase || 0, a.barPhase || 0, a.bpm || 120, a.hit || 0);
      let unit = 0;
      for (const i of inputs) {
        const loc = u(i.NAME),
          v = anim[i.NAME] ?? values[i.NAME];
        if (sources.has(i.NAME)) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, sources.get(i.NAME));
          if (i.TYPE === 'image' && environment.inputCanvas) {
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGBA,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              environment.inputCanvas,
            );
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          }
          if (i.TYPE === 'audio' || i.TYPE === 'audioFFT') {
            const data = i.TYPE === 'audio' ? a.waveform : a.spectrum;
            for (let k = 0; k < 512; k++) {
              const val =
                data?.[Math.floor((k * (data?.length || 512)) / 512)] ?? (i.TYPE === 'audio' ? 128 : 0);
              const at = k * 4;
              bytes[at] = bytes[at + 1] = bytes[at + 2] = val;
              bytes[at + 3] = 255;
            }
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 512, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
          }
          gl.uniform1i(loc, unit++);
        } else if (i.TYPE === 'color') gl.uniform4fv(loc, v);
        else if (i.TYPE === 'point2D') gl.uniform2fv(loc, v);
        else if (i.TYPE === 'bool' || i.TYPE === 'long') gl.uniform1i(loc, Number(v));
        else gl.uniform1f(loc, v);
        if (i.SPEED) {
          const at = travelled.has(i.NAME) ? travelled.get(i.NAME) + v * dt : v * time;
          travelled.set(i.NAME, at);
          gl.uniform1f(u(speedName(i)), at);
        }
      }
      // Log-frequency spectrum (64 x 1) and its last 64 frames (64 x 64, newest
      // row at the bottom, y = 0), bound only when the shader reads them.
      // eidolariumBlack is an empty texture for channels with nothing connected.
      const black = u('eidolariumBlack');
      if (black) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, spectrumTextures.eidolariumBlack);
        gl.uniform1i(black, unit++);
      }
      for (const [name, data, rows] of [
        ['eidolariumSpectrum', a.logSpectrum, 1],
        ['eidolariumSpectrumHistory', a.history, HISTORY_ROWS],
      ]) {
        const loc = u(name);
        if (!loc) continue;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, spectrumTextures[name]);
        const ok = data?.length === LOG_BANDS * rows;
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.LUMINANCE,
          LOG_BANDS,
          rows,
          0,
          gl.LUMINANCE,
          gl.UNSIGNED_BYTE,
          ok ? data : silence.subarray(0, LOG_BANDS * rows),
        );
        gl.uniform1i(loc, unit++);
      }
      for (let k = 0; k < passes.length; k++) {
        const p = passes[k],
          tgt = targets.get(p.TARGET);
        let j = unit;
        for (const [n, t] of targets) {
          gl.activeTexture(gl.TEXTURE0 + j);
          gl.bindTexture(gl.TEXTURE_2D, t.read);
          gl.uniform1i(u(n), j++);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, tgt ? framebuffer : null);
        if (tgt)
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tgt.write, 0);
        gl.uniform1i(u('PASSINDEX'), k);
        if (timed) clock.begin();
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (timed) clock.end();
        if (tgt) [tgt.write, tgt.read] = [tgt.read, tgt.write];
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(surface, 0, 0, canvas.width, canvas.height);
    },
  };
}
// Settings of inputs that are still there after an edit keep their value.
function keptValues(source, old) {
  const values = {};
  for (const i of schema(source).inputs) {
    if (types[i.TYPE] === 'sampler2D' || old.values?.[i.NAME] === undefined) continue;
    try {
      values[i.NAME] = inputValue(i, old.values[i.NAME]);
    } catch {}
  }
  return values;
}
/** The look as one web page that runs without Eidolarium. */
export function webPage(settings, name) {
  const checked = validate(settings);
  const parts = schema(checked.source);
  const black = [0, 0, 0, 255];
  return shaderPage({
    name,
    vertex,
    fragment: fragmentText(parts, picked(parts, checked.values), true),
    passes: parts.passes,
    values: parts.inputs.filter((i) => types[i.TYPE] !== 'sampler2D').map((i) => ({ name: i.NAME, type: i.TYPE, value: checked.values[i.NAME] })),
    textures: [
      ...parts.inputs.filter((i) => types[i.TYPE] === 'sampler2D').map((i) => ({ name: i.NAME, pixel: i.TYPE === 'audio' ? [128, 128, 128, 255] : i.TYPE === 'image' ? [0, 0, 0, 0] : black })),
      ...['eidolariumSpectrum', 'eidolariumSpectrumHistory', 'eidolariumBlack'].map((n) => ({ name: n, pixel: black })),
    ],
  });
}
/** Compiles a shader away from the show and throws the compiler's message when it fails. */
export function testCompile(source) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 36;
  player(canvas, validate({ source, values: {} }), null, {}).dispose();
}
function mount(host, initial, edit, context = {}) {
  let s = structuredClone(initial);
  let editor = null;
  host.innerHTML =
    '<div class="ws-fields"><label>Starting shader<select data-s="recipe"><option value="">Choose a shader…</option><option value="feedback">Feedback ink</option><option value="filter">Kaleidoscope filter</option><option value="lantern">Feedback Lantern · lower layers</option>' + Object.entries({ ...STARTERS, ...CHAIN_STARTERS }).map(([id, r]) => '<option value="' + id + '">' + r.name + '</option>').join('') + '</select></label><label>Import a shader file<input data-s="file" type="file" accept=".fs,.frag,.glsl,.txt,.json"></label></div><details data-s="ai"><summary>Write it with AI</summary><label>Describe the picture<textarea data-s="wish" rows="2" maxlength="2000" placeholder="Slow ink clouds that bloom on the beat, deep blue to orange"></textarea></label><div class="ws-buttons"><button class="secondary" data-s="write">Write a new shader</button><button class="secondary" data-s="revise">Change this shader</button><button class="secondary" data-s="stop" hidden>Stop</button><span data-s="ai-status" role="status"></span></div></details><p class="ws-hint">Paste ISF source, a GLSL Sandbox or Bonzomatic shader, or Shadertoy code with a mainImage function: it is wrapped automatically with iTime, iResolution, iChannel0 (audio spectrum), iChannel1 (waveform) and iChannel2 (layer below). A Shadertoy JSON export with Buffers A to D and Common runs as a multipass shader. eidolariumBeat holds beat phase, bar phase, BPM and hit. eidolariumSpectrum is a 64-band log-frequency spectrum (30 Hz to 16 kHz) and eidolariumSpectrumHistory its last 64 frames, newest at the bottom.</p><div class="ws-fields" data-s="inputs"></div><details data-s="points" open hidden><summary>Drag the points</summary><p class="ws-hint">Each dot is one of the points above, in their order. Drag it, or select it and use the arrow keys (with Shift, ten times as far). In a row of boxes, the pad stands for the opening of each box.</p></details><details data-s="chain"><summary>Live code in short chains</summary><p class="ws-hint">Write <code>osc(10).rotate(0.2).kaleid(5).out()</code> in the source box instead of a shader. A value can be a number, a sum, <code>bass</code>, <code>mid</code>, <code>high</code>, <code>level</code>, <code>beat</code>, <code>hit</code> or <code>time</code>, a list such as <code>[2, 4, 8]</code> that steps on the beat, or <code>knob("Name", 0.5, 0, 1)</code>, which becomes a control of the layer.</p><ul class="ws-hint">' + chainHelp().map((h) => '<li><code>' + h.text + '</code></li>').join('') + '<li><code>src(last)</code>: the picture one frame ago</li><li><code>src(below)</code>: the layer below</li></ul></details><label>ISF fragment source, or chained code<textarea data-s="source" rows="12" spellcheck="false"></textarea></label><div class="ws-buttons"><button class="secondary" data-s="apply">Apply source</button><button class="secondary" data-s="download">Download .fs</button><button class="secondary" data-s="page" title="One HTML file that plays this shader in any browser">Save as web page</button><button class="secondary" data-s="clear" hidden>Clear feedback history</button><span data-s="status" role="status"></span></div>';
  const q = (k) => host.querySelector('[data-s="' + k + '"]');
  function refresh() {
    if (q('source').value !== s.source) q('source').value = s.source;
    const { inputs, passes } = schema(s.source);
    q('clear').hidden = !passes.some((p) => p.PERSISTENT);
    q('clear').disabled = typeof context.clearHistory !== 'function';
    q('inputs').replaceChildren();
    const points = [];
    for (const i of inputs) {
      if (types[i.TYPE] === 'sampler2D') continue;
      const l = document.createElement('label');
      l.textContent = i.LABEL || i.NAME;
      const el = document.createElement(i.TYPE === 'long' && i.VALUES ? 'select' : 'input');
      if (i.TYPE === 'bool') {
        el.type = 'checkbox';
        el.checked = s.values[i.NAME];
      } else if (el.tagName === 'SELECT') {
        el.append(...i.VALUES.map((v, k) => new Option(i.LABELS?.[k] || String(v), v)));
        el.value = s.values[i.NAME];
      } else if (['float', 'long'].includes(i.TYPE)) {
        el.type = 'number';
        el.step = i.TYPE === 'long' ? 1 : 'any';
        el.min = i.MIN ?? 0;
        el.max = i.MAX ?? (i.TYPE === 'long' ? 10 : 1);
        el.value = s.values[i.NAME];
      } else el.value = s.values[i.NAME].join(', ');
      if (i.TYPE === 'point2D')
        points.push({ name: i.NAME, label: i.LABEL || i.NAME, min: [0, 1].map((k) => i.MIN?.[k] ?? 0), max: [0, 1].map((k) => i.MAX?.[k] ?? 1), value: [...s.values[i.NAME]], field: el });
      el.onchange = () => {
        try {
          const v =
            i.TYPE === 'bool'
              ? el.checked
              : ['color', 'point2D'].includes(i.TYPE)
                ? el.value.split(',').map(Number)
                : Number(el.value);
          s.values[i.NAME] = inputValue(i, v);
          edit(structuredClone(s));
          if (i.TYPE === 'point2D') placePoints();
          q('status').textContent = '';
        } catch (e) {
          q('status').textContent = e.message;
        }
      };
      l.append(el);
      q('inputs').append(l);
    }
    function placePoints() {
      for (const p of points) p.value = [...s.values[p.name]];
      q('points').hidden = !points.length;
      q('points').querySelector('.points-pad')?.remove();
      if (!points.length) return;
      const pad = pointsPad(document, points, (name, value, done) => {
        s.values[name] = value;
        points.find((p) => p.name === name).field.value = value.join(', ');
        if (done) sendPoints();
        else pointsTimer ||= setTimeout(sendPoints, 60);
      });
      const view = context.previewCanvas;
      if (view?.width) pad.style.aspectRatio = view.width + ' / ' + view.height;
      q('points').append(pad);
    }
    placePoints();
  }
  let pointsTimer = 0;
  function sendPoints() {
    clearTimeout(pointsTimer);
    pointsTimer = 0;
    edit(structuredClone(s));
  }
  function apply(src, quiet = false) {
    let converted = false;
    try {
      const from = shaderOrigin(src);
      const report = from === 'Shadertoy' ? shadertoyReport(src) : null;
      src = toIsf(src);
      converted = !!from;
      // The compiler's message, before the preview has to deal with it.
      testCompile(src);
      const checked = validate({ source: src, values: keptValues(src, s), typing: s.typing });
      s = checked;
      edit(structuredClone(s));
      refresh();
      q('status').textContent = report
        ? [report.format === 'Shadertoy multipass shader' ? 'Shadertoy export converted to a multipass ISF shader.' : 'Shadertoy code wrapped as ISF.', ...report.changed, ...report.dropped].join(' ')
        : from
          ? from + ' shader turned into ISF.'
          : '';
      editor.problem('');
      editor.applied();
    } catch (e) {
      if (!quiet) q('status').textContent = '';
      // An imported shader shows as converted, so the line numbers fit.
      if (converted && q('source').value !== src) q('source').value = src;
      editor.problem(e.message);
      return false;
    }
    return true;
  }
  q('apply').onclick = () => apply(q('source').value);
  let writing = 0;
  const busy = (on) => {
    q('write').disabled = q('revise').disabled = on;
    q('stop').hidden = !on;
  };
  async function write(current) {
    const wish = q('wish').value.trim(),
      status = q('ai-status');
    if (!wish) return void (status.textContent = 'Describe the picture first.');
    if (!modelReady()) return void (status.textContent = 'Choose a language model in Settings, AI assistants. It needs the launcher.');
    const turn = ++writing,
      before = s.source;
    busy(true);
    try {
      const made = await writeShader({
        wish,
        current,
        chat: askModel,
        compile: testCompile,
        stopped: () => turn !== writing || !host.isConnected,
        onTry: (n) => (status.textContent = n === 1 ? 'Writing…' : 'Fixing an error, try ' + n + ' of ' + MAX_TRIES + '…'),
      });
      if (!made || turn !== writing) return;
      if (s.source !== before) {
        // The shader changed by hand meanwhile: offer the new one without replacing it.
        q('source').value = made.source;
        status.textContent = 'Ready below. Press Apply source to use it instead of your changes.';
        return;
      }
      apply(made.source);
      status.textContent = made.tries > 1 ? 'Done after ' + made.tries + ' tries.' : 'Done.';
    } catch (e) {
      if (turn === writing) status.textContent = e.message;
    } finally {
      if (turn === writing) busy(false);
    }
  }
  q('write').onclick = () => write('');
  q('revise').onclick = () => write(isfOf(s.source));
  q('stop').onclick = () => {
    writing++;
    busy(false);
    q('ai-status').textContent = 'Stopped.';
  };
  q('recipe').onchange = () => {
    const source = { feedback: first, filter, lantern: feedbackLantern }[q('recipe').value] || (STARTERS[q('recipe').value] || CHAIN_STARTERS[q('recipe').value])?.source;
    if (source) apply(source);
  };
  q('clear').onclick = () => {
    q('status').textContent = context.clearHistory?.()
      ? 'Feedback history cleared.'
      : 'The preview is still preparing.';
  };
  q('file').onchange = async () => {
    const f = q('file').files[0];
    if (f && f.size <= 512000) apply(await f.text());
    else q('status').textContent = 'Choose an ISF or Shadertoy file under 500 KB.';
  };
  const save = (text, type, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  q('download').onclick = () => save(isfOf(s.source), 'text/plain', 'eidolarium-shader.fs');
  q('page').onclick = () => save(webPage(s, 'Eidolarium shader'), 'text/html', 'eidolarium-shader.html');
  editor = mountShaderEditor(q('source'), {
    apply: (src) => apply(src, true),
    canvas: context.previewCanvas,
    typing: () => s.typing,
    setTyping(typing) {
      const { typing: _, ...rest } = s;
      s = typing ? { ...rest, typing: validateTyping(typing) } : rest;
      edit(structuredClone(s));
    },
  });
  refresh();
  return () => {
    if (pointsTimer) sendPoints();
    editor.release();
  };
}
export const shaderLab = {
  id: 'shader',
  title: 'ISF shader',
  defaults: () => validate({ source: first }),
  validate,
  createPlayer: player,
  mountEditor: mount,
  inputOrder: (s) => schema(s.source).inputs.map((i) => i.NAME),
  // The inputs keyframes can't move (switches, menus, colours, points), for the
  // live inspector on the stage (scene-params.js).
  liveInputs(s) {
    return schema(s.source).inputs.flatMap((i) => {
      const base = { id: i.NAME, label: i.LABEL || i.NAME, value: s.values[i.NAME] };
      if (i.TYPE === 'bool') return [{ ...base, type: 'bool' }];
      if (i.TYPE === 'long') {
        if (i.VALUES) return [{ ...base, type: 'choice', options: i.VALUES.map((v, k) => [v, String(i.LABELS?.[k] ?? v)]) }];
        return [{ ...base, type: 'number', integer: true, min: i.MIN ?? 0, max: i.MAX ?? 10, default: s.values[i.NAME] }];
      }
      if (i.TYPE !== 'point2D' && i.TYPE !== 'color') return [];
      const n = i.TYPE === 'color' ? 4 : 2;
      const edge = (list, d) => Array.from({ length: n }, (_, k) => list?.[k] ?? d);
      return [{ ...base, type: n === 4 ? 'color' : 'xy', min: edge(i.MIN, 0), max: edge(i.MAX, 1) }];
    });
  },
  motionTargets(s) {
    return schema(s.source)
      .inputs.filter((i) => i.TYPE === 'float')
      .map((i) => ({
        id: i.NAME,
        label: i.LABEL || i.NAME,
        min: i.MIN ?? 0,
        max: i.MAX ?? 1,
        step: 0.01,
        value: (settings) => settings.values[i.NAME],
        default: i.DEFAULT ?? i.MIN ?? 0,
      }));
  },
};
