import { createXrIntents, handOf, HANDS } from './xr-intents.js';
import {
  CONTROLS_HALF_HEIGHT, CONTROLS_HALF_WIDTH, CONTROLS_SIZE, controlsKey, controlsTarget, cueSlotAt, drawControls,
  scrollTo, sliderValue,
} from './xr-controls.js';
import { eyePart } from './stereo-view.js';
import { createGripPinch, fingertips, jointPoints } from './xr-hands.js';
import {
  boardPoint, draggedPoint, drawMapBoard, MAP_HALF_HEIGHT, MAP_HALF_WIDTH, MAP_SIZE, mapKey, mapTarget, stepShape, tracePoint,
} from './xr-map-board.js';
import {
  aimOf, apply, besidePanel, clockwise, litWall, MAX_ROOM_WALLS, nearestHandle, originOf, panelFromAnchor, panelOnSurface,
  panelToAnchor, planeOfHit, planeOfPanel, rayOnPlane, readRoom, unapply, writeRoom,
} from './xr-room.js';

const PANEL_Z = -2.2;
const HALF_WIDTH = 0.95;
const TOOLBAR_HEIGHT = 0.13;
const TOOLS = ['Back', 'Go', 'Size', 'Center', 'Exit'];
const SIZES = [1, 0.78, 1.22];
const SMALLEST = 0.35;
const LARGEST = 4;
const FLOAT_DISTANCE = 1.8; // metres ahead when a panel is placed on nothing
const HAND_COLORS = { left: [0.65, 0.92, 1], right: [1, 0.78, 0.4] };

// Asked for, never required: a device without one keeps everything else.
const FEATURES = {
  'immersive-vr': ['hand-tracking'],
  'immersive-ar': ['hand-tracking', 'hit-test', 'anchors'],
};

export const homePanel = () => ({ x: 0, y: 0, z: PANEL_Z, yaw: 0 });

// The control panel starts to the right of the largest program size, turned
// to face the viewer.
export function homeControls() {
  const x = HALF_WIDTH * 1.22 + 0.06 + CONTROLS_HALF_WIDTH;
  return { x, y: 0, z: PANEL_Z, yaw: Math.atan2(-x, -PANEL_Z) };
}

// The world point at uv on a panel, the inverse of panelHit.
export function panelPoint(panel, halfWidth, halfHeight, [u, v]) {
  const lx = (u * 2 - 1) * halfWidth, ly = (v * 2 - 1) * halfHeight;
  const c = Math.cos(panel.yaw), s = Math.sin(panel.yaw);
  return [panel.x + c * lx, panel.y + ly, panel.z - s * lx];
}

// The buttons this session can use: Place needs a real room, Map a studio with
// projection mapping.
export const toolsFor = (ar, mapping) => [...TOOLS.slice(0, 4), ...(ar ? ['Place'] : []), ...(mapping ? ['Map'] : []), 'Exit'];

export function panelTarget([x, y], tools = TOOLS) {
  return y < TOOLBAR_HEIGHT
    ? { tool: tools[Math.min(tools.length - 1, Math.floor(x * tools.length))] }
    : { macros: [x, (y - TOOLBAR_HEIGHT) / (1 - TOOLBAR_HEIGHT)] };
}

// A target ray points down its own -Z axis. Returns where it meets the panel
// (uv in [0, 1], local offset from the panel centre in metres, ray distance),
// or null when it points away or misses.
export function panelHit(matrix, panel, halfWidth, halfHeight) {
  const c = Math.cos(panel.yaw), s = Math.sin(panel.yaw);
  const ox = matrix[12] - panel.x, oy = matrix[13] - panel.y, oz = matrix[14] - panel.z;
  const dx = -matrix[8], dy = -matrix[9], dz = -matrix[10];
  const lox = c * ox - s * oz, loz = s * ox + c * oz;
  const ldx = c * dx - s * dz, ldz = s * dx + c * dz;
  if (Math.abs(ldz) < 0.0001) return null;
  const distance = -loz / ldz;
  if (distance < 0) return null;
  const lx = lox + ldx * distance, ly = oy + dy * distance;
  const x = lx / halfWidth, y = ly / halfHeight;
  if (Math.abs(x) > 1 || Math.abs(y) > 1) return null;
  return { uv: [(x + 1) / 2, (y + 1) / 2], local: [lx, ly], distance };
}

export function stageCoordinates(matrix, halfWidth, halfHeight) {
  return panelHit(matrix, homePanel(), halfWidth, halfHeight)?.uv ?? null;
}

// Laser grab: the grabbed point stays on the ray at the distance it was
// picked up, and the panel turns about its vertical axis to face the ray's
// origin, so it can be carried around the viewer without tilting.
export function grabbedPanel(matrix, grab) {
  const px = matrix[12] - matrix[8] * grab.distance;
  const py = matrix[13] - matrix[9] * grab.distance;
  const pz = matrix[14] - matrix[10] * grab.distance;
  const tx = matrix[12] - px, tz = matrix[14] - pz;
  const yaw = Math.hypot(tx, tz) < 0.0001 ? grab.yaw : Math.atan2(tx, tz);
  const [lx, ly] = grab.local;
  return { x: px - Math.cos(yaw) * lx, y: py - ly, z: pz + Math.sin(yaw) * lx, yaw };
}

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

