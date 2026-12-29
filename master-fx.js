// Master effects applied to the finished program before the master look:
// mirror, kaleidoscope, glitch slices and blocks, RGB split, pixelate, trails,
// colour theme and CRT (one WebGL pass), then
// an optional text or lyrics overlay drawn on top.

import { createDropPass, createDrops } from './drops.js';
import { stageContext } from './fine-colour.js';
import { arrivals, drawMovingWords, isWordMove } from './word-moves.js';
const VERTEX = `#version 300 es
in vec2 pos;
out vec2 uv;
void main() {
  uv = (pos + 1.0) * 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D program;
uniform sampler2D previous;
uniform vec2 size;
uniform float time;
uniform int mirror;
uniform float segments;
uniform float spin;
uniform float split;
uniform float pixel;
uniform float trails;
uniform float zoom;
uniform float crt;
uniform float vhs;
uniform float slice;
uniform float blocks;
uniform float seed;
uniform vec3 theme[3];
uniform float themeMix;
uniform int dome;
uniform float domeTilt;
uniform float domeTurn;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(41.37, 289.11)) + seed * 13.7) * 43758.5453);
}

vec2 kaleido(vec2 p) {
  vec2 c = (p - 0.5) * vec2(size.x / size.y, 1.0);
  float r = length(c);
  float a = atan(c.y, c.x) + time * spin;
  float sector = 6.2831853 / segments;
  a = mod(a, sector);
  a = abs(a - 0.5 * sector);
  c = r * vec2(cos(a), sin(a));
  return c / vec2(size.x / size.y, 1.0) + 0.5;
}

// Fulldome: turn the square output into a domemaster (a circle seen from below, zenith in the
// middle, the front of the dome at the bottom edge). Returns false outside the dome or the picture.
bool domeMap(inout vec2 p) {
  vec2 q = (p - 0.5) * vec2(size.x / size.y, 1.0) * 2.0;
  float r = length(q);
  if (r > 1.0) return false;
  float az = atan(q.x, -q.y) + domeTurn * 6.2831853;
  if (dome == 1) {
    // Wrap: the picture runs once around the dome, its top edge at the zenith.
    p = vec2(fract(az / 6.2831853 + 0.5), 1.0 - r);
    return true;
  }
  // Front: the picture is a flat screen 120 degrees wide, centred domeTilt above the horizon.
  float th = r * 1.5707963;
  vec3 d = vec3(sin(th) * sin(az), cos(th), sin(th) * cos(az));
  float ct = cos(domeTilt), st = sin(domeTilt);
  d = vec3(d.x, d.y * ct - d.z * st, d.y * st + d.z * ct);
  if (d.z <= 0.01) return false;
  vec2 s = d.xy / d.z / 1.7320508;
  p = 0.5 + 0.5 * vec2(s.x, s.y * size.x / size.y);
  return p.x >= 0.0 && p.x <= 1.0 && p.y >= 0.0 && p.y <= 1.0;
}

void main() {
  vec2 p = uv;
  if (dome > 0 && !domeMap(p)) {
    color = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  // CRT: bend the picture like a curved tube; the corners outside it go black.
  if (crt > 0.0) {
    vec2 q = p * 2.0 - 1.0;
    q *= 1.0 + dot(q, q) * 0.12 * crt;
    if (abs(q.x) > 1.0 || abs(q.y) > 1.0) {
      color = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
    p = q * 0.5 + 0.5;
  }
  if (zoom != 1.0) p = (p - 0.5) / zoom + 0.5;
  if (mirror == 1 || mirror == 3) p.x = p.x > 0.5 ? 1.0 - p.x : p.x;
  if (mirror == 2 || mirror == 3) p.y = p.y > 0.5 ? 1.0 - p.y : p.y;
  if (segments >= 2.0) p = kaleido(p);
  // Glitch: horizontal bands slide sideways, and square blocks jump to another place.
  float corrupt = 0.0;
  if (slice > 0.0) {
    float band = floor(p.y * 28.0);
    if (hash(vec2(band, 1.0)) > 1.0 - slice * 0.55) p.x += (hash(vec2(band, 2.0)) - 0.5) * slice * 0.35;
  }
  if (blocks > 0.0) {
    vec2 cell = floor(p * size / 32.0);
    if (hash(cell) < blocks * 0.3) {
      p += (vec2(hash(cell + 7.0), hash(cell + 13.0)) - 0.5) * 0.25 * blocks;
      corrupt = 1.0;
    }
  }
  // VHS: each line wobbles sideways, and a tracking band rolls down the picture.
  float track = 0.0;
  if (vhs > 0.0) {
    float y = p.y;
    p.x += sin(y * 180.0 + time * 7.0) * 0.0012 * vhs + (hash(vec2(floor(y * size.y), floor(time * 30.0))) - 0.5) * 0.002 * vhs;
    float band = fract(time * 0.07);
    track = smoothstep(0.035, 0.0, abs(y - band)) * vhs;
    p.x += track * (hash(vec2(floor(y * size.y * 0.5), time)) - 0.5) * 0.06;
  }
  if (pixel > 1.0) {
    vec2 cell = pixel / size;
    p = (floor(p / cell) + 0.5) * cell;
  }
  p = abs(mod(p + 1.0, 2.0) - 1.0);
  vec3 c;
  if (split > 0.0) {
    vec2 d = vec2(split / size.x * 40.0, 0.0);
    c = vec3(texture(program, p + d).r, texture(program, p).g, texture(program, p - d).b);
  } else c = texture(program, p).rgb;
  if (vhs > 0.0) {
    // Tape colour: the chroma smears to the right and lags the luma; the picture softens and gains grain.
    vec2 off = vec2(3.0 / size.x, 0.0) * vhs;
    vec3 smear = (texture(program, p - off).rgb + texture(program, p - off * 2.0).rgb + texture(program, p - off * 3.0).rgb) / 3.0;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 chroma = smear - dot(smear, vec3(0.299, 0.587, 0.114));
    c = mix(c, vec3(l) + chroma * 0.85, vhs);
    c += (hash(gl_FragCoord.xy + time) - 0.5) * 0.12 * vhs;
    c = mix(c, vec3(hash(vec2(gl_FragCoord.x * 0.3, time))), track * 0.5);
    c *= 1.0 - 0.08 * vhs * (0.5 + 0.5 * sin(gl_FragCoord.y * 3.14159));
  }
  // Corrupted blocks lose colour depth and swap channels, like a damaged video stream.
  if (corrupt > 0.0) c = floor(c.gbr * 4.0 + 0.5) / 4.0;
  if (themeMix > 0.0) {
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 g = l < 0.5 ? mix(theme[0], theme[1], l * 2.0) : mix(theme[1], theme[2], l * 2.0 - 1.0);
    c = mix(c, g, themeMix);
  }
  if (trails > 0.0) c = max(c, texture(previous, uv).rgb * trails);
  if (crt > 0.0) {
    // Scanlines every 3 pixels, an RGB aperture mask, and darker edges.
    float line = 0.5 + 0.5 * cos(gl_FragCoord.y * 2.0943951);
    c *= 1.0 - crt * 0.45 * (1.0 - line);
    int col = int(mod(gl_FragCoord.x, 3.0));
    vec3 mask = col == 0 ? vec3(1.0, 0.7, 0.7) : col == 1 ? vec3(0.7, 1.0, 0.7) : vec3(0.7, 0.7, 1.0);
    c *= mix(vec3(1.0), mask, crt * 0.6);
    vec2 e = p * (1.0 - p);
    c *= mix(1.0, clamp(pow(e.x * e.y * 16.0, 0.25), 0.0, 1.0), crt);
    c *= 1.0 + crt * 0.25;
  }
  color = vec4(c, 1.0);
}`;

