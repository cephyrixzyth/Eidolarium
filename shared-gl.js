// One graphics context for every engine that paints a whole picture with a
// small shader. A page may only have about sixteen, so they share this one: it
// paints on a canvas of its own, and the caller copies the picture from there.

const VERTEX = '#version 300 es\nin vec2 pos;\nout vec2 uv;\nvoid main() {\n  uv = pos * 0.5 + 0.5;\n  gl_Position = vec4(pos, 0.0, 1.0);\n}';
const HEAD = '#version 300 es\nprecision highp float;\nin vec2 uv;\nout vec4 color;\nuniform vec2 size;\n';
let canvas = null,
  gl = null,
  failed = false,
  programs = new Map();

function start() {
  if (gl && !gl.isContextLost()) return true;
  if (failed) return false;
  canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: false });
  programs = new Map();
  if (!gl) return !(failed = true);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  return true;
}
function programFor(source) {
  if (programs.has(source)) return programs.get(source);
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, HEAD + source]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  gl.bindAttribLocation(program, 0, 'pos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
  const places = new Map(),
    made = { program, at: (name) => (places.has(name) ? places.get(name) : (places.set(name, gl.getUniformLocation(program, name)), places.get(name))) };
  if (programs.size > 24) {
    const [oldest, p] = programs.entries().next().value;
    gl.deleteProgram(p.program);
    programs.delete(oldest);
  }
  programs.set(source, made);
  return made;
}
/** Whether this computer can paint with it. */
export const canPaint = () => start();
/**
 * Paints `source` (its body, with uv, size and color) w by h and puts it on the
 * 2D context g. Values: a number, or 2 to 4 numbers, or a longer list for an
 * array of vec3. Returns false when there is no graphics context.
 */
export function paintField(g, source, values, w, h, { x = 0, y = 0, width = w, height = h } = {}) {
  if (!start()) return false;
  if (canvas.width < w || canvas.height < h) Object.assign(canvas, { width: Math.max(w, canvas.width), height: Math.max(h, canvas.height) });
  const p = programFor(source);
  if (gl.isContextLost()) return false;
  gl.viewport(0, 0, w, h);
  gl.useProgram(p.program);
  gl.uniform2f(p.at('size'), w, h);
  for (const [name, v] of Object.entries(values)) {
    const at = p.at(name);
    if (!at) continue;
    if (typeof v === 'number') gl.uniform1f(at, v);
    else if (v.length > 4) gl.uniform3fv(at, v);
    else gl['uniform' + v.length + 'fv'](at, v);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // The picture lies in the lower left corner of the canvas.
  g.drawImage(canvas, 0, canvas.height - h, w, h, x, y, width, height);
  return true;
}
/** The palette of an engine as 16 colours for `uniform vec3 inks[16]`. */
export const inksOf = (along, stops, hue, turn) => {
  const out = new Float32Array(48);
  for (let i = 0; i < 16; i++) turn(along(stops, i / 15), hue).forEach((v, k) => (out[i * 3 + k] = v / 255));
  return out;
};
/** GLSL: ink(k) is the colour at k (0 to 1) between them. */
export const INKS = 'uniform vec3 inks[16];\nvec3 ink(float k) {\n  float a = clamp(k, 0.0, 1.0) * 14.999;\n  int i = int(a);\n  return mix(inks[i], inks[i + 1], a - float(i));\n}\n';
export const NOISE = `float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloud(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; }
  return s;
}
`;
