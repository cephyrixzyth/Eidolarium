// Gaussian splats as a layer: a scanned place or object made of soft coloured
// dots, that can be flown through, lit, blown apart and wiped in.
import { uiLocale } from './languages.js';
import { buildForm, copy, element, targets, validateOptions, withMotion } from './lab-form.js';
import { cleanFile } from './figure-model.js';
import { placed } from './solid-lab.js';
import { storedBlob, storeModel } from './media-assets.js';
import { SPLAT_BYTES, readSplats, sortSplats, unpackSplats } from './splat-file.js';
import { color, fileRow } from './vector-lab.js';

export const splatDefaults = {
  file: null, look: 'own', flip: false, size: 1, fly: 0, lens: 50, turnX: 0, turnY: 0, turnZ: 0, spinY: 12, swing: true,
  dots: 1, bright: 1, colour: 1, tint: 0, colorA: '#103a5c', colorB: '#ffd9a0',
  light: 0, lightColor: '#fff0d8', lightTurn: 30, lightHeight: 0.3,
  shown: 1, burst: 0, wave: 0, response: 0.3,
};
export const splatLimits = {
  size: [0.1, 6, 0.01], fly: [-1, 2, 0.01], lens: [15, 110, 1], turnX: [-180, 180, 1], turnY: [-180, 180, 1], turnZ: [-180, 180, 1], spinY: [-360, 360, 1],
  dots: [0.05, 3, 0.01], bright: [0, 3, 0.01], colour: [0, 2, 0.01], tint: [0, 1, 0.01],
  light: [0, 3, 0.01], lightTurn: [-180, 180, 1], lightHeight: [-1, 1, 0.01], shown: [0, 1, 0.01], burst: [0, 1, 0.01], wave: [0, 1, 0.01], response: [0, 1, 0.01],
};
const LOOKS = { own: 'Soft, as scanned', dots: 'Hard dots', points: 'Fine points' };
const motion = targets(
  { size: 'Size', fly: 'Fly in', turnX: 'Tilt', turnY: 'Turn', turnZ: 'Roll', dots: 'Dot size', bright: 'Brightness', tint: 'Tint', light: 'Light', lightTurn: 'Light direction', lightHeight: 'Light height', shown: 'Wiped in', burst: 'Blown apart', wave: 'Waves' },
  splatLimits,
  splatDefaults,
);
const COLOR = /^#[0-9a-f]{6}$/i;
export function validateSplat(value) {
  const s = validateOptions(value, splatDefaults, splatLimits, { look: Object.keys(LOOKS) }, ['flip', 'swing']);
  for (const k of ['colorA', 'colorB', 'lightColor']) if (!COLOR.test((s[k] = value[k] ?? splatDefaults[k]))) throw new Error('Choose a color.');
  s.file = value.file ? { ...cleanFile(value.file), count: value.file.count } : null;
  if (s.file && (!Number.isSafeInteger(s.file.count) || s.file.count < 1)) throw new Error('Damaged splat details.');
  return s;
}