// Oscilloscope points [x0, y0, x1, y1, …] for a byte waveform (128 = silence),
// at most 512 points. 'line' runs across the middle; 'circle' rings the centre.
export function scopePoints(wave, mode, w, h, size = 0.3) {
  const n = Math.min(512, wave.length);
  const step = wave.length / n;
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const s = (wave[Math.floor(i * step)] - 128) / 128;
    if (mode === 'circle') {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const r = h * size * 0.5 * (1 + s * 0.5);
      out[i * 2] = w / 2 + Math.cos(a) * r;
      out[i * 2 + 1] = h / 2 + Math.sin(a) * r;
    } else {
      out[i * 2] = (i / (n - 1)) * w;
      out[i * 2 + 1] = h / 2 - s * h * size * 0.5;
    }
  }
  return out;
}

export function fxActive(v) {
  return (
    v['fx.mirror'] !== 'off' ||
    v['fx.kaleido'] >= 2 ||
    v['fx.split'] > 0 ||
    v['fx.splitAudio'] > 0 ||
    v['fx.pixel'] > 1 ||
    v['fx.trails'] > 0 ||
    v['fx.zoom'] !== 1 ||
    v['fx.crt'] > 0 ||
    v['fx.vhs'] > 0 ||
    v['fx.slice'] > 0 ||
    v['fx.blocks'] > 0 ||
    v['fx.glitchHit'] > 0 ||
    (v['fx.themeMix'] > 0 && !!themeColors(v['fx.theme'])) ||
    domeMode(v['fx.dome']) > 0
  );
}

