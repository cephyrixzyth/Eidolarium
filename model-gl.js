// Draws an output's 3D model (model3d.js) as its projector sees it, with the
// picture laid on the object. One WebGL context is shared by every output.
import { analyse, axes, cameraMatrix4, extent, faceLayout, geometryOf, lookAt } from './model3d.js';

const VERTEX = `#version 300 es
in vec3 position; in vec3 normal; in vec2 uv; in vec2 face; in vec3 edge;
uniform mat4 view; uniform float dot_;
out vec3 at; out vec3 facing; out vec2 own; out vec2 side; out vec3 edges;
void main() { at = position; facing = normal; own = uv; side = face; edges = edge; gl_Position = view * vec4(position, 1.0); gl_PointSize = dot_; }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 at; in vec3 facing; in vec2 own; in vec2 side; in vec3 edges; out vec4 result;
uniform sampler2D picture; uniform vec4 crop; uniform int map; uniform int look; uniform vec3 colour; uniform float width; uniform float phase; uniform float shade;
uniform vec3 low; uniform vec3 size; uniform mat4 eye; uniform vec3 screen; uniform float cover; uniform vec3 slice; uniform vec3 from; uniform bool points; uniform bool plain;
const float PI = 3.14159265;
void main() {
  vec3 n = normalize(facing);
  if (dot(n, from - at) < 0.0) n = -n;
  float edge = points ? 1e6 : min(edges.x, min(edges.y, edges.z));
  if (plain) {
    // The editor's view: grey, lit from the front, with the edges drawn in.
    float line = points ? 0.0 : 1.0 - smoothstep(0.0, 1.6, edge / max(fwidth(edge), 1e-7));
    result = vec4(mix(vec3(points ? 0.8 : 0.18 + 0.3 * abs(dot(n, normalize(from - at)))), colour, line), 1.0);
    return;
  }
  vec3 r = (at - low) / size;
  vec2 t;
  bool inside = true;
  if (map == 1 && !points) t = side;
  else if (map == 2) { vec2 d = r.xz - 0.5; t = vec2(fract(0.5 - atan(-d.x, d.y) / (2.0 * PI) ), 1.0 - r.y); }
  else if (map == 3 && !points) t = own;
  else if (map == 4) { vec4 p = eye * vec4(at, 1.0); t = vec2(p.x / p.w + 1.0, 1.0 - p.y / p.w) * 0.5; inside = p.w > 0.0; }
  else if (map == 5) { vec2 h = at.xz; float f = length(h); float a = degrees(atan(f, at.y)) / cover; t = vec2(0.5) + (f > 1e-6 ? vec2(-h.x, h.y) / f * a : vec2(0.0)); inside = a <= 0.5; }
  else if (map == 6) t = (gl_FragCoord.xy - vec2(0.0, screen.z)) / screen.xy;
  else t = vec2(r.x, 1.0 - r.y);
  if (map == 6) t.y = 1.0 - t.y;
  if (map != 3) inside = inside && t.x >= -1e-4 && t.x <= 1.0001 && t.y >= -1e-4 && t.y <= 1.0001; else t = fract(t);
  // No mipmaps, so a wrap seam in t cannot smear.
  vec3 c = inside ? texture(picture, crop.xy + clamp(t, 0.0, 1.0) * crop.zw).rgb : vec3(0.0);
  float glow = exp(-edge / width * 3.0);
  if (look == 1) c += colour * glow;
  if (look == 2) c = colour * glow;
  if (look == 3) c *= glow;
  if (look == 4) c *= smoothstep(0.6, 0.8, n.y);
  if (look == 5) c *= 1.0 - smoothstep(0.6, 0.8, abs(n.y));
  if (look == 6) { float d = abs(at.y - (low.y - width) - phase * (size.y + 2.0 * width)); c += colour * (1.0 - smoothstep(width * 0.5, width, d)); }
  c *= mix(1.0, 0.25 + 0.75 * max(0.0, dot(n, normalize(vec3(0.4, 0.8, 0.6)))), shade);
  if (slice.y > 0.0) {
    // Neighbours share the light across the overlap, in linear light.
    float away = abs(mod(degrees(atan(at.x, at.z)) - slice.x + 540.0, 360.0) - 180.0);
    float share = slice.z > 0.0 ? clamp(0.5 - (away - slice.y) / slice.z, 0.0, 1.0) : step(away, slice.y);
    c *= pow(share, 1.0 / 2.2);
  }
  result = vec4(c, 1.0);
}`;
const MAP = { front: 0, faces: 1, around: 2, uv: 3, viewer: 4, dome: 5, flat: 6 };
const LOOK = { none: 0, edges: 1, wire: 2, frost: 3, tops: 4, sides: 5, sweep: 6 };
const UNIFORMS = ['view', 'dot_', 'picture', 'crop', 'map', 'look', 'colour', 'width', 'phase', 'shade', 'low', 'size', 'eye', 'screen', 'cover', 'slice', 'from', 'points', 'plain'];

