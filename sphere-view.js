// Looks around inside 360 and fisheye pictures: a flat view of an all-round
// photo or video, with pan, tilt, roll and angle of view.
export const LENSES = [
  ['flat', 'Ordinary picture'],
  ['equirect', '360 (2:1 panorama)'],
  ['fisheye', 'Fisheye, 180°'],
  ['domemaster', 'Domemaster (zenith in the middle)'],
];
const RAD = Math.PI / 180;
// The direction (right, up, forward) seen at a point of the flat view,
// and where that direction is in the all-round picture. The shader does the same.
export function lookThrough([u, v], { lookPan = 0, lookTilt = 0, lookRoll = 0, lookAngle = 90 }, aspect) {
  const k = Math.tan((lookAngle * RAD) / 2);
  let [x, y, z] = [(u * 2 - 1) * k, ((1 - v * 2) * k) / aspect, 1];
  const turn = (a, b, deg) => [a * Math.cos(deg * RAD) - b * Math.sin(deg * RAD), a * Math.sin(deg * RAD) + b * Math.cos(deg * RAD)];
  [x, y] = turn(x, y, -lookRoll);
  [z, y] = turn(z, y, lookTilt);
  [z, x] = turn(z, x, lookPan);
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}
export function placeOn(lens, [x, y, z]) {
  if (lens === 'equirect') return [Math.atan2(x, z) / (2 * Math.PI) + 0.5, 0.5 - Math.asin(y) / Math.PI];
  if (lens === 'fisheye') {
    const r = Math.acos(z) / Math.PI,
      f = Math.hypot(x, y) || 1;
    return r > 0.5 ? null : [0.5 + (x / f) * r, 0.5 - (y / f) * r];
  }
  const r = Math.acos(y) / Math.PI,
    f = Math.hypot(x, z) || 1;
  return r > 0.5 ? null : [0.5 + (x / f) * r, 0.5 + (z / f) * r];
}

const VERTEX = `#version 300 es
in vec2 p; out vec2 at; void main() { at = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at; out vec4 result; uniform sampler2D picture; uniform int lens; uniform vec3 look; uniform float k; uniform float aspect; uniform float square;
vec2 turn(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }
void main() {
  vec3 d = vec3((at.x * 2.0 - 1.0) * k, (at.y * 2.0 - 1.0) * k / aspect, 1.0);
  d.xy = turn(d.xy, -look.z); d.zy = turn(d.zy, look.y); d.zx = turn(d.zx, look.x);
  d = normalize(d);
  vec2 t; float r = 0.0;
  if (lens == 1) t = vec2(atan(d.x, d.z) / 6.2831853 + 0.5, 0.5 - asin(d.y) / 3.14159265);
  else {
    vec2 f = lens == 2 ? vec2(d.x, -d.y) : d.xz;
    r = acos(clamp(lens == 2 ? d.z : d.y, -1.0, 1.0)) / 3.14159265;
    t = f / max(length(f), 1e-6) * r;
    // The circle fills the shorter side of a picture that is not square.
    t = 0.5 + t * vec2(min(1.0, 1.0 / square), min(1.0, square));
  }
  result = r > 0.5 ? vec4(0.0) : texture(picture, t);
}`;
let shared = null;
function context() {
  if (shared && shared.gl.isContextLost()) shared = null;
  if (shared !== null) return shared || null;
  shared = false;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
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
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.useProgram(program);
  shared = { canvas, gl, u: Object.fromEntries(['lens', 'look', 'k', 'aspect', 'square'].map((n) => [n, gl.getUniformLocation(program, n)])) };
  return shared;
}
// Draws the view into a shared canvas of w x h, to be copied straight away.
// Without WebGL the picture is returned as it is.
export function sphereView(source, s, w, h) {
  const c = context(),
    sw = source.videoWidth || source.naturalWidth || source.width,
    sh = source.videoHeight || source.naturalHeight || source.height;
  if (!c || !sw || !sh) return source;
  const { gl, canvas, u } = c;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  gl.viewport(0, 0, w, h);
  const most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (sw > most || sh > most) return source;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.uniform1i(u.lens, { equirect: 1, fisheye: 2, domemaster: 3 }[s.lens]);
  gl.uniform3f(u.look, s.lookPan * RAD, s.lookTilt * RAD, s.lookRoll * RAD);
  gl.uniform1f(u.k, Math.tan((s.lookAngle * RAD) / 2));
  gl.uniform1f(u.aspect, w / h);
  gl.uniform1f(u.square, sw / sh);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return canvas;
}
