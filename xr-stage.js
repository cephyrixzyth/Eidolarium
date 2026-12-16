import { createXrIntents, handOf, HANDS } from './xr-intents.js';
import {
  CONTROLS_HALF_HEIGHT, CONTROLS_HALF_WIDTH, CONTROLS_SIZE, controlsKey, controlsTarget, cueSlotAt, drawControls,
  scrollTo, sliderValue,
} from './xr-controls.js';

const PANEL_Z = -2.2;
const HALF_WIDTH = 0.95;
const TOOLBAR_HEIGHT = 0.13;
const TOOLS = ['Back', 'Go', 'Size', 'Center', 'Exit'];
const HAND_COLORS = { left: [0.65, 0.92, 1], right: [1, 0.78, 0.4] };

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
    uniform float barHeight;
    varying vec2 uv;
    void main() {
      bool bar = uv.y < barHeight;
      vec4 color = bar
        ? texture2D(toolbar, vec2(uv.x, 1. - uv.y / max(barHeight, .001)))
        : texture2D(artwork, vec2(uv.x, (1. - uv.y) / (1. - barHeight)));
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
  const toolbar = makeTexture(1, 'toolbar');
  const texture = makeTexture(0, 'artwork');
  const textures = new Map();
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
  const barHeight = gl.getUniformLocation(program, 'barHeight');
  gl.uniform3fv(cursorColors, HANDS.flatMap((hand) => HAND_COLORS[hand]));
  return {
    // quads: [{ key, source, fresh, panel, width, height, toolbar, cursors, grabbed }]
    // The program quad (key 'program') shows the toolbar; any other quad is a
    // plain textured panel whose texture is only re-sent when fresh is set.
    render(layer, pose, quads, transparent) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.clearColor(0, 0, 0, transparent ? 0 : 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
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
          if (quad.toolbar && mark.tool && hover < 0) hover = TOOLS.indexOf(mark.tool);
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
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }
    },
    dispose() {
      gl.deleteTexture(texture);
      gl.deleteTexture(toolbar);
      for (const own of textures.values()) gl.deleteTexture(own);
      gl.deleteBuffer(corners);
      gl.deleteProgram(program);
    },
  };
}

