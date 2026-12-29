// Draws an output's surfaces (surfaces.js) with WebGL into one opaque canvas:
// the background, then each surface's picture and outline, bottom one first.
// One context is shared by every output on the page.
import { boundsOf, fillGeometry, groupLevel, isPath, outlineOf, pictureMatrix, ribbon, sideLengths, spanCrops } from './surfaces.js';

const FILL_VERTEX = `#version 300 es
in vec2 position; in vec2 unit; out vec2 s;
void main() { s = unit; gl_Position = vec4(position.x * 2.0 - 1.0, 1.0 - position.y * 2.0, 0.0, 1.0); }`;
const FILL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 s; out vec4 result;
uniform sampler2D picture; uniform bool textured; uniform vec4 crop; uniform vec3 mx; uniform vec3 my;
uniform vec3 colour; uniform float opacity; uniform float soft; uniform float radius; uniform int shape;
uniform vec2 size; uniform float bulge; uniform vec2 wrap;
float turn(float v, float a) { return abs(a) < 0.001 ? v : a > 0.0 ? 0.5 + asin(clamp((2.0 * v - 1.0) * sin(a * 0.5), -1.0, 1.0)) / a : 0.5 + tan((2.0 * v - 1.0) * a * 0.5) / (2.0 * tan(a * 0.5)); }
float inside() {
  vec2 half_ = size * 0.5, q = (s - 0.5) * size;
  if (shape == 1) return (1.0 - length(q / half_)) * min(half_.x, half_.y);
  if (shape == 2) { float r = radius * min(size.x, size.y); vec2 d = abs(q) - half_ + r; return r - length(max(d, 0.0)) - min(max(d.x, d.y), 0.0); }
  if (shape == 3) return min(half_.y - q.y, dot(vec2(abs(q.x), q.y + half_.y), normalize(vec2(-size.y, half_.x))));
  if (shape == 4) return 1.0;
  vec2 d = half_ - abs(q);
  return min(d.x, d.y);
}
void main() {
  float d = inside();
  float edge = fwidth(d);
  // Straight sides are cut by the geometry; only shaped or soft edges fade here.
  float a = shape == 4 || (shape == 0 && soft == 0.0) ? 1.0 : smoothstep(0.0, max(soft * min(size.x, size.y), edge), d);
  vec2 u = vec2(turn(s.x, wrap.x), turn(s.y, wrap.y));
  vec2 c = u - 0.5;
  u = 0.5 + c * (1.0 - bulge * (0.5 - 2.0 * dot(c, c)));
  vec4 p = vec4(colour, 1.0);
  if (textured) {
    vec2 t = vec2(dot(mx, vec3(u, 1.0)), dot(my, vec3(u, 1.0)));
    if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) discard;
    p = texture(picture, crop.xy + t * crop.zw);
  }
  result = p * a * opacity;
}`;
const LINE_VERTEX = `#version 300 es
in vec4 node; out vec2 at; out vec2 where;
void main() { at = node.zw; where = node.xy; gl_Position = vec4(node.x * 2.0 - 1.0, 1.0 - node.y * 2.0, 0.0, 1.0); }`;
const LINE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 at; in vec2 where; out vec4 result;
uniform sampler2D picture; uniform bool textured; uniform vec4 crop; uniform vec4 box; uniform vec3 colour;
uniform float opacity; uniform int effect; uniform float phase; uniform float length_;
void main() {
  float a = 1.0;
  if (effect == 1) a = step(at.x, phase);
  if (effect == 2) { float d = fract(phase - at.x); a = d < length_ ? 1.0 - d / length_ : 0.0; }
  if (effect == 3) a = step(fract(at.x / length_ - phase / length_), 0.5);
  if (effect == 4) a = 0.5 + 0.5 * cos(phase * 6.2831853);
  a *= 1.0 - smoothstep(1.0 - fwidth(at.y) * 1.5, 1.0, abs(at.y));
  vec4 p = vec4(colour, 1.0);
  if (textured) p = texture(picture, crop.xy + (where - box.xy) / box.zw * crop.zw);
  result = p * a * opacity;
}`;
const SHAPE = { quad: 0, ellipse: 1, rounded: 2, triangle: 3, path: 4 };
const EFFECT = { solid: 0, draw: 1, runner: 2, dash: 3, pulse: 4 };