// 0 off, 1 wrap the picture round the dome, 2 a front screen tilted up from the horizon.
export function domeMode(value) {
  return { wrap: 1, front: 2 }[value] || 0;
}

// Colour themes: a gradient map from shadows through midtones to highlights.
export const THEMES = {
  ember: ['#120302', '#c2410c', '#ffe7a3'],
  ice: ['#020814', '#2b7bbd', '#e8fbff'],
  acid: ['#05010d', '#2fd16b', '#f7ff5c'],
  mono: ['#000000', '#7a7a7a', '#ffffff'],
  sunset: ['#1a0526', '#e0457b', '#ffd28a'],
  ultraviolet: ['#07001a', '#6d28d9', '#f0abfc'],
  teal: ['#001312', '#0f8b8d', '#f4e9cd'],
};
// The colours of the current track's cover, as nine numbers, or null (cover-art.js).
let coverTheme = () => null;
export const setCoverTheme = (read) => (coverTheme = read);
// The colours of the chord, the key or the mood that is heard now, the same way (music-tones.js).
let toneTheme = () => null;
export const setToneTheme = (read) => (toneTheme = read);
export function themeColors(name) {
  if (name === 'cover') return coverTheme();
  if (name === 'chord' || name === 'key' || name === 'mood') return toneTheme(name);
  const stops = THEMES[name];
  if (!stops) return null;
  return stops.flatMap((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));
}
// How hard the glitch hits this frame: the steady amount plus the audio hit.
export function glitchAmount(steady, onHit, hit) {
  return Math.min(1, Math.max(0, (steady || 0) + (onHit || 0) * (hit || 0)));
}

