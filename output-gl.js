// One small WebGL context shared by every mapped output on this page. It draws
// dense or smooth meshes and colour LUTs, which are too slow or not possible in
// a 2D canvas. Each call returns a canvas to copy from straight away, or null
// when WebGL is not available (the caller then falls back or skips the step).
import { lutBytes } from './output-depth.js';

const VERTEX = `#version 300 es
in vec2 position; in vec2 uv; out vec2 at;
void main() { at = uv; gl_Position = vec4(position.x * 2.0 - 1.0, 1.0 - position.y * 2.0, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 at; out vec4 colour;
uniform sampler2D picture; uniform sampler3D cube; uniform float amount; uniform float size;
void main() {
  vec4 c = texture(picture, at);
  if (amount > 0.0) c.rgb = mix(c.rgb, texture(cube, (c.rgb * (size - 1.0) + 0.5) / size).rgb, amount);
  colour = vec4(c.rgb, 1.0);
}`;
const FLAT = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];

let shared = null;
function start() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const picture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, picture);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, k, v);
  const u = Object.fromEntries(['picture', 'cube', 'amount', 'size'].map((n) => [n, gl.getUniformLocation(program, n)]));
  const attrib = [gl.getAttribLocation(program, 'position'), gl.getAttribLocation(program, 'uv')];
  return { canvas, gl, program, picture, u, attrib, luts: new Map(), grids: new Map() };
}
function context() {
  if (shared === null || (shared && shared.gl.isContextLost())) {
    try {
      shared = start() || false;
    } catch {
      shared = false;
    }
  }
  return shared || null;
}

// Buffers per mesh object: an edit replaces the points, so identity plus the
// points' values decide when to upload again.
function grid(s, owner, points, columns, rows) {
  const { gl } = s;
  let g = s.grids.get(owner);
  const key = columns + 'x' + rows;
  if (g && g.key === key && g.points.length === points.length && points.every((p, i) => p[0] === g.points[i][0] && p[1] === g.points[i][1])) {
    s.grids.delete(owner);
    s.grids.set(owner, g);
    return g;
  }
  g ??= { position: gl.createBuffer(), uv: gl.createBuffer(), index: gl.createBuffer() };
  g.key = key;
  g.points = points.map((p) => [...p]);
  const uv = [],
    index = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      uv.push(c / (columns - 1), r / (rows - 1));
      const i = r * columns + c;
      if (r < rows - 1 && c < columns - 1) index.push(i, i + 1, i + columns + 1, i, i + columns + 1, i + columns);
    }
  gl.bindBuffer(gl.ARRAY_BUFFER, g.position);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points.flat()), gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.uv);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.index);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
  g.count = index.length;
  s.grids.set(owner, g);
  if (s.grids.size > 40) {
    const [old, o] = s.grids.entries().next().value;
    for (const b of [o.position, o.uv, o.index]) gl.deleteBuffer(b);
    s.grids.delete(old);
  }
  return g;
}
function cube(s, lut) {
  const { gl } = s,
    key = lut.size + lut.data;
  let texture = s.luts.get(key);
  if (texture) return texture;
  texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, lut.size, lut.size, lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lutBytes(lut));
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
  s.luts.set(key, texture);
  if (s.luts.size > 16) {
    const [old, t] = s.luts.entries().next().value;
    gl.deleteTexture(t);
    s.luts.delete(old);
  }
  return texture;
}

const plain = {};
export function drawWithGl(input, w, h, { owner = plain, mesh = null, lut = null } = {}) {
  const s = context();
  if (!s) return null;
  const { gl, canvas } = s;
  // Grown, never shrunk, so outputs of different sizes do not reallocate it
  // every frame; the caller copies the top left w x h.
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w);
    canvas.height = Math.max(canvas.height, h);
  }
  gl.viewport(0, canvas.height - h, w, h);
  gl.useProgram(s.program);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.activeTexture(gl.TEXTURE1);
  if (lut) gl.bindTexture(gl.TEXTURE_3D, cube(s, lut));
  gl.uniform1i(s.u.cube, 1);
  gl.uniform1f(s.u.amount, lut ? (lut.amount ?? 1) : 0);
  gl.uniform1f(s.u.size, lut?.size ?? 2);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, s.picture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, input);
  gl.uniform1i(s.u.picture, 0);
  const g = mesh ? grid(s, owner, mesh.points, mesh.columns, mesh.rows) : grid(s, plain, FLAT, 2, 2);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.index);
  [g.position, g.uv].forEach((buffer, i) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(s.attrib[i]);
    gl.vertexAttribPointer(s.attrib[i], 2, gl.FLOAT, false, 0, 0);
  });
  gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_INT, 0);
  return gl.isContextLost() ? null : canvas;
}
