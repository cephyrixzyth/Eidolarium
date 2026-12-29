// Drop effects: one key, or the drop of the music, throws a short effect over
// the finished picture. Each runs from its start (0) to its end (1) and is gone.

export const DROPS = [
  ['wave', 'Shockwave', 1.1],
  ['punch', 'Zoom punch', 0.6],
  ['shatter', 'Shattered glass', 1.6],
  ['blinder', 'Blinder', 1.2],
  ['negative', 'Negative', 0.45],
  ['shake', 'Screen shake', 0.9],
  ['echo', 'Echo of the picture', 1.4],
  ['twist', 'Whirl', 1.2],
  ['slices', 'Slices pulled apart', 0.8],
  ['prism', 'Colours thrown apart', 0.8],
];
const IDS = DROPS.map(([id]) => id);
export const DROP_CHOICES = [['mix', 'A different one each time'], ...DROPS.map(([id, label]) => [id, label])];
export const DROP_WHEN = [
  ['off', 'Only with the key'],
  ['drop', 'On the drop of the music'],
  ['section', 'On drops and new parts of the song'],
  ['16', 'Every 16 beats'],
  ['32', 'Every 32 beats'],
  ['64', 'Every 64 beats'],
];

/** Decides what runs now. Times in ms; `audio` has drop and section (1 when they happen). */
export function createDrops({ random = Math.random } = {}) {
  let now = null, // { id, kind, from, ms, strength }
    id = 0,
    before = '',
    heard = 0,
    beat = null;
  function fire(at, v) {
    let kind = v['drops.kind'];
    if (!IDS.includes(kind)) {
      const rest = IDS.filter((k) => k !== before);
      kind = rest[Math.floor(random() * rest.length)];
    }
    before = kind;
    now = { id: ++id, kind, from: at, ms: DROPS.find(([k]) => k === kind)[2] * 1000 * (v['drops.length'] ?? 1), strength: v['drops.strength'] ?? 0.8 };
    return now;
  }
  return {
    fire,
    /** The one that runs, with `at` from 0 to 1, or null. */
    step(at, v, audio, beats) {
      const when = v['drops.when'] || 'off';
      const pulse = when === 'drop' || when === 'section' ? Math.max(audio?.drop || 0, when === 'section' ? audio?.section || 0 : 0) : 0;
      if (pulse > 0.8 && heard <= 0.8) fire(at, v);
      heard = pulse;
      const every = Number(when);
      if (every && Number.isFinite(beats)) {
        const turn = Math.floor(beats / every);
        // A new count, or one that ran back, starts nothing by itself.
        if (beat !== null && turn === beat + 1) fire(at, v);
        beat = turn;
      } else beat = null;
      if (now && (at - now.from >= now.ms || at < now.from - 50)) now = null;
      return now && { ...now, at: Math.max(0, (at - now.from) / now.ms) };
    },
    clear() {
      now = null;
    },
  };
}

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D program;
uniform sampler2D kept;
uniform vec2 size;
uniform int kind;
uniform float at;
uniform float strength;
uniform float seed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + seed) * 43758.5453); }
vec3 live(vec2 p) { return textureLod(program, abs(mod(p + 1.0, 2.0) - 1.0), 0.0).rgb; }
void main() {
  vec2 aspect = vec2(size.x / size.y, 1.0);
  vec2 q = (uv - 0.5) * aspect;
  float r = length(q);
  float left = 1.0 - at;
  float fall = left * left;
  vec2 p = uv;
  vec3 add = vec3(0.0);
  float spread = 0.0;
  vec2 way = vec2(0.0);
  if (kind == 0) {
    // A ring runs outwards and bends what is behind it.
    float ring = r - at * 1.35;
    float w = 0.06 + 0.12 * at;
    float bend = exp(-ring * ring / (w * w)) * left * strength;
    p -= normalize(q + 1e-5) / aspect * bend * 0.16 * sign(ring + 0.02);
    add = vec3(bend * 0.35);
    spread = bend * 0.02;
    way = normalize(q + 1e-5) / aspect;
  } else if (kind == 1) {
    float k = strength * 0.55 * fall * smoothstep(0.0, 0.06, at);
    p = (uv - 0.5) / (1.0 + k) + 0.5;
    spread = k * 0.09;
    way = uv - 0.5;
  } else if (kind == 5) {
    float t = at * 42.0;
    vec2 n = vec2(sin(t * 1.7 + seed) + sin(t * 2.9), cos(t * 2.1 + seed) + sin(t * 3.7)) * 0.5;
    p = (uv - 0.5) / (1.0 + 0.09 * strength * fall) + 0.5 + n * 0.045 * strength * fall;
  } else if (kind == 7) {
    float a = strength * 7.0 * fall * smoothstep(0.0, 0.18, at) * max(0.0, 1.0 - r * 1.1);
    p = vec2(cos(a) * q.x - sin(a) * q.y, sin(a) * q.x + cos(a) * q.y) / aspect + 0.5;
  } else if (kind == 8) {
    float band = floor(uv.y * 14.0);
    p.x += (hash(vec2(band, 3.0)) - 0.5) * 1.2 * strength * fall;
  } else if (kind == 9) {
    float a = 6.2831853 * hash(vec2(1.0, 2.0));
    way = vec2(cos(a), sin(a)) / aspect;
    spread = 0.14 * strength * fall;
  }
  vec3 c = live(p);
  if (spread > 0.0001) {
    c.r = live(p + way * spread).r;
    c.b = live(p - way * spread).b;
  }
  if (kind == 2) {
    // The old picture breaks into pieces that shrink, turn and fall away.
    vec2 g = (q / (1.0 + at * at * 0.8 * strength) + vec2(0.0, at * at * 0.55 * strength)) * 5.0;
    vec2 cell = floor(g), best = vec2(0.0);
    float near = 9.0, next = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 n = cell + vec2(float(i), float(j));
      vec2 s = n + vec2(hash(n), hash(n + 31.7));
      float d = distance(g, s);
      if (d < near) { next = near; near = d; best = s; } else if (d < next) next = d;
    }
    float edge = next - near;
    float gone = smoothstep(0.0, 1.0, at * 1.35 - 0.35 * hash(best));
    float turn = (hash(best + 9.0) - 0.5) * 2.4 * at * strength;
    vec2 o = g - best;
    vec2 old = (best + vec2(cos(turn) * o.x - sin(turn) * o.y, sin(turn) * o.x + cos(turn) * o.y)) / 5.0 / aspect + 0.5;
    float piece = step(gone * 0.95, edge);
    vec3 glass = textureLod(kept, clamp(old, 0.0, 1.0), 0.0).rgb * (0.85 + 0.4 * hash(best + 5.0)) + smoothstep(0.05, 0.0, edge - gone * 0.95) * 0.5 * left;
    c = mix(c, glass, piece * smoothstep(1.0, 0.75, at));
  } else if (kind == 3) {
    // Rows of warm lamps, too bright to look at, that cool down.
    vec2 g = vec2(uv.x * 8.0, uv.y * 4.5);
    vec2 f = fract(g) - 0.5;
    float lamp = exp(-dot(f, f) * 9.0);
    float heat = fall * strength;
    vec3 warm = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.93, 0.8), smoothstep(0.1, 0.7, fall));
    c += warm * heat * (0.75 + 1.2 * lamp);
  } else if (kind == 4) {
    c = mix(c, 1.0 - c, clamp(strength * 1.25, 0.0, 1.0) * (1.0 - smoothstep(0.55, 1.0, at)));
  } else if (kind == 6) {
    // What was there at the start comes towards you, again and again.
    for (int i = 0; i < 4; i++) {
      float k = at * 1.4 - float(i) * 0.16;
      if (k <= 0.0) continue;
      vec2 e = (uv - 0.5) / (1.0 + k * 1.6 * strength) + 0.5;
      c = max(c, textureLod(kept, e, 0.0).rgb * max(0.0, 1.0 - k) * strength);
    }
  }
  color = vec4(c + add, 1.0);
}`;

/** The drawing half, inside the graphics context of the master effects. */
export function createDropPass(gl, { compile, texture, vertex }) {
  const shader = gl.createProgram();
  gl.attachShader(shader, compile(gl.VERTEX_SHADER, vertex));
  gl.attachShader(shader, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.bindAttribLocation(shader, 0, 'pos');
  gl.linkProgram(shader);
  if (!gl.getProgramParameter(shader, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(shader));
  const loc = Object.fromEntries(['program', 'kept', 'size', 'kind', 'at', 'strength', 'seed'].map((n) => [n, gl.getUniformLocation(shader, n)])),
    kept = texture();
  let shown = 0;
  return (picture, input, drop, w, h) => {
    const upload = (t) => {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    };
    gl.useProgram(shader);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.activeTexture(gl.TEXTURE1);
    // The picture as it was when this one began.
    if (shown !== drop.id && (drop.kind === 'shatter' || drop.kind === 'echo')) upload(kept);
    else gl.bindTexture(gl.TEXTURE_2D, kept);
    shown = drop.id;
    gl.activeTexture(gl.TEXTURE0);
    upload(input);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.uniform1i(loc.program, 0);
    gl.uniform1i(loc.kept, 1);
    gl.uniform2f(loc.size, w, h);
    gl.uniform1i(loc.kind, IDS.indexOf(drop.kind));
    gl.uniform1f(loc.at, drop.at);
    gl.uniform1f(loc.strength, drop.strength);
    gl.uniform1f(loc.seed, (drop.id * 7.31) % 97);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
