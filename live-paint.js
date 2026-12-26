// Touch painting: paint laid over the program with a finger, a pen or a mouse,
// on the studio's own pad or on a phone or tablet. The paint is a small fluid
// simulation, so strokes swirl, bleed, grow or rise like smoke.
export const LOOKS = [
  ['marbling', 'Marbling: ink that swirls and pushes ink aside'],
  ['watercolour', 'Watercolour: bleeds into the paper'],
  ['growth', 'Growth: coral that spreads from your strokes'],
  ['smoke', 'Smoke: rises and curls away'],
];
export const PAINT_BLENDS = [
  ['source-over', 'Over the picture'],
  ['screen', 'Screen'],
  ['lighter', 'Add'],
  ['multiply', 'Multiply'],
  ['difference', 'Difference'],
];
export const COLOURS = 5;
export const MAX_POINTS = 64; // in one command
const COLOUR = /^#[0-9a-f]{6}$/i;
const num = (v, min, max, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const of = (list, v) => (list.some(([k]) => k === v) ? v : list[0][0]);
const PALETTE = ['#f2b45a', '#e0527a', '#6a4ce0', '#2fb7c4', '#f4f1e6'];

/** The `livePaint` part of a show. Painting is always off when a show opens. */
export function validateLivePaint(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    armed: r.armed === true,
    look: of(LOOKS, r.look),
    blend: of(PAINT_BLENDS, r.blend),
    size: num(r.size, 0.005, 0.2, 0.04),
    opacity: num(r.opacity, 0, 1, 1),
    // Seconds until a stroke is gone; 0 keeps it.
    dry: num(r.dry, 0, 600, 30),
    flow: num(r.flow, 0, 1, 0.5),
    music: num(r.music, 0, 1, 0.3),
    colours: PALETTE.map((c, i) => (COLOUR.test(r.colours?.[i]) ? r.colours[i].toLowerCase() : c)),
  };
}
export const usesLivePaint = (paint) => JSON.stringify({ ...paint, armed: false }) !== JSON.stringify(validateLivePaint(null));

/** Points from a phone or a script: [[pointer, x, y, pressure, colour, down]], cleaned. */
export function cleanPoints(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_POINTS).flatMap((p) => {
    if (!Array.isArray(p) || ![p[1], p[2]].every(Number.isFinite) || !Number.isInteger(p[0])) return [];
    return [[p[0], num(p[1], 0, 1, 0), num(p[2], 0, 1, 0), num(p[3], 0, 1, 0.5), Number.isInteger(p[4]) ? num(p[4], 0, COLOURS - 1, 0) : 0, p[5] ? 1 : 0]];
  });
}

