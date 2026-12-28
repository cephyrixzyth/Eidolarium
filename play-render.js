// Puts what is played on the program: the strokes of play-model.js on a canvas of
// their own, where they stay as long as the Length says and are carried along by
// the scroll, pull and twist, and the pulls of the picture tools on the program itself.
import { mirrored, lengthSeconds } from './play-model.js';
import { themeColors } from './master-fx.js';

const HEIGHT = 1440, // of the strokes, at most, in pixels
  FIELD = 432, // of the field that bends the picture
  FLOATS = 7,
  MOST = 48000; // strokes in one frame
const FULL = `#version 300 es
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
// box: the picture's shape, (width / height, 1); places are in heights from the middle.
const SHADERS = {
  // The strokes so far, carried along and faded. Sharp sampling, so that what
  // travels for minutes does not blur.
  carry: `uniform float keep, turn; uniform vec2 drift; uniform vec3 spin; uniform bool still, open;
  void main() {
    vec4 c;
    if (still) c = texture(a, uv);
    else {
      vec2 p = (uv - 0.5) * box;
      p = mat2(spin.x, -spin.y, spin.y, spin.x) * p / spin.z - drift;
      vec2 at = (p / box + 0.5) / px - 0.5, i = floor(at), f = at - i;
      vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
      vec2 w = w1 + w2, m = (i + 0.5 + w2 / w) * px, l = (i - 0.5) * px, r = (i + 2.5) * px;
      c = texture(a, vec2(m.x, l.y)) * w.x * w0.y + texture(a, vec2(l.x, m.y)) * w0.x * w.y + texture(a, m) * w.x * w.y
        + texture(a, vec2(r.x, m.y)) * w3.x * w.y + texture(a, vec2(m.x, r.y)) * w.x * w3.y;
      // The corners' share, and never outside the colours that are there.
      c /= w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y;
      vec2 q = (i + 0.5) * px;
      vec4 s = texture(a, q), t = texture(a, q + vec2(px.x, 0)), u = texture(a, q + vec2(0, px.y)), v = texture(a, q + px);
      c = clamp(c, min(min(s, t), min(u, v)), max(max(s, t), max(u, v)));
      vec2 e = p / box + 0.5;
      if (open && (e.x < 0.0 || e.y < 0.0 || e.x > 1.0 || e.y > 1.0)) c = vec4(0);
    }
    if (turn > 0.0) {
      // Round the colour wheel, about the grey axis.
      float k = cos(turn), n = sin(turn) * 0.57735;
      c.rgb = clamp(c.rgb * k + vec3(c.b - c.g, c.r - c.b, c.g - c.r) * n + dot(c.rgb, vec3(0.33333)) * (1.0 - k), 0.0, 1.0);
    }
    o = c * keep;
    if (keep < 1.0) o = max(o - 0.0004, 0.0);
  }`,
  show: `uniform bool light;
  void main() { vec4 c = texture(a, uv); o = light ? vec4(c.rgb, max(c.r, max(c.g, c.b))) : c; }`,
  // The field: xy is how far away the picture is fetched from, zw how fast that changes.
  pull: `uniform vec2 at, move, side; uniform float r, amount, teeth; uniform int tool;
  void main() {
    vec2 x = (uv - 0.5) * box, m = x - at, from = x;
    float near = exp(-dot(m, m) / (r * r) * 2.0), k = near * amount;
    if (tool == 0) from = x - move * near;
    else if (tool == 1) from = x - move * near * smoothstep(-0.2, 0.2, cos(dot(m, side) / r * teeth * 3.14159));
    else if (tool == 2) { float c = cos(k), s = sin(k); from = at + mat2(c, -s, s, c) * m; }
    else from = at + m * exp(tool == 3 ? -k : k);
    vec4 was = texture(a, from / box + 0.5);
    o = vec4(was.xy + from - x, was.zw);
  }`,
  settle: `uniform float stiff, damp;
  void main() {
    vec4 d = texture(a, uv);
    d.zw += (-stiff * d.xy - damp * d.zw) * dt;
    d.xy += d.zw * dt;
    o = d;
  }`,
  bend: `void main() {
    vec2 p = uv + texture(b, uv).xy / box;
    p = 1.0 - abs(mod(p, 2.0) - 1.0);
    o = vec4(texture(a, p).rgb, 1.0);
  }`,
};
const STROKE = [
  `#version 300 es
