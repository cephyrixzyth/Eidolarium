// 3D objects: text and SVG drawings pushed out into solids, simple shapes, and
// GLB, OBJ, STL or PLY models, lit and set moving as a layer.
import { buildForm, copy, targets, validateOptions, withMotion } from './lab-form.js';
import { analyse, cleanModel, extent, makeShape, newModel, packModel, parseModel, unpackModel } from './model3d.js';
import { extrude, nest, packShapes, readSvg, unpackShapes } from './outline.js';
import { FONTS, textShapes, tracePicture } from './outline-canvas.js';
import { color, fileRow, isSvg, textRows } from './vector-lab.js';

const defaults = {
  source: 'text', text: 'LIVE', font: 'system-ui, sans-serif', bold: true, shape: 'ball', art: null, model: null,
  look: 'metal', colorA: '#58d6c9', colorB: '#ff8f5a', depth: 0.2, size: 0.7, turnX: -8, turnY: 0, turnZ: 0, spinX: 0, spinY: 24, spinZ: 0, swing: true,
  arrange: 'one', copies: 8, spacing: 1.2, burst: 0, twist: 0, response: 0.4, line: 1.5,
};
export const limits = {
  depth: [0.01, 2, 0.01], size: [0.05, 3, 0.01], turnX: [-180, 180, 1], turnY: [-180, 180, 1], turnZ: [-180, 180, 1], spinX: [-360, 360, 1], spinY: [-360, 360, 1], spinZ: [-360, 360, 1],
  copies: [2, 60, 1], spacing: [0.2, 4, 0.05], burst: [0, 1, 0.01], twist: [-360, 360, 1], response: [0, 1, 0.01], line: [0.5, 8, 0.1],
};
const SHAPES = { ball: 'Ball', box: 'Box', ring: 'Ring', gem: 'Gem', column: 'Column', knot: 'Knot' };
const choices = {
  source: ['text', 'shape', 'art', 'model'], shape: Object.keys(SHAPES), look: ['clay', 'metal', 'neon', 'glass', 'picture', 'points'], arrange: ['one', 'ring', 'row', 'grid', 'tunnel'], font: Object.keys(FONTS),
};
const motion = targets(
  { size: 'Size', depth: 'Thickness', turnX: 'Tilt', turnY: 'Turn', turnZ: 'Roll', burst: 'Burst apart', twist: 'Twist', spacing: 'Spacing', line: 'Line width' },
  limits,
  defaults,
);
const COLOR = /^#[0-9a-f]{6}$/i;
export function validateSolid(value) {
  const s = validateOptions(value, defaults, limits, choices, ['bold', 'swing']);
  if (typeof (s.text = value.text ?? defaults.text) !== 'string' || s.text.length > 200) throw new Error('Use up to 200 characters.');
  for (const k of ['colorA', 'colorB']) if (!COLOR.test((s[k] = value[k] ?? defaults[k]))) throw new Error('Choose a colour.');
  s.art = value.art ?? null;
  if (s.art) unpackShapes(s.art);
  // The projection models' own check, so a damaged file is refused in one place.
  s.model = value.model ? cleanModel({ ...newModel('file'), file: value.model }).file : null;
  if ((s.source === 'art' && !s.art) || (s.source === 'model' && !s.model)) throw new Error('Choose a file first.');
  return s;
}