// Wraps lines of text to a maximum width on a 2D context.
export function wrapLines(ctx, text, maxWidth) {
  const out = [];
  for (const paragraph of String(text).split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    let line = '';
    for (const w of words) {
      const next = line ? line + ' ' + w : w;
      if (line && ctx.measureText(next).width > maxWidth) {
        out.push(line);
        line = w;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

export function createMasterFx({ program, values, invalidate, drawOver = () => {}, onClean = () => {}, beat = () => null }) {
  let ctx = stageContext(program),
    second = false; // drawing on the second picture
  let gl = null,
    surface = null,
    shader = null,
    tex = null,
    feedback = [],
    fbo = null,
    failed = false,
    w = 0,
    h = 0,
    flip = 0,
    builtAt = -Infinity,
    dropPass = null,
    makeDropPass = null;
  const drops = createDrops();
  const locs = {};
  // Text overlay state: the line on screen and its fade.
  let text = '',
    textFrom = 0,
    textShownText = '',
    // Words of the line reached so far, or null to draw them all alike.
    textLit = null,
    // When each word arrived, for words that move (word-moves.js), and the line before this one.
    wordAt = [],
    leaving = null;

  function build() {
    dropPass = null;
    surface = document.createElement('canvas');
    gl = surface.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: false, antialias: false });
    if (!gl) throw new Error('Master effects need WebGL 2.');
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    shader = gl.createProgram();
    gl.attachShader(shader, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(shader, compile(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.bindAttribLocation(shader, 0, 'pos');
    gl.linkProgram(shader);
    if (!gl.getProgramParameter(shader, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(shader));
    gl.useProgram(shader);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(shader, 'pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['program', 'previous', 'size', 'time', 'mirror', 'segments', 'spin', 'split', 'pixel', 'trails', 'zoom', 'crt', 'vhs', 'slice', 'blocks', 'seed', 'theme', 'themeMix', 'dome', 'domeTilt', 'domeTurn'])
      locs[n] = gl.getUniformLocation(shader, n);
    const texture = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    tex = texture();
    feedback = [texture(), texture()];
    fbo = gl.createFramebuffer();
    makeDropPass = () => createDropPass(gl, { compile, texture, vertex: VERTEX });
  }
  function resize() {
    w = program.width;
    h = program.height;
    surface.width = w;
    surface.height = h;
    for (const t of feedback) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
  }
  // Everything the effects draw with is there, and as large as the picture.
  function ready() {
    if (failed) return false;
    // The browser takes a context away after a graphics reset, or when a page has
    // too many. Build a new one, but not every frame when it keeps being taken.
    if (gl?.isContextLost()) {
      if (performance.now() - builtAt < 500) return false;
      gl = null;
      w = h = 0;
    }
    try {
      if (!gl) {
        builtAt = performance.now();
        build();
      }
    } catch (e) {
      if (gl?.isContextLost()) return false;
      failed = true;
      console.warn('Master effects unavailable:', e.message);
      return false;
    }
    if (w !== program.width || h !== program.height) resize();
    gl.viewport(0, 0, w, h);
    return true;
  }
  function throwDrop(drop) {
    invalidate();
    if (!ready()) return;
    try {
      dropPass ||= makeDropPass();
    } catch (e) {
      if (!gl.isContextLost()) console.warn('Drop effects unavailable:', e.message);
      return drops.clear();
    }
    dropPass(program, tex, drop, w, h);
    ctx.drawImage(surface, 0, 0);
  }
  function effects(v, time, audio) {
    if (!ready()) return;
    gl.useProgram(shader);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, program);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.uniform1i(locs.program, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, feedback[flip]);
    gl.uniform1i(locs.previous, 1);
    gl.uniform2f(locs.size, w, h);
    gl.uniform1f(locs.time, time);
    gl.uniform1i(locs.mirror, { off: 0, horizontal: 1, vertical: 2, quad: 3 }[v['fx.mirror']] || 0);
    gl.uniform1f(locs.segments, v['fx.kaleido'] >= 2 ? Math.round(v['fx.kaleido']) : 0);
    gl.uniform1f(locs.spin, v['fx.kaleidoSpin']);
    gl.uniform1f(locs.split, v['fx.split'] + v['fx.splitAudio'] * (audio?.bass || 0));
    gl.uniform1f(locs.pixel, v['fx.pixel']);
    gl.uniform1f(locs.trails, v['fx.trails']);
    gl.uniform1f(locs.zoom, v['fx.zoom']);
    gl.uniform1f(locs.crt, v['fx.crt'] || 0);
    gl.uniform1f(locs.vhs, v['fx.vhs'] || 0);
    gl.uniform1f(locs.slice, glitchAmount(v['fx.slice'], v['fx.glitchHit'], audio?.hit));
    gl.uniform1f(locs.blocks, glitchAmount(v['fx.blocks'], v['fx.glitchHit'] * 0.6, audio?.hit));
    // The pattern holds for a few frames at a time, then jumps.
    gl.uniform1f(locs.seed, Math.floor(performance.now() / 90) % 997);
    const theme = themeColors(v['fx.theme']);
    gl.uniform1f(locs.themeMix, theme ? v['fx.themeMix'] : 0);
    if (theme) gl.uniform3fv(locs.theme, theme);
    gl.uniform1i(locs.dome, domeMode(v['fx.dome']));
    gl.uniform1f(locs.domeTilt, ((v['fx.domeTilt'] ?? 20) * Math.PI) / 180);
    gl.uniform1f(locs.domeTurn, (v['fx.domeTurn'] || 0) / 360);
    // Draw into the other feedback texture (for trails), then to the screen surface.
    const target = feedback[1 - flip];
    if (v['fx.trails'] > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      flip = 1 - flip;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    ctx.drawImage(surface, 0, 0);
  }
  const LEAVE = 450;
  function drawMoving(v, now, audio) {
    const info = beat(now),
      phase = info?.beats === undefined || info?.beats === null ? 1 : info.beats - Math.floor(info.beats);
    if (text && !wordAt.length) wordAt = arrivals(text.split(/\s+/).filter(Boolean).length, textFrom, info?.bpm);
    let moves = false;
    const line = (words, at, out) => {
      const p = placeText(v, words);
      moves = drawMovingWords(ctx, { ...p, at, now, style: v['text.moves'], amount: v['text.movesAmount'] ?? 1, w: program.width, h: program.height, color: v['text.color'], accent: v['text.accent'], beat: phase, level: audio?.level || 0, hit: audio?.hit || 0, leaving: out }) || moves;
      ctx.restore();
    };
    if (leaving && now - leaving.from < LEAVE) line(leaving.text, leaving.at, Math.min(0.999, Math.max(0.001, (now - leaving.from) / LEAVE)));
    else leaving = null;
    if (text) line(text, wordAt, 0);
    if (moves) invalidate();
  }
  function drawText(v, now, audio) {
    if (isWordMove(v['text.moves'])) return drawMoving(v, now, audio);
    const fadeMs = v['text.fade'] * 1000;
    const k = fadeMs ? Math.min(1, (now - textFrom) / fadeMs) : 1;
    const alpha = text ? k : 1 - k;
    const shown = text || (k < 1 ? textShownText : '');
    const lit = text ? textLit : null;
    if (!shown || alpha <= 0) return;
    if (k < 1) invalidate();
    const { lines, x, y: y0, lh } = placeText(v, shown, alpha);
    if (lit === null) lines.forEach((line, i) => ctx.fillText(line, x, y0 + i * lh));
    else drawWords(lines, lit, x, y0, lh, alpha, v['text.align']);
    ctx.restore();
  }
  /** Sets the context up for a text (the caller restores it) and says where its lines go. */
  function placeText(v, shown, alpha = 1) {
    const w = program.width,
      h = program.height;
    // An upright picture gets letters that suit its width, and keeps clear of the
    // buttons that phone apps lay over its lower edge.
    const size = Math.round((second ? Math.min(h, w) : h) * v['text.size']);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = (v['text.bold'] ? '700 ' : '400 ') + size + 'px ' + v['text.font'];
    ctx.textAlign = v['text.align'];
    ctx.textBaseline = 'middle';
    const margin = w * 0.06;
    const lines = wrapLines(ctx, shown, w - margin * 2);
    const lh = size * 1.18;
    const block = lh * lines.length;
    const y0 =
      v['text.position'] === 'top' ? margin + lh / 2 : v['text.position'] === 'middle' ? h / 2 - block / 2 + lh / 2 : h - (second && h > w ? h * 0.14 : margin) - block + lh / 2;
    const x = v['text.align'] === 'left' ? margin : v['text.align'] === 'right' ? w - margin : w / 2;
    if (v['text.box'] && !['scatter', 'single'].includes(v['text.moves'])) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, y0 - lh / 2 - size * 0.25, w, block + size * 0.5);
    }
    ctx.fillStyle = v['text.color'];
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = size * 0.15;
    return { lines, x, y: y0, lh, size, align: v['text.align'] };
  }
  // The words reached so far at full strength, the rest of the line dimmed.
  function drawWords(lines, lit, x, y0, lh, alpha, align) {
    ctx.textAlign = 'left';
    let n = 0;
    lines.forEach((line, i) => {
      const width = ctx.measureText(line).width;
      const left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
      let before = '';
      for (const word of line.split(' ')) {
        ctx.globalAlpha = alpha * (n++ < lit ? 1 : 0.4);
        ctx.fillText(word, left + ctx.measureText(before).width, y0 + i * lh);
        before += word + ' ';
      }
    });
  }
  // Oscilloscope: the audio waveform drawn over the program, as a line or a ring.
  function drawScope(v, audio) {
    const mode = v['fx.scope'];
    const wave = audio?.waveform;
    if (!mode || mode === 'off' || !wave?.length) return;
    const pts = scopePoints(wave, mode, program.width, program.height, v['fx.scopeSize'] ?? 0.3);
    ctx.save();
    ctx.strokeStyle = v['fx.scopeColor'] || '#ffffff';
    ctx.lineWidth = Math.max(1, (v['fx.scopeWidth'] || 2) * (program.height / 1080));
    ctx.lineJoin = 'round';
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = ctx.lineWidth * 3;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, pts[i], pts[i + 1]);
    if (mode === 'circle') ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
  return {
    // Called after the program composite and before the master look.
    apply(black, time, audio, now = performance.now()) {
      if (black) return onClean(null);
      const v = values();
      if (fxActive(v)) effects(v, time, audio);
      const drop = drops.step(now, v, audio, beat(now)?.beats);
      if (drop) throwDrop(drop);
      onClean(program);
      drawScope(v, audio);
      drawOver(ctx, program.width, program.height, now);
      drawText(v, now, audio);
    },
    /** The scope, overlays and text once more, on another picture. */
    over(canvas, canvasCtx, audio, now = performance.now()) {
      const [firstPicture, firstCtx] = [program, ctx];
      [program, ctx, second] = [canvas, canvasCtx, true];
      try {
        const v = values();
        drawScope(v, audio);
        drawOver(ctx, canvas.width, canvas.height, now);
        drawText(v, now, audio);
      } finally {
        [program, ctx, second] = [firstPicture, firstCtx, false];
      }
    },
    // Shows a line of text (empty clears it) with the configured fade. With
    // `lit`, only that many of its words are at full strength.
    setText(next, lit = null) {
      const clean = String(next || '').slice(0, 2000);
      const stamp = performance.now();
      if (clean !== text) {
        leaving = text ? { text, at: wordAt, from: stamp } : leaving;
        wordAt = [];
      }
      // Fewer words than before: somebody went back in the song.
      if (lit !== null) {
        wordAt.length = Math.min(wordAt.length, lit);
        while (wordAt.length < lit) wordAt.push(stamp);
      }
      if (lit !== textLit) {
        textLit = lit;
        invalidate();
      }
      if (clean === text) return;
      if (text) textShownText = text;
      text = clean;
      if (clean) textShownText = clean;
      textFrom = performance.now();
      invalidate();
    },
    /** Throws the chosen drop effect over the picture now. */
    drop(kind) {
      drops.fire(performance.now(), kind ? { ...values(), 'drops.kind': kind } : values());
      invalidate();
    },
    get text() {
      return text;
    },
    get available() {
      return !failed;
    },
  };
}