in vec4 ends;
in vec3 look;
uniform vec2 box;
uniform float thin;
uniform vec3 theme[3];
uniform bool themed;
out vec2 at;
flat out vec3 ink;
flat out vec3 size; // length, half width, opacity
void main() {
  vec2 d = ends.zw - ends.xy;
  float l = length(d), w = max(look.x, thin), wide = w * 1.6 + thin;
  vec2 u = l > 1e-6 ? d / l : vec2(1, 0), c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = vec2(mix(-wide, l + wide, c.x), mix(-wide, wide, c.y));
  size = vec3(l, w, look.z * min(1.0, look.x / thin + 0.35));
  vec2 p = ends.xy + u * at.x + vec2(-u.y, u.x) * at.y;
  float h = fract(look.y);
  if (themed) { h = 0.3 + 0.7 * (1.0 - abs(2.0 * h - 1.0)); ink = h < 0.5 ? mix(theme[0], theme[1], h * 2.0) : mix(theme[1], theme[2], h * 2.0 - 1.0); }
  else ink = mix(vec3(1), clamp(abs(fract(h + vec3(0, 2, 1) / 3.0) * 6.0 - 3.0) - 1.0, 0.0, 1.0), 0.88);
  gl_Position = vec4(p / box * 2.0, 0, 1);
}`,
  `#version 300 es
