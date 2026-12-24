// Effects for clip layers: an ordered chain on a clip, then one on its layer,
// drawn with WebGL before the picture is blended over the program. Effects listed
// before a clip's first Position effect see the clip at its own size; the rest see
// the whole frame. A layer can also be a mask for what is below it.
//
// The list is plain data in the show: { type, <settings>, mix, blend, off, anim }.
// Defaults are left out. anim moves a setting: { setting: { from, to, seconds, mode, back } }.

const slider = (label, value, min, max, step = 0.01) => ({ label, value, min, max, step });
const toggle = (label, value = false) => ({ label, value, toggle: true });
const colour = (label, value) => ({ label, value, colour: true });
export const CLIP_FX = {
  transform: {
    label: 'Position',
    params: {
      x: slider('Across', 0, -2, 2),
      y: slider('Down', 0, -2, 2),
      scaleX: slider('Width ×', 1, -10, 10),
      scaleY: slider('Height ×', 1, -10, 10),
      rotate: slider('Turn °', 0, -360, 360, 1),
    },
  },
  levels: { label: 'Levels', params: { base: slider('Brightness', 0.5, 0, 1), ratio: slider('Contrast', 0.5, 0, 1) } },
  hue: { label: 'Hue', params: { hue: slider('Hue', 0, 0, 1), sat: slider('Saturation ×', 1, 0, 2) } },
  channels: {
    label: 'Colour channels',
    params: { red: toggle('Red', true), green: toggle('Green', true), blue: toggle('Blue', true), alpha: toggle('Transparency', true) },
  },
  colorize: { label: 'Colorize', params: { color: colour('Colour', '#ff0000'), contrast: slider('Contrast', 0.2, 0, 1) } },
  mirror: { label: 'Mirror', params: { x: slider('Line', 0.5, 0, 1), flip: toggle('Use the other side') } },
  slide: { label: 'Slide', params: { x: slider('Across', 0, -1, 1), y: slider('Down', 0, -1, 1) } },
  automask: { label: 'Dark to clear', params: { contrast: slider('Contrast', 0.5, 0, 1) } },
  roundmask: {
    label: 'Round mask',
    params: { size: slider('Size', 0.4, 0, 1), blur: slider('Soft edge', 0.07, 0, 1), invert: toggle('Hide the middle') },
  },
  mask: { label: 'Picture mask', params: { invert: toggle('Invert') }, image: true },
  edges: { label: 'Edges', params: { amount: slider('Strength', 0.2, 0, 1), color: colour('Colour', '#ffffff') } },
  polkadot: { label: 'Dots', params: { size: slider('Dot size', 0.1, 0.002, 0.5, 0.001) } },
  triangles: { label: 'Triangles', params: { size: slider('Size', 0.125, 0.01, 0.5, 0.005) } },
  blur: { label: 'Blur', params: { amount: slider('Amount', 0.2, 0, 1) } },
  trails: { label: 'Trails', params: { feedback: slider('Length', 0.9, 0, 0.99) } },
  frameblend: { label: 'Frame blend', params: { amount: slider('Amount', 0.5, 0, 0.99) } },
};
export const FX_BLENDS = [
  ['normal', 'Normal'],
  ['add', 'Add'],
  ['screen', 'Screen'],
  ['lighten', 'Lighten'],
];
export const FX_MOVES = [
  ['loop', 'Loop'],
  ['pingpong', 'Ping-pong'],
  ['random', 'Random'],
];
export const MAX_CLIP_FX = 12;
const MASK_IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const MAX_MASK_IMAGE = 300000; // characters of data URL

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// Reads a saved chain: unknown effects and bad values are dropped, defaults left out.
export function cleanClipFx(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const saved of list) {
    const kind = saved && typeof saved === 'object' && Object.hasOwn(CLIP_FX, saved.type) ? CLIP_FX[saved.type] : null;
    if (!kind || out.length >= MAX_CLIP_FX) continue;
    const fx = { type: saved.type };
    const anim = {};
    for (const [name, p] of Object.entries(kind.params)) {
      const v = saved[name];
      const ok = p.toggle ? typeof v === 'boolean' : p.colour ? /^#[0-9a-f]{6}$/i.test(v) : Number.isFinite(v);
      if (ok) {
        const value = p.toggle || p.colour ? v : clamp(v, p.min, p.max);
        if (value !== p.value) fx[name] = value;
      }
      const a = saved.anim?.[name];
      if (a && !p.toggle && !p.colour && Number.isFinite(a.from) && Number.isFinite(a.to) && a.seconds > 0) {
        anim[name] = {
          from: clamp(a.from, p.min, p.max),
          to: clamp(a.to, p.min, p.max),
          seconds: clamp(Number(a.seconds) || 4, 0.05, 3600),
          mode: FX_MOVES.some(([id]) => id === a.mode) ? a.mode : 'loop',
        };
        if (a.back === true) anim[name].back = true;
      }
    }
    if (Object.keys(anim).length) fx.anim = anim;
    if (Number.isFinite(saved.mix) && clamp(saved.mix, 0, 1) !== 1) fx.mix = clamp(saved.mix, 0, 1);
    if (saved.blend !== 'normal' && FX_BLENDS.some(([id]) => id === saved.blend)) fx.blend = saved.blend;
    if (saved.off === true) fx.off = true;
    if (kind.image && typeof saved.image === 'string' && saved.image.length <= MAX_MASK_IMAGE && MASK_IMAGE.test(saved.image)) fx.image = saved.image;
    out.push(fx);
  }
  return out;
}
export const activeFx = (list) => (list || []).filter((f) => !f.off && f.mix !== 0);