// Points and flat strips in the room: the lit wall, its handles, hands and rays.
function startMarks(gl) {
  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, `
    attribute vec3 place;
    uniform mat4 projection, view;
    uniform float radius, viewHeight;
    void main() {
      gl_Position = projection * view * vec4(place, 1.);
      gl_PointSize = max(3., radius * viewHeight * projection[1][1] / max(gl_Position.w, .05));
    }`);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform vec3 color;
    uniform float round;
    void main() {
      if (round > .5 && distance(gl_PointCoord, vec2(.5)) > .5) discard;
      gl_FragColor = vec4(color, 1.);
    }`);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const buffer = gl.createBuffer();
  const place = gl.getAttribLocation(program, 'place');
  const at = Object.fromEntries(['projection', 'view', 'radius', 'viewHeight', 'color', 'round'].map((name) => [name, gl.getUniformLocation(program, name)]));
  // marks: [{ points | strip: [[x, y, z]], color, radius }]
  return {
    draw(layer, pose, marks) {
      if (!marks.length) return;
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);
      for (const mark of marks) {
        const list = mark.points ?? mark.strip;
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(list.flat()), gl.DYNAMIC_DRAW);
        gl.uniform3fv(at.color, mark.color);
        gl.uniform1f(at.radius, mark.radius ?? 0);
        gl.uniform1f(at.round, mark.points ? 1 : 0);
        for (const eye of pose.views) {
          const area = layer.getViewport(eye);
          gl.viewport(area.x, area.y, area.width, area.height);
          gl.uniform1f(at.viewHeight, area.height);
          gl.uniformMatrix4fv(at.projection, false, eye.projectionMatrix);
          gl.uniformMatrix4fv(at.view, false, eye.transform.inverse.matrix);
          gl.drawArrays(mark.points ? gl.POINTS : gl.TRIANGLES, 0, list.length);
        }
      }
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}

// Line segments as flat strips turned to the viewer, because WebGL lines are a
// pixel wide.
export function ribbons(points, closed, width, viewer) {
  const out = [];
  const count = points.length - (closed ? 0 : 1);
  for (let i = 0; i < count; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const d = a.map((v, k) => b[k] - v), e = a.map((v, k) => viewer[k] - v);
    const side = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
    const size = Math.hypot(...side);
    if (size < 1e-9) continue;
    const s = side.map((v) => (v / size) * (width / 2));
    const [p, q, t, u] = [[a, 1], [a, -1], [b, 1], [b, -1]].map(([c, k]) => c.map((v, n) => v + s[n] * k));
    out.push(p, q, t, t, q, u);
  }
  return out;
}

function startRenderer(gl, tools) {
  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, `
    attribute vec2 corner;
    uniform mat4 projection, view;
    uniform vec2 halfSize;
    uniform vec4 placement;
    varying vec2 uv;
    void main() {
      uv = corner * .5 + .5;
      vec2 local = corner * halfSize;
      float c = cos(placement.w), s = sin(placement.w);
      vec3 world = placement.xyz + vec3(c * local.x, local.y, -s * local.x);
      gl_Position = projection * view * vec4(world, 1.);
    }`);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform sampler2D artwork;
    uniform sampler2D toolbar;
    uniform vec4 cursors[2];
    uniform vec3 cursorColors[2];
    uniform float hoverTool, toolCount;
    uniform float grabbed;
    uniform float barHeight;
    uniform vec4 part;
    varying vec2 uv;
    void main() {
      bool bar = uv.y < barHeight;
      vec4 color = bar
        ? texture2D(toolbar, vec2(uv.x, 1. - uv.y / max(barHeight, .001)))
        : texture2D(artwork, part.xy + part.zw * vec2(uv.x, (1. - uv.y) / (1. - barHeight)));
      if (bar && floor(uv.x * toolCount) == hoverTool) color.rgb = mix(color.rgb, vec3(.42, .6, .82), .45);
      for (int i = 0; i < 2; i++) {
        float radius = cursors[i].z > .5 ? .014 : .008;
        float mark = 1. - smoothstep(radius - .003, radius, distance(uv, cursors[i].xy));
        color.rgb = mix(color.rgb, cursorColors[i], mark * cursors[i].w);
      }
      float edge = min(min(uv.x, 1. - uv.x), min(uv.y, 1. - uv.y));
      color.rgb = mix(color.rgb, vec3(1., .78, .4), grabbed * (1. - step(.006, edge)));
      gl_FragColor = vec4(color.rgb, 1.);
    }`);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  function makeTexture(unit, name) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
    return texture;
  }
  const toolbar = makeTexture(1, 'toolbar');
  const texture = makeTexture(0, 'artwork');
  const textures = new Map();
  const labels = document.createElement('canvas');
  labels.width = tools.length * 120;
  labels.height = 76;
  const pen = labels.getContext('2d');
  pen.font = '600 28px system-ui';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  tools.forEach((name, i) => {
    pen.fillStyle = i % 2 ? '#263244' : '#182434';
    pen.fillRect(i * 120, 0, 120, 76);
    pen.fillStyle = '#eef7ff';
    pen.fillText(name, i * 120 + 60, 38);
  });
  gl.activeTexture(gl.TEXTURE1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, labels);
  gl.activeTexture(gl.TEXTURE0);
  const projection = gl.getUniformLocation(program, 'projection');
  const view = gl.getUniformLocation(program, 'view');
  const halfSize = gl.getUniformLocation(program, 'halfSize');
  const placement = gl.getUniformLocation(program, 'placement');
  const cursorSlots = gl.getUniformLocation(program, 'cursors');
  const cursorColors = gl.getUniformLocation(program, 'cursorColors');
  const hoverTool = gl.getUniformLocation(program, 'hoverTool');
  const grabbed = gl.getUniformLocation(program, 'grabbed');
  const barHeight = gl.getUniformLocation(program, 'barHeight');
  const part = gl.getUniformLocation(program, 'part');
  let around = null; // made when it is asked for
  gl.uniform1f(gl.getUniformLocation(program, 'toolCount'), tools.length);
  gl.uniform3fv(cursorColors, HANDS.flatMap((hand) => HAND_COLORS[hand]));
  const marks = startMarks(gl);
  return {
    // behind and front: marks drawn before and after the panels (startMarks).
    // quads: [{ key, source, fresh, panel, width, height, toolbar, cursors, grabbed }]
    // The program quad (key 'program') shows the toolbar; any other quad is a
    // plain textured panel whose texture is only re-sent when fresh is set.
    // look: how the program is shown (xrView).
    render(layer, pose, quads, transparent, behind = [], front = [], look = xrView('')) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.clearColor(0, 0, 0, transparent ? 0 : 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const all = look.round && quads.find((quad) => quad.key === 'program');
      if (all) {
        around ||= startRound(gl);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, all.source);
        all.fresh = false;
        around.draw(layer, pose, look, corners);
      }
      marks.draw(layer, pose, behind);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      for (const quad of quads) {
        let own = quad.key === 'program' ? texture : textures.get(quad.key);
        const created = !own;
        if (created) textures.set(quad.key, (own = gl.createTexture()));
        gl.bindTexture(gl.TEXTURE_2D, own);
        if (created) {
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        }
        if (created || quad.fresh !== false)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, quad.source);
        gl.uniform2f(halfSize, quad.width, quad.height);
        gl.uniform1f(barHeight, quad.toolbar ? TOOLBAR_HEIGHT : 0);
        const slots = new Float32Array(8);
        let hover = -1;
        for (const mark of quad.cursors) {
          const i = HANDS.indexOf(mark.hand) * 4;
          if (slots[i + 3]) continue;
          slots.set([mark.at[0], mark.at[1], mark.active ? 1 : 0, 1], i);
          if (quad.toolbar && mark.tool && hover < 0) hover = tools.indexOf(mark.tool);
        }
        gl.uniform4fv(cursorSlots, slots);
        gl.uniform1f(hoverTool, hover);
        gl.uniform1f(grabbed, quad.grabbed ? 1 : 0);
        const { x, y, z, yaw } = quad.panel;
        gl.uniform4f(placement, x, y, z, yaw);
        for (const eye of pose.views) {
          const area = layer.getViewport(eye);
          gl.viewport(area.x, area.y, area.width, area.height);
          gl.uniformMatrix4fv(projection, false, eye.projectionMatrix);
          gl.uniformMatrix4fv(view, false, eye.transform.inverse.matrix);
          gl.uniform4f(part, ...eyePart(quad.key === 'program' ? look.packing : 'mono', eye.eye === 'right' ? 1 : 0));
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }
      marks.draw(layer, pose, front);
    },
    dispose() {
      marks.dispose();
      around?.dispose();
      gl.deleteTexture(texture);
      gl.deleteTexture(toolbar);
      for (const own of textures.values()) gl.deleteTexture(own);
      gl.deleteBuffer(corners);
      gl.deleteProgram(program);
    },
  };
}