const VERTEX = `#version 300 es
precision highp float; precision highp usampler2D;
layout(location=0) in vec2 corner; layout(location=1) in uint which;
uniform usampler2D splats; uniform mat4 view, model; uniform vec2 focus, frame;
uniform float dots, burst, wave, shown, time, bright, colour, tint, light, soft; uniform vec3 colorA, colorB, lamp, lampColor;
out vec4 ink; out vec2 at;
float random(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  ivec2 cell = ivec2(int(which & 1023u) * 2, int(which >> 10));
  uvec4 a = texelFetch(splats, cell, 0), b = texelFetch(splats, cell + ivec2(1, 0), 0);
  vec3 p = uintBitsToFloat(a.xyz);
  vec4 c = vec4(uvec4(a.w, a.w >> 8, a.w >> 16, a.w >> 24) & 255u) / 255.0;
  float r = random(float(which & 65535u) + 0.5), far = length(p);
  // The wipe grows from the middle outwards, ragged at its edge.
  float edge = shown * 1.35, there = 1.0 - smoothstep(edge - 0.12, edge, far + r * 0.2);
  if (shown >= 1.0) there = 1.0;
  if (shown <= 0.0) there = 0.0;
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  if (there <= 0.0) return;
  vec3 away = normalize(p + vec3(r, random(r + 1.0), random(r + 2.0)) - 0.5);
  p += away * burst * burst * (0.3 + 2.5 * r);
  p += wave * 0.12 * vec3(sin(p.y * 9.0 + time * 1.7), sin(p.x * 8.0 + time * 1.3), sin(p.y * 7.0 - time * 1.1));
  vec4 world = model * vec4(p, 1.0), v = view * world;
  if (v.z > -0.03) return;
  vec2 u = unpackHalf2x16(b.x), w = unpackHalf2x16(b.y), q = unpackHalf2x16(b.z);
  mat3 m = mat3(view * model), spread = m * (mat3(u.x, u.y, w.x, u.y, w.y, q.x, w.x, q.x, q.y) / 4096.0) * transpose(m);
  float z = -v.z;
  mat3x2 J = mat3x2(focus.x / z, 0.0, 0.0, focus.y / z, focus.x * v.x / (z * z), focus.y * v.y / (z * z));
  mat2 S = J * spread * transpose(J);
  // In pixels, and never thinner than one.
  S = mat2(S[0][0] * frame.x * frame.x, S[0][1] * frame.x * frame.y, S[1][0] * frame.x * frame.y, S[1][1] * frame.y * frame.y) * 0.25;
  float grow = dots * mix(0.25, 1.0, there);
  S *= grow * grow;
  S[0][0] += 0.25; S[1][1] += 0.25;
  float mid = 0.5 * (S[0][0] + S[1][1]), gap = length(vec2(0.5 * (S[0][0] - S[1][1]), S[0][1]));
  float big = mid + gap, small = max(mid - gap, 0.1);
  vec2 along = abs(S[0][1]) < 1e-6 ? (S[0][0] >= S[1][1] ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) : normalize(vec2(S[0][1], big - S[0][0]));
  float reach = soft > 0.5 ? 2.83 : 1.2;
  vec2 one = min(sqrt(big), 700.0) * along, two = min(sqrt(small), 700.0) * vec2(along.y, -along.x);
  if (soft > 1.5) { one = vec2(max(1.0, dots * frame.y / 700.0), 0.0); two = one.yx; reach = 1.0; }
  at = corner * reach;
  vec4 centre = vec4(focus * v.xy, -z, z);
  gl_Position = vec4(centre.xy / z + (one * at.x + two * at.y) * 2.0 / frame, clamp((z - 0.03) / 50.0, 0.0, 1.0) * 2.0 - 1.0, 1.0);
  float grey = dot(c.rgb, vec3(0.3, 0.59, 0.11));
  vec3 rgb = max(mix(vec3(grey), c.rgb, colour), 0.0);
  rgb = mix(rgb, mix(colorA, colorB, clamp(grey * 1.2, 0.0, 1.0)), tint);
  if (light > 0.0) {
    // A lamp near the scene: what is close to it is bright, the rest falls dark.
    float d = distance(world.xyz, lamp);
    rgb *= mix(vec3(1.0), lampColor * 1.6 / (0.25 + 3.0 * d * d), min(1.0, light)) * max(1.0, light);
  }
  // The rim of the wipe glows.
  rgb += vec3(0.8, 0.9, 1.0) * there * (1.0 - there) * 1.6;
  ink = vec4(rgb * bright, c.a * there);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec4 ink; in vec2 at; out vec4 result; uniform float soft;
void main() {
  float d = dot(at, at), a = ink.a;
  if (soft > 1.5) { if (d > 1.0) discard; }
  else if (soft > 0.5) { if (d > 8.0) discard; a *= exp(-0.5 * d); }
  else { if (d > 1.0) discard; a = step(0.35, a); }
  result = vec4(ink.rgb * a, a);
}`;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

const read = new Map(); // hash -> promise of unpackSplats()
function splatsOf(file) {
  let p = read.get(file.hash);
  if (!p) {
    p = storedBlob(file).then(async (blob) => {
      if (!blob) throw new Error(file.name + ' is missing on this computer. Open the file again.');
      return unpackSplats(await blob.arrayBuffer());
    });
    p.catch(() => read.delete(file.hash));
    read.set(file.hash, p);
    if (read.size > 3) read.delete(read.keys().next().value);
  }
  return p;
}