// An effect's setting at t seconds into the clip.
export function fxValue(fx, name, t = 0) {
  const p = CLIP_FX[fx.type].params[name];
  const a = fx.anim?.[name];
  if (!a) return fx[name] ?? p.value;
  const turns = Math.max(0, t) / a.seconds;
  let phase = turns % 1;
  if (a.mode === 'pingpong') phase = 1 - Math.abs((turns % 2) - 1);
  else if (a.mode === 'random') phase = Math.abs(Math.sin(Math.floor(Math.max(0, t) * 10) * 12.9898) * 43758.5453) % 1;
  if (a.back) phase = 1 - phase;
  return a.from + (a.to - a.from) * phase;
}

const VERTEX = `#version 300 es
in vec2 pos;
out vec2 uv;
void main() { uv = (pos + 1.0) * 0.5; gl_Position = vec4(pos, 0.0, 1.0); }`;
// Pictures are premultiplied, with uv (0, 0) at the top left in every pass.
const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D src;
uniform sampler2D other;
uniform vec2 size;
uniform vec4 a;
uniform vec4 b;
uniform float mixing;
uniform int blending;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec4 straight(vec4 c) { return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 premul(vec3 c, float alpha) { return vec4(clamp(c, 0.0, 1.0) * alpha, alpha); }
`;
const TAIL = `
void main() {
  vec4 c = fx(uv);
  if (blending < 0) { color = c; return; }
  vec4 o = texture(src, uv);
  if (blending == 1) color = min(o + c * mixing, 1.0);
  else if (blending == 2) color = o + c * mixing - o * c * mixing;
  else if (blending == 3) color = max(o, c * mixing);
  else color = mix(o, c, mixing);
}`;
const BODIES = {
  copy: 'vec4 fx(vec2 p) { return texture(src, p); }',
  flip: 'vec4 fx(vec2 p) { return texture(src, vec2(p.x, 1.0 - p.y)); }',
  // a: offset and scale, b: turn (radians) and the picture's size in the frame.
  transform: `vec4 fx(vec2 p) {
    vec2 q = (p - 0.5 - a.xy) * size;
    float s = sin(b.x), c = cos(b.x);
    q = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
    if (abs(a.z) < 0.0001 || abs(a.w) < 0.0001) return vec4(0.0);
    q = q / a.zw / b.yz + 0.5;
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec4(0.0);
    return texture(src, q);
  }`,
  levels: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    return premul((c.rgb - 0.5) * a.y + a.x, c.a);
  }`,
  hue: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    float s = sin(a.x), k = cos(a.x);
    vec3 axis = vec3(0.57735);
    vec3 turned = c.rgb * k + cross(axis, c.rgb) * s + axis * dot(axis, c.rgb) * (1.0 - k);
    return premul(mix(vec3(luma(turned)), turned, a.y), c.a);
  }`,
  channels: `vec4 fx(vec2 p) {
    vec4 c = texture(src, p);
    return vec4(c.rgb * a.rgb, a.a > 0.5 ? c.a : 1.0);
  }`,
  colorize: `vec4 fx(vec2 p) {
    vec4 c = straight(texture(src, p));
    return premul(a.rgb * clamp((luma(c.rgb) - 0.5) * a.a + 0.5, 0.0, 1.0), c.a);
  }`,
  mirror: `vec4 fx(vec2 p) {
    if (a.y < 0.5 ? p.x > a.x : p.x < a.x) p.x = 2.0 * a.x - p.x;
    return p.x < 0.0 || p.x > 1.0 ? vec4(0.0) : texture(src, p);
  }`,
  slide: 'vec4 fx(vec2 p) { return texture(src, fract(p - a.xy)); }',
  automask: `vec4 fx(vec2 p) {
    vec4 c = texture(src, p);
    return c * clamp(luma(straight(c).rgb) * a.x, 0.0, 1.0);
  }`,
  roundmask: `vec4 fx(vec2 p) {
    float d = length((p - 0.5) * vec2(size.x / size.y, 1.0));
    float inside = 1.0 - smoothstep(a.x - a.y * 0.5, a.x + a.y * 0.5 + 0.001, d);
    return texture(src, p) * (a.z > 0.5 ? 1.0 - inside : inside);
  }`,
  mask: `vec4 fx(vec2 p) {
    vec4 m = texture(other, p);
    float k = luma(m.rgb);
    return texture(src, p) * (a.x > 0.5 ? 1.0 - k : k);
  }`,
  edges: `vec4 fx(vec2 p) {
    vec2 d = 1.0 / size;
    vec3 tl = texture(src, p - d).rgb, tr = texture(src, p + vec2(d.x, -d.y)).rgb;
    vec3 bl = texture(src, p + vec2(-d.x, d.y)).rgb, br = texture(src, p + d).rgb;
    vec3 l = texture(src, p - vec2(d.x, 0.0)).rgb, r = texture(src, p + vec2(d.x, 0.0)).rgb;
    vec3 t = texture(src, p - vec2(0.0, d.y)).rgb, u = texture(src, p + vec2(0.0, d.y)).rgb;
    vec3 gx = tr + 2.0 * r + br - tl - 2.0 * l - bl;
    vec3 gy = bl + 2.0 * u + br - tl - 2.0 * t - tr;
    vec3 e = clamp(sqrt(gx * gx + gy * gy) * a.a, 0.0, 1.0) * a.rgb;
    return vec4(e, max(e.r, max(e.g, e.b)));
  }`,
  polkadot: `vec4 fx(vec2 p) {
    vec2 cell = vec2(a.x, a.x * size.x / size.y);
    vec2 middle = (floor(p / cell) + 0.5) * cell;
    float d = length((p - middle) / cell);
    float soft = 1.5 / max(2.0, a.x * size.x);
    // Each dot is its cell's average, so a thin line passing through does not blink.
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 25; i++) sum += texture(src, middle + (vec2(i % 5, i / 5) - 2.0) * 0.2 * cell);
    return sum / 25.0 * (1.0 - smoothstep(0.45 - soft, 0.45 + soft, d));
  }`,
  triangles: `vec4 fx(vec2 p) {
    vec2 cell = vec2(a.x, a.x * size.x / size.y);
    vec2 q = p / cell, f = fract(q);
    vec2 third = f.x + f.y < 1.0 ? vec2(1.0 / 3.0) : vec2(2.0 / 3.0);
    return texture(src, clamp((floor(q) + third) * cell, 0.0, 1.0));
  }`,
  blur: `vec4 fx(vec2 p) {
    vec4 sum = texture(src, p);
    float total = 1.0;
    for (int i = 1; i <= 12; i++) {
      float x = float(i) / 12.0, w = exp(-x * x * 4.0);
      sum += (texture(src, p + a.xy * x) + texture(src, p - a.xy * x)) * w;
      total += 2.0 * w;
    }
    return sum / total;
  }`,
  trails: 'vec4 fx(vec2 p) { return max(texture(src, p), texture(other, p) * a.x); }',
  frameblend: 'vec4 fx(vec2 p) { return mix(texture(src, p), texture(other, p), a.x); }',
  // A layer used as a mask: b places the masked picture's box in the frame, a.x is the strength.
  masklayer: `vec4 fx(vec2 p) {
    return texture(src, p) * mix(1.0, luma(texture(other, b.xy + p * b.zw).rgb), a.x);
  }`,
  // A finished picture, so it can be mixed over the one before it.
  second: 'vec4 fx(vec2 p) { return texture(other, p); }',
  grey: 'vec4 fx(vec2 p) { return vec4(vec3(luma(texture(src, p).rgb)), 1.0); }',
};
const FEEDBACK = { trails: 'feedback', frameblend: 'amount' };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
// The shader's numbers for one effect at time t. dt keeps feedback the same at any frame rate.
export function fxUniforms(fx, t = 0, dt = 1 / 60) {
  const v = (name) => fxValue(fx, name, t);
  const on = (name) => (v(name) ? 1 : 0);
  const perFrame = (x) => Math.pow(x, dt * 60);
  switch (fx.type) {
    case 'levels': {
      const r = v('ratio');
      return [v('base'), r <= 0.5 ? r * 2 : 0.5 / Math.max(0.01, 1 - r), 0, 0];
    }
    case 'hue':
      return [v('hue') * Math.PI * 2, v('sat'), 0, 0];
    case 'channels':
      return [on('red'), on('green'), on('blue'), on('alpha')];
    case 'colorize':
      return [...rgb(v('color')), 1 + v('contrast') * 4];
    case 'mirror':
      return [v('x'), on('flip'), 0, 0];
    case 'slide':
      return [v('x'), v('y'), 0, 0];
    case 'automask':
      return [1 / Math.max(0.02, 1 - v('contrast')), 0, 0, 0];
    case 'roundmask':
      return [v('size'), v('blur'), on('invert'), 0];
    case 'mask':
      return [on('invert'), 0, 0, 0];
    case 'edges':
      return [...rgb(v('color')), v('amount') * 5];
    case 'polkadot':
    case 'triangles':
      return [v('size'), 0, 0, 0];
    case 'trails':
    case 'frameblend':
      return [perFrame(v(FEEDBACK[fx.type])), 0, 0, 0];
    default:
      return [0, 0, 0, 0];
  }
}

// Draws clips with their effects. picture() makes one layer's picture, masked() applies a
// mask layer to it, and show() returns a canvas holding it. Every picture needs a drop().
export function createClipFx({ onImage = () => {} } = {}) {
  let surface = null,
    gl = null,
    failed = false,
    clock = 0;
  let programs = {},
    pool = [],
    layers = new Map(), // key → { video, history }
    images = new Map(); // data URL → texture, or null while it loads

  function start() {
    if (gl && !gl.isContextLost()) return true;
    if (failed) return false;
    programs = {};
    pool = [];
    layers = new Map();
    images = new Map();
    surface = document.createElement('canvas');
    gl = surface.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) {
      failed = true;
      console.warn('Clip effects need WebGL 2.');
      return false;
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return true;
  }
  function program(name) {
    if (programs[name]) return programs[name];
    const shader = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, HEAD + BODIES[name] + TAIL],
    ]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(name + ': ' + gl.getShaderInfoLog(s));
      gl.attachShader(shader, s);
    }
    gl.bindAttribLocation(shader, 0, 'pos');
    gl.linkProgram(shader);
    gl.useProgram(shader);
    const at = {};
    for (const n of ['src', 'other', 'size', 'a', 'b', 'mixing', 'blending']) at[n] = gl.getUniformLocation(shader, n);
    gl.uniform1i(at.src, 0);
    gl.uniform1i(at.other, 1);
    return (programs[name] = { shader, at });
  }
  function texture() {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  // Render targets are shared by every layer and reused between frames.
  function take(w, h) {
    let t = pool.find((x) => !x.busy && x.w === w && x.h === h);
    if (!t) {
      t = { w, h, tex: texture(), fbo: gl.createFramebuffer() };
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      pool.push(t);
    }
    t.busy = true;
    t.used = clock;
    return t;
  }
  const drop = (t) => {
    if (t) t.busy = false;
  };
  function free(t) {
    gl.deleteTexture(t.tex);
    gl.deleteFramebuffer(t.fbo);
  }
  function pass(name, src, to, { a = [0, 0, 0, 0], b = [0, 0, 0, 0], other = null, mix = 1, blend = -1 } = {}) {
    const p = program(name);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo || null);
    const w = to?.w || surface.width,
      h = to?.h || surface.height;
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.shader);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, other || src);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform2f(p.at.size, w, h);
    gl.uniform4fv(p.at.a, a);
    gl.uniform4fv(p.at.b, b);
    gl.uniform1f(p.at.mixing, mix);
    gl.uniform1i(p.at.blending, blend);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function upload(tex, source) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
  function maskImage(url) {
    if (!url) return null;
    if (images.has(url)) return images.get(url);
    images.set(url, null);
    const img = new Image();
    const into = images;
    img.onload = () => {
      if (into !== images || !into.has(url) || gl.isContextLost()) return;
      const tex = texture();
      upload(tex, img);
      into.set(url, tex);
      onImage();
    };
    img.src = url;
    return null;
  }

  // source: a video or canvas of w x h. rect: where it lands in a W x H frame, before its
  // own Position effect. Returns the finished picture, or null without WebGL.
  function picture({ key, source, w, h, W, H, rect, fx = [], layerFx = [], t = 0, dt = 1 / 60 }) {
    if (!start()) return null;
    W = Math.max(1, Math.round(W));
    H = Math.max(1, Math.round(H));
    let layer = layers.get(key);
    if (!layer) layers.set(key, (layer = { video: texture(), history: new Map() }));
    upload(layer.video, source);
    const kept = new Set();
    const chain = [...activeFx(fx).map((f, i) => ['c' + i, f]), ...activeFx(layerFx).map((f, i) => ['l' + i, f])];
    // Position comes first unless the clip's own chain puts effects before it.
    let place = chain.findIndex(([id, f]) => id[0] === 'c' && f.type === 'transform');
    if (place < 0) chain.unshift(['place', { type: 'transform' }]), (place = 0);
    const cap = Math.min(1, 4096 / Math.max(w, h));
    let current = take(place ? Math.max(1, Math.round(w * cap)) : W, place ? Math.max(1, Math.round(h * cap)) : H);
    const step = (name, options, tw = current.w, th = current.h) => {
      const next = take(tw, th);
      pass(name, current.tex, next, options);
      drop(current);
      current = next;
    };
    if (place) pass('copy', layer.video, current);
    chain.forEach(([id, f], i) => {
      const mix = f.mix ?? 1,
        blend = Math.max(0, FX_BLENDS.findIndex(([b]) => b === f.blend));
      if (f.type === 'transform') {
        const v = (n) => fxValue(f, n, t);
        const first = i === place;
        const at = {
          a: [v('x'), v('y'), v('scaleX'), v('scaleY')],
          b: [(v('rotate') * Math.PI) / 180, first ? rect[2] : W, first ? rect[3] : H, 0],
        };
        if (!first) return step('transform', { ...at, mix, blend });
        if (!place) return pass('transform', layer.video, current, at);
        return step('transform', at, W, H);
      }
      const a = fxUniforms(f, t, dt);
      if (f.type === 'blur') {
        const r = fxValue(f, 'amount', t) * 0.12 * current.h;
        const before = current;
        const wide = take(before.w, before.h);
        pass('blur', before.tex, wide, { a: [r / before.w, 0, 0, 0] });
        const soft = take(before.w, before.h);
        pass('blur', wide.tex, soft, { a: [0, r / before.h, 0, 0] });
        drop(wide);
        if (mix === 1 && !blend) drop(before), (current = soft);
        else {
          // The untouched picture is src, the blurred one is the effect.
          const out = take(before.w, before.h);
          pass('second', before.tex, out, { other: soft.tex, mix, blend });
          drop(before), drop(soft), (current = out);
        }
        return;
      }
      if (f.type === 'mask') {
        const other = maskImage(f.image);
        if (other) step('mask', { a, other, mix, blend });
        return;
      }
      if (FEEDBACK[f.type]) {
        const old = layer.history.get(id);
        const same = old && old.type === f.type && old.target.w === current.w && old.target.h === current.h;
        // The effect's own output is what the next frame fades from.
        const out = take(current.w, current.h);
        pass(f.type, current.tex, out, { a: same ? a : [0, 0, 0, 0], other: same ? old.target.tex : null });
        if (old) drop(old.target);
        layer.history.set(id, { type: f.type, target: out });
        kept.add(id);
        return step('second', { other: out.tex, mix, blend });
      }
      step(f.type, { a, mix, blend });
    });
    for (const [id, old] of layer.history) if (!kept.has(id)) drop(old.target), layer.history.delete(id);
    return current;
  }
  // A mask layer's picture darkens another picture. box: that picture's place in the mask's frame, 0 to 1.
  function masked(target, mask, strength, box = [0, 0, 1, 1]) {
    const out = take(target.w, target.h);
    pass('masklayer', target.tex, out, { a: [strength, 0, 0, 0], b: box, other: mask.tex });
    drop(target);
    return out;
  }
  function show(target, { grey = false } = {}) {
    if (surface.width !== target.w || surface.height !== target.h) {
      surface.width = target.w;
      surface.height = target.h;
    }
    let from = target;
    if (grey) pass('grey', target.tex, (from = take(target.w, target.h)));
    pass('flip', from.tex, null);
    if (grey) drop(from);
    return surface;
  }
  // Once per drawn frame: gives back render targets nothing has used for a while.
  function tidy() {
    if (!gl) return;
    clock++;
    pool = pool.filter((t) => t.busy || clock - t.used < 120 || void free(t));
  }
  function release(key) {
    const layer = layers.get(key);
    if (!layer) return;
    gl.deleteTexture(layer.video);
    for (const { target } of layer.history.values()) drop(target);
    layers.delete(key);
    if (!layers.size) {
      for (const tex of images.values()) if (tex) gl.deleteTexture(tex);
      images = new Map();
    }
  }
  return { picture, masked, show, drop, tidy, release };
}