let shared = null;
function context() {
  if (shared && shared.gl.isContextLost()) shared = null;
  if (shared !== null) return shared || null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, preserveDrawingBuffer: true });
  shared = false;
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.warn('3D models cannot be drawn:', gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const picture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, picture);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  shared = {
    canvas,
    gl,
    program,
    picture,
    u: Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(program, n)])),
    a: ['position', 'normal', 'uv', 'face', 'edge'].map((n) => gl.getAttribLocation(program, n)),
    meshes: new Map(),
  };
  return shared;
}
const WIDE = [3, 3, 2, 2, 3],
  STRIDE = 13;
function mesh(s, geometry) {
  const { gl } = s;
  let m = s.meshes.get(geometry);
  if (m) {
    s.meshes.delete(geometry);
    s.meshes.set(geometry, m);
    return m;
  }
  const { points, faces, uvs } = geometry,
    box = extent(points);
  let data;
  if (!faces.length) data = points.flatMap((p) => [...p, 0, 0, 1, 0, 0, 0, 0, 1e6, 1e6, 1e6]);
  else {
    const a = analyse(geometry),
      layout = faceLayout(geometry, a);
    data = new Float32Array(faces.length * 3 * STRIDE);
    let at = 0;
    faces.forEach((f, i) => {
      const p = f.map((v) => points[v]);
      const length = (x, y) => Math.hypot(p[x][0] - p[y][0], p[x][1] - p[y][1], p[x][2] - p[y][2]);
      const sides = [length(1, 2), length(2, 0), length(0, 1)],
        half = (sides[0] + sides[1] + sides[2]) / 2,
        area = Math.sqrt(Math.max(0, half * (half - sides[0]) * (half - sides[1]) * (half - sides[2])));
      for (let k = 0; k < 3; k++) {
        // Distance to each real edge; sides inside a face count as far away.
        const edge = [0, 1, 2].map((e) => (!a.hard[i][e] ? 1e6 : e === k ? (2 * area) / (sides[e] || 1) : 0));
        data.set([...p[k], ...a.normals[i], ...(uvs?.[i][k] || layout[i][k]), ...layout[i][k], ...edge], at);
        at += STRIDE;
      }
    });
  }
  m = { buffer: gl.createBuffer(), count: data.length / STRIDE, points: !faces.length, box, reach: Math.hypot(...box.size) || 1 };
  gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), gl.STATIC_DRAW);
  s.meshes.set(geometry, m);
  if (s.meshes.size > 12) {
    const [old, o] = s.meshes.entries().next().value;
    gl.deleteBuffer(o.buffer);
    s.meshes.delete(old);
  }
  return m;
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// From in front of the object, a little to the side and above, all of it in view.
export function defaultCamera(model, aspect = 16 / 9) {
  const { low, size } = extent(geometryOf(model).points),
    mid = low.map((v, k) => v + size[k] / 2),
    reach = Math.hypot(...size) || 1;
  if (model.kind === 'dome') return lookAt([0, 0, -size[2] * 0.45], [0, size[1] * 0.6, size[2] * 0.3], { zoom: 0.8 });
  const far = reach * 1.7 * Math.max(1, 1.2 / aspect);
  return lookAt([mid[0] + far * 0.3, mid[1] + far * 0.25, mid[2] + far], mid, { zoom: 1.5 });
}
// The viewer's own view, just large enough for the whole object.
export function viewerCamera(model, eye) {
  const { low, size } = extent(geometryOf(model).points),
    mid = low.map((v, k) => v + size[k] / 2),
    away = Math.max(1e-3, Math.hypot(...mid.map((v, k) => v - eye[k])));
  return lookAt(eye, mid, { zoom: away / (Math.hypot(...size) || 1) });
}
// Draws and returns the canvas (its top left w x h), or null without WebGL.
// plain: a grey view for the editor, without the picture.
export function drawModel({ model, camera = model.camera, picture = null, crop = [0, 0, 1, 1], w, h, aspect = w / h, beat = 0, eye = null, plain = false, dot = 0 }) {
  const s = context();
  if (!s) return null;
  const { gl, canvas, u } = s;
  let g;
  try {
    g = mesh(s, geometryOf(model));
  } catch (error) {
    console.warn('3D model:', error.message);
    return null;
  }
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w);
    canvas.height = Math.max(canvas.height, h);
  }
  gl.viewport(0, canvas.height - h, w, h);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(s.program);
  const c = camera || defaultCamera(model, aspect),
    [, , back] = axes(c.turn),
    mid = g.box.low.map((v, k) => v + g.box.size[k] / 2),
    away = -mid.reduce((n, v, k) => n + (v - c.pos[k]) * back[k], 0),
    far = Math.max(g.reach * 0.01, away + g.reach),
    near = Math.max(g.reach * 0.001, away - g.reach);
  gl.uniformMatrix4fv(u.view, false, cameraMatrix4(c, aspect, Math.min(near, far / 2), far));
  gl.uniform1f(u.dot_, dot || Math.max(1.5, h / 360));
  gl.uniform3f(u.from, ...c.pos);
  gl.uniform1i(u.points, g.points ? 1 : 0);
  gl.uniform1i(u.plain, plain ? 1 : 0);
  gl.uniform3f(u.colour, ...rgb(model.colour));
  gl.uniform1i(u.picture, 0);
  if (!plain) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, s.picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.uniform4f(u.crop, ...crop);
    gl.uniform1i(u.map, MAP[model.map]);
    gl.uniform1i(u.look, LOOK[model.look]);
    gl.uniform1f(u.width, model.width);
    gl.uniform1f(u.phase, beat / model.beats - Math.floor(beat / model.beats));
    gl.uniform1f(u.shade, model.shade);
    gl.uniform3f(u.low, ...g.box.low);
    gl.uniform3f(u.size, ...g.box.size.map((v) => Math.max(v, 1e-6)));
    gl.uniform3f(u.screen, w, h, canvas.height - h);
    gl.uniform1f(u.cover, model.cover || 180);
    gl.uniform3f(u.slice, model.slice?.at || 0, model.slice?.half || 0, model.slice?.overlap || 0);
    if (model.map === 'viewer') {
      const v = viewerCamera(model, eye || model.eye || defaultEye(model));
      gl.uniformMatrix4fv(u.eye, false, cameraMatrix4(v, 1, g.reach * 0.01, g.reach * 100));
    } else gl.uniformMatrix4fv(u.eye, false, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, g.buffer);
  let offset = 0;
  s.a.forEach((id, i) => {
    if (id >= 0) {
      gl.enableVertexAttribArray(id);
      gl.vertexAttribPointer(id, WIDE[i], gl.FLOAT, false, STRIDE * 4, offset * 4);
    }
    offset += WIDE[i];
  });
  gl.drawArrays(g.points ? gl.POINTS : gl.TRIANGLES, 0, g.count);
  return gl.isContextLost() ? null : canvas;
}
export const defaultEye = (model) => {
  const { low, size } = extent(geometryOf(model).points);
  return [0, Math.max(low[1] + size[1] / 2, 0), low[2] + size[2] + Math.hypot(...size) * 2];
};
