// Helper functions and patterns to drop into a shader, written for Eidolarium
// (MIT, like the rest of the studio). Each says what it needs first. The random
// number follows "Hash without Sine", Copyright (c) 2014 David Hoskins, MIT:
// vendor/adapted-code.LICENSE.
export const SNIPPETS = [
  { id: 'rotate', name: 'Rotate a point', code: `mat2 turn(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}` },
  { id: 'hash', name: 'Random number', code: `float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1130, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}` },
  { id: 'noise', name: 'Smooth noise', needs: ['hash'], code: `float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}` },
  { id: 'fbm', name: 'Clouds (layered noise)', needs: ['noise', 'rotate'], code: `float clouds(vec2 p) {
  float sum = 0.0, size = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += size * noise(p);
    p = turn(0.6) * p * 2.03 + 7.1;
    size *= 0.5;
  }
  return sum;
}` },
  { id: 'cells', name: 'Cells', needs: ['hash'], code: `float cells(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float near = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 seed = i + o;
    vec2 d = o + 0.5 + 0.4 * sin(TIME + 6.2832 * vec2(hash(seed), hash(seed + 19.7))) - f;
    near = min(near, dot(d, d));
  }
  return sqrt(near);
}` },
  { id: 'palette', name: 'Cosine palette', code: `vec3 palette(float t) {
  return 0.5 + 0.5 * cos(6.2832 * (t + vec3(0.0, 0.33, 0.67)));
}` },
  { id: 'hsv', name: 'Hue to colour', code: `vec3 hueColor(float h, float s, float v) {
  vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}` },
  { id: 'fold', name: 'Kaleidoscope fold', code: `vec2 fold(vec2 p, float sides) {
  float part = 6.2832 / sides;
  float a = abs(mod(atan(p.y, p.x) + part * 0.5, part) - part * 0.5);
  return length(p) * vec2(cos(a), sin(a));
}` },
  { id: 'shapes', name: 'Distance to shapes', code: `float circle(vec2 p, float r) { return length(p) - r; }
float box(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}` },
  { id: 'blend', name: 'Melt two shapes together', code: `float melt(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}` },
  { id: 'glow', name: 'Glow around a shape', code: `float glow(float d, float size) {
  return size / (abs(d) + size);
}` },
  { id: 'beat', name: 'Beat pulse', code: `float beatPulse(float sharpness) {
  return exp(-sharpness * eidolariumBeat.x);
}` },
  { id: 'band', name: 'Level of one frequency band', code: `float band(float x) {
  return texture(eidolariumSpectrum, vec2(clamp(x, 0.01, 0.99), 0.5)).r;
}` },
  { id: 'grain', name: 'Film grain and vignette', needs: ['hash'], code: `vec3 finish(vec3 c, vec2 uv) {
  c *= 1.0 - 0.45 * dot(uv - 0.5, uv - 0.5) * 2.0;
  return c + (hash(uv * RENDERSIZE + fract(TIME) * 91.0) - 0.5) * 0.04;
}` },
];

const names = (code) => [...code.matchAll(/^(?:float|vec[234]|mat[234]|int|bool)\s+(\w+)\s*\(/gm)].map((m) => m[1]);
/** The snippet with whatever it needs that `source` does not already have. */
export function snippetText(id, source = '') {
  const out = [],
    done = new Set();
  const add = (key) => {
    const s = SNIPPETS.find((x) => x.id === key);
    if (!s || done.has(key)) return;
    done.add(key);
    (s.needs || []).forEach(add);
    if (!names(s.code).every((n) => new RegExp('\\b(?:float|vec[234]|mat[234])\\s+' + n + '\\s*\\(').test(source))) out.push(s.code);
  };
  add(id);
  return out.join('\n');
}
/** Where helpers go: before the line that starts main(), or at the end. */
export function helperPlace(source) {
  const at = source.search(/^[ \t]*void\s+main\s*\(/m);
  return at < 0 ? source.length : at;
}
