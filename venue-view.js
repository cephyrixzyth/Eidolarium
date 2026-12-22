// Draws the Plan page's room with WebGL 2 from a plain list of triangles, lines
// and labels (venue-scene.js makes it). It imports nothing, because a client
// snapshot carries this file inside its own page.

const RAD = Math.PI / 180;
const MAX_LENSES = 16;
const STRIDE = 16; // numbers for each corner: place 3, normal 3, uv 2, colour 4, kind, picture, shade, gain

export function viewAxes([pan, tilt, roll = 0]) {
  const [sp, cp, st, ct, sr, cr] = [Math.sin(pan * RAD), Math.cos(pan * RAD), Math.sin(tilt * RAD), Math.cos(tilt * RAD), Math.sin(roll * RAD), Math.cos(roll * RAD)];
  const r = [cp, 0, sp], b = [-sp * ct, -st, cp * ct],
    u = [b[1] * r[2] - b[2] * r[1], b[2] * r[0] - b[0] * r[2], b[0] * r[1] - b[1] * r[0]];
  return [r.map((v, k) => v * cr + u[k] * sr), u.map((v, k) => v * cr - r[k] * sr), b];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// camera: { pos, turn, zoom } with zoom in picture heights, or { pos, turn, tall }
// for a flat view that is `tall` metres high. frame gives right, up and back in
// place of turn (behind a mirror), shift moves the picture like a lens does.
// near keeps the body of whoever looks out of their own view.
export function viewMatrix(camera, aspect, near = camera.near || 0.05, far = 800) {
  const [r, u, b] = camera.frame || viewAxes(camera.turn), t = [r, u, b].map((a) => -dot(a, camera.pos)), [sx, sy] = camera.shift || [0, 0], out = [];
  for (let c = 0; c < 4; c++) {
    const [x, y, z] = c < 3 ? [r[c], u[c], b[c]] : t, w = c < 3 ? 0 : 1;
    if (camera.tall) out.push((2 * x) / camera.tall / aspect, (2 * y) / camera.tall, (-2 * z) / (2 * far), w);
    else out.push((2 * camera.zoom * x) / aspect + 2 * sx * z, 2 * camera.zoom * y + 2 * sy * z, ((far + near) / (near - far)) * z + ((2 * far * near) / (near - far)) * w, -z);
  }
  return out;
}
// Where a point of the room lands in a view, in pixels, or null behind it.
export function viewPoint(camera, p, width, height) {
  const m = viewMatrix(camera, width / height), v = [0, 1, 3].map((k) => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]);
  return v[2] <= 0.01 ? null : [(v[0] / v[2] + 1) * 0.5 * width, (1 - v[1] / v[2]) * 0.5 * height, v[2]];
}
// The ray under a pixel: { from, dir }.
export function viewRay(camera, x, y, width, height) {
  const [r, u, b] = viewAxes(camera.turn), sx = (x / width - 0.5) * (width / height), sy = 0.5 - y / height;
  if (camera.tall) return { from: camera.pos.map((v, k) => v + r[k] * sx * camera.tall + u[k] * sy * camera.tall + b[k] * 400), dir: b.map((v) => -v) };
  return { from: camera.pos, dir: b.map((v, k) => -v + (r[k] * sx + u[k] * sy) / camera.zoom) };
}