const VERTEX = `#version 300 es
in vec2 pos;
out vec2 uv;
void main() { uv = pos * 0.5 + 0.5; gl_Position = vec4(pos, 0.0, 1.0); }`;
const HEAD = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 o;
uniform sampler2D a, b;
uniform vec2 px, box;
uniform float dt;
`;
// box: the picture's shape, (width / height, 1). Speeds are in heights a second.
const SHADERS = {
  // A stroke piece from p to q. what 0: colour, 1: speed, 2: seeds of growth.
  splat: `uniform vec2 p, q, push; uniform vec3 ink; uniform float r, hard, amount; uniform int what;
  void main() {
    vec2 x = uv * box, d = q - p, m = x - p - d * clamp(dot(x - p, d) / max(dot(d, d), 1e-9), 0.0, 1.0);
    float near = length(m) / r, k = mix(exp(-near * near * 2.0), smoothstep(1.0, 0.82, near), hard) * amount;
    vec4 was = texture(a, uv);
    if (what == 0) o = was * (1.0 - k) + vec4(ink * k, k);
    else if (what == 1) o = vec4(mix(was.xy, push, k * 0.8), was.z, min(1.0, was.w + k));
    else o = vec4(mix(was.x, 0.4, k), max(was.y, k * 0.6), was.zw);
  }`,
  // Carries a along the speed in b. keep: what is left after this step.
  advect: `uniform float keep;
  void main() { o = texture(a, uv - texture(b, uv).xy * dt / box) * keep; }`,
  // The forces: a drift, the music, smoke that rises, and wet paper that runs outwards.
  force: `uniform float time, drift, lift, wetness, curl, dryRate;
  float n(vec2 p) { return sin(p.x * 3.1 + time * 0.31) * cos(p.y * 2.7 - time * 0.23) + 0.5 * sin(p.x * 6.7 - p.y * 5.3 + time * 0.47); }
  float spin(vec2 p) { vec2 e = px; return (texture(a, p + vec2(e.x, 0)).y - texture(a, p - vec2(e.x, 0)).y - texture(a, p + vec2(0, e.y)).x + texture(a, p - vec2(0, e.y)).x) * 0.5; }
  void main() {
    vec4 v = texture(a, uv); vec2 x = uv * box; float e = 0.01;
    v.xy += dt * drift * vec2(n(x + vec2(0, e)) - n(x - vec2(0, e)), n(x - vec2(e, 0)) - n(x + vec2(e, 0))) / (2.0 * e);
    float ink = texture(b, uv).a;
    v.y += dt * lift * ink;
    if (curl > 0.0) {
      vec2 g = vec2(abs(spin(uv + vec2(px.x, 0))) - abs(spin(uv - vec2(px.x, 0))), abs(spin(uv + vec2(0, px.y))) - abs(spin(uv - vec2(0, px.y))));
      g /= length(g) + 1e-4;
      v.xy += dt * curl * spin(uv) * vec2(g.y, -g.x);
    }
    if (wetness > 0.0) {
      vec2 g = vec2(texture(b, uv + vec2(px.x, 0)).a - texture(b, uv - vec2(px.x, 0)).a, texture(b, uv + vec2(0, px.y)).a - texture(b, uv - vec2(0, px.y)).a);
      v.xy = v.xy * 0.9 - g * wetness * v.w * (0.6 + 0.4 * n(x * 9.0));
    }
    v.w *= dryRate;
    o = v;
  }`,
  divergence: `uniform float swell;
  void main() {
    float d = texture(a, uv + vec2(px.x, 0)).x - texture(a, uv - vec2(px.x, 0)).x + texture(a, uv + vec2(0, px.y)).y - texture(a, uv - vec2(0, px.y)).y;
    vec4 v = texture(a, uv);
    o = vec4(0.5 * d - v.z * swell, 0, 0, 1);
  }`,
  pressure: `void main() {
    float s = texture(a, uv + vec2(px.x, 0)).x + texture(a, uv - vec2(px.x, 0)).x + texture(a, uv + vec2(0, px.y)).x + texture(a, uv - vec2(0, px.y)).x;
    o = vec4((s - texture(b, uv).x) * 0.25, 0, 0, 1);
  }`,
  project: `uniform float slow;
  void main() {
    vec4 v = texture(a, uv);
    v.xy -= 0.5 * vec2(texture(b, uv + vec2(px.x, 0)).x - texture(b, uv - vec2(px.x, 0)).x, texture(b, uv + vec2(0, px.y)).x - texture(b, uv - vec2(0, px.y)).x);
    // Nothing flows out of the picture.
    vec2 edge = min(uv, 1.0 - uv) / (px * 1.5);
    v.xy *= slow * clamp(edge, 0.0, 1.0);
    v.z = 0.0;
    o = v;
  }`,
  // Wet paint softens where the paper is wet (b.w).
  bleed: `void main() {
    vec4 c = texture(a, uv), s = texture(a, uv + vec2(px.x, 0)) + texture(a, uv - vec2(px.x, 0)) + texture(a, uv + vec2(0, px.y)) + texture(a, uv - vec2(0, px.y));
    o = mix(c, s * 0.25, 0.45 * texture(b, uv).w);
  }`,
  // Gray–Scott: x feeds, y grows.
  react: `uniform float feed, kill;
  void main() {
    vec4 c = texture(a, uv);
    vec2 s = (texture(a, uv + vec2(px.x, 0)) + texture(a, uv - vec2(px.x, 0)) + texture(a, uv + vec2(0, px.y)) + texture(a, uv - vec2(0, px.y))).xy * 0.2
      + (texture(a, uv + px) + texture(a, uv - px) + texture(a, uv + vec2(px.x, -px.y)) + texture(a, uv + vec2(-px.x, px.y))).xy * 0.05 - c.xy;
    float r = c.x * c.y * c.y;
    o = vec4(clamp(c.x + s.x - r + feed * (1.0 - c.x), 0.0, 1.0), clamp(c.y + 0.5 * s.y + r - (kill + feed) * c.y, 0.0, 1.0), c.zw);
  }`,
  // The colour of the growth spreads ahead of it, to where nothing is coloured yet.
  spread: `void main() {
    vec4 c = texture(a, uv), s = texture(a, uv + vec2(px.x, 0)) + texture(a, uv - vec2(px.x, 0)) + texture(a, uv + vec2(0, px.y)) + texture(a, uv - vec2(0, px.y));
    vec4 want = s.a > 0.001 ? vec4(s.rgb / s.a, 1.0) : vec4(0);
    o = mix(c, want, (1.0 - c.a) * 0.9);
  }`,
  show: `uniform int look; uniform vec2 seen;
  float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(12.99, 78.23))) * 43758.55); }
  float paper(vec2 p) { vec2 i = floor(p), f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + 1.0), f.x), f.y); }
  void main() {
    vec4 c = texture(a, uv);
    if (look == 2) {
      float g = texture(b, uv).y, e = smoothstep(0.12, 0.28, g);
      vec2 s = vec2(texture(b, uv + vec2(seen.x, 0)).y - texture(b, uv - vec2(seen.x, 0)).y, texture(b, uv + vec2(0, seen.y)).y - texture(b, uv - vec2(0, seen.y)).y);
      vec3 ink = c.a > 0.001 ? c.rgb / c.a : vec3(0);
      o = vec4(clamp(ink * (0.72 + dot(s, vec2(-1.6, 1.6)) + g * 0.6), 0.0, 1.0), 1.0) * e;
      return;
    }
    if (look == 1) {
      // Pigment gathers at the rim of a stroke and in the grain of the paper.
      float rim = length(vec2(texture(a, uv + vec2(px.x * 2.0, 0)).a - texture(a, uv - vec2(px.x * 2.0, 0)).a, texture(a, uv + vec2(0, px.y * 2.0)).a - texture(a, uv - vec2(0, px.y * 2.0)).a));
      float k = clamp(1.0 + rim * 1.4 - 0.45 * paper(uv * box * 210.0) * (1.0 - c.a * 0.5), 0.0, 1.6);
      float cover = clamp(c.a * 0.82 * k, 0.0, 1.0);
      o = vec4((c.a > 0.001 ? c.rgb / c.a : vec3(0)) * cover * (1.0 - 0.35 * clamp(rim, 0.0, 1.0)), cover);
      return;
    }
    if (look == 0 && c.a > 0.001) {
      // Ink keeps a crisp edge however long it has been carried around.
      float e = smoothstep(0.25, 0.6, c.a);
      o = vec4(c.rgb / c.a, 1.0) * e;
      return;
    }
    o = c;
  }`,
};
const HEIGHT = 540, // of the paint, in pixels
  FLOW = 144; // of the speed field

/**
 * The simulation. point() adds a touch; paint() moves the paint on and draws it
 * over a 2D canvas, and says whether it is still moving.
 */
export function createLivePaint({ onError = () => {} } = {}) {
  let canvas = null,
    gl = null,
    programs = null,
    fields = null,
    shape = '',
    look = '',
    last = 0,
    clock = 0,
    fresh = 0, // seconds since the last touch
    any = false,
    failed = false;
  const queue = [],
    pointers = new Map();
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

  function build(name, body) {
    const make = (type, source) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram();
    gl.attachShader(program, make(gl.VERTEX_SHADER, VERTEX));
    const fragment = make(gl.FRAGMENT_SHADER, HEAD + body);
    gl.attachShader(program, fragment);
    gl.bindAttribLocation(program, 0, 'pos');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('The paint shader ' + name + ' did not build. ' + gl.getShaderInfoLog(fragment));
    const at = new Map();
    return { program, at: (key) => (at.has(key) || at.set(key, gl.getUniformLocation(program, key)), at.get(key)) };
  }
  function start() {
    canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextlost', () => {
      gl = fields = programs = null;
      shape = '';
    });
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('This graphics card can’t run the paint.');
    gl.getExtension('OES_texture_float_linear');
    programs = Object.fromEntries(Object.entries(SHADERS).map(([name, body]) => [name, build(name, body)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }
  function field(w, h, fill = [0, 0, 0, 0]) {
    const one = () => {
      const texture = gl.createTexture(),
        frame = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { texture, frame };
    };
    const f = { w, h, fill, now: one(), next: one() };
    empty(f);
    return f;
  }
  function empty(f) {
    for (const side of [f.now, f.next]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, side.frame);
      gl.clearColor(...f.fill);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }
  function free() {
    if (fields && gl)
      for (const f of Object.values(fields))
        for (const side of [f.now, f.next]) {
          gl.deleteTexture(side.texture);
          gl.deleteFramebuffer(side.frame);
        }
    fields = null;
  }
  // Runs one shader into a field (or the canvas): a and b are fields.
  function run(name, to, a, b, values) {
    const p = programs[name],
      w = to ? to.w : canvas.width,
      h = to ? to.h : canvas.height;
    gl.useProgram(p.program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.next.frame : null);
    gl.viewport(0, 0, w, h);
    [a, b].forEach((f, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, f ? f.now.texture : null);
      gl.uniform1i(p.at(i ? 'b' : 'a'), i);
    });
    const src = a || to;
    gl.uniform2f(p.at('px'), 1 / src.w, 1 / src.h);
    gl.uniform2f(p.at('box'), canvas.width / canvas.height, 1);
    for (const [key, v] of Object.entries(values || {}))
      if (key === 'what' || key === 'look') gl.uniform1i(p.at(key), v);
      else if (Array.isArray(v)) gl['uniform' + v.length + 'f'](p.at(key), ...v);
      else gl.uniform1f(p.at(key), v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (to) [to.now, to.next] = [to.next, to.now];
  }
  function fit(w, h) {
    const key = w + 'x' + h;
    if (key === shape) return;
    shape = key;
    free();
    const high = Math.min(HEIGHT, h),
      size = (n) => [Math.max(8, Math.round((n * w) / h)), Math.max(8, Math.round(n))];
    [canvas.width, canvas.height] = size(high);
    fields = { ink: field(...size(high)), speed: field(...size(FLOW)), press: field(...size(FLOW)), split: field(...size(FLOW)), grown: field(...size(high / 2), [1, 0, 0, 1]) };
    any = false;
  }
  function touch(s, dt) {
    const box = canvas.width / canvas.height;
    for (const [id, x, y, force, colour, down, at] of queue.splice(0)) {
      const here = [x * box, 1 - y],
        was = down ? null : pointers.get(id),
        from = was ? was.here : here,
        ms = was ? Math.min(0.2, Math.max(1 / 60, (at - was.at) / 1000)) : dt || 1 / 60;
      pointers.set(id, { here, at });
      const r = s.size * (0.35 + 1.3 * force),
        fast = [(here[0] - from[0]) / ms, (here[1] - from[1]) / ms].map((v) => Math.max(-1.6, Math.min(1.6, v))),
        ink = rgb(s.colours[colour]),
        soft = look === 'smoke';
      const line = { p: from, q: here };
      run('splat', fields.speed, fields.speed, null, { ...line, what: 1, r: r * 1.6, hard: 0, amount: 1, push: look === 'watercolour' ? [0, 0] : fast.map((v) => v * (0.2 + 0.6 * s.flow) * (soft ? 0.2 : 1)), ink });
      run('splat', fields.ink, fields.ink, null, { ...line, what: 0, r: look === 'growth' ? r * 1.8 : r, hard: soft ? 0 : look === 'watercolour' ? 0.5 : 1, amount: soft ? 0.7 : look === 'watercolour' ? 0.6 : 1, push: [0, 0], ink });
      if (look === 'growth') run('splat', fields.grown, fields.grown, null, { ...line, what: 2, r: r * 0.7, hard: 0.5, amount: 1, push: [0, 0], ink });
      any = true;
      fresh = 0;
    }
  }
  function step(s, dt, audio) {
    const beat = s.music * (0.5 * (audio?.bass || 0) + (audio?.hit || 0)),
      left = (seconds) => (seconds > 0 ? Math.exp((-3 * dt) / seconds) : 1);
    clock += dt * (1 + beat);
    if (look === 'growth') {
      // Growth goes on at its own pace, and a beat hurries it.
      const times = Math.min(24, Math.round((4 + 10 * s.flow + 12 * beat) * dt * 60));
      for (let i = 0; i < times; i++) run('react', fields.grown, fields.grown, null, { feed: 0.0545, kill: 0.062 });
      run('spread', fields.ink, fields.ink, null);
      run('spread', fields.ink, fields.ink, null);
      return;
    }
    const wet = look === 'watercolour',
      smoke = look === 'smoke';
    run('force', fields.speed, fields.speed, fields.ink, {
      dt,
      time: clock,
      drift: (wet ? 0 : 0.008 + 0.03 * s.flow) * (smoke ? 0.6 : 0.4) + (wet ? 0.02 : 0.12) * beat * (0.3 + s.flow),
      lift: smoke ? 0.04 + 0.16 * s.flow : 0,
      curl: smoke ? 1.6 : 0,
      wetness: wet ? 0.28 * s.flow : 0,
      dryRate: Math.exp(-dt / (0.6 + 5 * s.flow)),
    });
    if (!wet) {
      run('divergence', fields.split, fields.speed, null, { swell: 0 });
      empty(fields.press);
      for (let i = 0; i < 18; i++) run('pressure', fields.press, fields.press, fields.split);
      run('project', fields.speed, fields.speed, fields.press, { slow: Math.exp(-dt * (smoke ? 0.4 : 1.6 - s.flow)) });
    }
    run('advect', fields.speed, fields.speed, fields.speed, { dt, keep: 1 });
    run('advect', fields.ink, fields.ink, fields.speed, { dt, keep: left(smoke ? Math.min(s.dry || 1e9, 12) : s.dry) });
    if (wet) for (let i = 0; i < 3; i++) run('bleed', fields.ink, fields.ink, fields.speed);
  }
  function clear() {
    queue.length = 0;
    any = false;
    if (fields && gl) Object.values(fields).forEach(empty);
  }
  return {
    /** Adds touches: [[pointer, x, y, pressure, colour, down]], x and y from 0 to 1, y downwards. */
    points(list, now = performance.now()) {
      for (const p of cleanPoints(list)) if (queue.length < 512) queue.push([...p, now]);
    },
    clear,
    get painted() {
      return any || queue.length > 0;
    },
    paint(ctx, w, h, settings, now, audio = null) {
      if (failed || !(any || queue.length)) {
        last = now;
        return false;
      }
      try {
        if (!gl) start();
        fit(w, h);
        if (look !== settings.look) {
          // A look can't go on with what another one left.
          if (look && any) Object.values(fields).forEach(empty);
          look = settings.look;
        }
        const dt = Math.min(1 / 15, Math.max(0, (now - last) / 1000));
        last = now;
        touch(settings, dt);
        if (dt) step(settings, dt, audio);
        fresh += dt;
        const gone = look === 'smoke' ? Math.min(settings.dry || 1e9, 12) : settings.dry;
        // The last trace is wiped, so an empty layer costs nothing.
        if (gone && fresh > gone * (look === 'growth' ? 1 : 2)) {
          clear();
          return true;
        }
        const seen = { look: LOOKS.findIndex(([k]) => k === look), seen: [1 / fields.grown.w, 1 / fields.grown.h] };
        run('show', null, fields.ink, fields.grown, seen);
        ctx.save();
        // Growth has no drying of its own: it fades out over the last third.
        ctx.globalAlpha = settings.opacity * (look === 'growth' && gone ? Math.min(1, Math.max(0, (gone - fresh) / (gone / 3))) : 1);
        ctx.globalCompositeOperation = settings.blend;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(canvas, 0, 0, w, h);
        ctx.restore();
        return true;
      } catch (error) {
        if (gl?.isContextLost()) return true;
        failed = true;
        onError(error);
        return false;
      }
    },
  };
}
