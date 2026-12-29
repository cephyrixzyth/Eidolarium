// Sound written as a shader: vec2 mainSound(int samp, float time), as on Shadertoy.
// The graphics card works out blocks of samples as pixels, two bytes to a channel.
const SIDE = 256;
export const SHADER_SOUND = `// iNote is the pitch in Hz of the key you play (middle C without keys).
vec2 mainSound(int samp, float time) {
  float beat = fract(time * iBpm / 60.0);
  float bell = sin(6.2831 * iNote * time + 2.0 * sin(6.2831 * iNote * 1.5 * time)) * exp(-3.0 * beat);
  float bass = sin(6.2831 * iNote * 0.25 * time) * 0.5;
  return vec2(bell * 0.4 + bass, bell * 0.3 + bass);
}`;
export const isShaderSound = (code) => typeof code === 'string' && /\bvec2\s+mainSound\s*\(/.test(code);
export function fragmentFor(code) {
  const old = /\bmainSound\s*\(\s*(in\s+)?float\b/.test(code);
  return `#version 300 es
precision highp float;
precision highp int;
uniform int eStart;
uniform float iSampleRate, iNote, iBpm;
uniform vec4 iDate;
out vec4 eOut;
#line 1
${code}
void main() {
  int samp = eStart + int(gl_FragCoord.x) + int(gl_FragCoord.y) * ${SIDE};
  float time = float(samp) / iSampleRate;
  vec2 y = clamp(${old ? 'mainSound(time)' : 'mainSound(samp, time)'}, -1.0, 1.0);
  vec2 v = floor((0.5 + 0.5 * y) * 65535.0 + 0.5);
  eOut = vec4(mod(v.x, 256.0), floor(v.x / 256.0), mod(v.y, 256.0), floor(v.y / 256.0)) / 255.0;
}`;
}
/** Two planes of samples from the pixels. */
export function samplesOf(pixels, count) {
  const out = [new Float32Array(count), new Float32Array(count)];
  for (let i = 0; i < count; i++) for (const c of [0, 1]) out[c][i] = (pixels[i * 4 + c * 2] + pixels[i * 4 + c * 2 + 1] * 256) / 32767.5 - 1;
  return out;
}
export function createShaderSound(canvas = new OffscreenCanvas(SIDE, SIDE)) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: false });
  if (!gl) throw new Error('Sound from a shader needs WebGL 2.');
  let program = null;
  const pixels = new Uint8Array(SIDE * SIDE * 4);
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIDE, SIDE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  gl.viewport(0, 0, SIDE, SIDE);
  gl.disable(gl.DITHER);
  return {
    block: SIDE * SIDE,
    /** Compiles the code; the message names the line. */
    use(code) {
      if (!isShaderSound(code)) throw new Error('Write a function vec2 mainSound(int samp, float time).');
      const next = gl.createProgram();
      for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, fragmentFor(code)]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, text);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          const [, line, what] = /ERROR: \d+:(\d+): (.*)/.exec(gl.getShaderInfoLog(s) || '') || [];
          gl.deleteProgram(next);
          throw new Error(what ? 'Line ' + line + ': ' + what : 'The shader does not compile.');
        }
        gl.attachShader(next, s);
        gl.deleteShader(s);
      }
      gl.linkProgram(next);
      if (!gl.getProgramParameter(next, gl.LINK_STATUS)) throw new Error('The shader does not link.');
      if (program) gl.deleteProgram(program);
      program = next;
    },
    /** The samples from `start` on: a whole block. */
    render(start, rate, { note = 261.63, bpm = 120 } = {}) {
      gl.useProgram(program);
      const at = (n) => gl.getUniformLocation(program, n);
      gl.uniform1i(at('eStart'), start);
      gl.uniform1f(at('iSampleRate'), rate);
      gl.uniform1f(at('iNote'), note);
      gl.uniform1f(at('iBpm'), bpm);
      const d = new Date();
      gl.uniform4f(at('iDate'), d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds());
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return samplesOf(pixels, SIDE * SIDE);
    },
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}