const VERTEX = `#version 300 es
in vec3 place, normal; in vec2 uv; in vec4 colour; in vec4 more;
uniform mat4 view;
out vec3 vPlace, vNormal; out vec2 vUv; out vec4 vColour; flat out vec4 vMore;
void main() { vPlace = place; vNormal = normal; vUv = uv; vColour = colour; vMore = more; gl_Position = view * vec4(place, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vPlace, vNormal; in vec2 vUv; in vec4 vColour; flat in vec4 vMore;
uniform vec4 lensAt[${MAX_LENSES}], lensRight[${MAX_LENSES}], lensUp[${MAX_LENSES}], lensAxis[${MAX_LENSES}]; uniform float lensLift[${MAX_LENSES}];
uniform int lenses; uniform float ambient, exposure, blend; uniform vec3 eye;
uniform sampler2D picture0, picture1, picture2, picture3, plate;
out vec4 colour;
vec3 show(vec2 at, float which) {
  vec4 t = which < 0.5 ? texture(picture0, at) : which < 1.5 ? texture(picture1, at) : which < 2.5 ? texture(picture2, at) : texture(picture3, at);
  return pow(t.rgb, vec3(2.2));
}
const vec3 LENS[8] = vec3[8](vec3(.349,.69,1.), vec3(1.,.71,.278), vec3(.494,.847,.494), vec3(1.,.478,.612), vec3(.702,.549,1.), vec3(.31,.839,.784), vec3(.949,.89,.357), vec3(1.,.561,.31));
vec3 film(vec3 nits) { return pow(1.0 - exp(-nits * exposure / 70.0), vec3(1.0 / 2.2)); }
int found = 0, first = 0;
float light(vec3 n, int shade, bool both) {
  float sum = 0.0, most = 0.0;
  for (int i = 0; i < ${MAX_LENSES}; i++) {
    if (i >= lenses) break;
    if (((shade >> i) & 1) == 1 || lensAt[i].w <= 0.0) continue;
    vec3 d = vPlace - lensAt[i].xyz; float z = dot(d, lensAxis[i].xyz);
    if (z <= 0.0) continue;
    float ratio = lensRight[i].w, aspect = lensUp[i].w;
    vec2 at = vec2(0.5 + dot(d, lensRight[i].xyz) / z * ratio - lensAxis[i].w, 0.5 - dot(d, lensUp[i].xyz) / z * ratio * aspect + lensLift[i]);
    if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) continue;
    float facing = -dot(d, n); if (both) facing = abs(facing);
    if (facing <= 0.0) continue;
    float lux = lensAt[i].w * ratio * ratio * aspect * facing / (z * z * z);
    found++; sum += lux; if (lux > most) { most = lux; first = i; }
  }
  return mix(sum, most, blend);
}
void main() {
  int kind = int(vMore.x + 0.5);
  vec3 n = normalize(vNormal + vec3(0.0, 1e-6, 0.0));
  float form = 0.55 + 0.45 * abs(dot(n, normalize(eye - vPlace)));
  if (kind == 0) colour = vec4(vColour.rgb * form, vColour.a);
  else if (kind == 1 || kind == 4) {
    // A surface: room light, projectors, and the show's picture on counted ones.
    float lux = light(n, int(vMore.z + 0.5), kind == 4);
    vec3 pic = vMore.y >= 0.0 ? show(vUv, vMore.y) + 0.002 : vec3(1.0);
    colour = vec4(film((pic * lux + ambient * form) * vMore.w / 3.14159 * vColour.rgb), 1.0);
  } else if (kind == 2) colour = vec4(film(show(vUv, vMore.y) * vMore.w + ambient * 0.02), 1.0);
  else if (kind == 5) { vec4 t = texture(plate, vUv); colour = vec4(t.rgb, t.a * vColour.a); }
  else if (kind >= 6) {
    light(n, int(vMore.z + 0.5), vMore.y > 0.5);
    vec3 c = found == 0 ? vec3(0.19, 0.205, 0.235) : kind == 6 ? vColour.rgb
      : kind == 7 ? LENS[first % 8] : found == 1 ? vec3(0.24, 0.436, 0.84) : found == 2 ? vec3(0.886, 0.694, 0.235) : vec3(0.847, 0.314, 0.247);
    colour = vec4(c * (0.85 + 0.15 * form), 1.0);
  } else colour = vec4(vColour.rgb * (0.85 + 0.15 * form), vColour.a);
}`;

