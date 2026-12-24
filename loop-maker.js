// Loops made by the studio itself: short pictures drawn frame by frame from a
// formula that ends exactly where it began, stored as ordinary clips. Everything
// here is this project's own work, so the clips are free to use anywhere.
import { encode } from './image-sequence.js';

export const LOOP_FPS = 30,
  LOOP_SIZES = { '1280x720': [1280, 720], '1920x1080': [1920, 1080], '1080x1920': [1080, 1920], '1080x1080': [1080, 1080] };
const MAX_SECONDS = 60;

// Each look is the body of `float look(vec2 p)`: p has its zero in the middle and
// runs from -0.5 to 0.5 over the picture's height. `phase` goes from 0 to 1 once
// a loop, so it may only appear as a whole number of turns, or inside fract().
export const LOOPS = [
  { id: 'rings', name: 'Rings', body: 'float d = length(p) * detail; return pow(0.5 + 0.5 * cos(TAU * (d - phase * 2.0)), 6.0) * smoothstep(0.0, 0.6, d);' },
  { id: 'tunnel', name: 'Tunnel', body: 'float d = length(p) + 1e-4; vec2 g = vec2(atan(p.y, p.x) / TAU * 12.0, detail * 0.35 / d + phase * 4.0); vec2 e = abs(fract(g) - 0.5); return smoothstep(0.38, 0.47, max(e.x, e.y)) * smoothstep(0.02, 0.4, d);' },
  { id: 'stripes', name: 'Drifting stripes', body: 'float bend = 0.12 * sin(TAU * (p.y + phase)); return smoothstep(0.0, 0.08, abs(fract((p.x + p.y * 0.6 + bend) * detail - phase * 2.0) - 0.5) - 0.2);' },
  { id: 'liquid', name: 'Liquid', body: 'vec2 q = p * detail * 0.6; for (int i = 1; i < 6; i++) { float n = float(i); q += vec2(sin(q.y * 1.3 + TAU * (phase + n * 0.17)), cos(q.x * 1.1 - TAU * (phase + n * 0.29))) * 0.7; } return 0.5 + 0.5 * sin(q.x + q.y);' },
  { id: 'dots', name: 'Pulsing dots', body: 'vec2 g = p * detail * 2.0, c = floor(g) + 0.5; float size = 0.27 + 0.2 * sin(TAU * (phase - length(c) * 0.12)); return 1.0 - smoothstep(size - 0.05, size + 0.05, length(g - c)); ' },
  { id: 'star', name: 'Turning star', body: 'float a = atan(p.y, p.x) / TAU, d = length(p); float n = floor(detail) + 1.0; float ray = abs(fract(a * n + phase + 0.35 * sin(TAU * (d * 1.5 - phase))) - 0.5) * 2.0; return smoothstep(0.45, 0.6, ray) * smoothstep(0.02, 0.2, d);' },
  { id: 'waves', name: 'Neon waves', body: 'float v = 0.0; for (int i = 0; i < 7; i++) { float n = float(i); float y = (n - 3.0) * 0.09 + 0.09 * sin(TAU * (p.x * (0.5 + n * 0.08) * detail * 0.2 + phase * (1.0 + mod(n, 2.0)) + n * 0.13)); v += 0.0035 / (abs(p.y - y) + 0.002); } return min(1.0, v); ' },
  { id: 'stars', name: 'Star flight', body: 'float v = 0.0; for (int i = 0; i < 6; i++) { float z = fract(phase + float(i) / 6.0); vec2 g = p * mix(detail * 3.0, 0.6, z), c = floor(g); vec2 h = hash(c + float(i) * 17.0); float r = length(fract(g) - 0.2 - 0.6 * h); v += smoothstep(0.09, 0.0, r) * step(0.55, h.x) * smoothstep(0.0, 0.3, z) * smoothstep(1.0, 0.85, z); } return min(1.0, v); ' },
  { id: 'rain', name: 'Falling light', body: 'float x = p.x * detail * 4.0, c = floor(x); vec2 h = hash(vec2(c, 3.0)); float y = fract(p.y + h.x + phase * (1.0 + floor(h.y * 3.0))); return smoothstep(0.65, 1.0, 1.0 - y) * smoothstep(0.5, 0.2, abs(fract(x) - 0.5)); ' },
  { id: 'squares', name: 'Turning squares', body: 'vec2 g = p * detail, c = floor(g), q = fract(g) - 0.5; float a = TAU * 0.25 * (smoothstep(0.0, 1.0, clamp(fract(phase + 0.03 * (c.x + c.y)) * 1.5, 0.0, 1.0)) + mod(c.x + c.y, 2.0) * 0.5); q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; float s = max(abs(q.x), abs(q.y)); return smoothstep(0.36, 0.33, s) - 0.75 * smoothstep(0.27, 0.24, s); ' },
];
export const loopById = (id) => LOOPS.find((l) => l.id === id) || LOOPS[0];