const XR_VIEW_KEY = 'eidolarium.xr-view.v1';
// How the program is shown in a headset: [id, label, how both eyes are packed, how far round it goes].
export const XR_VIEWS = [
  ['panel', 'On a screen in front of you', 'mono', 0],
  ['panel-sbs', 'On a 3D screen, eyes side by side', 'sbs', 0],
  ['panel-tb', 'On a 3D screen, eyes over and under', 'tb', 0],
  ['360', 'All around you (360 panorama)', 'mono', 1],
  ['360-sbs', 'All around you in 3D, side by side', 'sbs', 1],
  ['360-tb', 'All around you in 3D, over and under', 'tb', 1],
  ['180', 'Half around you (180)', 'mono', 0.5],
  ['180-sbs', 'Half around you in 3D, side by side', 'sbs', 0.5],
];
export const xrView = (id) => {
  const [, , packing, round] = XR_VIEWS.find(([v]) => v === id) || XR_VIEWS[0];
  return { packing, round };
};
/** Where a viewing direction lands in a panorama that goes `round` (1 all, 0.5 half) the viewer, or null. */
export function roundPlace([x, y, z], round) {
  const n = Math.hypot(x, y, z),
    u = Math.atan2(x, -z) / (2 * Math.PI * round) + 0.5;
  return u < 0 || u > 1 ? null : [u, 0.5 - Math.asin(y / n) / Math.PI];
}
// Draws the program all around the viewer: for each pixel, which way it looks.
function startRound(gl) {
  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, `
    attribute vec2 corner;
    uniform vec4 lens;
    uniform mat3 turn;
    varying vec3 way;
    void main() {
      way = turn * vec3((corner + lens.zw) / lens.xy, -1.);
      gl_Position = vec4(corner, 0., 1.);
    }`);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, `
    precision highp float;
    uniform sampler2D artwork;
    uniform vec4 part;
    uniform float round;
    varying vec3 way;
    void main() {
      vec3 d = normalize(way);
      vec2 at = vec2(atan(d.x, -d.z) / (6.2831853 * round) + .5, .5 - asin(clamp(d.y, -1., 1.)) / 3.14159265);
      if (at.x < 0. || at.x > 1.) discard;
      gl_FragColor = vec4(texture2D(artwork, part.xy + at * part.zw).rgb, 1.);
    }`);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const at = Object.fromEntries(['lens', 'turn', 'part', 'round', 'artwork'].map((name) => [name, gl.getUniformLocation(program, name)])),
    corner = gl.getAttribLocation(program, 'corner');
  return {
    draw(layer, pose, { packing, round }, corners) {
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, corners);
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(at.artwork, 0);
      gl.uniform1f(at.round, round);
      for (const eye of pose.views) {
        const area = layer.getViewport(eye),
          p = eye.projectionMatrix,
          m = eye.transform.matrix;
        gl.viewport(area.x, area.y, area.width, area.height);
        gl.uniform4f(at.lens, p[0], p[5], p[8], p[9]);
        // Only where the head turns counts: a panorama has no nearer and farther.
        gl.uniformMatrix3fv(at.turn, false, [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]);
        gl.uniform4f(at.part, ...eyePart(packing, eye.eye === 'right' ? 1 : 0));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    },
    dispose: () => gl.deleteProgram(program),
  };
}