const toBytes = (a) => {
  let s = '';
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
const fromBytes = (t) => new Float32Array(Uint8Array.from(atob(t), (c) => c.charCodeAt(0)).buffer);
export const packList = (list) => ({ ...list, solid: toBytes(list.solid), lines: toBytes(list.lines), glass: toBytes(list.glass) });
export const unpackList = (list) => ({ ...list, solid: fromBytes(list.solid), lines: fromBytes(list.lines), glass: fromBytes(list.glass) });

export function createRoomView(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: false });
  if (!gl) throw new Error('This browser cannot draw the room: it has no WebGL 2.');
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    gl.attachShader(program, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error('Room view: ' + gl.getShaderInfoLog(s));
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const at = (name) => gl.getUniformLocation(program, name);
  const buffers = Object.fromEntries(['solid', 'lines', 'glass'].map((k) => [k, { buffer: gl.createBuffer(), count: 0 }]));
  const fields = [['place', 3, 0], ['normal', 3, 3], ['uv', 2, 6], ['colour', 4, 8], ['more', 4, 12]].map(([n, size, from]) => [gl.getAttribLocation(program, n), size, from]);
  const texture = (unit) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([200, 200, 200, 255]));
    return t;
  };
  const pictures = [0, 1, 2, 3].map(texture), plate = texture(4);
  ['picture0', 'picture1', 'picture2', 'picture3', 'plate'].forEach((n, i) => gl.uniform1i(at(n), i));
  let list = null, target = null, plateSrc = null;

  function setList(next) {
    list = next;
    for (const k of Object.keys(buffers)) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[k].buffer);
      gl.bufferData(gl.ARRAY_BUFFER, next[k], gl.DYNAMIC_DRAW);
      buffers[k].count = next[k].length / STRIDE;
    }
    gl.uniform1i(at('lenses'), next.lenses.length);
    if (next.lenses.length) {
      const all = (get) => new Float32Array(next.lenses.flatMap(get));
      gl.uniform4fv(at('lensAt'), all((l) => [...l.pos, l.lumens]));
      gl.uniform4fv(at('lensRight'), all((l) => [...l.right, l.ratio]));
      gl.uniform4fv(at('lensUp'), all((l) => [...l.up, l.aspect]));
      gl.uniform4fv(at('lensAxis'), all((l) => [...l.axis, l.sx]));
      gl.uniform1fv(at('lensLift'), all((l) => [l.sy]));
    }
    gl.uniform1f(at('ambient'), next.ambient);
    gl.uniform1f(at('exposure'), next.exposure);
    gl.uniform1f(at('blend'), next.blend ? 1 : 0);
  }
  function setPicture(index, source) {
    gl.activeTexture(gl.TEXTURE0 + index);
    gl.bindTexture(gl.TEXTURE_2D, pictures[index]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch {}
  }
  // The floor plan's picture; resolves when it can be drawn.
  async function setPlate(src) {
    if (src === plateSrc) return;
    plateSrc = src;
    if (!src) return;
    const image = new Image();
    image.src = src;
    await image.decode();
    if (src !== plateSrc) return;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, plate);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  }
  function pass(k, mode) {
    const { buffer, count } = buffers[k];
    if (!count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [place, size, from] of fields)
      if (place >= 0) {
        gl.enableVertexAttribArray(place);
        gl.vertexAttribPointer(place, size, gl.FLOAT, false, STRIDE * 4, from * 4);
      }
    gl.drawArrays(mode, 0, count);
  }
  function draw(camera, { width = canvas.width, height = canvas.height } = {}) {
    if (!list || gl.isContextLost()) return;
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(...list.sky, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(at('view'), false, new Float32Array(viewMatrix(camera, width / height)));
    gl.uniform3fv(at('eye'), camera.pos);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    pass('solid', gl.TRIANGLES);
    pass('lines', gl.LINES);
    // Light in haze adds up and hides nothing.
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    pass('glass', gl.TRIANGLES);
    gl.depthMask(true);
  }
  // What a camera standing in the room sees, for a screen that shows it.
  function drawInto(index, camera) {
    const [w, h] = [640, 360];
    if (!target) {
      target = { frame: gl.createFramebuffer(), depth: gl.createRenderbuffer(), colour: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, target.colour);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.colour, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
    draw(camera, { width: w, height: h });
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Rows come out bottom first; pictures are kept top first.
    gl.activeTexture(gl.TEXTURE0 + index);
    gl.bindTexture(gl.TEXTURE_2D, pictures[index]);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  return { setList, setPicture, setPlate, draw, drawInto, get list() { return list; }, lost: () => gl.isContextLost(), dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}

export function drawLabels(ctx, camera, labels, width, height, scale = 1) {
  ctx.font = 12 * scale + 'px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const l of labels) {
    const p = viewPoint(camera, l.at, width, height);
    if (!p || p[0] < 0 || p[1] < 0 || p[0] > width || p[1] > height) continue;
    const w = ctx.measureText(l.text).width + 10 * scale;
    ctx.fillStyle = 'rgba(12, 14, 18, .78)';
    ctx.fillRect(p[0] - w / 2, p[1] - 9 * scale, w, 18 * scale);
    ctx.fillStyle = l.colour || '#e8eaf0';
    ctx.fillText(l.text, p[0], p[1]);
  }
}

// Turning round a point and walking, for the page and for snapshots. state is
// { target, turn, far, walk: null | [x, y, z], tall, focal }.
export const orbitCamera = (s) => {
  const zoom = (s.focal || 28) / 20.25;
  if (s.walk) return { pos: s.walk, turn: s.turn, zoom, near: 0.35 };
  const b = viewAxes(s.turn)[2];
  return { pos: s.target.map((v, k) => v + b[k] * s.far), turn: s.turn, zoom, ...(s.flat && { tall: s.far / zoom }) };
};
export function steerRoom(element, state, changed, { grab = () => false } = {}) {
  let last = null;
  const touches = new Map();
  element.addEventListener('contextmenu', (e) => e.preventDefault());
  element.addEventListener('pointerdown', (e) => {
    element.focus({ preventScroll: true });
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (e.button === 0 && touches.size === 1 && !e.altKey && grab(e)) return;
    element.setPointerCapture(e.pointerId);
    last = { x: e.clientX, y: e.clientY, slide: e.button !== 0 || e.shiftKey, gap: 0 };
  });
  element.addEventListener('pointermove', (e) => {
    if (!last || !touches.has(e.pointerId)) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (touches.size === 2) {
      const [a, b] = [...touches.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (last.gap) state.far = Math.min(500, Math.max(0.3, (state.far * last.gap) / gap));
      last.gap = gap;
      return changed();
    }
    const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
    [last.x, last.y] = [e.clientX, e.clientY];
    if (last.slide && !state.walk) {
      const [r, u] = viewAxes(state.turn), k = (state.far / element.clientHeight) * 0.8;
      state.target = state.target.map((v, i) => v - r[i] * dx * k + u[i] * dy * k);
    } else {
      const k = state.walk ? -0.18 : 0.35;
      state.turn = [state.turn[0] - dx * k, Math.min(89.9, Math.max(-89.9, state.turn[1] - dy * k)), 0];
      state.flat = false;
    }
    changed();
  });
  for (const name of ['pointerup', 'pointercancel'])
    element.addEventListener(name, (e) => {
      touches.delete(e.pointerId);
      if (!touches.size) last = null;
      else if (last) last.gap = 0;
    });
  element.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (state.walk) state.focal = Math.min(200, Math.max(12, (state.focal || 28) * (e.deltaY > 0 ? 0.95 : 1.05)));
      else state.far = Math.min(500, Math.max(0.3, state.far * (e.deltaY > 0 ? 1.1 : 1 / 1.1)));
      changed();
    },
    { passive: false },
  );
  // W A S D walk, Q and E go down and up; Shift is faster.
  const held = new Set();
  let timer = 0, before = 0;
  const KEYS = { KeyW: [0, -1, 0], KeyS: [0, 1, 0], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyQ: [0, 0, -1], KeyE: [0, 0, 1] };
  const step = (now) => {
    timer = 0;
    if (!held.size) return;
    const far = Math.min(0.1, (now - before) / 1000) * (held.has('shift') ? 5 : 1.6), pan = state.turn[0] * RAD;
    before = now;
    let [x, z, y] = [0, 0, 0];
    for (const k of held) if (KEYS[k]) [x, z, y] = [x + KEYS[k][0], z + KEYS[k][1], y + KEYS[k][2]];
    const move = [x * Math.cos(pan) - z * -Math.sin(pan), y, x * Math.sin(pan) + z * Math.cos(pan)].map((v) => v * far);
    const key = state.walk ? 'walk' : 'target';
    state[key] = state[key].map((v, i) => v + move[i]);
    changed();
    timer = requestAnimationFrame(step);
  };
  element.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !KEYS[e.code]) return;
    e.preventDefault();
    e.stopPropagation();
    held.add(e.code);
    if (e.shiftKey) held.add('shift');
    else held.delete('shift');
    if (!timer) {
      before = performance.now();
      timer = requestAnimationFrame(step);
    }
  });
  element.addEventListener('keyup', (e) => {
    held.delete(e.code);
    if (![...held].some((k) => KEYS[k])) held.clear();
  });
  element.addEventListener('blur', () => held.clear());
}
