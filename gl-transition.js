// GL Transitions (gl-transitions.com, MIT) and luma-matte wipes for cue
// changes. A cue transition 'gl:Name' runs that GLSL transition on a small
// WebGL canvas; 'luma-in' and 'luma-out' wipe along the brightness of the
// incoming or outgoing picture. Shaders compile once and are kept.
import { GL_TRANSITION_NAMES } from './gl-transition-names.js';

export const GL_PREFIX = 'gl:';
export const isGlTransition = (id) => typeof id === 'string' && /^gl:[A-Za-z0-9_]{1,48}$/.test(id);
export const glTransitionName = (id) => id.slice(GL_PREFIX.length);
const NAMES = new Set(GL_TRANSITION_NAMES.map(([n]) => n));
export const hasGlTransition = (id) => isGlTransition(id) && NAMES.has(glTransitionName(id));

// Luma wipes: the picture's brightness decides where the change happens first.
export const LUMA_TRANSITIONS = [
  ['luma-in', 'Luma wipe: bright parts of the new look first'],
  ['luma-out', 'Luma wipe: dark parts of the old look first'],
];
const LUMA = {
  'luma-in': `vec4 transition(vec2 uv) {
  vec4 a = getFromColor(uv), b = getToColor(uv);
  float l = dot(b.rgb, vec3(0.299, 0.587, 0.114));
  return mix(a, b, smoothstep(1.0 - l - 0.12, 1.0 - l + 0.12, progress * 1.24 - 0.12));
}`,
  'luma-out': `vec4 transition(vec2 uv) {
  vec4 a = getFromColor(uv), b = getToColor(uv);
  float l = dot(a.rgb, vec3(0.299, 0.587, 0.114));
  return mix(a, b, smoothstep(l - 0.12, l + 0.12, progress * 1.24 - 0.12));
}`,
};

const VERTEX = `attribute vec2 _p;
varying vec2 _uv;
void main() {
  gl_Position = vec4(_p, 0.0, 1.0);
  _uv = _p * 0.5 + 0.5;
}`;
const prelude = `precision highp float;
varying vec2 _uv;
uniform sampler2D _from, _to;
uniform float progress, ratio;
vec4 getFromColor(vec2 uv) { return texture2D(_from, uv); }
vec4 getToColor(vec2 uv) { return texture2D(_to, uv); }
`;
// The fragment source for a transition body (its uniforms and transition()).
export function fragmentSource(body) {
  return prelude + body + '\nvoid main() { gl_FragColor = transition(_uv); }\n';
}

let library = null;
export function loadGlTransitions() {
  library ||= import('./vendor/gl-transitions-3.7.0.js').then(
    (m) => new Map(m.default.map((t) => [t.name, t])),
  );
  return library;
}

// setUniform per gl-transitions parameter type.
function setParam(gl, loc, type, value) {
  if (loc === null || value === undefined) return;
  const v = Array.isArray(value) ? value : [value];
  switch (type) {
    case 'float':
      return gl.uniform1f(loc, Number(v[0]));
    case 'int':
    case 'bool':
      return gl.uniform1i(loc, Number(v[0]) | 0);
    case 'vec2':
      return gl.uniform2f(loc, v[0], v[1]);
    case 'vec3':
      return gl.uniform3f(loc, v[0], v[1], v[2]);
    case 'vec4':
      return gl.uniform4f(loc, v[0], v[1], v[2], v[3]);
    case 'ivec2':
      return gl.uniform2i(loc, v[0] | 0, v[1] | 0);
  }
}

export function createGlTransitions(doc = globalThis.document) {
  let canvas = null,
    gl = null,
    failed = false,
    lib = null,
    loading = null;
  const programs = new Map();
  const textures = {};
  function setup() {
    programs.clear();
    canvas = doc.createElement('canvas');
    gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is unavailable.');
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const k of ['from', 'to']) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      textures[k] = t;
    }
  }
  function compile(id, body, types = {}, params = {}) {
    const shader = (kind, src) => {
      const s = gl.createShader(kind);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'Shader error');
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fragmentSource(body)));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'Link error');
    const entry = {
      program: p,
      pos: gl.getAttribLocation(p, '_p'),
      progress: gl.getUniformLocation(p, 'progress'),
      ratio: gl.getUniformLocation(p, 'ratio'),
      from: gl.getUniformLocation(p, '_from'),
      to: gl.getUniformLocation(p, '_to'),
      params: Object.entries(types).map(([name, type]) => [gl.getUniformLocation(p, name), type, params[name]]),
    };
    programs.set(id, entry);
    return entry;
  }
  function programFor(id) {
    if (programs.has(id)) return programs.get(id);
    if (LUMA[id]) return compile(id, LUMA[id]);
    if (!lib) {
      loading ||= loadGlTransitions().then((m) => (lib = m));
      return null; // first frames fall back to a crossfade while the library loads
    }
    const t = lib.get(glTransitionName(id));
    if (!t) return programs.set(id, null).get(id);
    try {
      return compile(id, t.glsl, t.types, t.params);
    } catch (e) {
      if (gl.isContextLost()) return null;
      console.warn('GL transition ' + t.name + ' did not compile:', e.message);
      return programs.set(id, null).get(id);
    }
  }
  return {
    // Draws one frame into the 2D brush; returns false to fall back to a crossfade.
    draw(brush, from, to, k, id, w, h) {
      if (failed) return false;
      try {
        // A context the browser took away is replaced.
        if (!gl || gl.isContextLost()) setup();
      } catch (e) {
        failed = true;
        console.warn('GL transitions unavailable:', e.message);
        return false;
      }
      const entry = programFor(id);
      if (!entry) return false;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.useProgram(entry.program);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      for (const [unit, key, src] of [
        [0, 'from', from],
        [1, 'to', to],
      ]) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, textures[key]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.uniform1i(entry.from, 0);
      gl.uniform1i(entry.to, 1);
      gl.uniform1f(entry.progress, k);
      gl.uniform1f(entry.ratio, w / h);
      for (const [loc, type, value] of entry.params) setParam(gl, loc, type, value);
      gl.enableVertexAttribArray(entry.pos);
      gl.vertexAttribPointer(entry.pos, 2, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      brush.drawImage(canvas, 0, 0, w, h);
      return true;
    },
    // Compiles a transition ahead of time (for the cue menu's preview and tests).
    async prepare(id) {
      if (isGlTransition(id)) {
        loading ||= loadGlTransitions().then((m) => (lib = m));
        await loading;
      }
      if (!gl || gl.isContextLost()) setup();
      return !!programFor(id);
    },
  };
}