async function renderSession(session, mode, options) {
  const { getCanvas, setMacro, getMacro, takeCue, notify, keepDrawing = () => {}, cues = null, mapping = null } = options;
  const ar = mode === 'immersive-ar';
  const tools = toolsFor(ar, mapping);
  const gl = document.createElement('canvas').getContext('webgl', { alpha: true, xrCompatible: true });
  if (!gl) throw new Error('WebGL is unavailable for this XR session.');
  await gl.makeXRCompatible();
  const base = await session.requestReferenceSpace('local');
  let space = base;
  let offset = null; // of space from base, once Center was used
  const layer = new XRWebGLLayer(session, gl, { alpha: ar });
  session.updateRenderState({ baseLayer: layer });
  const renderer = startRenderer(gl, tools);
  const ids = new WeakMap();
  let nextId = 0;
  const idOf = (source) => {
    if (!ids.has(source)) ids.set(source, ++nextId);
    return ids.get(source);
  };
  let ended = false, centerRequested = false, viewer = [0, 0, 0], viewerRay = null;
  const size = { program: 1, controls: 1 };
  const panels = { program: homePanel(), controls: homeControls() };
  let grab = null, resize = null;
  let sideMoved = false; // the side panel was carried off on its own
  let padBefore = null;
  // Cue strip and slider state. armed is the cue Take fires; drag is a cue
  // being carried to a new place; paramBefore holds a slider's value to cancel to.
  const canvasOf = ([width, height]) => Object.assign(document.createElement('canvas'), { width, height });
  const board = cues && canvasOf(CONTROLS_SIZE);
  let armed = null, top = 0, drag = null, paramBefore = null, boardKey = '';
  const controlView = () => {
    const names = cues.list();
    if (Number.isInteger(armed) && armed >= names.length) armed = null;
    return { cues: names, live: cues.live(), armed, top: (top = scrollTo(top, null, names.length)),
      params: cues.params(), drag };
  };

  // Projection mapping. map is null while the workspace shows the program.
  // walls holds the lit patch of real wall for each output, once marked.
  const mapBoard = mapping && canvasOf(MAP_SIZE);
  const walls = new Map();
  let map = null, mapDrag = null, mapBoardKey = '';
  // The mapping as it is now, with a point being dragged where the hand has it:
  // a studio on another computer answers a moment later.
  function mapView() {
    const now = mapping.view();
    if (!now?.targets?.length) return null;
    if (map.output !== now.output) Object.assign(map, { output: now.output, shape: 0, trace: null, wanted: false });
    if (map.wanted && now.targets.length > map.count) Object.assign(map, { shape: now.targets.length - 1, wanted: false });
    map.shape = Math.min(map.shape, now.targets.length - 1);
    if (!mapDrag) return now;
    const targets = now.targets.map((t, i) => (i !== mapDrag.shape ? t : { ...t, points: t.points.map((p, k) => (k === mapDrag.index ? mapDrag.at : p)) }));
    return { ...now, targets };
  }
  const shapePoints = () => {
    const shape = mapView()?.targets[map.shape];
    return shape && !shape.locked ? shape.points : [];
  };

  // Placing the workspace, or marking the light on the wall: the room is aimed
  // at instead of the panels. { kind: 'place' | 'mark', points, plane, ... }
  let room = null, confirming = null, roomHand = null;
  const hitSources = new Map();
  let viewerSpace = null;

  // What stays put in the real room: { anchor, local, handle }. local is where
  // the thing is as seen from the anchor, null until that is first known.
  const saved = ar ? readRoom(localStorage) : null;
  let stageAnchor = null;
  const canPersist = (anchor) => typeof anchor.requestPersistentHandle === 'function';
  const forget = (handle) => {
    if (handle) session.deletePersistentAnchor?.(handle)?.catch?.(() => {});
  };
  async function remember(held, write) {
    try {
      if (!held.handle && canPersist(held.anchor)) held.handle = await held.anchor.requestPersistentHandle();
      if (held.handle && !held.dropped) write(held.handle);
      else if (held.dropped) forget(held.handle);
      writeRoom(localStorage, saved);
    } catch {
      /* The browser keeps no more anchors: this placement lasts for the session. */
    }
  }
  function drop(held) {
    if (!held) return;
    held.dropped = true;
    forget(held.handle);
    try {
      held.anchor.delete?.();
    } catch {}
  }
  function dropStage() {
    drop(stageAnchor);
    stageAnchor = null;
    if (!saved?.stage) return;
    saved.stage = null;
    writeRoom(localStorage, saved);
  }
  function dropWall(output) {
    const wall = walls.get(output);
    drop(wall?.held);
    walls.delete(output);
    if (!saved?.walls[output]) return;
    if (!wall?.held) forget(saved.walls[output].anchor);
    delete saved.walls[output];
    writeRoom(localStorage, saved);
  }
  function restoreRoom() {
    if (!saved || typeof session.restorePersistentAnchor !== 'function') return;
    const back = (handle, use, lost) =>
      Promise.resolve(session.restorePersistentAnchor(handle)).then((anchor) => !ended && use(anchor), () => {
        lost();
        writeRoom(localStorage, saved);
      });
    const { stage } = saved;
    if (stage)
      back(stage.anchor, (anchor) => {
        // Not if the workspace was put somewhere else in the meantime.
        if (saved.stage !== stage) return;
        stageAnchor = { anchor, handle: stage.anchor, local: { program: stage.program, controls: stage.controls } };
        size.program = stage.size;
      }, () => { if (saved.stage === stage) saved.stage = null; });
    for (const [output, wall] of Object.entries(saved.walls))
      back(wall.anchor, (anchor) => {
        if (saved.walls[output] === wall) walls.set(Number(output), { lit: null, held: { anchor, handle: wall.anchor, local: wall.corners } });
      }, () => { if (saved.walls[output] === wall) delete saved.walls[output]; });
  }
  const matrixIn = (frame, from) => frame.getPose(from, space)?.transform.matrix ?? null;

  // Moves anchored things to where their anchors are now.
  function followAnchors(frame) {
    if (stageAnchor && !grab && room?.kind !== 'place') {
      const at = matrixIn(frame, stageAnchor.anchor.anchorSpace);
      if (at && stageAnchor.local) for (const name of ['program', 'controls']) panels[name] = panelFromAnchor(at, stageAnchor.local[name]);
      else if (at) {
        const local = { program: panelToAnchor(at, panels.program), controls: panelToAnchor(at, panels.controls) };
        stageAnchor.local = local;
        void remember(stageAnchor, (anchor) => { saved.stage = { anchor, ...local, size: size.program }; });
      }
    }
    for (const [output, wall] of walls) {
      if (!wall.held) continue;
      const at = matrixIn(frame, wall.held.anchor.anchorSpace);
      if (!at) continue;
      if (!wall.held.local) {
        const local = (wall.held.local = wall.lit.corners.map((p) => unapply(at, p)));
        if (Object.keys(saved.walls).length < MAX_ROOM_WALLS || saved.walls[output])
          void remember(wall.held, (anchor) => { saved.walls[output] = { anchor, corners: local }; });
        continue;
      }
      const corners = wall.held.local.map((p) => apply(at, p));
      if (!wall.lit || corners.some((p, i) => Math.hypot(...p.map((v, k) => v - wall.lit.corners[i][k])) > 0.0005)) wall.lit = litWall(corners);
    }
  }
  const litNow = () => (map ? walls.get(map.output)?.lit ?? null : null);

  const targetOf = (uv, hit) => {
    if (hit?.panel === 'wall') return { drag: { kind: 'point', index: hit.index } };
    if (hit?.panel !== 'controls') return panelTarget(uv, tools);
    if (map) return mapTarget(uv, shapePoints());
    const view = controlView();
    return controlsTarget(uv, { count: view.cues.length, top: view.top, params: view.params.length });
  };
  const intents = createXrIntents(targetOf);
  const widthFor = () => HALF_WIDTH * size.program;
  const heightFor = (canvas) => widthFor() * canvas.height / canvas.width / (1 - TOOLBAR_HEIGHT);
  const programHeight = () => {
    const canvas = getCanvas();
    return canvas?.width ? heightFor(canvas) : 0;
  };
  const sideSize = () => (map ? [MAP_HALF_WIDTH, MAP_HALF_HEIGHT] : [CONTROLS_HALF_WIDTH, CONTROLS_HALF_HEIGHT]).map((v) => v * size.controls);
  const rayOf = (frame, source) => frame.getPose(source.targetRaySpace, space)?.transform.matrix ?? null;
  // The nearest thing under a ray, tagged with which one it is: a panel, or
  // while mapping a handle on the lit wall.
  function hitOf(ray, height, id = null) {
    if (!ray) return null;
    const lit = litNow();
    // A point taken on the wall stays on the wall, whatever the ray passes.
    if (mapDrag?.wall && id !== null && intents.padOwner === id) {
      const hit = lit && rayOnPlane(ray, lit.plane);
      return hit && { panel: 'wall', uv: lit.uvOf(hit.point), index: mapDrag.index, distance: hit.distance };
    }
    const [sideWidth, sideHeight] = sideSize();
    const program = height && !map ? panelHit(ray, panels.program, widthFor(), height) : null;
    const side = board || map ? panelHit(ray, panels.controls, sideWidth, sideHeight) : null;
    if (program && (!side || program.distance <= side.distance)) return { ...program, panel: 'program' };
    if (side) return { ...side, panel: 'controls' };
    if (!lit || room) return null;
    const near = nearestHandle(ray, shapePoints().map(lit.worldOf));
    const hit = near && rayOnPlane(ray, lit.plane);
    return hit && { panel: 'wall', uv: lit.uvOf(hit.point), index: near.index, distance: near.distance };
  }
  const setPad = ([x, y]) => {
    setMacro(0, x);
    setMacro(1, y);
  };
  const onOutput = (hit) => (hit.panel === 'wall' ? hit.uv : hit.panel === 'controls' ? boardPoint(hit.uv) : null);
  function pointDrag(intent) {
    if (intent.type === 'drag-begin') {
      const start = shapePoints()[intent.drag.index];
      if (!map || !start) return;
      map.problem = '';
      mapDrag = { shape: map.shape, index: intent.drag.index, start, at: start, from: onOutput(intent.hit), wall: intent.hit.panel === 'wall' };
    } else if (!mapDrag) return;
    else if (intent.type === 'drag-move') {
      if (mapDrag.wall !== (intent.hit.panel === 'wall')) return;
      const from = onOutput(intent.hit);
      if (!from) return;
      const next = draggedPoint(mapDrag.start, mapDrag.from, from, map.fine);
      if (mapping.move(mapDrag.shape, mapDrag.index, next)) mapDrag.at = next;
    } else {
      if (intent.type === 'drag-cancel') mapping.move(mapDrag.shape, mapDrag.index, mapDrag.start);
      mapping.commit();
      mapDrag = null;
    }
  }
  function controlDrag(intent) {
    const { kind, index } = intent.drag;
    if (kind === 'point') return pointDrag(intent);
    if (intent.type === 'drag-begin') {
      if (kind === 'cue') {
        armed = index;
        if (cues.move) drag = { from: index, to: index };
      } else {
        paramBefore = cues.params()[index]?.value ?? null;
        cues.setParam(index, sliderValue(intent.hit.uv));
      }
      return;
    }
    if (intent.type === 'drag-move') {
      if (intent.hit.panel !== 'controls') return;
      if (kind === 'cue' && drag) {
        drag = { ...drag, to: cueSlotAt(intent.hit.uv, { count: cues.list().length, top }) };
        top = scrollTo(top, drag.to, cues.list().length);
      } else if (kind === 'param') cues.setParam(index, sliderValue(intent.hit.uv));
      return;
    }
    if (kind === 'cue') {
      if (intent.type === 'drag-end' && drag && drag.to !== drag.from) {
        cues.move(drag.from, drag.to);
        armed = drag.to;
      }
      drag = null;
    } else {
      if (intent.type === 'drag-cancel' && paramBefore !== null) cues.setParam(index, paramBefore);
      paramBefore = null;
    }
  }

  function endRoom() {
    if (room?.kind === 'mark') mapping.raster(false);
    room = null;
    confirming = null;
    for (const source of hitSources.values()) source?.cancel?.();
    hitSources.clear();
  }
  function cancelRoom() {
    if (room?.kind === 'place') Object.assign(panels, room.before);
    endRoom();
  }
  function finishTrace() {
    const points = map.trace;
    map.trace = null;
    map.count = mapView()?.targets.length ?? 0;
    // The new surface is taken in hand as soon as it is there.
    if (mapping.add(points)) map.wanted = true;
    else map.problem = 'That shape cannot be a surface here.';
  }
  // While tracing, a press on the picture or on the lit wall is a corner. True
  // when the press was used.
  function tracing(button, ray, hit) {
    if (button === 'squeeze') {
      map.trace = map.trace.length ? map.trace.slice(0, -1) : null;
      return true;
    }
    let at = null;
    if (hit?.panel === 'controls') {
      const target = mapTarget(hit.uv, null);
      if (!target.trace) {
        // The arrows work on what is there; the corners so far belong to this output.
        if (/output|shape/.test(target.tool ?? '')) map.trace = null;
        return false;
      }
      at = target.trace;
    } else {
      const lit = litNow(), on = lit && ray && rayOnPlane(ray, lit.plane);
      if (!on) return true;
      at = lit.uvOf(on.point);
    }
    const next = tracePoint(map.trace, at);
    map.trace = next.points;
    if (next.closed) finishTrace();
    return true;
  }
  function mapTool(name) {
    if (name === 'Done') {
      if (room) cancelRoom();
      map = null;
      boardKey = '';
    } else if (name === 'Trace') {
      if (room) return;
      if (map.trace?.length > 2) finishTrace();
      else map.trace = map.trace ? null : [];
      map.problem = '';
    } else if (name === 'Undo' && map.trace) map.trace = map.trace.slice(0, -1);
    else if (name === 'Grid') mapping.grid();
    else if (name === 'Fine') map.fine = !map.fine;
    else if (name === 'Undo') mapping.undo();
    else if (name === 'Mark') {
      if (room) cancelRoom();
      else if (ar) {
        map.problem = '';
        map.trace = null;
        dropWall(map.output);
        room = { kind: 'mark', points: [], plane: null, anchor: null };
        mapping.raster(true);
      }
    } else if (!room && name.endsWith('output')) mapping.output(name.startsWith('Next') ? 1 : -1);
    else if (!room && name.endsWith('shape')) map.shape = stepShape(mapView()?.targets.length ?? 0, map.shape, name.startsWith('Next') ? 1 : -1);
  }
  function tool(name) {
    if (map) return mapTool(name);
    if (name === 'Size') {
      size.program = SIZES[(SIZES.indexOf(size.program) + 1) % SIZES.length];
      if (stageAnchor) stageAnchor.local = null;
    } else if (name === 'Back' || name === 'Go') takeCue(name === 'Go' ? 1 : -1);
    else if (name === 'Exit') session.end().catch(() => {});
    else if (name === 'Center') centerRequested = true;
    else if (name === 'Place') room = { kind: 'place', before: { ...panels } };
    else if (name === 'Map' && mapping.view()?.targets?.length) {
      map = { output: mapping.view().output, shape: 0, fine: false, problem: '', trace: null, count: 0 };
      mapBoardKey = '';
    } else if (name === 'Up' || name === 'Down') top = scrollTo(top + (name === 'Up' ? -5 : 5), null, cues.list().length);
    else if (name === 'Take' && Number.isInteger(armed)) cues.take(armed);
  }
  function resizePanel([a, b]) {
    const apart = Math.hypot(...originOf(a).map((v, i) => v - originOf(b)[i]));
    const name = grab.panel ?? 'program';
    if (!resize) resize = { apart: Math.max(0.05, apart), size: size[name], local: grab.local };
    size[name] = Math.min(LARGEST, Math.max(SMALLEST, (resize.size * apart) / resize.apart));
    // The point being carried stays under the hand that carries it.
    grab.local = resize.local.map((v) => (v * size[name]) / resize.size);
    // A growing program pushes the side panel along instead of covering it.
    if (name === 'program' && !sideMoved) panels.controls = besidePanel(panels.program, widthFor(), sideSize()[0]);
  }
  function act(list) {
    for (const intent of list) {
      if (intent.type === 'macro-begin') padBefore = getMacro ? [getMacro(0), getMacro(1)] : null;
      else if (intent.type === 'macro') setPad(intent.value);
      else if (intent.type === 'macro-cancel' && padBefore) setPad(padBefore);
      else if (intent.type.startsWith('drag-')) controlDrag(intent);
      else if (intent.type === 'grab-start') {
        if (intent.hit.panel === 'controls') sideMoved = true;
        grab = intent.hit.panel === 'wall' ? null : { ...intent.hit, yaw: panels[intent.hit.panel ?? 'program'].yaw };
      } else if (intent.type === 'grab-move' && grab) panels[grab.panel ?? 'program'] = grabbedPanel(intent.ray, grab);
      else if (intent.type === 'grab-end') {
        grab = null;
        // An anchored workspace is remembered where it was put down.
        if (stageAnchor) stageAnchor.local = null;
      } else if (intent.type === 'resize-move' && grab) resizePanel(intent.rays);
      else if (intent.type === 'resize-end') resize = null;
      else if (intent.type === 'tool') tool(intent.name);
    }
  }
  function pressed(button, source, ray) {
    const id = idOf(source);
    const hit = hitOf(ray, programHeight(), id);
    // While the room is being aimed at, a press answers that, not a panel.
    // Marking leaves the mapping panel usable, to stop it from there.
    if (room && !(room.kind === 'mark' && hit)) {
      if (button === 'squeeze') cancelRoom();
      else confirming = source;
      return;
    }
    if (map?.trace && tracing(button, ray, hit)) return;
    act(intents.start(id, button, handOf(source), hit));
  }
  const nativeGrip = new WeakSet();
  const selecting = new WeakSet();
  const press = (button, { inputSource, frame }) => pressed(button, inputSource, rayOf(frame, inputSource));
  session.addEventListener('selectstart', (event) => {
    selecting.add(event.inputSource);
    press('select', event);
  });
  session.addEventListener('squeezestart', (event) => {
    nativeGrip.add(event.inputSource);
    press('squeeze', event);
  });
  session.addEventListener('selectend', ({ inputSource }) => {
    selecting.delete(inputSource);
    act(intents.end(idOf(inputSource), 'select'));
  });
  session.addEventListener('squeezeend', ({ inputSource }) => act(intents.end(idOf(inputSource), 'squeeze')));
  session.addEventListener('inputsourceschange', ({ removed = [] }) =>
    removed.forEach((source) => {
      hitSources.get(source)?.cancel?.();
      hitSources.delete(source);
      if (confirming === source) confirming = null;
      act(intents.remove(idOf(source)));
    }));
  // The headset moved its origin (a long press on its home button): marks that
  // no anchor holds are in the wrong place now.
  base.addEventListener?.('reset', () => {
    for (const [output, wall] of walls) if (!wall.held) walls.delete(output);
  });
  session.addEventListener('end', () => {
    ended = true;
    if (mapDrag) mapping.commit();
    endRoom();
    renderer.dispose();
  }, { once: true });

  // A thumb and middle finger pinch is the grip of a tracked hand.
  const grips = new WeakMap();
  function readHand(frame, source, ray) {
    if (!source.hand || nativeGrip.has(source)) return;
    if (!grips.has(source)) grips.set(source, createGripPinch());
    const change = grips.get(source).update(fingertips(frame, source.hand, space), selecting.has(source));
    if (change === 'start') pressed('squeeze', source, ray);
    else if (change === 'end') act(intents.end(idOf(source), 'squeeze'));
  }

  function recenter(frame) {
    const view = frame.getViewerPose(base)?.transform;
    if (!view) return;
    const m = view.matrix;
    const yaw = Math.atan2(m[8], m[10]) / 2;
    const next = new XRRigidTransform(view.position, { x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) });
    // Marked walls stay where they are in the room.
    const shift = (p) => unapply(next.matrix, offset ? apply(offset, p) : p);
    for (const wall of walls.values()) if (wall.lit) wall.lit = litWall(wall.lit.corners.map(shift));
    offset = next.matrix;
    space = base.getOffsetReferenceSpace(next);
    panels.program = homePanel();
    panels.controls = homeControls();
    sideMoved = false;
    grab = null;
    dropStage();
  }

  // ---- Aiming at the room ----

  // Asks for hit tests along a ray the first time it is needed. A device
  // without them leaves null, and what is placed floats or uses a panel's plane.
  function hitSource(key, from) {
    if (!hitSources.has(key)) {
      hitSources.set(key, null);
      const asked = room;
      const request = typeof session.requestHitTestSource === 'function' ? from().then((at) => session.requestHitTestSource({ space: at })) : Promise.resolve(null);
      request.then((source) => {
        if (!source) return;
        if (room === asked && !ended && hitSources.has(key)) hitSources.set(key, source);
        else source.cancel();
      }, () => {});
    }
    return hitSources.get(key);
  }
  // Where a hand points in the room. A phone aims with the middle of its screen:
  // a finger would cover the spot.
  function aimAt(frame, source) {
    const held = source?.targetRayMode === 'tracked-pointer';
    const ray = held ? rayOf(frame, source) : viewerRay;
    if (!ray) return null;
    const from = held
      ? hitSource(source, async () => source.targetRaySpace)
      : hitSource('viewer', async () => (viewerSpace ??= await session.requestReferenceSpace('viewer')));
    const result = from ? frame.getHitTestResults(from)[0] : null;
    const hit = result?.getPose(space)?.transform.matrix ?? null;
    return { ray, hit, result: hit && result };
  }
  const anchorAt = (result) => {
    try {
      return Promise.resolve(result?.createAnchor?.() ?? null).catch(() => null);
    } catch {
      return Promise.resolve(null);
    }
  };
  function placing(aim, confirm) {
    const half = programHeight() || widthFor() / 2;
    let program;
    if (aim.hit) program = panelOnSurface(aim.hit, viewer, half);
    else {
      const [x, y, z] = originOf(aim.ray).map((v, i) => v + aimOf(aim.ray)[i] * FLOAT_DISTANCE);
      program = { x, y, z, yaw: Math.atan2(viewer[0] - x, viewer[2] - z) };
    }
    const [sideWidth, sideHeight] = sideSize();
    panels.program = program;
    panels.controls = besidePanel(program, widthFor(), sideWidth);
    // On a table both stand on it, however tall they are.
    if (aim.hit?.[5] > 0.7) panels.controls.y += sideHeight - half;
    if (!confirm) return;
    dropStage();
    endRoom();
    sideMoved = false;
    const placed = panels.program;
    void anchorAt(aim.result).then((anchor) => {
      if (!anchor) return;
      if (ended || panels.program !== placed) anchor.delete?.();
      else stageAnchor = { anchor, local: null, handle: null };
    });
  }
  function marking(aim, confirm) {
    // The first mark decides the wall. Without hit tests that is the plane of
    // the program panel, so it has to hang on the wall first.
    const plane = room.plane ?? (aim.hit ? planeOfHit(aim.hit) : planeOfPanel(panels.program));
    const at = rayOnPlane(aim.ray, plane)?.point ?? null;
    room.at = at;
    if (!confirm || !at) return;
    if (!room.plane) {
      room.plane = plane;
      room.anchor = anchorAt(aim.result);
    }
    room.points.push(at);
    if (room.points.length < 4) return;
    const { points, anchor } = room;
    endRoom();
    const lit = clockwise(points, viewer) ? litWall(points) : null;
    const { output } = map;
    if (lit) {
      const wall = { lit, held: null };
      walls.set(output, wall);
      void anchor.then((held) => {
        if (!held) return;
        if (ended || walls.get(output) !== wall) held.delete?.();
        else wall.held = { anchor: held, local: null, handle: null };
      });
    } else {
      map.problem = 'Those corners cross. Mark again, clockwise.';
      void anchor.then((held) => held?.delete?.());
    }
  }
  function aimRoom(frame, sources) {
    const source = confirming ?? (sources.includes(roomHand) ? roomHand : sources.find((s) => s.targetRayMode === 'tracked-pointer') ?? null);
    const confirm = Boolean(confirming);
    if (confirm) roomHand = confirming;
    confirming = null;
    for (const s of sources) if (s !== source) aimAt(frame, s); // keep the other hand's hits ready
    const aim = aimAt(frame, source);
    if (!aim) return;
    if (room.kind === 'place') placing(aim, confirm);
    else marking(aim, confirm);
  }

  // ---- Drawing ----

  const ORANGE = [1, 0.71, 0.28], WHITE = [1, 1, 1], BLUE = [0.42, 0.66, 0.87], GREEN = [0.48, 0.88, 0.63];
  function wallMarks(view, cursors) {
    const out = [];
    const line = (points, closed, color, width = 0.008) => {
      const strip = ribbons(points, closed, width, viewer);
      if (strip.length) out.push({ strip, color });
    };
    if (room?.kind === 'mark') {
      const points = room.at ? [...room.points, room.at] : room.points;
      if (points.length > 1) line(points, points.length === 4, ORANGE);
      if (room.points.length) out.push({ points: room.points, color: ORANGE, radius: 0.015 });
      if (room.at) out.push({ points: [room.at], color: WHITE, radius: 0.012 });
      return out;
    }
    const lit = litNow();
    if (!lit || !view) return out;
    if (map.trace) {
      const points = map.trace.map(lit.worldOf);
      line(lit.corners, true, [0.3, 0.38, 0.47], 0.004);
      view.targets.forEach((t) => line(t.points.map(lit.worldOf), t.closed, BLUE, 0.004));
      if (points.length > 1) line(points, false, GREEN);
      if (points.length) out.push({ points, color: GREEN, radius: 0.015 }, { points: [points[0]], color: WHITE, radius: 0.02 });
      return out;
    }
    line(lit.corners, true, [0.3, 0.38, 0.47], 0.004);
    view.targets.forEach((t, i) => line(t.points.map(lit.worldOf), t.closed, i === map.shape ? ORANGE : BLUE, i === map.shape ? 0.008 : 0.004));
    const points = shapePoints().map(lit.worldOf);
    if (points.length) out.push({ points, color: ORANGE, radius: 0.018 });
    const on = cursors.filter((c) => c.panel === 'wall').map((c) => points[c.index ?? mapDrag?.index]).filter(Boolean);
    if (on.length) out.push({ points: on, color: WHITE, radius: 0.026 });
    return out;
  }
  function handMarks(frame, rays) {
    const out = [];
    for (const [, hand, ray, source] of rays) {
      if (source.targetRayMode !== 'tracked-pointer') continue;
      // AR shows the real hands; in VR they would be invisible.
      const joints = source.hand && !ar ? jointPoints(frame, source.hand, space) : [];
      if (joints.length) out.push({ points: joints, color: HAND_COLORS[hand], radius: 0.007 });
      if (!ray) continue;
      const from = originOf(ray), aim = aimOf(ray);
      const strip = ribbons([0.05, 0.3].map((d) => from.map((v, i) => v + aim[i] * d)), false, 0.003, viewer);
      if (strip.length) out.push({ strip, color: HAND_COLORS[hand] });
    }
    return out;
  }
  function sidePanel(cursors, grabbed, view) {
    const [width, height] = sideSize();
    const quad = { panel: panels.controls, width, height, cursors, grabbed };
    if (map && view) {
      const hover = map.trace ? -1 : mapDrag?.index ?? cursors.map((c) => mapTarget(c.at, shapePoints()).drag?.index).find(Number.isInteger) ?? -1;
      const shown = { name: view.name, output: view.output, outputs: view.outputs, targets: view.targets, shape: map.shape, hover,
        grid: view.grid, fine: map.fine, canUndo: view.canUndo, marks: room?.kind === 'mark' ? room.points.length : null, trace: map.trace,
        wall: Boolean(litNow()), canMark: ar, problem: map.problem };
      const key = mapKey(shown);
      const fresh = key !== mapBoardKey;
      if (fresh) {
        drawMapBoard(mapBoard.getContext('2d'), shown);
        mapBoardKey = key;
      }
      return { ...quad, key: 'map', source: mapBoard, fresh };
    }
    if (!board) return null;
    const now = controlView();
    const key = controlsKey(now);
    const fresh = key !== boardKey;
    if (fresh) {
      drawControls(board.getContext('2d'), now);
      boardKey = key;
    }
    return { ...quad, key: 'controls', source: board, fresh };
  }

  restoreRoom();
  function frame(_time, current) {
    if (ended) return;
    session.requestAnimationFrame(frame);
    try {
      keepDrawing();
      if (centerRequested) {
        centerRequested = false;
        recenter(current);
      }
      const pose = current.getViewerPose(space);
      const canvas = getCanvas();
      if (!pose || !canvas?.width || !canvas.height) return;
      viewerRay = pose.transform?.matrix ?? null;
      if (viewerRay) viewer = originOf(viewerRay);
      followAnchors(current);
      const sources = [...session.inputSources];
      const rays = sources.map((source) => [idOf(source), handOf(source), rayOf(current, source), source]);
      for (const [, , ray, source] of rays) readHand(current, source, ray);
      if (room) aimRoom(current, sources);
      const height = heightFor(canvas);
      // Place a carried panel first, so cursors and pad hits use where it is now.
      const carrier = grab && rays.find(([id]) => id === intents.grabOwner)?.[2];
      if (carrier) panels[grab.panel ?? 'program'] = grabbedPanel(carrier, grab);
      const samples = rays.map(([id, hand, ray]) => ({ id, hand, ray, hit: hitOf(ray, height, id) }));
      const { intents: moves, cursors } = intents.frame(samples);
      act(moves);
      const on = (name) => cursors.filter((mark) => (mark.panel ?? 'program') === name);
      const grabbed = (name) => (Boolean(grab) && (grab.panel ?? 'program') === name) || room?.kind === 'place';
      const quads = map ? [] : [{ key: 'program', source: canvas, panel: panels.program, width: widthFor(), height: heightFor(canvas),
        toolbar: true, cursors: on('program'), grabbed: grabbed('program') }];
      const view = map && mapView();
      if (map && !view) mapTool('Done'); // the studio went away
      const side = sidePanel(on('controls'), grabbed('controls'), view);
      if (side) quads.push(side);
      renderer.render(layer, pose, quads, ar, map ? wallMarks(view, cursors) : [], handMarks(current, rays), xrView(ar ? options.look().replace(/^(360|180)/, 'panel') : options.look()));
    } catch (error) {
      notify('XR view stopped. ' + error.message);
      session.end().catch(() => {});
    }
  }
  session.requestAnimationFrame(frame);
}

