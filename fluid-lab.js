// Fluid: liquid, smoke and fire that the music, a hand and the layer below push
// around. The speed of the fluid is worked out on a coarse grid (the equations
// of a fluid that can't be squeezed), and colour is carried along on a fine one.
import { buildForm, clamp, colorAt, targets, validStops, validateOptions } from './lab-form.js';

export const LOOKS = { ink: 'Ink', oil: 'Oil with gloss', smoke: 'Smoke', fire: 'Fire', lines: 'Contour lines' };
export const SOURCES = {
  fountain: 'Fountains from below',
  crossing: 'Two jets that meet',
  ring: 'Ring that turns',
  wander: 'Wandering brushes',
  rain: 'Drops on every hit',
  spectrum: 'A row that plays the spectrum',
  none: 'None: only the hand and the layer below',
};
export const EMITTERS = 12;
const COLOURS = ['#05070f', '#1d3f8f', '#c43f7a', '#f29b4b', '#fff0cf'];
const limits = {
  seed: [1, 65535, 1],
  rate: [0, 3, 0.01],
  force: [0, 2, 0.01],
  response: [0, 2, 0.01],
  amount: [0, 2, 0.01],
  size: [0.01, 0.15, 0.005],
  swirl: [0, 2, 0.01],
  thickness: [0, 1, 0.01],
  fade: [0, 1, 0.01],
  lift: [-1, 1, 0.01],
  drift: [0, 1, 0.01],
  colours: [0, 1, 0.01],
  below: [0, 2, 0.01],
  handX: [0, 1, 0.001],
  handY: [0, 1, 0.001],
  hand: [0, 1, 0.01],
};
const NAMES = {
  rate: 'Speed',
  force: 'Force of the jets',
  response: 'Audio force',
  amount: 'Colour poured in',
  size: 'Size of the jets',
  swirl: 'Swirls',
  thickness: 'Thickness',
  fade: 'Fades away',
  lift: 'Rises or sinks',
  drift: 'Own currents',
  colours: 'Colours change',
  below: 'Pushed by the layer below',
  handX: 'Hand, left to right',
  handY: 'Hand, top to bottom',
  hand: 'Hand presses',
};
export function fluidDefaults() {
  return {
    look: 'ink',
    source: 'wander',
    seed: 97,
    rate: 1,
    force: 0.8,
    response: 0.8,
    amount: 0.8,
    size: 0.045,
    swirl: 0.7,
    thickness: 0.1,
    fade: 0.3,
    lift: 0,
    drift: 0.3,
    colours: 0.3,
    below: 0,
    belowColour: false,
    handX: 0.5,
    handY: 0.5,
    hand: 0,
    open: false,
    solid: true,
    palette: COLOURS.map((color, i) => ({ color, at: i / (COLOURS.length - 1) })),
  };
}
export function validateFluid(value) {
  const s = validateOptions(value, fluidDefaults(), limits, { look: Object.keys(LOOKS), source: Object.keys(SOURCES) }, ['open', 'solid', 'belowColour']);
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}

const hash = (n) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};
const TAU = Math.PI * 2;

/**
 * Where fluid comes in at a moment: [{ x, y, dx, dy, colour, r, k }], x and y
 * from 0 to 1 with y upwards, dx and dy in heights a second, k how much.
 */