function tube(at, around, r, steps = 160, sides = 14) {
  const points = [],
    faces = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * 2 * Math.PI,
      p = at(a),
      q = at(a + 0.01);
    const unit = (v) => v.map((x) => x / (Math.hypot(...v) || 1));
    const cross = (a1, b1) => [a1[1] * b1[2] - a1[2] * b1[1], a1[2] * b1[0] - a1[0] * b1[2], a1[0] * b1[1] - a1[1] * b1[0]];
    const d = unit(q.map((v, k) => v - p[k])),
      n = unit(cross(d, unit(p.map((v, k) => v + around[k])))),
      b = cross(d, n);
    for (let j = 0; j < sides; j++) {
      const c = (j / sides) * 2 * Math.PI;
      points.push(p.map((v, k) => v + r * (Math.cos(c) * n[k] + Math.sin(c) * b[k])));
      const m = (x, y) => (x % steps) * sides + (y % sides);
      faces.push([m(i, j), m(i + 1, j), m(i + 1, j + 1)], [m(i, j), m(i + 1, j + 1), m(i, j + 1)]);
    }
  }
  return { points, faces };
}
export function shapeGeometry(kind) {
  if (kind === 'box') return makeShape('box', [1, 1, 1]);
  if (kind === 'column') return makeShape('cylinder', [0.6, 1, 0.6]);
  if (kind === 'ring') return tube((a) => [Math.cos(a), Math.sin(a), 0], [0, 0, 0.001], 0.32, 96, 20);
  if (kind === 'knot') return tube((a) => [Math.sin(a) + 2 * Math.sin(2 * a), Math.cos(a) - 2 * Math.cos(2 * a), -Math.sin(3 * a)], [0.3, 0.2, 5], 0.42);
  if (kind === 'gem') {
    const g = (1 + Math.sqrt(5)) / 2;
    return {
      points: [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]],
      faces: [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]],
    };
  }
  return makeShape('sphere', [1, 1, 1]);
}
const WIDE = 1.8;
/** Vertices for drawing: position (fitted to 1.8 x 1 x 1, centred), rounded normal, flat normal, distance to each real edge. */
export function meshData(geometry) {
  const { points, faces } = geometry,
    box = extent(points),
    // Wide things, such as words, may be nearly twice as wide as others are high.
    size = Math.max(box.size[0] / WIDE, box.size[1], box.size[2]) || 1,
    mid = box.low.map((v, k) => v + box.size[k] / 2);
  const placed = points.map((p) => p.map((v, k) => (v - mid[k]) / size));
  if (!faces.length) return { data: new Float32Array(placed.flatMap((p) => [...p, 0, 0, 1, 0, 0, 1, 1, 1, 1])), count: placed.length, points: true };
  const a = analyse({ points: placed, faces });
  // Corners of one smooth face share a normal, so balls and tubes look round.
  // Triangles in a file may be wound either way; neighbours are turned to agree.
  const round = new Map(),
    key = (i, v) => a.group[i] + '/' + placed[v].map((x) => Math.round(x * 20000)).join();
  faces.forEach((f, i) => {
    for (const v of f) {
      const k = key(i, v),
        sum = round.get(k) || [0, 0, 0],
        n = a.normals[i],
        flip = sum[0] * n[0] + sum[1] * n[1] + sum[2] * n[2] < 0 ? -1 : 1;
      round.set(k, sum.map((x, c) => x + n[c] * flip));
    }
  });
  const data = new Float32Array(faces.length * 36);
  let at = 0;
  faces.forEach((f, i) => {
    const p = f.map((v) => placed[v]),
      length = (x, y) => Math.hypot(p[x][0] - p[y][0], p[x][1] - p[y][1], p[x][2] - p[y][2]),
      sides = [length(1, 2), length(2, 0), length(0, 1)],
      half = (sides[0] + sides[1] + sides[2]) / 2,
      whole = Math.sqrt(Math.max(0, half * (half - sides[0]) * (half - sides[1]) * (half - sides[2])));
    for (let k = 0; k < 3; k++) {
      let n = round.get(key(i, f[k])),
        flat = a.normals[i];
      const l = Math.hypot(...n) || 1;
      n = n.map((v) => v / l);
      if (n[0] * flat[0] + n[1] * flat[1] + n[2] * flat[2] < 0) n = n.map((v) => -v);
      data.set([...p[k], ...n, ...flat, ...[0, 1, 2].map((e) => (!a.hard[i][e] ? 9 : e === k ? (2 * whole) / (sides[e] || 1) : 0))], at);
      at += 12;
    }
  });
  return { data, count: faces.length * 3, points: false };
}
const cache = new Map();
function dataFor(s) {
  const key = s.source === 'text' ? JSON.stringify([s.text, s.font, s.bold]) : s.source === 'shape' ? s.shape : s.source === 'art' ? JSON.stringify(s.art) : JSON.stringify(s.model);
  if (cache.has(key)) return cache.get(key);
  // Pushed out just as far as the size meshData() fits it to, so Thickness 1 is as deep as the layer is high.
  const solid = (shapes) => {
    const all = extent(shapes.flatMap((l) => l.points.map(([x, y]) => [x, y, 0]))).size;
    return shapes.length ? extrude(nest(shapes.map((l) => l.points)), Math.max(all[0] / WIDE, all[1])) : { points: [], faces: [] };
  };
  const g = s.source === 'text' ? solid(textShapes(s.text, s.font, s.bold)) : s.source === 'shape' ? shapeGeometry(s.shape) : s.source === 'art' ? solid(unpackShapes(s.art).filter((l) => l.closed || l.fill)) : unpackModel(s.model);
  const made = g.points.length ? meshData(g) : null;
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  cache.set(key, made);
  return made;
}