let shared = null;
function build(gl, vertex, fragment, uniforms, attributes) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return {
    program,
    u: Object.fromEntries(uniforms.map((n) => [n, gl.getUniformLocation(program, n)])),
    a: Object.fromEntries(attributes.map((n) => [n, gl.getAttribLocation(program, n)])),
  };
}
function context() {
  if (shared && shared.gl.isContextLost()) shared = null;
  if (shared !== null) return shared || null;
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: true });
  if (!gl) {
    shared = false;
    return null;
  }
  try {
    shared = {
      canvas,
      gl,
      fill: build(gl, FILL_VERTEX, FILL_FRAGMENT, ['picture', 'textured', 'crop', 'mx', 'my', 'colour', 'opacity', 'soft', 'radius', 'shape', 'size', 'bulge', 'wrap'], ['position', 'unit']),
      line: build(gl, LINE_VERTEX, LINE_FRAGMENT, ['picture', 'textured', 'crop', 'box', 'colour', 'opacity', 'effect', 'phase', 'length_'], ['node']),
      buffers: new WeakMap(),
      textures: new Map(),
      round: 0,
    };
  } catch (error) {
    console.warn('Surfaces cannot be drawn:', error.message);
    shared = false;
  }
  return shared || null;
}

const buffer = (gl, target, data) => {
  const b = gl.createBuffer();
  gl.bindBuffer(target, b);
  gl.bufferData(target, data, gl.STATIC_DRAW);
  return b;
};
// Surfaces are replaced, never edited in place, so each object keeps its buffers.
function geometry(s, surface, aspect) {
  const { gl } = s;
  let g = s.buffers.get(surface);
  if (g?.aspect === aspect) return g;
  g = { aspect, bounds: boundsOf(isPath(surface) ? outlineOf(surface) : surface.corners) };
  const fill = fillGeometry(surface);
  if (fill) {
    g.position = buffer(gl, gl.ARRAY_BUFFER, new Float32Array(fill.points.flat()));
    g.unit = buffer(gl, gl.ARRAY_BUFFER, new Float32Array(fill.unit.flat()));
    g.index = buffer(gl, gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(fill.index));
    g.count = fill.index.length;
  }
  if (surface.outline?.width) {
    const strip = ribbon(outlineOf(surface), surface.outline.width, surface.shape !== 'line', aspect);
    g.strip = buffer(gl, gl.ARRAY_BUFFER, new Float32Array(strip.flat()));
    g.nodes = strip.length;
  }
  g.size = isPath(surface) ? [(g.bounds.w * aspect) / g.bounds.h, 1] : sideLengths(surface.corners, aspect);
  s.buffers.set(surface, g);
  return g;
}
const sizeOf = (p) => [p.videoWidth || p.naturalWidth || p.width || 0, p.videoHeight || p.naturalHeight || p.height || 0];
// Uploads a picture once per drawing round. Still images are uploaded once.
function texture(s, picture) {
  const { gl } = s;
  let t = s.textures.get(picture);
  if (!t) {
    t = { id: gl.createTexture(), round: -1 };
    gl.bindTexture(gl.TEXTURE_2D, t.id);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    s.textures.set(picture, t);
  }
  gl.bindTexture(gl.TEXTURE_2D, t.id);
  const still = picture instanceof HTMLImageElement;
  if (t.round !== s.round && !(still && t.round >= 0)) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  t.round = s.round;
}
function tidy(s) {
  for (const [picture, t] of s.textures)
    if (s.round - t.round > 600) {
      s.gl.deleteTexture(t.id);
      s.textures.delete(picture);
    }
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// Draws and returns the canvas (its top left w x h), or null without WebGL.
//   master: the program picture. crop: the output's own source region.
//   background: draw the crop behind the surfaces. pictureOf(surface): the
//   media frame for a surface with its own media, or null while it loads.
export function drawSurfaces({ surfaces, groups = {}, master, crop = [0, 0, 1, 1], background = false, w, h, aspect = w / h, beat = 0, pictureOf = () => null, everything = false }) {
  const s = context();
  if (!s) return null;
  const { gl, canvas, fill, line } = s;
  s.round++;
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w);
    canvas.height = Math.max(canvas.height, h);
  }
  gl.viewport(0, canvas.height - h, w, h);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND);
  const attribute = (id, b, n) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.enableVertexAttribArray(id);
    gl.vertexAttribPointer(id, n, gl.FLOAT, false, 0, 0);
  };
  const [mw] = sizeOf(master);
  const spans = spanCrops(surfaces);
  const members = new Map();
  surfaces.forEach((v, i) => v.group && !v.hidden && members.set(v.group, [...(members.get(v.group) || []), i]));

  const drawFill = (v, g, picture, area, level) => {
    gl.useProgram(fill.program);
    gl.uniform1i(fill.u.picture, 0);
    gl.uniform1i(fill.u.textured, picture ? 1 : 0);
    if (picture) {
      texture(s, picture);
      const [pw, ph] = sizeOf(picture);
      const m = pictureMatrix(v.fit, v.view, g.size[0] / g.size[1], Math.abs(pw * area[2]) / (ph * area[3]));
      gl.uniform3f(fill.u.mx, m[0], m[1], m[2]);
      gl.uniform3f(fill.u.my, m[3], m[4], m[5]);
      gl.uniform4f(fill.u.crop, ...area);
    }
    gl.uniform3f(fill.u.colour, ...(v.source?.type === 'colour' ? rgb(v.source.colour) : [0, 0, 0]));
    gl.uniform1f(fill.u.opacity, level);
    gl.uniform1f(fill.u.soft, v.soft || 0);
    gl.uniform1f(fill.u.radius, v.radius ?? 0.15);
    gl.uniform1i(fill.u.shape, SHAPE[v.shape] ?? 0);
    gl.uniform2f(fill.u.size, ...g.size);
    gl.uniform1f(fill.u.bulge, v.bulge || 0);
    gl.uniform2f(fill.u.wrap, ((v.wrap || 0) * Math.PI) / 180, ((v.wrapY || 0) * Math.PI) / 180);
    attribute(fill.a.position, g.position, 2);
    attribute(fill.a.unit, g.unit, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.index);
    gl.drawElements(gl.TRIANGLES, g.count, gl.UNSIGNED_SHORT, 0);
  };
  if (background && mw) {
    gl.blendFunc(gl.ONE, gl.ZERO);
    drawFill(WHOLE, geometry(s, WHOLE, aspect), master, crop, 1);
  }
  surfaces.forEach((v, i) => {
    if (v.hidden) return;
    const peers = members.get(v.group);
    const level = v.opacity * (peers && !everything ? groupLevel(groups[v.group], peers.indexOf(i), peers.length, beat) : 1);
    if (level <= 0.001) return;
    const g = geometry(s, v, aspect);
    gl.blendFunc(gl.ONE, v.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    const own = v.source?.type === 'media' ? pictureOf(v) : null;
    const picture = v.source?.type === 'media' ? own : v.source?.type === 'colour' ? null : master;
    const [ax, ay, aw, ah] = own ? v.crop : (spans.get(i) ?? v.crop);
    // In a mirror, the picture is read from its other side.
    const area = v.mirror ? [ax + aw, ay, -aw, ah] : [ax, ay, aw, ah];
    const ready = v.source?.type === 'colour' || (picture && sizeOf(picture)[0] && (picture.readyState ?? 4) >= 2);
    if (g.count && ready) drawFill(v, g, picture, area, level);
    if (!g.nodes) return;
    const o = v.outline;
    gl.useProgram(line.program);
    const textured = o.picture && ready && picture;
    gl.uniform1i(line.u.picture, 0);
    gl.uniform1i(line.u.textured, textured ? 1 : 0);
    if (textured) {
      texture(s, picture);
      gl.uniform4f(line.u.crop, ...area);
      gl.uniform4f(line.u.box, g.bounds.x, g.bounds.y, g.bounds.w, g.bounds.h);
    }
    gl.uniform3f(line.u.colour, ...rgb(o.colour));
    gl.uniform1f(line.u.opacity, level);
    gl.uniform1i(line.u.effect, everything ? 0 : EFFECT[o.effect]);
    const phase = beat / o.beats;
    gl.uniform1f(line.u.phase, phase - Math.floor(phase));
    gl.uniform1f(line.u.length_, o.length);
    attribute(line.a.node, g.strip, 4);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, g.nodes);
  });
  gl.disable(gl.BLEND);
  if (s.round % 300 === 0) tidy(s);
  return gl.isContextLost() ? null : canvas;
}
const WHOLE = {
  shape: 'quad',
  fit: 'stretch',
  corners: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
};