export function emitters(s, t, audio, box = 16 / 9) {
  const bass = audio?.bass || 0,
    hit = audio?.hit || 0,
    push = s.force * (0.35 + s.response * (0.9 * bass + 0.9 * hit)),
    colour = (i) => (i * 0.41 + t * 0.12 * s.colours + hash(s.seed + 5)) % 1,
    at = (i, x, y, dx, dy, k = 1) => ({ x, y, dx: dx * push, dy: dy * push, colour: 0.25 + 0.75 * colour(i), r: s.size, k: k * s.amount * (0.4 + 0.6 * Math.min(1, s.response * (bass + hit))) });
  const a = hash(s.seed) * TAU;
  switch (s.source) {
    case 'fountain':
      return [0, 1, 2].map((i) => at(i, 0.2 + 0.3 * i + 0.04 * Math.sin(t * 0.7 + i * 2 + a), 0.04, 0.5 * Math.sin(t * 0.9 + i * 1.7 + a), 1.8));
    case 'crossing':
      return [0, 1].map((i) => at(i, i ? 0.94 : 0.06, 0.5 + 0.12 * Math.sin(t * 0.43 + i * 2.4 + a), i ? -1.7 : 1.7, 0.35 * Math.sin(t * 0.8 + i + a)));
    case 'ring':
      return [0, 1, 2, 3, 4, 5].map((i) => {
        const w = (i / 6) * TAU + t * 0.4 + a;
        return at(i, 0.5 + (0.3 * Math.cos(w)) / box, 0.5 + 0.3 * Math.sin(w), -1.1 * Math.sin(w) - 0.3 * Math.cos(w), 1.1 * Math.cos(w) - 0.3 * Math.sin(w), 0.7);
      });
    case 'rain': {
      // One drop for each beat of a second and a half, spread by chance; hits make them heavier.
      const out = [];
      for (let i = 0; i < 6; i++) {
        const turn = t * 0.7 + i / 6 + hash(s.seed + i),
          n = Math.floor(turn),
          age = turn - n;
        if (age > 0.12) continue;
        const w = hash(n * 7.3 + i + s.seed) * TAU;
        out.push(at(n + i, 0.1 + 0.8 * hash(n + i * 13.7 + s.seed), 0.1 + 0.8 * hash(n * 3.1 + i + s.seed), Math.cos(w), Math.sin(w), 1.6));
      }
      return out;
    }
    case 'spectrum':
      return Array.from({ length: EMITTERS - 1 }, (_, i) => {
        const bands = audio?.logSpectrum,
          v = bands ? bands[Math.floor(((i + 0.5) / (EMITTERS - 1)) * bands.length)] / 255 : 0;
        return { ...at(i, (i + 0.5) / (EMITTERS - 1), 0.05, 0, 0), dy: s.force * (0.25 + 2.6 * v * s.response), k: s.amount * (0.4 + 1.3 * v), colour: 0.25 + 0.75 * ((i / EMITTERS + t * 0.05 * s.colours) % 1) };
      });
    case 'none':
      return [];
    default:
      return [0, 1, 2, 3].map((i) => {
        const p = (u) => [0.5 + 0.38 * Math.sin(u * (0.31 + 0.07 * i) + i * 1.9 + a), 0.5 + 0.36 * Math.sin(u * (0.43 - 0.05 * i) + i * 2.7 + a * 2)],
          [x, y] = p(t * 1.6),
          [x2, y2] = p(t * 1.6 + 0.05),
          long = Math.hypot((x2 - x) * box, y2 - y) || 1;
        return at(i, x, y, (1.3 * (x2 - x) * box) / long, (1.3 * (y2 - y)) / long);
      });
  }
}