// cues (optional) drives the control panel: { list() → [name], live() → index
// or -1, take(index), move(from, to) (optional), params() → [{ label, value, text }],
// setParam(index, value) }. Without it only the program panel is shown.
// mapping (optional) adds projection mapping: { view() → { name, output, outputs,
// grid, canUndo, targets: [{ name, points, closed, locked }] }, move(shape, index,
// point) → whether it went there, add(points) → whether it can be a surface, commit(), output(step), grid(), undo(),
// raster(on) }. keepDrawing runs on every XR frame, for a page whose own
// animation frames stop meanwhile.
export async function mountXrStage(host, { getCanvas, setMacro, getMacro, takeCue = () => {}, notify, cues, mapping, keepDrawing }) {
  const xr = navigator.xr;
  if (!xr || typeof XRWebGLLayer === 'undefined') return;
  let active = null;
  let pending = false;
  const entries = [['immersive-vr', 'VR'], ['immersive-ar', 'AR']];
  const supported = await Promise.all(entries.map(([mode]) => xr.isSessionSupported(mode).catch(() => false)));
  const buttons = [];
  function sync() {
    for (const [button, mode, name] of buttons) {
      button.textContent = active?.mode === mode ? 'Exit ' + name : 'Enter ' + name;
      button.disabled = pending || Boolean(active && active.mode !== mode);
    }
  }
  for (const [i, [mode, name]] of entries.entries()) {
    if (!supported[i]) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    buttons.push([button, mode, name]);
    button.addEventListener('click', async () => {
      if (pending) return;
      pending = true;
      sync();
      try {
        if (active) await active.session.end();
        else {
          const session = await xr.requestSession(mode, { optionalFeatures: FEATURES[mode] });
          active = { mode, session };
          session.addEventListener('end', () => { active = null; sync(); }, { once: true });
          await renderSession(session, mode, { getCanvas, setMacro, getMacro, takeCue, notify, cues, mapping, keepDrawing, look: () => view.value });
        }
      } catch (error) {
        if (active) await active.session.end().catch(() => {});
        notify('Could not open ' + name + '. ' + error.message);
      } finally {
        pending = false;
        sync();
      }
    });
    host.append(button);
  }
  // Which way round the program lies, kept in this browser. It can change while the headset is on.
  const view = document.createElement('select');
  view.setAttribute('aria-label', 'How the headset shows the program');
  view.append(...XR_VIEWS.map(([id, label]) => new Option(label, id)));
  try {
    view.value = localStorage.getItem(XR_VIEW_KEY) || 'panel';
  } catch {
    /* It starts on the screen in front. */
  }
  if (!view.value) view.value = 'panel';
  view.onchange = () => {
    try {
      localStorage.setItem(XR_VIEW_KEY, view.value);
    } catch {
      /* It still counts for now. */
    }
  };
  if (buttons.length) host.append(view);
  host.hidden = !buttons.length;
  sync();
}