/** Whole frames for a length in seconds, and how long each stands (µs) so the loop keeps the tempo. */
export function loopFrames(seconds) {
  if (!(seconds > 0) || seconds > MAX_SECONDS) throw new Error('A loop can last up to ' + MAX_SECONDS + ' seconds. Choose fewer bars.');
  const count = Math.max(2, Math.round(seconds * LOOP_FPS));
  return { count, duration: (seconds * 1e6) / count };
}

const VERTEX = '#version 300 es\nin vec2 at;void main(){gl_Position=vec4(at,0.,1.);}';
export const loopShader = (look) => `#version 300 es
precision highp float;
out vec4 color;
uniform vec2 size;
uniform float phase, detail;
uniform vec3 dark, light;
const float TAU = 6.28318530718;
vec2 hash(vec2 c) {
  uvec2 q = uvec2(ivec2(c) + 32768) * uvec2(1597334673u, 3812015801u);
  uint n = (q.x ^ q.y) * 1597334673u;
  n ^= n >> 16;
  return vec2(n & 65535u, (n * 2798796415u) >> 16) / 65535.0;
}
float look(vec2 p) {
  ${look.body}
}
void main() {
  // Four samples a pixel keep edges smooth after encoding.
  float v = 0.0;
  for (int i = 0; i < 4; i++) v += clamp(look((gl_FragCoord.xy + vec2(i & 1, i >> 1) * 0.5 - 0.25 - 0.5 * size) / size.y), 0.0, 1.0);
  color = vec4(mix(dark, light, v * 0.25), 1.0);
}`;

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** Draws a look into its own canvas: draw(phase from 0 to 1). */
export function createLoopPainter({ id, dark = '#05060f', light = '#58e6ff', detail = 6 }, width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('Making loops needs WebGL 2.');
  const program = gl.createProgram();
  for (const [type, text] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, loopShader(loopById(id))],
  ]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, text);
    gl.compileShader(sh);
    gl.attachShader(program, sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) || 'The loop could not be drawn.');
  }
  gl.bindAttribLocation(program, 0, 'at');
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = (n) => gl.getUniformLocation(program, n);
  gl.viewport(0, 0, width, height);
  gl.uniform2f(u('size'), width, height);
  gl.uniform1f(u('detail'), detail);
  gl.uniform3fv(u('dark'), rgb(dark));
  gl.uniform3fv(u('light'), rgb(light));
  const phase = u('phase');
  return {
    canvas,
    draw(at) {
      gl.uniform1f(phase, at);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}

/** Makes the clip file. */
export async function makeLoop({ size = '1280x720', seconds, progress, ...look }) {
  const [width, height] = LOOP_SIZES[size] || LOOP_SIZES['1280x720'];
  const { count, duration } = loopFrames(seconds);
  const painter = createLoopPainter(look, width, height);
  try {
    async function* frames() {
      for (let i = 0; i < count; i++) {
        painter.draw(i / count);
        yield { image: painter.canvas, duration };
      }
    }
    const { blob } = await encode(frames(), width, height, LOOP_FPS, (n) => progress?.(n / count));
    return new File([blob], loopById(look.id).name + ' loop.webm', { type: 'video/webm' });
  } finally {
    painter.dispose();
  }
}