const VERTEX = `#version 300 es
in vec2 pos;
out vec2 uv;
void main() { uv = pos * 0.5 + 0.5; gl_Position = vec4(pos, 0.0, 1.0); }`;
const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform sampler2D a, b, c;
uniform vec2 px, box;
uniform float dt;
`;
const SHADERS = {
  // All jets in one go. what 0: speed, 1: colour.
  pour: `uniform vec4 spot[${EMITTERS}], ink[${EMITTERS}]; uniform int count, what;
  void main() {
    vec4 was = texture(a, uv);
    vec2 x = uv * box;
    for (int i = 0; i < ${EMITTERS}; i++) {
      if (i >= count) break;
      vec2 d = x - spot[i].xy;
      float r = ink[i].w, k = exp(-dot(d, d) / (r * r));
      if (what == 0) was.xy += (spot[i].zw - was.xy) * min(1.0, k * dt * 9.0);
      else { float m = min(1.0, k * dt * 7.0 * spot[i].z); was = was * (1.0 - m) + vec4(ink[i].rgb, 1.0) * m; }
    }
    o = was;
  }`,
  advect: `uniform float keep;
  void main() { o = texture(a, uv - texture(b, uv).xy * dt / box) * keep; }`,
  // The layer below: how bright it is now and how bright it was, and its colour a moment ago.
  see: `void main() { vec3 now = texture(b, uv).rgb; o = vec4(dot(now, vec3(0.3, 0.59, 0.11)), texture(a, uv).x, 0.0, 1.0); }`,
  force: `uniform float time, drift, lift, curl, below;
  float n(vec2 p) { return sin(p.x * 3.1 + time * 0.31) * cos(p.y * 2.7 - time * 0.23) + 0.5 * sin(p.x * 6.7 - p.y * 5.3 + time * 0.47); }
  void main() {
    vec4 v = texture(a, uv);
    vec2 x = uv * box, dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
    float e = 0.01;
    v.xy += dt * drift * vec2(n(x + vec2(0, e)) - n(x - vec2(0, e)), n(x - vec2(e, 0)) - n(x + vec2(e, 0))) / (2.0 * e);
    v.y += dt * lift * texture(b, uv).a;
    // Swirls that the coarse grid would lose are given back. z holds how much each place spins.
    vec2 g = vec2(abs(texture(a, uv + dx).z) - abs(texture(a, uv - dx).z), abs(texture(a, uv + dy).z) - abs(texture(a, uv - dy).z));
    g /= length(g) + 1e-4;
    v.xy += dt * curl * v.z * vec2(g.y, -g.x);
    if (below > 0.0) {
      // What moves in the layer below takes the fluid along: from the change in brightness and its slope.
      vec4 l = texture(c, uv);
      vec2 s = vec2(texture(c, uv + dx).x - texture(c, uv - dx).x, texture(c, uv + dy).x - texture(c, uv - dy).x);
      float d = l.x - l.y;
      v.xy += below * clamp(-d * s / (dot(s, s) + 0.004), -1.0, 1.0) * smoothstep(0.02, 0.12, abs(d));
    }
    v.xy = clamp(v.xy, -4.0, 4.0);
    o = v;
  }`,
  spin: `void main() {
    vec2 dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
    vec4 v = texture(a, uv);
    v.z = 0.5 * (texture(a, uv + dx).y - texture(a, uv - dx).y - texture(a, uv + dy).x + texture(a, uv - dy).x);
    o = v;
  }`,
  thicken: `uniform float k;
  void main() {
    vec2 dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
    o = mix(texture(a, uv), 0.25 * (texture(a, uv + dx) + texture(a, uv - dx) + texture(a, uv + dy) + texture(a, uv - dy)), k);
  }`,
  divergence: `void main() {
    vec2 dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
    o = vec4(0.5 * (texture(a, uv + dx).x - texture(a, uv - dx).x + texture(a, uv + dy).y - texture(a, uv - dy).y), 0.0, 0.0, 1.0);
  }`,
  pressure: `uniform float open;
  void main() {
    vec2 dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
    o = vec4((texture(a, uv + dx).x + texture(a, uv - dx).x + texture(a, uv + dy).x + texture(a, uv - dy).x - texture(b, uv).x) * 0.25, 0.0, 0.0, 1.0);
    // Nothing holds the fluid back at an open edge.
    if (open > 0.5 && min(uv.y, 1.0 - uv.y) < px.y) o.x = 0.0;
  }`,
  project: `uniform float keep, open;
  void main() {
    vec2 dx = vec2(px.x, 0.0), dy = vec2(0.0, px.y);
    vec4 v = texture(a, uv);
    v.xy -= 0.5 * vec2(texture(b, uv + dx).x - texture(b, uv - dx).x, texture(b, uv + dy).x - texture(b, uv - dy).x);
    // Nothing flows out of the picture, unless its top and bottom are open.
    v.xy *= keep * max(clamp(min(uv, 1.0 - uv) / (px * 1.5), 0.0, 1.0), vec2(0.0, open));
    o = v;
  }`,
  // Colour where the layer below moves: its own, or one of the palette's.
  tint: `uniform vec4 ink; uniform float own, below;
  void main() {
    vec4 was = texture(a, uv), l = texture(c, uv);
    float m = min(1.0, below * dt * 14.0 * smoothstep(0.04, 0.2, abs(l.x - l.y)));
    vec3 colour = mix(ink.rgb, texture(b, uv).rgb, own);
    o = was * (1.0 - m) + vec4(colour, 1.0) * m;
  }`,
  // b: the palette in a row.
  show: `uniform int look; uniform float solid;
  void main() {
    vec4 d = texture(a, uv);
    vec3 ground = texture(b, vec2(0.002, 0.5)).rgb, colour = d.rgb / max(d.a, 0.001);
    float k = smoothstep(0.02, 0.55, d.a);
    if (look == 0) o = vec4(mix(ground, colour, k), k);
    else if (look == 3) {
      float heat = clamp(1.0 - exp(-2.4 * d.a), 0.0, 1.0);
      o = vec4(texture(b, vec2(0.002 + 0.996 * heat, 0.5)).rgb, smoothstep(0.02, 0.3, heat));
    } else if (look == 4) {
      float level = d.a * 9.0, near = abs(fract(level) - 0.5) / max(fwidth(level), 1e-4);
      k = (1.0 - smoothstep(0.6, 1.8, near)) * step(0.03, d.a);
      o = vec4(mix(ground, colour, k), k);
    } else {
      vec2 e = px * 1.5;
      vec2 g = vec2(texture(a, uv + vec2(e.x, 0.0)).a - texture(a, uv - vec2(e.x, 0.0)).a, texture(a, uv + vec2(0.0, e.y)).a - texture(a, uv - vec2(0.0, e.y)).a);
      if (look == 1) {
        vec3 n = normalize(vec3(-g * 5.0, 1.0));
        float shine = pow(max(0.0, dot(n, normalize(vec3(-0.35, 0.5, 0.8)))), 26.0);
        k = smoothstep(0.12, 0.22, d.a);
        o = vec4(mix(ground, colour * (0.75 + 0.4 * n.y) + shine * 0.55, k), k);
      } else {
        // Smoke is lit from above: thinner where it is in the shade of itself.
        float shade = clamp(1.0 - 1.6 * (texture(a, uv + vec2(0.0, e.y * 9.0)).a - d.a), 0.45, 1.35);
        k = 1.0 - exp(-2.6 * d.a);
        o = vec4(mix(ground, colour * shade, k), k);
      }
    }
    o.a = max(o.a, solid);
    o.rgb *= solid > 0.5 ? 1.0 : o.a;
  }`,
};
const LOOK_NUMBER = { ink: 0, oil: 1, smoke: 2, fire: 3, lines: 4 };
const FLOW = 160, // height of the speed grid
  FINE = 900, // greatest height of the colour
  STEP = 1 / 60;

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateFluid, edit);
  const box = form.group('Fluid');
  form.select(box, 'look', 'Looks like', LOOKS);
  form.select(box, 'source', 'Comes from', SOURCES);
  for (const key of ['rate', 'force', 'response', 'amount', 'size', 'colours']) form.range(box, key, NAMES[key], limits[key]);
  const body = form.group('How it moves');
  for (const key of ['swirl', 'thickness', 'fade', 'lift', 'drift']) form.range(body, key, NAMES[key], limits[key]);
  form.check(body, 'open', 'Flows out at the top and bottom');
  const hand = form.group('Hand and camera');
  for (const key of ['hand', 'handX', 'handY', 'below']) form.range(hand, key, NAMES[key], limits[key]);
  form.check(hand, 'belowColour', 'Take the colours of the layer below');
  form.check(form.group('Background'), 'solid', 'Fill the background');
  form.palette(form.group('Colours, from background to brightest'));
  form.sync();
  return () => form.dispose();
}

function player(canvas, initial, prepared, options = {}) {
  let s = initial,
    gl = null,
    programs = null,
    fields = null,
    palette = null,
    under = null,
    last = null,
    clock = 0,
    rest = 0,
    hand = null,
    lost = false;
  let work = null;
  const out = canvas.getContext('2d'),
    small = document.createElement('canvas'),
    box = canvas.width / canvas.height;
  const lose = () => {
    lost = true;
  };
  function close() {
    if (!work) return;
    work.removeEventListener('webglcontextlost', lose);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    work.width = work.height = 1;
    work = gl = null;
  }
  function build(name, body) {
    const make = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const program = gl.createProgram(),
      fragment = make(gl.FRAGMENT_SHADER, HEAD + body);
    gl.attachShader(program, make(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'pos');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('The fluid shader ' + name + ' did not build. ' + gl.getShaderInfoLog(fragment));
    const at = new Map();
    return { program, at: (key) => (at.has(key) || at.set(key, gl.getUniformLocation(program, key)), at.get(key)) };
  }
  function texture(w, h, format) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  }
  function field(high) {
    const h = Math.max(8, Math.round(high)),
      w = Math.max(8, Math.round(h * box));
    const side = () => {
      const t = texture(w, h, gl.RGBA16F),
        frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { texture: t, frame };
    };
    return { w, h, now: side(), next: side() };
  }
  function empty(f) {
    for (const side of [f.now, f.next]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, side.frame);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }
  function start() {
    lost = false;
    work = document.createElement('canvas');
    work.addEventListener('webglcontextlost', lose);
    gl = work.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('Fluid needs a graphics card with WebGL 2.');
    gl.getExtension('OES_texture_float_linear');
    programs = Object.fromEntries(Object.entries(SHADERS).map(([name, body]) => [name, build(name, body)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const high = Math.min(FINE, canvas.height);
    fields = { ink: field(high), speed: field(FLOW), press: field(FLOW), split: field(FLOW), light: field(FLOW) };
    [work.width, work.height] = [fields.ink.w, fields.ink.h];
    palette = { now: { texture: texture(256, 1, gl.RGBA8) } };
    [small.width, small.height] = [fields.speed.w, fields.speed.h];
    under = { now: { texture: texture(small.width, small.height, gl.RGBA8) } };
    colour();
  }
  function colour() {
    const row = new Uint8Array(1024);
    for (let i = 0; i < 256; i++) row.set([...colorAt(s.palette, i / 255), 255], i * 4);
    gl.bindTexture(gl.TEXTURE_2D, palette.now.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
  }
  const INT = new Set(['what', 'look', 'count']);
  function run(name, to, [a, b, c], values = {}) {
    const p = programs[name];
    gl.useProgram(p.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.next.frame : null);
    gl.viewport(0, 0, to ? to.w : work.width, to ? to.h : work.height);
    [a, b, c].forEach((f, i) => {
      if (!f) return;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, f.now.texture);
      gl.uniform1i(p.at('abc'[i]), i);
    });
    const size = to || a;
    gl.uniform2f(p.at('px'), 1 / size.w, 1 / size.h);
    gl.uniform2f(p.at('box'), box, 1);
    for (const [key, v] of Object.entries(values))
      if (INT.has(key)) gl.uniform1i(p.at(key), v);
      else if (v instanceof Float32Array) gl.uniform4fv(p.at(key), v);
      else gl.uniform1f(p.at(key), v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (to) [to.now, to.next] = [to.next, to.now];
  }
  const rgb = (at) => colorAt(s.palette, at).map((v) => v / 255);
  function pour(list, dt) {
    if (!list.length) return;
    const speed = new Float32Array(EMITTERS * 4),
      inks = new Float32Array(EMITTERS * 4),
      amounts = new Float32Array(EMITTERS * 4);
    list.slice(0, EMITTERS).forEach((e, i) => {
      speed.set([e.x * box, e.y, e.dx, e.dy], i * 4);
      amounts.set([e.x * box, e.y, e.k, 0], i * 4);
      inks.set([...rgb(e.colour), e.r], i * 4);
    });
    const count = Math.min(EMITTERS, list.length);
    run('pour', fields.speed, [fields.speed], { dt, what: 0, count, 'spot[0]': speed, 'ink[0]': inks });
    run('pour', fields.ink, [fields.ink], { dt, what: 1, count, 'spot[0]': amounts, 'ink[0]': inks });
  }
  function step(v, dt, audio, seen) {
    clock += dt;
    const { speed, ink, press, split, light } = fields,
      list = emitters(v, clock, audio, box);
    if (v.hand > 0) {
      const here = [v.handX, 1 - v.handY],
        was = hand || here,
        pace = (i, k) => clamp(((here[i] - was[i]) * k) / dt, -3, 3);
      list.unshift({ x: here[0], y: here[1], dx: pace(0, box), dy: pace(1, 1), colour: 0.25 + 0.75 * ((clock * 0.1 * v.colours + 0.4) % 1), r: v.size * 1.6, k: v.hand * 1.4 });
      hand = here;
    } else hand = null;
    pour(list, dt);
    run('spin', speed, [speed]);
    run('force', speed, [speed, ink, light], { dt, time: clock, drift: v.drift * 0.09, lift: v.lift * 1.6, curl: v.swirl * 14, below: seen ? v.below : 0 });
    if (seen) run('tint', ink, [ink, under, light], { dt, below: v.below, own: v.belowColour ? 1 : 0, ink: Float32Array.of(...rgb(0.25 + 0.75 * ((clock * 0.07 * v.colours + 0.3) % 1)), 1) });
    const thick = Math.round(v.thickness * 12);
    for (let i = 0; i < thick; i++) run('thicken', speed, [speed], { k: 0.8 });
    const open = v.open ? 1 : 0;
    run('divergence', split, [speed]);
    // The pressure of the moment before is a good first guess.
    for (let i = 0; i < 20; i++) run('pressure', press, [press, split], { open });
    run('project', speed, [speed, press], { open, keep: Math.exp(-dt * (0.15 + 2.5 * v.thickness)) });
    run('advect', speed, [speed, speed], { dt, keep: 1 });
    run('advect', ink, [ink, speed], { dt, keep: Math.exp(-dt * 2.2 * v.fade * v.fade) });
  }
  function reset() {
    Object.values(fields).forEach(empty);
    clock = rest = 0;
    last = hand = null;
  }
  try {
    start();
  } catch (e) {
    close();
    throw e;
  }
  return {
    setSettings(next) {
      const recolour = JSON.stringify(next.palette) !== JSON.stringify(s.palette),
        again = next.seed !== s.seed;
      s = next;
      if (lost) return;
      if (recolour) colour();
      if (again) reset();
    },
    clearHistory() {
      if (!lost) reset();
      return true;
    },
    render(t, controls, audio, animated = {}, environment = {}) {
      // The browser takes the graphics away when too many things ask for them. Begin again.
      if (lost) {
        close();
        start();
        last = null;
        clock = rest = 0;
      }
      const v = { ...s, ...animated };
      if (last !== null && t < last) reset();
      const first = last === null,
        elapsed = first ? 0 : t - last;
      last = t;
      const quiet = { bass: 0.35, hit: 0.2, logSpectrum: audio?.logSpectrum };
      // It opens on a fluid that has been going for a while, not on an empty picture.
      if (first) for (let i = 0; i < 75; i++) step({ ...v, below: 0, hand: 0 }, 1 / 30, quiet, false);
      const seen = v.below > 0 && !!environment.inputCanvas;
      if (seen) {
        const g = small.getContext('2d', { alpha: false });
        g.drawImage(environment.inputCanvas, 0, 0, small.width, small.height);
        gl.bindTexture(gl.TEXTURE_2D, under.now.texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, small);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        run('see', fields.light, [fields.light, under]);
        if (first) run('see', fields.light, [fields.light, under]);
      }
      const pace = v.rate * (0.45 + 1.375 * controls.motion);
      rest += Math.min(elapsed, options.offline ? 2 : 0.1);
      // Steps of a sixtieth, or two at once when the show runs at 30 or slower.
      const size = !options.offline && elapsed > 0.025 ? STEP * 2 : STEP,
        times = Math.min(options.offline ? 120 : 4, Math.floor(rest / size + 1e-6));
      rest = options.offline ? rest - times * size : Math.min(size, rest - times * size);
      if (pace > 0) for (let i = 0; i < times; i++) step(v, size * pace, audio, seen);
      run('show', null, [fields.ink, palette], { look: LOOK_NUMBER[v.look], solid: v.solid ? 1 : 0 });
      const zoom = 0.65 + 0.7 * controls.scale,
        w = canvas.width * zoom,
        h = canvas.height * zoom,
        brightness = 0.61 + 0.6 * controls.intensity;
      if (v.solid) {
        out.fillStyle = 'rgb(' + colorAt(s.palette, 0).join(',') + ')';
        out.fillRect(0, 0, canvas.width, canvas.height);
      } else out.clearRect(0, 0, canvas.width, canvas.height);
      out.filter = controls.hue || Math.abs(brightness - 1) > 0.004 ? 'hue-rotate(' + controls.hue * 360 + 'deg) brightness(' + brightness + ')' : 'none';
      out.imageSmoothingQuality = 'high';
      out.drawImage(work, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      out.filter = 'none';
    },
    dispose() {
      close();
      small.width = small.height = 1;
    },
  };
}

export const fluidLab = {
  id: 'fluid',
  title: 'Fluid',
  defaults: fluidDefaults,
  validate: validateFluid,
  motionTargets: targets(Object.fromEntries(Object.entries(NAMES)), limits, fluidDefaults()),
  mountEditor: editor,
  createPlayer: player,
};
