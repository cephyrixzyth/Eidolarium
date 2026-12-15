import { createXrIntents, handOf, HANDS } from './xr-intents.js';

const PANEL_Z = -2.2;
const HALF_WIDTH = 0.95;
const TOOLBAR_HEIGHT = 0.13;
const TOOLS = ['Back', 'Go', 'Size', 'Center', 'Exit'];
const HAND_COLORS = { left: [0.65, 0.92, 1], right: [1, 0.78, 0.4] };

export const homePanel = () => ({ x: 0, y: 0, z: PANEL_Z, yaw: 0 });

export function panelTarget([x, y]) {
  return y < TOOLBAR_HEIGHT
    ? { tool: TOOLS[Math.min(TOOLS.length - 1, Math.floor(x * TOOLS.length))] }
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

function startRenderer(gl) {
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
    uniform float hoverTool;
    uniform float grabbed;
    varying vec2 uv;
    void main() {
      bool bar = uv.y < ${TOOLBAR_HEIGHT};
      vec4 color = bar
        ? texture2D(toolbar, vec2(uv.x, 1. - uv.y / ${TOOLBAR_HEIGHT}))
        : texture2D(artwork, vec2(uv.x, (1. - uv.y) / ${1 - TOOLBAR_HEIGHT}));
      if (bar && floor(uv.x * ${TOOLS.length}.) == hoverTool) color.rgb = mix(color.rgb, vec3(.42, .6, .82), .45);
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
  const texture = makeTexture(0, 'artwork');
  const toolbar = makeTexture(1, 'toolbar');
  const labels = document.createElement('canvas');
  labels.width = 600;
  labels.height = 76;
  const pen = labels.getContext('2d');
  pen.font = '600 28px system-ui';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  TOOLS.forEach((name, i) => {
    pen.fillStyle = i % 2 ? '#263244' : '#182434';
    pen.fillRect(i * 120, 0, 120, 76);
    pen.fillStyle = '#eef7ff';
    pen.fillText(name, i * 120 + 60, 38);
  });
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, labels);
  const projection = gl.getUniformLocation(program, 'projection');
  const view = gl.getUniformLocation(program, 'view');
  const halfSize = gl.getUniformLocation(program, 'halfSize');
  const placement = gl.getUniformLocation(program, 'placement');
  const cursorSlots = gl.getUniformLocation(program, 'cursors');
  const cursorColors = gl.getUniformLocation(program, 'cursorColors');
  const hoverTool = gl.getUniformLocation(program, 'hoverTool');
  const grabbed = gl.getUniformLocation(program, 'grabbed');
  gl.uniform3fv(cursorColors, HANDS.flatMap((hand) => HAND_COLORS[hand]));
  return {
    // marks: { cursors: [{ hand, at, tool, active }], panel, grabbed }
    render(layer, pose, canvas, width, height, marks, transparent) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.clearColor(0, 0, 0, transparent ? 0 : 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.uniform2f(halfSize, width, height);
      const slots = new Float32Array(8);
      let hover = -1;
      for (const mark of marks.cursors) {
        const i = HANDS.indexOf(mark.hand) * 4;
        if (slots[i + 3]) continue;
        slots.set([mark.at[0], mark.at[1], mark.active ? 1 : 0, 1], i);
        if (mark.tool && hover < 0) hover = TOOLS.indexOf(mark.tool);
      }
      gl.uniform4fv(cursorSlots, slots);
      gl.uniform1f(hoverTool, hover);
      gl.uniform1f(grabbed, marks.grabbed ? 1 : 0);
      const { x, y, z, yaw } = marks.panel;
      gl.uniform4f(placement, x, y, z, yaw);
      for (const eye of pose.views) {
        const area = layer.getViewport(eye);
        gl.viewport(area.x, area.y, area.width, area.height);
        gl.uniformMatrix4fv(projection, false, eye.projectionMatrix);
        gl.uniformMatrix4fv(view, false, eye.transform.inverse.matrix);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteTexture(toolbar);
      gl.deleteBuffer(corners);
      gl.deleteProgram(program);
    },
  };
}

async function renderSession(session, mode, { getCanvas, setMacro, getMacro, takeCue, notify }) {
  const gl = document.createElement('canvas').getContext('webgl', { alpha: true, xrCompatible: true });
  if (!gl) throw new Error('WebGL is unavailable for this XR session.');
  await gl.makeXRCompatible();
  const base = await session.requestReferenceSpace('local');
  let space = base;
  const layer = new XRWebGLLayer(session, gl, { alpha: mode === 'immersive-ar' });
  session.updateRenderState({ baseLayer: layer });
  const renderer = startRenderer(gl);
  const intents = createXrIntents(panelTarget);
  const ids = new WeakMap();
  let nextId = 0;
  const idOf = (source) => {
    if (!ids.has(source)) ids.set(source, ++nextId);
    return ids.get(source);
  };
  const scales = [1, 0.78, 1.22];
  let size = 0, centerRequested = false;
  let panel = homePanel();
  let grab = null;
  let padBefore = null;
  const widthFor = () => HALF_WIDTH * scales[size];
  const heightFor = (canvas) => widthFor() * canvas.height / canvas.width / (1 - TOOLBAR_HEIGHT);
  const rayOf = (frame, source) => frame.getPose(source.targetRaySpace, space)?.transform.matrix ?? null;
  const hitOf = (ray, height) => ray && panelHit(ray, panel, widthFor(), height);
  const setPad = ([x, y]) => {
    setMacro(0, x);
    setMacro(1, y);
  };
  function act(list) {
    for (const intent of list) {
      if (intent.type === 'macro-begin') padBefore = getMacro ? [getMacro(0), getMacro(1)] : null;
      else if (intent.type === 'macro') setPad(intent.value);
      else if (intent.type === 'macro-cancel' && padBefore) setPad(padBefore);
      else if (intent.type === 'grab-start') grab = { ...intent.hit, yaw: panel.yaw };
      else if (intent.type === 'grab-move' && grab) panel = grabbedPanel(intent.ray, grab);
      else if (intent.type === 'grab-end') grab = null;
      else if (intent.type === 'tool') {
        if (intent.name === 'Size') size = (size + 1) % scales.length;
        else if (intent.name === 'Back' || intent.name === 'Go') takeCue(intent.name === 'Go' ? 1 : -1);
        else if (intent.name === 'Exit') session.end().catch(() => {});
        else if (intent.name === 'Center') centerRequested = true;
      }
    }
  }
  function press(button, { inputSource, frame }) {
    const canvas = getCanvas();
    const ray = rayOf(frame, inputSource);
    const hit = canvas?.width ? hitOf(ray, heightFor(canvas)) : null;
    act(intents.start(idOf(inputSource), button, handOf(inputSource), hit));
  }
  session.addEventListener('selectstart', (event) => press('select', event));
  session.addEventListener('squeezestart', (event) => press('squeeze', event));
  session.addEventListener('selectend', ({ inputSource }) => act(intents.end(idOf(inputSource), 'select')));
  session.addEventListener('squeezeend', ({ inputSource }) => act(intents.end(idOf(inputSource), 'squeeze')));
  session.addEventListener('inputsourceschange', ({ removed = [] }) =>
    removed.forEach((source) => act(intents.remove(idOf(source)))));
  session.addEventListener('end', () => renderer.dispose(), { once: true });
  function recenter(frame) {
    const view = frame.getViewerPose(base)?.transform;
    if (!view) return;
    const m = view.matrix;
    const yaw = Math.atan2(m[8], m[10]) / 2;
    space = base.getOffsetReferenceSpace(new XRRigidTransform(view.position, { x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) }));
    panel = homePanel();
    grab = null;
  }
  function frame(_time, current) {
    if (centerRequested) {
      centerRequested = false;
      recenter(current);
    }
    const pose = current.getViewerPose(space);
    const canvas = getCanvas();
    if (pose && canvas?.width && canvas.height) {
      const height = heightFor(canvas);
      const rays = [...session.inputSources].map((source) => [idOf(source), handOf(source), rayOf(current, source)]);
      // Place a carried panel first, so cursors and pad hits use where it is now.
      const carrier = grab && rays.find(([id]) => id === intents.grabOwner)?.[2];
      if (carrier) panel = grabbedPanel(carrier, grab);
      const samples = rays.map(([id, hand, ray]) => ({ id, hand, ray, hit: hitOf(ray, height)?.uv ?? null }));
      const { intents: moves, cursors } = intents.frame(samples);
      act(moves);
      try {
        renderer.render(layer, pose, canvas, widthFor(), height,
          { cursors, panel, grabbed: Boolean(grab) }, mode === 'immersive-ar');
      } catch (error) {
        notify('XR view stopped. ' + error.message);
        session.end().catch(() => {});
        return;
      }
    }
    session.requestAnimationFrame(frame);
  }
  session.requestAnimationFrame(frame);
}

export async function mountXrStage(host, { getCanvas, setMacro, getMacro, takeCue = () => {}, notify }) {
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
          const session = await xr.requestSession(mode);
          active = { mode, session };
          session.addEventListener('end', () => { active = null; sync(); }, { once: true });
          await renderSession(session, mode, { getCanvas, setMacro, getMacro, takeCue, notify });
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
  host.hidden = !buttons.length;
  sync();
}