const VERTEX = `#version 300 es
layout(location=0) in vec3 position; layout(location=1) in vec3 normal; layout(location=2) in vec3 flat_; layout(location=3) in vec3 edge;
uniform mat4 view, model; uniform vec3 stretch; uniform float burst, twist, dot_;
out vec3 at, facing, edges; out float high; out vec4 onScreen;
void main() {
  vec3 p = position * stretch, n = normalize(normal / stretch);
  p += normalize(flat_ / stretch) * burst * 0.35;
  float a = twist * position.x, c = cos(a), s = sin(a);
  p.yz = mat2(c, s, -s, c) * p.yz; n.yz = mat2(c, s, -s, c) * n.yz;
  vec4 w = model * vec4(p, 1.0);
  at = w.xyz; facing = mat3(model) * n; edges = edge; high = position.y + 0.5;
  gl_Position = onScreen = view * w; gl_PointSize = dot_;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 at, facing, edges; in float high; in vec4 onScreen; out vec4 result;
uniform vec3 colorA, colorB; uniform int look; uniform float line, eye, bright, tone; uniform bool cloud; uniform sampler2D picture;
vec3 room(vec3 d) {
  // A made-up studio: dark floor, soft ceiling, two long lamps.
  float up = d.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.03, 0.035, 0.05), vec3(0.55, 0.6, 0.7), smoothstep(0.35, 1.0, up));
  c += vec3(1.5) * smoothstep(0.13, 0.02, abs(d.y - 0.55 - 0.15 * d.x)) * smoothstep(-0.2, 0.3, d.z);
  c += vec3(0.4) * max(0.0, d.z) * max(0.0, d.z);
  c += vec3(0.7, 0.75, 0.9) * smoothstep(0.1, 0.02, abs(d.x + 0.7)) * smoothstep(-0.6, 0.6, d.z);
  return c;
}
void main() {
  vec3 color = mix(colorA, colorB, clamp(high, 0.0, 1.0));
  if (tone > 0.0) color = mix(colorA, colorB, tone);
  vec3 toEye = normalize(vec3(0.0, 0.0, eye) - at), n = normalize(facing);
  if (dot(n, toEye) < 0.0) n = -n;
  float rim = pow(1.0 - max(0.0, dot(n, toEye)), 3.0);
  float key = max(0.0, dot(n, normalize(vec3(0.4, 0.7, 0.6)))), fill = max(0.0, dot(n, normalize(vec3(-0.7, 0.1, 0.4))));
  float e = min(edges.x, min(edges.y, edges.z)), near = 1.0 - smoothstep(0.0, line, e / max(fwidth(e), 1e-6));
  if (cloud || look == 5) {
    vec2 q = gl_PointCoord - 0.5;
    if (dot(q, q) > 0.25) discard;
    result = vec4(color * bright * (0.6 + 0.4 * high), 1.0);
  } else if (look == 1) result = vec4((color * room(reflect(-toEye, n)) * 1.5 + color * key * 0.25 + rim * 0.4) * bright, 1.0);
  else if (look == 2) {
    float halo = 1.0 - smoothstep(0.0, line * 6.0, e / max(fwidth(e), 1e-6));
    float a = clamp(near + halo * halo * 0.35 + rim * 0.12, 0.0, 1.0);
    result = vec4(mix(color, vec3(1.0), near * 0.35) * a * bright, a);
  } else if (look == 3) {
    float a = clamp(0.12 + rim * 0.8 + near * 0.3, 0.0, 1.0);
    result = vec4((color * a + room(reflect(-toEye, n)) * 0.35) * bright, a);
  } else if (look == 4) {
    vec2 uv = onScreen.xy / onScreen.w * 0.5 + 0.5 + n.xy * 0.08;
    result = vec4(texture(picture, uv).rgb * (0.45 + 0.75 * key + rim * 0.6) * bright, 1.0);
  } else result = vec4((color * (0.16 + 0.8 * key + 0.25 * fill) + rim * 0.18) * bright, 1.0);
}`;
const LOOKS = { clay: 0, metal: 1, neon: 2, glass: 3, picture: 4, points: 5 };
const EYE = 3.2,
  FOCUS = 2.6;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** Turn (in degrees, about x, then y, then z), size and place as a column matrix. */