precision highp float;
in vec2 at;
flat in vec3 ink;
flat in vec3 size;
uniform float thin;
uniform bool light;
out vec4 o;
void main() {
  float d = length(vec2(at.x - clamp(at.x, 0.0, size.x), at.y)), k = smoothstep(size.y + thin, size.y - thin, d);
  if (light) {
    float glow = exp(-d * d / (size.y * size.y) * 1.8);
    o = vec4(mix(ink, vec3(1), 0.45 * glow * k) * max(k * (0.45 + 0.55 * glow), glow * 0.5) * size.z, 1.0);
  } else {
    float a = k * size.z;
    // Shaded across the stroke only, so that the joints of a curve do not show.
    o = vec4(ink * (0.86 + 0.14 * (1.0 - min(1.0, abs(at.y) / size.y))) * a, a);
  }
}`,
];

export function createPlayRenderer({ onError = () => {} } = {}) {
  let canvas = null,
    gl = null,
    programs = null,
    strokes = null,
    field = null, // the strokes
    bend = null, // the bent picture
    picture = null,
    fine = true, // the graphics card keeps half floats
    shape = '',
    aspect = 1,
    builtAt = -Infinity,
    edge = '',
    failed = false,
    bentFor = Infinity, // seconds since the last pull
    drawnFor = Infinity, // seconds since the last stroke
    settles = 0;
  const data = new Float32Array(MOST * FLOATS);

  function link(vertex, fragment, names) {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) || 'A shader did not build.');
      gl.attachShader(program, s);
    }
    names.forEach((n, i) => gl.bindAttribLocation(program, i, n));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
    const at = new Map();
    return { program, at: (key) => (at.has(key) || at.set(key, gl.getUniformLocation(program, key)), at.get(key)) };
  }
  function start() {
    // A new canvas each time: a context that the browser took to make room for
    // another never comes back on its own. Not every frame, in case it is taken again.
    if (performance.now() - builtAt < 500) return false;
    builtAt = performance.now();
    canvas = document.createElement('canvas');
    canvas.addEventListener(
      'webglcontextlost',
      () => {
        gl = field = bend = programs = null;
        shape = '';
      },
      { once: true },
    );
    gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) {
      failed = true;
      onError(new Error('This browser has no WebGL 2.'));
      return false;
    }
    fine = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    programs = Object.fromEntries(Object.entries(SHADERS).map(([name, body]) => [name, link(FULL, HEAD + body, ['pos'])]));
    programs.stroke = link(...STROKE, ['ends', 'look']);
    const full = gl.createVertexArray();
    gl.bindVertexArray(full);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const lines = gl.createVertexArray(),
      buffer = gl.createBuffer();
    gl.bindVertexArray(lines);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const [i, n, from] of [
      [0, 4, 0],
      [1, 3, 16],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, FLOATS * 4, from);
      gl.vertexAttribDivisor(i, 1);
    }
    strokes = { full, lines, buffer };
    picture = texture();
    return true;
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
  function pair(w, h) {
    const one = () => {
      const t = texture(),
        frame = gl.createFramebuffer();
      gl.texStorage2D(gl.TEXTURE_2D, 1, fine ? gl.RGBA16F : gl.RGBA8, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { texture: t, frame };
    };
    const f = { w, h, now: one(), next: one() };
    wipe(f);
    return f;
  }
  function wipe(f) {
    for (const side of [f.now, f.next]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, side.frame);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }
  function free(f) {
    if (f)
      for (const side of [f.now, f.next]) {
        gl.deleteTexture(side.texture);
        gl.deleteFramebuffer(side.frame);
      }
  }
  // The strokes are finished at their own size; only a bent picture needs every pixel of the program.
  function size(w, h) {
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
  }
  function fit(w, h) {
    const key = w + 'x' + h;
    if (key === shape) return;
    shape = key;
    free(field);
    free(bend);
    const high = Math.min(HEIGHT, h);
    field = pair(Math.max(8, Math.round((high * w) / h)), high);
    bend = fine ? pair(Math.max(8, Math.round((FIELD * w) / h)), FIELD) : null;
    edge = '';
    aspect = w / h;
    bentFor = drawnFor = Infinity;
  }
  // Runs one full-picture shader into a field, or on the canvas.
  function run(name, to, a, b, values = {}) {
    const p = programs[name];
    gl.useProgram(p.program);
    gl.bindVertexArray(strokes.full);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.next.frame : null);
    gl.viewport(0, 0, to ? to.w : canvas.width, to ? to.h : canvas.height);
    [a, b].forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t || null);
      gl.uniform1i(p.at(i ? 'b' : 'a'), i);
    });
    if (to) gl.uniform2f(p.at('px'), 1 / to.w, 1 / to.h);
    gl.uniform2f(p.at('box'), aspect, 1);
    for (const [key, v] of Object.entries(values))
      if (typeof v === 'boolean' || key === 'tool') gl.uniform1i(p.at(key), v);
      else if (Array.isArray(v)) gl['uniform' + v.length + 'f'](p.at(key), ...v);
      else gl.uniform1f(p.at(key), v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (to) [to.now, to.next] = [to.next, to.now];
  }
  function wrap(kind) {
    if (kind === edge) return;
    edge = kind;
    const mode = { round: gl.REPEAT, mirror: gl.MIRRORED_REPEAT }[kind] || gl.CLAMP_TO_EDGE;
    for (const side of [field.now, field.next]) {
      gl.bindTexture(gl.TEXTURE_2D, side.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, mode);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, mode);
    }
  }
  const TOOLS = { push: 0, rake: 1, swirl: 2, bulge: 3, pinch: 4 };
  function pullPicture(ctx, w, h, voices, s, dt) {
    if (!bend) return false;
    const pulls = voices.pulls();
    if (!pulls.length && bentFor === Infinity) return false;
    bentFor = pulls.length ? 0 : bentFor + dt;
    settles = s.settle;
    if (settles > 0 && bentFor > Math.max(1, settles * 3)) {
      wipe(bend);
      bentFor = Infinity;
      return false;
    }
    for (const p of pulls) {
      const move = p.tool === 'push' || p.tool === 'rake';
      if (move && !p.dx && !p.dy) continue;
      // A fast stroke goes in steps, so the picture is pulled and not torn.
      const steps = move ? Math.min(12, Math.ceil(Math.hypot(p.dx, p.dy) / (p.r * 0.35))) : 1;
      for (let i = 1; i <= steps; i++)
        run('pull', bend, bend.now.texture, null, {
          tool: TOOLS[p.tool],
          at: [p.x - p.dx * (1 - i / steps), p.y - p.dy * (1 - i / steps)],
          move: [p.dx / steps, p.dy / steps],
          side: [p.nx, p.ny],
          teeth: p.teeth,
          r: p.r,
          amount: p.amount * dt * (p.tool === 'swirl' ? 3.5 : 1.6),
        });
    }
    if (settles > 0 && dt) {
      const slow = 3 / settles,
        stiff = (slow + s.jelly * 9) ** 2;
      run('settle', bend, bend.now.texture, null, { dt: Math.min(dt, 1 / 30), stiff, damp: 2 * slow });
    }
    size(w, h);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ctx.canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    run('bend', null, picture, bend.now.texture);
    ctx.drawImage(canvas, 0, 0, w, h);
    return true;
  }
  // What was drawn earlier in this frame has been carried along since, like all before it.
  function carried(s, x, y, late) {
    if (!late) return [x, y];
    const a = s.twist * 1.2 * late,
      z = Math.exp(s.zoom * Math.abs(s.zoom) * 1.6 * late),
      [c, n] = [Math.cos(a), Math.sin(a)];
    x += s.driftX * Math.abs(s.driftX) * 1.2 * late;
    y += s.driftY * Math.abs(s.driftY) * 1.2 * late;
    return [z * (c * x - n * y), z * (n * x + c * y)];
  }
  function collect(voices, s, box) {
    let n = 0;
    voices.draw(
      box,
      mirrored(s.copies, s.mirror, (x0, y0, x1, y1, wide, hue, alpha, began = 0, ended = 0) => {
        if (n >= MOST || !(alpha > 0.002)) return;
        [x0, y0] = carried(s, x0, y0, began);
        [x1, y1] = carried(s, x1, y1, ended);
        const i = n++ * FLOATS;
        data[i] = x0;
        data[i + 1] = y0;
        data[i + 2] = x1;
        data[i + 3] = y1;
        data[i + 4] = wide;
        data[i + 5] = hue;
        data[i + 6] = alpha;
      }),
    );
    return n;
  }
  function drawStrokes(ctx, w, h, voices, s, dt) {
    const box = w / h,
      n = collect(voices, s, box);
    if (!n && drawnFor === Infinity) return false;
    drawnFor = n ? 0 : drawnFor + dt;
    const seconds = lengthSeconds(s.length);
    if (drawnFor > seconds * 3 + 0.1) {
      wipe(field);
      drawnFor = Infinity;
      return false;
    }
    const still = !s.driftX && !s.driftY && !s.zoom && !s.twist,
      angle = s.twist * 1.2 * dt;
    wrap(s.edge);
    gl.disable(gl.BLEND);
    run('carry', field, field.now.texture, null, {
      keep: seconds === Infinity ? 1 : Math.exp((-3 * dt) / seconds),
      turn: s.turn * s.turn * 2.5 * dt,
      drift: [s.driftX * Math.abs(s.driftX) * 1.2 * dt, s.driftY * Math.abs(s.driftY) * 1.2 * dt],
      spin: [Math.cos(angle), Math.sin(angle), Math.exp(s.zoom * Math.abs(s.zoom) * 1.6 * dt)],
      still,
      open: s.edge === 'out',
    });
    if (n) {
      const p = programs.stroke,
        light = s.ink === 'light',
        theme = themeColors(s.colours);
      gl.useProgram(p.program);
      gl.bindVertexArray(strokes.lines);
      gl.bindBuffer(gl.ARRAY_BUFFER, strokes.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * FLOATS), gl.STREAM_DRAW);
      gl.bindFramebuffer(gl.FRAMEBUFFER, field.now.frame);
      gl.viewport(0, 0, field.w, field.h);
      gl.uniform2f(p.at('box'), box, 1);
      gl.uniform1f(p.at('thin'), 0.75 / field.h);
      gl.uniform1i(p.at('light'), light);
      gl.uniform1i(p.at('themed'), !!theme);
      if (theme) gl.uniform3fv(p.at('theme'), theme);
      gl.enable(gl.BLEND);
      // Light keeps the brightest, so the joints of a curve do not show as beads.
      gl.blendEquation(light ? gl.MAX : gl.FUNC_ADD);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.disable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
    }
    if (bentFor === Infinity) size(field.w, field.h);
    run('show', null, field.now.texture, null, { light: s.ink === 'light' });
    ctx.save();
    ctx.globalAlpha = s.opacity;
    ctx.globalCompositeOperation = s.blend;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(canvas, 0, 0, w, h);
    ctx.restore();
    return true;
  }
  return {
    get failed() {
      return failed;
    },
    /** Wipes the strokes, and lets the picture go back at once. */
    clear() {
      if (gl && field) wipe(field);
      if (gl && bend) wipe(bend);
      bentFor = drawnFor = Infinity;
    },
    /** Draws over a 2D canvas. Says whether anything is still to be seen. */
    paint(ctx, w, h, voices, s, dt) {
      if (failed || (!voices.busy && drawnFor === Infinity && bentFor === Infinity)) return false;
      try {
        if (!gl && !start()) return true;
        fit(w, h);
        const bent = pullPicture(ctx, w, h, voices, s, dt);
        return drawStrokes(ctx, w, h, voices, s, dt) || bent || voices.busy;
      } catch (error) {
        if (!gl || gl.isContextLost()) return true;
        failed = true;
        onError(error);
        return false;
      }
    },
  };
}
