const PANEL_Z = -2.2;
const HALF_WIDTH = 0.95;
const TOOLBAR_HEIGHT = 0.13;
const TOOLS = ['Back', 'Go', 'Size', 'Center', 'Exit'];

export function panelTarget([x, y]) {
  return y < TOOLBAR_HEIGHT
    ? { tool: TOOLS[Math.min(TOOLS.length - 1, Math.floor(x * TOOLS.length))] }
    : { macros: [x, (y - TOOLBAR_HEIGHT) / (1 - TOOLBAR_HEIGHT)] };
}

export function stageCoordinates(matrix, halfWidth, halfHeight) {
  const dz = -matrix[10];
  if (Math.abs(dz) < 0.0001) return null;
  const distance = (PANEL_Z - matrix[14]) / dz;
  if (distance < 0) return null;
  const x = (matrix[12] - matrix[8] * distance) / halfWidth;
  const y = (matrix[13] - matrix[9] * distance) / halfHeight;
  return Math.abs(x) <= 1 && Math.abs(y) <= 1 ? [(x + 1) / 2, (y + 1) / 2] : null;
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
    varying vec2 uv;
    void main() {
      uv = corner * .5 + .5;
      gl_Position = projection * view * vec4(corner * halfSize, ${PANEL_Z}, 1.);
    }`);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform sampler2D artwork;
    uniform sampler2D toolbar;
    uniform vec2 cursor;
    varying vec2 uv;
    void main() {
      vec4 color = uv.y < ${TOOLBAR_HEIGHT}
        ? texture2D(toolbar, vec2(uv.x, 1. - uv.y / ${TOOLBAR_HEIGHT}))
        : texture2D(artwork, vec2(uv.x, (1. - uv.y) / ${1 - TOOLBAR_HEIGHT}));
      float dotMark = 1. - smoothstep(.005, .008, distance(uv, cursor));
      gl_FragColor = vec4(mix(color.rgb, vec3(.65, .92, 1.), dotMark), 1.);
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
  const cursor = gl.getUniformLocation(program, 'cursor');
  return {
    render(layer, pose, canvas, width, height, pointer, transparent) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.clearColor(0, 0, 0, transparent ? 0 : 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.uniform2f(halfSize, width, height);
      gl.uniform2f(cursor, ...(pointer ?? [-2, -2]));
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

async function renderSession(session, mode, getCanvas, setMacro, takeCue, notify) {
  const gl = document.createElement('canvas').getContext('webgl', { alpha: true, xrCompatible: true });
  if (!gl) throw new Error('WebGL is unavailable for this XR session.');
  await gl.makeXRCompatible();
  const base = await session.requestReferenceSpace('local');
  let space = base;
  const layer = new XRWebGLLayer(session, gl, { alpha: mode === 'immersive-ar' });
  session.updateRenderState({ baseLayer: layer });
  const renderer = startRenderer(gl);
  const held = new Set();
  const scales = [1, 0.78, 1.22];
  let size = 0, centerRequested = false;
  const widthFor = () => HALF_WIDTH * scales[size];
  const heightFor = (canvas) => widthFor() * canvas.height / canvas.width / (1 - TOOLBAR_HEIGHT);
  const aim = (frame, source, height) => {
    const target = frame.getPose(source.targetRaySpace, space);
    return target && stageCoordinates(target.transform.matrix, widthFor(), height);
  };
  const apply = ([x, y]) => {
    setMacro(0, x);
    setMacro(1, y);
  };
  session.addEventListener('selectstart', ({ inputSource, frame }) => {
    const canvas = getCanvas();
    const hit = canvas?.width && aim(frame, inputSource, heightFor(canvas));
    if (!hit) return;
    const target = panelTarget(hit);
    if (target.macros) {
      held.add(inputSource);
      apply(target.macros);
    } else if (target.tool === 'Size') size = (size + 1) % scales.length;
    else if (target.tool === 'Back' || target.tool === 'Go') takeCue(target.tool === 'Go' ? 1 : -1);
    else if (target.tool === 'Exit') session.end().catch(() => {});
    else if (target.tool === 'Center') centerRequested = true;
  });
  function recenter(frame) {
    const view = frame.getViewerPose(base)?.transform;
    if (!view) return;
    const m = view.matrix;
    const yaw = Math.atan2(m[8], m[10]) / 2;
    space = base.getOffsetReferenceSpace(new XRRigidTransform(view.position, { x: 0, y: Math.sin(yaw), z: 0, w: Math.cos(yaw) }));
  }
  session.addEventListener('selectend', ({ inputSource }) => held.delete(inputSource));
  session.addEventListener('inputsourceschange', ({ removed }) => removed.forEach((source) => held.delete(source)));
  session.addEventListener('end', () => renderer.dispose(), { once: true });
  function frame(_time, current) {
    if (centerRequested) {
      centerRequested = false;
      recenter(current);
    }
    const pose = current.getViewerPose(space);
    const canvas = getCanvas();
    if (pose && canvas?.width && canvas.height) {
      const height = heightFor(canvas);
      let pointer;
      for (const source of session.inputSources) {
        const hit = aim(current, source, height);
        if (!hit) continue;
        pointer ??= hit;
        const target = panelTarget(hit);
        if (held.has(source) && target.macros) {
          pointer = hit;
          apply(target.macros);
          break;
        }
      }
      try {
        renderer.render(layer, pose, canvas, widthFor(), height, pointer, mode === 'immersive-ar');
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

export async function mountXrStage(host, { getCanvas, setMacro, takeCue = () => {}, notify }) {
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
          await renderSession(session, mode, getCanvas, setMacro, takeCue, notify);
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