export function placed([x, y, z], size, [px, py, pz]) {
  const r = Math.PI / 180,
    [a, b, c] = [x * r, y * r, z * r],
    [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  // Roll · tilt · turn, so a turning object keeps its tilt towards the viewer.
  const m = [
    [cc * cb - sc * sa * sb, sc * cb + cc * sa * sb, -ca * sb],
    [-sc * ca, cc * ca, sa],
    [cc * sb + sc * sa * cb, sc * sb - cc * sa * cb, ca * cb],
  ];
  return [...m.flatMap((column) => [...column.map((v) => v * size), 0]), px, py, pz, 1];
}
/** Where each copy stands: [{ at, size, turn, tone }]. */
export function copiesOf(arrange, copies, spacing, time) {
  if (arrange === 'one') return [{ at: [0, 0, 0], size: 1, turn: 0, tone: 0 }];
  return Array.from({ length: copies }, (_, i) => {
    const k = i / copies,
      tone = Math.max(0.001, i / Math.max(1, copies - 1));
    if (arrange === 'ring') {
      const a = k * 2 * Math.PI + time * 0.2;
      return { at: [Math.cos(a) * spacing, Math.sin(a) * spacing * 0.2, Math.sin(a) * spacing], size: 0.42, turn: k * 360, tone };
    }
    if (arrange === 'row') return { at: [(i - (copies - 1) / 2) * spacing * 0.5, 0, 0], size: 0.45, turn: i * 20, tone };
    if (arrange === 'grid') {
      const across = Math.ceil(Math.sqrt(copies * 1.6)),
        down = Math.ceil(copies / across);
      return { at: [((i % across) - (across - 1) / 2) * spacing * 0.5, ((down - 1) / 2 - Math.floor(i / across)) * spacing * 0.5, 0], size: 0.4, turn: (i % across) * 15 + Math.floor(i / across) * 15, tone };
    }
    // A tunnel: copies come out of the distance, past the viewer.
    const z = (((i + time * 0.6) % copies) + copies) % copies;
    return { at: [0, 0, EYE - 0.2 - (copies - z) * spacing * 0.8], size: 1, turn: i * 24, tone };
  });
}

function player(canvas, initial) {
  let s = initial;
  const surface = document.createElement('canvas'),
    k = Math.min(1, 1920 / Math.max(canvas.width, canvas.height));
  surface.width = Math.max(1, Math.round(canvas.width * k));
  surface.height = Math.max(1, Math.round(canvas.height * k));
  const gl = surface.getContext('webgl2', { alpha: true, antialias: true, depth: true, preserveDrawingBuffer: true });
  if (!gl) throw new Error('3D objects need WebGL 2.');
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('3D objects cannot be drawn: ' + gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const places = new Map(),
    u = (n) => (places.has(n) ? places.get(n) : places.set(n, gl.getUniformLocation(program, n)).get(n));
  const buffer = gl.createBuffer(),
    texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 90, 90, 255]));
  for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
  for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  let mesh = null;
  function load() {
    const next = dataFor(s);
    if (next === mesh) return;
    mesh = next;
    if (!mesh) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 48, i * 12);
    }
  }
  load();
  const out = canvas.getContext('2d');
  return {
    setSettings(next) {
      s = next;
      load();
    },
    render(t, controls, audio, animated = {}, environment = {}) {
      out.clearRect(0, 0, canvas.width, canvas.height);
      if (!mesh) return;
      const v = withMotion(s, motion, animated),
        time = t * (0.4 + 1.2 * controls.motion),
        aspect = surface.width / surface.height;
      gl.viewport(0, 0, surface.width, surface.height);
      gl.clearColor(0, 0, 0, 0);
      gl.enable(gl.DEPTH_TEST);
      const see = s.look === 'neon' || s.look === 'glass';
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.depthMask(!see);
      if (see) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, s.look === 'neon' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      } else gl.disable(gl.BLEND);
      if (s.look === 'picture' && environment.inputCanvas) {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, environment.inputCanvas);
      }
      const near = 0.05,
        far = 120,
        fit = Math.min(1, aspect / 1.6);
      gl.uniformMatrix4fv(u('view'), false, [(FOCUS * fit) / aspect, 0, 0, 0, 0, FOCUS * fit, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, ((far + near) * EYE) / (far - near) + (2 * far * near) / (near - far), EYE]);
      gl.uniform3f(u('stretch'), 1, 1, ['text', 'art'].includes(s.source) ? v.depth : 1);
      gl.uniform1f(u('burst'), v.burst + (audio?.hit || 0) * v.burst * v.response);
      gl.uniform1f(u('twist'), (v.twist * Math.PI) / 180);
      gl.uniform1f(u('dot_'), Math.max(1.5, (surface.height / 360) * v.line));
      gl.uniform3f(u('colorA'), ...rgb(s.colorA));
      gl.uniform3f(u('colorB'), ...rgb(s.colorB));
      gl.uniform1i(u('look'), LOOKS[s.look]);
      gl.uniform1f(u('line'), v.line);
      gl.uniform1f(u('eye'), EYE);
      gl.uniform1f(u('bright'), 0.4 + 1.2 * controls.intensity);
      gl.uniform1i(u('cloud'), mesh.points ? 1 : 0);
      const size = v.size * 1.5 * (0.65 + 0.7 * controls.scale) * (1 + (audio?.bass || 0) * v.response * 0.35);
      const angle = (turn, spin) => turn + (s.swing ? Math.sin((time * spin * Math.PI) / 180) * 35 : (time * spin) % 360);
      for (const c of copiesOf(s.arrange, s.copies, v.spacing, time)) {
        gl.uniformMatrix4fv(u('model'), false, placed([angle(v.turnX, s.spinX), angle(v.turnY, s.spinY) + (s.arrange === 'tunnel' ? 0 : c.turn), angle(v.turnZ, s.spinZ) + (s.arrange === 'tunnel' ? c.turn : 0)], size * c.size, c.at));
        gl.uniform1f(u('tone'), c.tone);
        gl.drawArrays(mesh.points || s.look === 'points' ? gl.POINTS : gl.TRIANGLES, 0, mesh.count);
      }
      if (controls.hue) out.filter = 'hue-rotate(' + controls.hue * 360 + 'deg)';
      out.drawImage(surface, 0, 0, canvas.width, canvas.height);
      out.filter = 'none';
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
function editor(host, initial, onEdit) {
  const form = buildForm(host, initial, validateSolid, onEdit);
  const what = form.group('Object');
  form.select(what, 'source', 'Object', { text: 'Text', shape: 'Simple shape', art: 'An SVG or picture', model: 'A 3D model' });
  textRows(form, what);
  form.select(what, 'shape', 'Shape', SHAPES);
  const shape = what.lastElementChild;
  form.bindings.push((s) => (shape.hidden = s.source !== 'shape'));
  fileRow(form, what, 'Open SVG, picture or 3D model', '.svg,.glb,.gltf,.obj,.stl,.ply,image/*', async (file) => {
    if (isSvg(file)) return { source: 'art', art: packShapes(readSvg(await file.text())) };
    if (/\.(glb|gltf|obj|stl|ply|fbx|dae|blend)$/i.test(file.name)) {
      if (file.size > 60 * 1024 * 1024) throw new Error('Choose a model under 60 MB.');
      const raw = parseModel(file.name, new Uint8Array(await file.arrayBuffer()));
      // Any size will do here: the layer scales it to fit.
      const box = extent(raw.points);
      return { source: 'model', model: packModel(raw, { name: file.name, scale: 1 / (Math.max(...box.size) || 1) }) };
    }
    return { source: 'art', art: await tracePicture(file, 1) };
  });
  form.range(what, 'depth', 'Thickness', limits.depth);
  const depth = what.lastElementChild;
  form.bindings.push((s) => (depth.hidden = !['text', 'art'].includes(s.source)));
  form.range(what, 'size', 'Size', limits.size);
  const look = form.group('Look');
  form.select(look, 'look', 'Material', { clay: 'Matte', metal: 'Metal', neon: 'Glowing edges', glass: 'Glass', picture: 'The layers below', points: 'Points' });
  color(form, look, 'colorA', 'Colour below');
  color(form, look, 'colorB', 'Colour above');
  form.range(look, 'line', 'Edge or point size', limits.line);
  const move = form.group('Movement');
  form.check(move, 'swing', 'Swing to and fro instead of turning round');
  for (const [key, name] of [['spinY', 'Turn, degrees a second'], ['spinX', 'Tilt, degrees a second'], ['spinZ', 'Roll, degrees a second'], ['turnY', 'Turned'], ['turnX', 'Tilted'], ['turnZ', 'Rolled'], ['twist', 'Twist'], ['burst', 'Burst apart'], ['response', 'Moves with the music']]) form.range(move, key, name, limits[key]);
  const many = form.group('Copies');
  form.select(many, 'arrange', 'Arrange', { one: 'One', ring: 'Ring', row: 'Row', grid: 'Grid', tunnel: 'Tunnel' });
  form.range(many, 'copies', 'Copies', limits.copies);
  form.range(many, 'spacing', 'Spacing', limits.spacing);
  form.sync();
  return () => form.dispose();
}
export const solidLab = { id: 'solid', title: '3D objects and text', defaults: () => validateSolid(copy(defaults)), validate: validateSolid, motionTargets: motion, mountEditor: editor, createPlayer: player };