function player(canvas, initial, prepared, { offline = false } = {}) {
  let s = initial,
    data = null,
    worker = null,
    busy = false,
    sorted = null;
  const surface = document.createElement('canvas'),
    k = Math.min(1, 1920 / Math.max(canvas.width, canvas.height));
  surface.width = Math.max(1, Math.round(canvas.width * k));
  surface.height = Math.max(1, Math.round(canvas.height * k));
  const gl = surface.getContext('webgl2', { alpha: true, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('Gaussian splats need WebGL 2.');
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('Gaussian splats cannot be drawn: ' + gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const places = new Map(),
    u = (n) => (places.has(n) ? places.get(n) : places.set(n, gl.getUniformLocation(program, n)).get(n));
  const corners = gl.createBuffer(),
    orders = gl.createBuffer(),
    texture = gl.createTexture();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, orders);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_INT, 0, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  function use(order, dir) {
    gl.bindBuffer(gl.ARRAY_BUFFER, orders);
    gl.bufferData(gl.ARRAY_BUFFER, order, gl.DYNAMIC_DRAW);
    sorted = dir;
  }
  function load(next) {
    worker?.terminate();
    worker = null;
    busy = false;
    sorted = null;
    data = next?.count ? next : null;
    if (!data) return;
    const rows = Math.ceil(data.count / 1024);
    if (rows > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error('That splat file is too large for this graphics card.');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, 2048, rows);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const whole = Math.floor(data.count / 1024),
      rest = data.count % 1024;
    if (whole) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 2048, whole, gl.RGBA_INTEGER, gl.UNSIGNED_INT, data.texels.subarray(0, whole * 8192));
    if (rest) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, whole, rest * 2, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, data.texels.subarray(whole * 8192));
  }
  // Small scenes and exports are ordered at once; large ones beside the picture.
  function order(dir) {
    if (sorted && sorted[0] * dir[0] + sorted[1] * dir[1] + sorted[2] * dir[2] > 0.9998) return;
    if (offline || !sorted || data.count < 30000) return use(sortSplats(data.positions, dir), dir);
    if (busy) return;
    if (!worker) {
      const mine = (worker = new Worker(new URL('./splat-worker.js', import.meta.url), { type: 'module' }));
      worker.onmessage = (e) => {
        if (mine !== worker) return;
        busy = false;
        use(e.data.order, e.data.dir);
      };
      worker.onerror = () => {
        if (mine === worker) busy = false;
      };
      worker.postMessage({ positions: data.positions });
    }
    busy = true;
    worker.postMessage({ dir });
  }
  load(prepared);
  const out = canvas.getContext('2d');
  return {
    // A new file is a new texture, so the layer starts over.
    canSetSettings: (next) => next.file?.hash === s.file?.hash,
    setSettings(next, now) {
      s = next;
      if (!data && now?.count) load(now);
    },
    render(t, controls, audio, animated = {}) {
      out.clearRect(0, 0, canvas.width, canvas.height);
      if (!data) return;
      const v = withMotion(s, motion, animated),
        time = t * (0.4 + 1.2 * controls.motion),
        w = surface.width,
        h = surface.height;
      const spin = v.turnY + (s.swing ? Math.sin((time * s.spinY * Math.PI) / 180) * 35 : (time * s.spinY) % 360);
      const size = v.size * (0.65 + 0.7 * controls.scale);
      const model = placed([v.turnX + (s.flip ? 180 : 0), spin, v.turnZ], size, [0, 0, 0]);
      const focus = 1 / Math.tan((v.lens * Math.PI) / 360),
        // Flying in goes from in front of the scene to its middle and out the other side.
        eye = focus * 0.62 * (1 - v.fly) * Math.max(1, (1.2 * h) / w);
      const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -eye, 1];
      // The way the camera looks, in the splats' own directions.
      order([-model[2] / size, -model[6] / size, -model[10] / size]);
      const hit = (audio?.hit || audio?.bass || 0) * v.response;
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniformMatrix4fv(u('model'), false, model);
      gl.uniformMatrix4fv(u('view'), false, view);
      gl.uniform2f(u('focus'), (focus * h) / w, focus);
      gl.uniform2f(u('frame'), w, h);
      gl.uniform1f(u('dots'), v.dots * (1 + hit * 0.3));
      gl.uniform1f(u('burst'), Math.min(1.2, v.burst + hit * v.burst));
      gl.uniform1f(u('wave'), v.wave * (1 + 2 * hit));
      gl.uniform1f(u('shown'), v.shown);
      gl.uniform1f(u('time'), time);
      gl.uniform1f(u('bright'), v.bright * (controls.intensity / 0.65));
      gl.uniform1f(u('colour'), s.colour);
      gl.uniform1f(u('tint'), v.tint);
      gl.uniform1f(u('light'), v.light);
      gl.uniform1f(u('soft'), { dots: 0, own: 1, points: 2 }[s.look]);
      gl.uniform3f(u('colorA'), ...rgb(s.colorA));
      gl.uniform3f(u('colorB'), ...rgb(s.colorB));
      gl.uniform3f(u('lampColor'), ...rgb(s.lightColor));
      const a = (v.lightTurn * Math.PI) / 180;
      gl.uniform3f(u('lamp'), Math.sin(a) * 0.55 * size, v.lightHeight * size, Math.cos(a) * 0.55 * size);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.count);
      if (controls.hue) out.filter = 'hue-rotate(' + controls.hue * 360 + 'deg)';
      out.drawImage(surface, 0, 0, canvas.width, canvas.height);
      out.filter = 'none';
    },
    dispose() {
      worker?.terminate();
      worker = null;
      gl.deleteTexture(texture);
      gl.deleteBuffer(corners);
      gl.deleteBuffer(orders);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
function editor(host, initial, onEdit) {
  const form = buildForm(host, initial, validateSplat, onEdit);
  const what = form.group('Scene');
  fileRow(form, what, 'Open PLY, SPLAT, KSPLAT, SPZ or E57', '.ply,.splat,.ksplat,.spz,.e57', async (file) => {
    if (file.size > 1024 * 1024 * 1024) throw new Error('Choose a splat file under 1 GB.');
    const packed = await readSplats(file);
    return { file: { ...(await storeModel(packed.file)), count: packed.count } };
  });
  const about = element('small');
  what.append(about);
  form.bindings.push((s) => (about.textContent = s.file ? s.file.count.toLocaleString(uiLocale()) + ' splats · ' + Math.max(0.1, Math.round((s.file.count * SPLAT_BYTES) / 104857.6) / 10) + ' MB' : 'Open a scan to begin, for example from Polycam, Luma, Scaniverse or Postshot.'));
  const range = (box, list) => list.forEach(([key, name, unit]) => form.range(box, key, name, splatLimits[key], unit));
  form.check(what, 'flip', 'Turn upside down');
  range(what, [['size', 'Size']]);
  const look = form.group('Look');
  form.select(look, 'look', 'Drawn as', LOOKS);
  range(look, [['dots', 'Dot size', '×'], ['bright', 'Brightness'], ['colour', 'Colorfulness'], ['tint', 'Tint']]);
  color(form, look, 'colorA', 'Tint, dark parts');
  color(form, look, 'colorB', 'Tint, bright parts');
  const lamp = form.group('Light');
  range(lamp, [['light', 'Lamp'], ['lightTurn', 'Lamp from', '°'], ['lightHeight', 'Lamp height']]);
  color(form, lamp, 'lightColor', 'Lamp color');
  const move = form.group('Movement');
  range(move, [['fly', 'Fly in'], ['lens', 'Angle of view', '°'], ['spinY', 'Turns, degrees a second'], ['turnY', 'Turned'], ['turnX', 'Tilted'], ['turnZ', 'Rolled']]);
  form.check(move, 'swing', 'Swing to and fro instead of turning round');
  range(move, [['shown', 'Wiped in'], ['burst', 'Blown apart'], ['wave', 'Waves'], ['response', 'Moves with the music']]);
  form.sync();
  const file = form.get().file;
  if (file) splatsOf(file).catch((e) => (about.textContent = e.message));
  return () => form.dispose();
}
// A scan that is missing leaves its layer empty; it does not stop the show.
const prepare = async (s) => (s.file ? splatsOf(s.file).catch((e) => ({ error: e.message })) : null);
export const splatLab = { id: 'splat', title: 'Gaussian splats', defaults: () => copy(splatDefaults), validate: validateSplat, motionTargets: motion, prepare, mountEditor: editor, createPlayer: player };