async function renderSession(session, mode, options) {
  const { getCanvas, setMacro, getMacro, takeCue, notify, cues = null } = options;
  const gl = document.createElement('canvas').getContext('webgl', { alpha: true, xrCompatible: true });
  if (!gl) throw new Error('WebGL is unavailable for this XR session.');
  await gl.makeXRCompatible();
  const base = await session.requestReferenceSpace('local');
  let space = base;
  const layer = new XRWebGLLayer(session, gl, { alpha: mode === 'immersive-ar' });
  session.updateRenderState({ baseLayer: layer });
  const renderer = startRenderer(gl);
  const ids = new WeakMap();
  let nextId = 0;
  const idOf = (source) => {
    if (!ids.has(source)) ids.set(source, ++nextId);
    return ids.get(source);
  };
  const scales = [1, 0.78, 1.22];
  let size = 0, centerRequested = false;
  const panels = { program: homePanel(), controls: homeControls() };
  let grab = null;
  let padBefore = null;
  // Cue strip and slider state. armed is the cue Take fires; drag is a cue
  // being carried to a new place; paramBefore holds a slider's value to cancel to.
  const board = cues && document.createElement('canvas');
  if (board) [board.width, board.height] = CONTROLS_SIZE;
  let armed = null, top = 0, drag = null, paramBefore = null, boardKey = '';
  const controlView = () => {
    const names = cues.list();
    if (Number.isInteger(armed) && armed >= names.length) armed = null;
    return { cues: names, live: cues.live(), armed, top: (top = scrollTo(top, null, names.length)),
      params: cues.params(), drag };
  };
  const targetOf = (uv, hit) => {
    if (hit?.panel !== 'controls') return panelTarget(uv);
    const view = controlView();
    return controlsTarget(uv, { count: view.cues.length, top: view.top, params: view.params.length });
  };
  const intents = createXrIntents(targetOf);
  const widthFor = () => HALF_WIDTH * scales[size];
  const heightFor = (canvas) => widthFor() * canvas.height / canvas.width / (1 - TOOLBAR_HEIGHT);
  const rayOf = (frame, source) => frame.getPose(source.targetRaySpace, space)?.transform.matrix ?? null;
  // The nearer of the two panels under a ray, tagged with which one it is.
  const hitOf = (ray, height) => {
    if (!ray) return null;
    const program = height ? panelHit(ray, panels.program, widthFor(), height) : null;
    const side = board ? panelHit(ray, panels.controls, CONTROLS_HALF_WIDTH, CONTROLS_HALF_HEIGHT) : null;
    if (program && (!side || program.distance <= side.distance)) return { ...program, panel: 'program' };
    return side && { ...side, panel: 'controls' };
  };
  const setPad = ([x, y]) => {
    setMacro(0, x);
    setMacro(1, y);
  };
  function controlDrag(intent) {
    const { kind, index } = intent.drag;
    if (intent.type === 'drag-begin') {
      if (kind === 'cue') {
        armed = index;
        drag = { from: index, to: index };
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
  function act(list) {
    for (const intent of list) {
      if (intent.type === 'macro-begin') padBefore = getMacro ? [getMacro(0), getMacro(1)] : null;
      else if (intent.type === 'macro') setPad(intent.value);
      else if (intent.type === 'macro-cancel' && padBefore) setPad(padBefore);
      else if (intent.type.startsWith('drag-')) controlDrag(intent);
      else if (intent.type === 'grab-start') grab = { ...intent.hit, yaw: panels[intent.hit.panel ?? 'program'].yaw };
      else if (intent.type === 'grab-move' && grab) panels[grab.panel ?? 'program'] = grabbedPanel(intent.ray, grab);
      else if (intent.type === 'grab-end') grab = null;
      else if (intent.type === 'tool') {
        if (intent.name === 'Size') size = (size + 1) % scales.length;
        else if (intent.name === 'Back' || intent.name === 'Go') takeCue(intent.name === 'Go' ? 1 : -1);
        else if (intent.name === 'Exit') session.end().catch(() => {});
        else if (intent.name === 'Center') centerRequested = true;
        else if (intent.name === 'Up' || intent.name === 'Down')
          top = scrollTo(top + (intent.name === 'Up' ? -5 : 5), null, cues.list().length);
        else if (intent.name === 'Take' && Number.isInteger(armed)) cues.take(armed);
      }
    }
  }
  function press(button, { inputSource, frame }) {
    const canvas = getCanvas();
    const ray = rayOf(frame, inputSource);
    const hit = hitOf(ray, canvas?.width ? heightFor(canvas) : 0);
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
    panels.program = homePanel();
    panels.controls = homeControls();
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
      if (carrier) panels[grab.panel ?? 'program'] = grabbedPanel(carrier, grab);
      const samples = rays.map(([id, hand, ray]) => ({ id, hand, ray, hit: hitOf(ray, height) }));
      const { intents: moves, cursors } = intents.frame(samples);
      act(moves);
      const on = (name) => cursors.filter((mark) => (mark.panel ?? 'program') === name);
      const grabbed = (name) => Boolean(grab) && (grab.panel ?? 'program') === name;
      const quads = [{ key: 'program', source: canvas, panel: panels.program, width: widthFor(), height,
        toolbar: true, cursors: on('program'), grabbed: grabbed('program') }];
      if (board) {
        const view = controlView();
        const key = controlsKey(view);
        const fresh = key !== boardKey;
        if (fresh) {
          drawControls(board.getContext('2d'), view);
          boardKey = key;
        }
        quads.push({ key: 'controls', source: board, fresh, panel: panels.controls, width: CONTROLS_HALF_WIDTH,
          height: CONTROLS_HALF_HEIGHT, cursors: on('controls'), grabbed: grabbed('controls') });
      }
      try {
        renderer.render(layer, pose, quads, mode === 'immersive-ar');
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

// cues (optional) drives the control panel: { list() → [name], live() → index
// or -1, take(index), move(from, to), params() → [{ label, value, text }],
// setParam(index, value) }. Without it only the program panel is shown.
export async function mountXrStage(host, { getCanvas, setMacro, getMacro, takeCue = () => {}, notify, cues }) {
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
          await renderSession(session, mode, { getCanvas, setMacro, getMacro, takeCue, notify, cues });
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
