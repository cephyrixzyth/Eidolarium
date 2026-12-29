// More effects for clips, layers and the whole picture: paint, print, light, colour,
// shape, screens, damage and time. clip-fx.js draws them; here is what each one is:
//   params  the settings, as in clip-fx.js
//   body    its shader: vec4 fx(vec2 p), with a and b as its numbers
//   a, b    the numbers for a and b from the settings; v(name) reads one, on(name) a
//           tick as 0 or 1, t is the clip's time in seconds
//   past    for effects that look back: the seconds of pictures to keep
// Loops read with textureLod: Direct3D otherwise unrolls them and compiles for minutes.
const slider = (label, value, min, max, step = 0.01) => ({ label, value, min, max, step });
const toggle = (label, value = false) => ({ label, value, toggle: true });
const colour = (label, value) => ({ label, value, colour: true });
const choice = (label, choices) => ({ label, value: choices[0][0], choices });
// True in the frame in which another `every` seconds are over.
const turned = (t, dt, every) => every > 0 && Math.floor(t / every) !== Math.floor((t - dt) / every);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const rad = (degrees) => (degrees * Math.PI) / 180;

const NOISE = `float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`;
const READ = `vec4 at(vec2 p) { return textureLod(src, clamp(p, 0.0, 1.0), 0.0); }
  float grey(vec2 p) { return luma(at(p).rgb); }
  vec2 square() { return vec2(size.x / size.y, 1.0); }
  vec2 slope(vec2 p, float px) {
    vec2 d = px / size;
    return vec2(grey(p + vec2(d.x, 0.0)) - grey(p - vec2(d.x, 0.0)), grey(p + vec2(0.0, d.y)) - grey(p - vec2(0.0, d.y)));
  }
`;
// Taps spread evenly over a disc.
const DISC = `vec2 spot(int i, float n) { float k = float(i) + 0.5, turn = k * 2.39996; return vec2(cos(turn), sin(turn)) * sqrt(k / n); }
`;
const OUT = 'p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0';

export const MORE_FX = {
  // ── Paint and drawing ──
  oil: {
    label: 'Oil paint',
    params: { size: slider('Brush', 0.4, 0.05, 1), rich: slider('Colour ×', 1.15, 0.5, 2) },
    a: (v) => [v('size'), v('rich')],
    // Kuwahara: of four squares round the pixel, the mean of the calmest one.
    body: `${READ}
    vec4 fx(vec2 p) {
      vec2 d = a.x * size.y / 270.0 / size * max(1.0, 540.0 / size.y);
      vec4 best = vec4(0.0);
      float calm = 1e9;
      for (int k = 0; k < 4; k++) {
        vec2 way = vec2(k % 2 == 0 ? -1.0 : 1.0, k < 2 ? -1.0 : 1.0);
        vec4 sum = vec4(0.0);
        vec3 squares = vec3(0.0);
        for (int i = 0; i < 25; i++) {
          vec4 c = at(p + way * vec2(i % 5, i / 5) * d);
          sum += c;
          squares += c.rgb * c.rgb;
        }
        sum /= 25.0;
        vec3 spread = abs(squares / 25.0 - sum.rgb * sum.rgb);
        float s = spread.r + spread.g + spread.b;
        if (s < calm) { calm = s; best = sum; }
      }
      best.rgb = mix(vec3(luma(best.rgb)), best.rgb, a.y);
      return vec4(clamp(best.rgb, 0.0, best.a), best.a);
    }`,
  },
  cartoon: {
    label: 'Cartoon',
    params: { steps: slider('Shades', 5, 2, 12, 1), line: slider('Outline', 0.6, 0, 1) },
    a: (v) => [Math.round(v('steps')), v('line')],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec4 c = straight(at(p));
      float y = max(luma(c.rgb), 0.001), want = (floor(y * a.x) + 0.5) / a.x;
      vec3 flatColour = c.rgb * want / y;
      float e = length(slope(p, max(1.0, size.y / 540.0)));
      return premul(flatColour * (1.0 - a.y * smoothstep(0.08, 0.3, e)), c.a);
    }`,
  },
  sketch: {
    label: 'Pencil sketch',
    params: { strength: slider('Pressure', 0.5, 0, 1), dark: toggle('Chalk on black'), tint: slider('Keep colour', 0, 0, 1) },
    a: (v, on) => [v('strength'), on('dark'), v('tint')],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec4 c = straight(at(p));
      float e = length(slope(p, max(1.0, size.y / 540.0))) * (2.0 + 10.0 * a.x);
      float grain = 0.75 + 0.5 * noise(p * size.y * square() * 0.5);
      float shade = (1.0 - luma(c.rgb)) * 0.35 * smoothstep(0.35, 0.65, noise(vec2(p.x + p.y, p.y * 0.1) * size.y * 0.35));
      float ink = clamp((e + (a.y > 0.5 ? luma(c.rgb) * 0.25 : shade)) * grain, 0.0, 1.0);
      vec3 page = a.y > 0.5 ? vec3(ink) : vec3(1.0 - ink) * vec3(0.98, 0.97, 0.94);
      return premul(mix(page, page * (0.4 + c.rgb), a.z), c.a);
    }`,
  },
  hatch: {
    label: 'Cross-hatching',
    params: { gap: slider('Line gap', 0.35, 0.05, 1), ink: colour('Ink', '#16110d'), paper: colour('Paper', '#f3ead8') },
    a: (v) => [...rgb(v('ink')), v('gap')],
    b: (v) => [...rgb(v('paper')), 0],
    body: `${READ}
    float stroke(vec2 q, float turn, float gap) {
      float s = abs(fract((q.x * cos(turn) + q.y * sin(turn)) / gap) - 0.5) * 2.0;
      return smoothstep(0.55, 0.8, s);
    }
    vec4 fx(vec2 p) {
      vec4 c = at(p);
      float y = luma(straight(c).rgb), gap = 0.004 + 0.02 * a.a;
      vec2 q = p * square();
      float ink = 0.0;
      if (y < 0.75) ink = max(ink, stroke(q, 0.785, gap));
      if (y < 0.5) ink = max(ink, stroke(q, -0.785, gap));
      if (y < 0.3) ink = max(ink, stroke(q, 0.2, gap));
      if (y < 0.15) ink = max(ink, stroke(q, 1.4, gap));
      return premul(mix(b.rgb, a.rgb, ink), c.a);
    }`,
  },
  engrave: {
    label: 'Engraving',
    params: { lines: slider('Lines', 110, 20, 300, 1), turn: slider('Angle °', 15, -90, 90, 1), curl: slider('Follow the shape', 0.4, 0, 1), tint: slider('Keep colour', 0, 0, 1) },
    a: (v) => [v('lines'), rad(v('turn')), v('curl'), v('tint')],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec4 c = straight(at(p));
      float y = clamp(luma(c.rgb), 0.0, 1.0);
      vec2 q = p * square();
      float s = (-q.x * sin(a.y) + q.y * cos(a.y) + (y - 0.5) * a.z * 0.06) * a.x;
      float away = abs(fract(s) - 0.5) * 2.0, soft = a.x * 2.0 / size.y;
      float line = 1.0 - smoothstep(1.0 - y - soft, 1.0 - y + soft, away);
      vec3 page = vec3(1.0 - line);
      return premul(mix(page, page * c.rgb * 1.4, a.w), c.a);
    }`,
  },
  watercolour: {
    label: 'Watercolour',
    params: { bleed: slider('Bleeding', 0.5, 0, 1), paper: slider('Paper', 0.4, 0, 1) },
    a: (v) => [v('bleed'), v('paper')],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec2 q = p * square();
      vec2 push = vec2(noise(q * 14.0), noise(q * 14.0 + 31.0)) + 0.5 * vec2(noise(q * 45.0), noise(q * 45.0 + 9.0)) - 0.75;
      vec2 m = p + push * a.x * 0.03;
      vec4 sum = vec4(0.0);
      for (int i = 0; i < 9; i++) sum += at(m + (vec2(i % 3, i / 3) - 1.0) * 0.004 * a.x);
      vec4 c = straight(sum / 9.0);
      // Pigment gathers where a wash ends.
      float rim = length(slope(m, 3.0));
      vec3 wash = pow(c.rgb, vec3(0.8)) * (1.0 - rim * 0.7) + 0.06;
      wash *= 1.0 - a.y * 0.25 * noise(q * size.y * 0.3);
      return premul(wash, c.a);
    }`,
  },
  points: {
    label: 'Pointillism',
    params: { size: slider('Dab', 0.25, 0.03, 1), loose: slider('Loose colour', 0.3, 0, 1) },
    a: (v) => [0.004 + v('size') * 0.03, v('loose')],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec2 q = p * square() / a.x, cell = floor(q);
      vec4 c = at(p) * 0.35;
      c.a = at(p).a;
      float top = -1.0;
      for (int i = 0; i < 9; i++) {
        vec2 n = cell + vec2(i % 3, i / 3) - 1.0;
        vec2 middle = n + vec2(hash(n), hash(n + 7.0));
        float order = hash(n + 3.0);
        if (length(q - middle) < 0.72 && order > top) {
          top = order;
          c = at(middle * a.x / square());
          c.rgb = clamp(c.rgb + (vec3(hash(n + 11.0), hash(n + 13.0), hash(n + 17.0)) - 0.5) * a.y * c.a, 0.0, c.a);
        }
      }
      return c;
    }`,
  },
  stained: {
    label: 'Stained glass',
    params: { size: slider('Pane', 0.3, 0.05, 1), lead: slider('Lead', 0.4, 0, 1), sway: slider('Sway', 0, 0, 1) },
    a: (v, on, t) => [0.015 + v('size') * 0.12, v('lead'), v('sway'), t],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec2 q = p * square() / a.x, cell = floor(q), own = vec2(0.0);
      float first = 9.0, second = 9.0;
      for (int i = 0; i < 9; i++) {
        vec2 n = cell + vec2(i % 3, i / 3) - 1.0;
        vec2 middle = n + 0.5 + 0.42 * sin(6.28318 * vec2(hash(n), hash(n + 5.0)) + a.w * a.z);
        float d = length(q - middle);
        if (d < first) { second = first; first = d; own = middle; }
        else second = min(second, d);
      }
      vec4 c = at(own * a.x / square());
      return vec4(c.rgb * smoothstep(a.y * 0.12, a.y * 0.12 + 0.05, second - first) * (1.15 - 0.35 * first), c.a);
    }`,
  },
  // ── Print and characters ──
  halftone: {
    label: 'Halftone print',
    params: { size: slider('Dot size', 0.25, 0.03, 1), angle: slider('Angle °', 20, -90, 90, 1), ink: choice('Ink', [['four', 'Four colours'], ['black', 'Black'], ['own', 'Its own colours']]) },
    a: (v) => [0.003 + v('size') * 0.03, rad(v('angle')), ['four', 'black', 'own'].indexOf(v('ink'))],
    body: `${READ}
    float ink(vec2 p, float turn, vec4 pick) {
      mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
      vec2 q = m * (p * square()) / a.x;
      vec2 middle = (transpose(m) * ((floor(q) + 0.5) * a.x)) / square();
      vec3 c = straight(at(middle)).rgb;
      float k = 1.0 - max(c.r, max(c.g, c.b));
      vec4 cmyk = vec4((1.0 - c - k) / max(1.0 - k, 0.001), k);
      float want = pick.w > 1.5 ? 1.0 - luma(c) : dot(cmyk, pick);
      float d = length(fract(q) - 0.5), soft = 1.5 / (a.x * size.y);
      return 1.0 - smoothstep(-soft, soft, d - sqrt(clamp(want, 0.0, 1.0)) * 0.72);
    }
    vec4 fx(vec2 p) {
      vec4 c = straight(at(p));
      if (a.z > 0.5) {
        float k = ink(p, a.y, vec4(0, 0, 0, 2));
        return premul(a.z > 1.5 ? mix(c.rgb * 1.3, vec3(0.0), k) : vec3(1.0 - k), c.a);
      }
      vec3 page = vec3(1.0);
      page.r -= ink(p, a.y + 0.262, vec4(1, 0, 0, 0));
      page.g -= ink(p, a.y + 1.309, vec4(0, 1, 0, 0));
      page.b -= ink(p, a.y, vec4(0, 0, 1, 0));
      return premul(page * (1.0 - ink(p, a.y + 0.785, vec4(0, 0, 0, 1))), c.a);
    }`,
  },
  rings: {
    label: 'Ring print',
    params: { lines: slider('Rings', 60, 10, 200, 1), x: slider('Across', 0.5, 0, 1), y: slider('Down', 0.5, 0, 1), spiral: toggle('One spiral', true) },
    a: (v, on) => [v('lines'), v('x'), v('y'), on('spiral')],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec4 c = at(p);
      vec2 q = (p - a.yz) * square();
      float s = length(q) * a.x + a.w * atan(q.y, q.x) / 6.28318, soft = a.x * 2.0 / size.y;
      float line = abs(fract(s) - 0.5) * 2.0, dark = 1.0 - luma(straight(c).rgb);
      return premul(vec3(smoothstep(dark - soft, dark + soft, line)), c.a);
    }`,
  },
  ascii: {
    label: 'Characters (ASCII)',
    params: {
      size: slider('Size', 0.25, 0.05, 1),
      set: choice('Characters', [['classic', 'Classic'], ['blocks', 'Blocks'], ['digits', 'Digits'], ['letters', 'Letters'], ['kana', 'Kana'], ['braille', 'Dots']]),
      color: colour('Colour', '#7dff9a'),
      own: toggle('Its own colours', true),
      rain: slider('Rain', 0, 0, 1),
    },
    a: (v, on) => [...rgb(v('color')), on('own')],
    b: (v, on, t) => [0.008 + v('size') * 0.05, v('rain'), 0, t],
    glyphs: (v) => v('set'),
    // The characters lie side by side in other, from the emptiest to the fullest.
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec2 cell = b.x * vec2(0.6, 1.0) / square(), n = floor(p / cell), f = fract(p / cell);
      vec4 sum = vec4(0.0);
      for (int i = 0; i < 9; i++) sum += at((n + (vec2(i % 3, i / 3) + 0.5) / 3.0) * cell);
      vec4 c = straight(sum / 9.0);
      float y = pow(clamp(luma(c.rgb), 0.0, 1.0), 0.7), count = float(textureSize(other, 0).x) / 48.0;
      float drop = fract(-n.y * cell.y * 0.7 + b.w * (0.15 + 0.35 * hash(vec2(n.x, 1.0))) + hash(vec2(n.x, 2.0)));
      y *= mix(1.0, pow(drop, 3.0) * 1.6, b.y);
      float which = floor(min(y, 0.999) * count);
      if (b.y > 0.0) which = mix(which, floor(hash(n + floor(b.w * 6.0)) * (count - 1.0)) + 1.0, step(0.05, y) * step(0.5, b.y));
      float ink = textureLod(other, vec2((which + clamp(f.x, 0.02, 0.98)) / count, f.y), 0.0).a;
      vec3 light = a.a > 0.5 ? c.rgb / max(max(c.r, max(c.g, c.b)), 0.001) * (0.6 + 0.4 * y) : a.rgb * (0.6 + 0.4 * y);
      if (b.y > 0.5) light = mix(light, vec3(1.0), smoothstep(0.96, 1.0, drop));
      return premul(light * ink * step(0.004, y), c.a);
    }`,
  },
  // ── Light ──
  glow: {
    label: 'Glow',
    params: { amount: slider('Amount', 0.7, 0, 2), size: slider('Size', 0.3, 0.02, 1), from: slider('From brightness', 0.4, 0, 1), tint: colour('Tint', '#ffffff') },
    a: (v) => [...rgb(v('tint')), v('amount')],
    b: (v) => [v('size') * 0.2, v('from'), 0, 0],
    body: `${READ}${DISC}
    vec4 fx(vec2 p) {
      vec4 c = at(p);
      vec3 sum = vec3(0.0);
      for (int i = 0; i < 48; i++) {
        vec3 l = at(p + spot(i, 48.0) * b.x / square()).rgb;
        sum += l * smoothstep(b.y, b.y + 0.2, luma(l)) * (1.0 - float(i) / 60.0);
      }
      vec3 light = c.rgb + sum / 24.0 * a.rgb * a.a;
      return vec4(min(light, 1.0), clamp(max(c.a, luma(light)), 0.0, 1.0));
    }`,
  },
  halation: {
    label: 'Film halation',
    params: { amount: slider('Amount', 0.6, 0, 1), size: slider('Size', 0.2, 0.02, 1) },
    a: (v) => [v('amount'), v('size') * 0.1],
    body: `${READ}${DISC}
    vec4 fx(vec2 p) {
      vec4 c = at(p);
      float halo = 0.0;
      for (int i = 0; i < 32; i++) halo += smoothstep(0.45, 0.85, grey(p + spot(i, 32.0) * a.y / square()));
      halo = max(halo / 32.0 - luma(c.rgb) * 0.3, 0.0);
      return vec4(min(c.rgb + halo * a.x * 1.8 * vec3(1.0, 0.28, 0.08) * c.a, c.a), c.a);
    }`,
  },
  rays: {
    label: 'Light rays',
    params: { amount: slider('Amount', 0.8, 0, 2), reach: slider('Length', 0.6, 0.05, 1), from: slider('From brightness', 0.4, 0, 1), x: slider('Across', 0.5, -0.5, 1.5), y: slider('Down', 0.3, -0.5, 1.5) },
    a: (v) => [v('x'), v('y'), v('amount'), v('reach')],
    b: (v) => [v('from'), 0, 0, 0],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec4 c = at(p);
      vec3 sum = vec3(0.0);
      vec2 way = (a.xy - p) * a.w / 40.0;
      vec2 q = p + way * hash(p * size);
      for (int i = 0; i < 40; i++) {
        vec3 l = at(q).rgb;
        sum += l * smoothstep(b.x, b.x + 0.25, luma(l)) * (1.0 - float(i) / 40.0);
        q += way;
      }
      vec3 light = c.rgb + sum / 14.0 * a.z;
      return vec4(min(light, 1.0), clamp(max(c.a, luma(light)), 0.0, 1.0));
    }`,
  },
  streaks: {
    label: 'Streaks and star glints',
    params: { amount: slider('Amount', 0.8, 0, 2), length: slider('Length', 0.4, 0.02, 1), from: slider('From brightness', 0.7, 0, 1), points: slider('Lines', 1, 1, 4, 1), angle: slider('Angle °', 0, -90, 90, 1), tint: colour('Tint', '#9fc8ff') },
    a: (v) => [...rgb(v('tint')), v('amount')],
    b: (v) => [v('length') * 0.4, v('from'), Math.round(v('points')), rad(v('angle'))],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec4 c = at(p);
      vec3 sum = vec3(0.0);
      for (int i = 0; i < 96; i++) {
        float line = float(i / 24);
        if (line >= b.z) break;
        float turn = b.w + line * 3.14159 / b.z, s = (float(i % 24) - 11.5) / 11.5;
        vec3 l = at(p + vec2(cos(turn), sin(turn)) * s * abs(s) * b.x / square()).rgb;
        sum += l * smoothstep(b.y, min(b.y + 0.15, 1.0) + 0.001, luma(l)) * (1.0 - abs(s));
      }
      vec3 light = c.rgb + sum / 7.0 * a.rgb * a.a;
      return vec4(min(light, 1.0), clamp(max(c.a, luma(light)), 0.0, 1.0));
    }`,
  },
  vignette: {
    label: 'Dark corners',
    params: { amount: slider('Amount', 0.6, 0, 1), size: slider('Size', 0.6, 0.1, 1.2), soft: slider('Soft edge', 0.5, 0.02, 1), round: slider('Round', 0.4, 0, 1) },
    a: (v) => [v('amount'), v('size'), v('soft'), v('round')],
    body: `vec4 fx(vec2 p) {
      vec2 q = (p - 0.5) * 2.0;
      float d = mix(max(abs(q.x), abs(q.y)), length(q) * 0.8, a.w);
      vec4 c = texture(src, p);
      return vec4(c.rgb * (1.0 - a.x * smoothstep(a.y, a.y + a.z, d)), c.a);
    }`,
  },
  leak: {
    label: 'Light leak',
    params: { amount: slider('Amount', 0.6, 0, 1), speed: slider('Speed', 0.3, 0, 2), color: colour('Colour', '#ff7a2f') },
    a: (v) => [...rgb(v('color')), v('amount')],
    b: (v, on, t) => [t * v('speed'), 0, 0, 0],
    body: `${NOISE}
    vec4 fx(vec2 p) {
      vec4 c = texture(src, p);
      float s = noise(vec2(p.x * 1.5 - b.x * 0.4, p.y * 0.6 + b.x * 0.3)) * noise(vec2(p.y * 1.2 + 9.0, b.x * 0.5));
      float side = smoothstep(0.75, 0.0, min(p.x, 1.0 - p.x) + 0.35 * noise(vec2(p.y * 2.0, b.x)));
      vec3 light = mix(a.rgb, vec3(1.0, 0.9, 0.6), s) * (s * 1.6 * side + side * side * 0.35) * a.a;
      return vec4(c.rgb + light - c.rgb * light, max(c.a, clamp(luma(light), 0.0, 1.0)));
    }`,
  },
  spotlight: {
    label: 'Search light',
    params: { size: slider('Size', 0.25, 0.02, 1), soft: slider('Soft edge', 0.3, 0.01, 1), rest: slider('Light elsewhere', 0.1, 0, 1), speed: slider('Wander', 0.4, 0, 3), x: slider('Across', 0.5, 0, 1), y: slider('Down', 0.5, 0, 1) },
    a: (v) => [v('size'), v('soft'), v('rest'), 0],
    b: (v, on, t) => {
      const s = t * v('speed'),
        k = Math.min(1, v('speed') * 4) * 0.32;
      return [v('x') + k * Math.sin(s * 1.3), v('y') + k * Math.sin(s * 1.9 + 1), 0, 0];
    },
    body: `vec4 fx(vec2 p) {
      vec4 c = texture(src, p);
      float d = length((p - b.xy) * vec2(size.x / size.y, 1.0));
      return vec4(c.rgb * mix(a.z, 1.0, 1.0 - smoothstep(a.x * (1.0 - a.y), a.x + 0.001, d)), c.a);
    }`,
  },
  // ── Colour ──
  thermal: {
    label: 'Heat camera',
    params: { turn: slider('Shift', 0, -0.5, 0.5), bands: slider('Bands', 0, 0, 24, 1) },
    a: (v) => [v('turn'), Math.round(v('bands'))],
    body: `vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      float y = clamp(luma(c.rgb) + a.x, 0.0, 1.0);
      if (a.y > 1.0) y = floor(y * a.y) / (a.y - 1.0);
      vec3 h = clamp(vec3(y * 2.2 - 0.35, y * 2.6 - 1.25, y < 0.45 ? sin(y * 7.0) * 0.75 + 0.12 : y * 6.0 - 5.0), 0.0, 1.0);
      return premul(h, c.a);
    }`,
  },
  night: {
    label: 'Night vision',
    params: { gain: slider('Gain', 0.5, 0, 1), noise: slider('Noise', 0.4, 0, 1) },
    a: (v, on, t) => [1 + v('gain') * 4, v('noise'), Math.floor(t * 24) % 997],
    body: `${NOISE}
    vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      float y = 1.0 - exp(-luma(c.rgb) * a.x);
      y += (hash(floor(p * size / 2.0) + a.z) - 0.5) * a.y * 0.5;
      y *= 0.88 + 0.12 * sin(p.y * size.y * 1.5);
      y *= 1.0 - 0.7 * smoothstep(0.5, 0.95, length((p - 0.5) * vec2(size.x / size.y, 1.0)) * 1.2);
      return premul(vec3(0.12, 1.0, 0.25) * y + 0.35 * y * y * y, c.a);
    }`,
  },
  solarize: {
    label: 'Solarize',
    params: { level: slider('From brightness', 0.5, 0, 1) },
    a: (v) => [v('level')],
    body: `vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      vec3 up = c.rgb / max(a.x, 0.01), down = (1.0 - c.rgb) / max(1.0 - a.x, 0.01);
      return premul(min(up, down), c.a);
    }`,
  },
  threshold: {
    label: 'Two tones',
    params: { level: slider('From brightness', 0.5, 0, 1), soft: slider('Soft edge', 0.02, 0, 1), dark: colour('Dark parts', '#000000'), light: colour('Bright parts', '#ffffff') },
    a: (v) => [...rgb(v('dark')), v('level')],
    b: (v) => [...rgb(v('light')), v('soft')],
    body: `vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      return premul(mix(a.rgb, b.rgb, smoothstep(a.a - b.a * 0.5 - 0.004, a.a + b.a * 0.5 + 0.004, luma(c.rgb))), c.a);
    }`,
  },
  vibrance: {
    label: 'Vibrance and warmth',
    params: { vibrance: slider('Vibrance', 0.5, -1, 1), warm: slider('Warm or cold', 0, -1, 1), green: slider('Green or pink', 0, -1, 1), gamma: slider('Middle tones', 0, -1, 1) },
    a: (v) => [v('vibrance'), v('warm'), v('green'), 2 ** -v('gamma')],
    body: `vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      float most = max(c.r, max(c.g, c.b)), least = min(c.r, min(c.g, c.b));
      c.rgb = mix(vec3(luma(c.rgb)), c.rgb, 1.0 + a.x * (1.0 - (most - least)) * (a.x > 0.0 ? 1.5 : 1.0));
      c.rgb *= vec3(1.0 + a.y * 0.25 - a.z * 0.08, 1.0 + a.z * 0.2, 1.0 - a.y * 0.25 - a.z * 0.08);
      return premul(pow(max(c.rgb, 0.0), vec3(a.w)), c.a);
    }`,
  },
  oldcolour: {
    label: 'Old colour film',
    params: { look: choice('Look', [['bleach', 'Bleach bypass'], ['two', 'Two-colour, 1920s'], ['three', 'Three-colour, 1940s'], ['faded', 'Faded print'], ['sepia', 'Sepia'], ['cross', 'Cross processed']]) },
    a: (v) => [['bleach', 'two', 'three', 'faded', 'sepia', 'cross'].indexOf(v('look'))],
    body: `vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      vec3 o = c.rgb;
      float y = luma(o);
      if (a.x < 0.5) { vec3 g = vec3(y); o = mix(2.0 * o * g, 1.0 - 2.0 * (1.0 - o) * (1.0 - g), step(0.5, y)); o = mix(vec3(luma(o)), o, 0.7); }
      else if (a.x < 1.5) o = vec3(o.r, mix(o.g, o.b, 0.5) * 0.95, mix(o.g, o.b, 0.5));
      else if (a.x < 2.5) o = clamp(o * 1.6 - 0.35 * (o.gbr + o.brg), 0.0, 1.0);
      else if (a.x < 3.5) o = mix(vec3(y), o, 0.55) * vec3(0.82, 0.72, 0.66) + vec3(0.17, 0.12, 0.13);
      else if (a.x < 4.5) o = vec3(y * 1.08, y * 0.87, y * 0.66);
      else o = vec3(smoothstep(0.05, 0.9, o.r), smoothstep(0.0, 1.0, o.g), o.b * 0.65 + 0.18);
      return premul(o, c.a);
    }`,
  },
  keepcolour: {
    label: 'Keep one colour',
    params: { color: colour('Keep', '#ff2020'), range: slider('Range', 0.25, 0.02, 1), rest: slider('Colour elsewhere', 0, 0, 1) },
    a: (v) => [...rgb(v('color')), v('range')],
    b: (v) => [v('rest'), 0, 0, 0],
    body: `vec2 tint(vec3 c) { return vec2(-0.169 * c.r - 0.331 * c.g + 0.5 * c.b, 0.5 * c.r - 0.419 * c.g - 0.081 * c.b); }
    vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      vec2 own = tint(c.rgb), key = tint(a.rgb);
      float alike = dot(own, key) / max(length(own) * length(key), 0.0001);
      float keep = smoothstep(1.0 - a.a * 1.2, 1.0 - a.a * 0.6, alike) * smoothstep(0.03, 0.09, length(own));
      return premul(mix(vec3(luma(c.rgb)), c.rgb, max(keep, b.x)), c.a);
    }`,
  },
  rainbow: {
    label: 'Rainbow by brightness',
    params: { turns: slider('Turns', 1, 0.1, 8, 0.1), speed: slider('Speed', 0.1, -2, 2), strength: slider('Colour', 0.8, 0, 1) },
    a: (v, on, t) => [v('turns'), (t * v('speed')) % 1, v('strength')],
    body: `vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      float y = luma(c.rgb);
      vec3 r = 0.5 + 0.5 * cos(6.28318 * (y * a.x - a.y + vec3(0.0, 0.33, 0.67)));
      return premul(mix(vec3(y), r * (0.25 + 0.9 * y), a.z), c.a);
    }`,
  },
  lut: {
    label: 'Colour table (LUT)',
    params: {},
    lut: true,
    // 32 slices of 32 x 32 side by side.
    body: `vec3 look(vec3 c, float slice) {
      return textureLod(other, vec2((slice + (c.r * 31.0 + 0.5) / 32.0) / 32.0, (c.g * 31.0 + 0.5) / 32.0), 0.0).rgb;
    }
    vec4 fx(vec2 p) {
      vec4 c = straight(texture(src, p));
      vec3 q = clamp(c.rgb, 0.0, 1.0);
      float b2 = q.b * 31.0, low = floor(b2);
      return premul(mix(look(q, low), look(q, min(low + 1.0, 31.0)), b2 - low), c.a);
    }`,
  },
  // ── Shape ──
  twirl: {
    label: 'Twirl',
    params: { amount: slider('Turns', 0.5, -3, 3), size: slider('Size', 0.6, 0.05, 1.5), x: slider('Across', 0.5, 0, 1), y: slider('Down', 0.5, 0, 1) },
    a: (v) => [v('x'), v('y'), v('amount') * Math.PI * 2, v('size')],
    body: `vec4 fx(vec2 p) {
      vec2 k = vec2(size.x / size.y, 1.0), q = (p - a.xy) * k;
      float m = 1.0 - smoothstep(0.0, a.w, length(q)), s = sin(a.z * m * m), c = cos(a.z * m * m);
      vec2 o = vec2(c * q.x - s * q.y, s * q.x + c * q.y) / k + a.xy;
      return texture(src, 1.0 - abs(1.0 - mod(o, 2.0)));
    }`,
  },
  bulge: {
    label: 'Bulge or pinch',
    params: { amount: slider('Amount', 0.5, -1, 1), size: slider('Size', 0.5, 0.05, 1.5), x: slider('Across', 0.5, 0, 1), y: slider('Down', 0.5, 0, 1) },
    a: (v) => [v('x'), v('y'), v('amount'), v('size')],
    body: `vec4 fx(vec2 p) {
      vec2 k = vec2(size.x / size.y, 1.0), q = (p - a.xy) * k;
      float d = length(q) / a.w;
      if (d < 1.0) q *= a.z > 0.0 ? mix(1.0, d * d * 0.5 + 0.5 * d, a.z) : mix(1.0, 1.0 / (0.25 + 0.75 * d), -a.z);
      return texture(src, clamp(q / k + a.xy, 0.0, 1.0));
    }`,
  },
  fisheye: {
    label: 'Lens curve',
    params: { amount: slider('Out or in', 0.4, -1, 1), fringe: slider('Colour fringe', 0, 0, 1) },
    a: (v) => [v('amount'), v('fringe')],
    body: `vec4 tap(vec2 q, float k) {
      vec2 p = q * (1.0 + k * dot(q, q)) / (1.0 + max(k, 0.0) * 0.5) * 0.5 + 0.5;
      return ${OUT} ? vec4(0.0) : texture(src, p);
    }
    vec4 fx(vec2 p) {
      vec2 q = (p - 0.5) * 2.0;
      float k = a.x > 0.0 ? a.x : a.x * 0.45, s = a.y * 0.12;
      vec4 r = tap(q, k - s), g = tap(q, k), l = tap(q, k + s);
      return vec4(r.r, g.g, l.b, max(g.a, max(r.a, l.a)));
    }`,
  },
  ripple: {
    label: 'Water rings',
    params: { amount: slider('Amount', 0.3, 0, 1), waves: slider('Rings', 14, 1, 60, 1), speed: slider('Speed', 1, -5, 5, 0.05), x: slider('Across', 0.5, 0, 1), y: slider('Down', 0.5, 0, 1) },
    a: (v) => [v('x'), v('y'), v('amount') * 0.05, v('waves')],
    b: (v, on, t) => [t * v('speed'), 0, 0, 0],
    body: `vec4 fx(vec2 p) {
      vec2 k = vec2(size.x / size.y, 1.0), q = (p - a.xy) * k;
      float d = length(q), s = sin((d * a.w - b.x) * 6.28318);
      vec4 c = texture(src, clamp(p + q / max(d, 0.001) / k * s * a.z, 0.0, 1.0));
      return vec4(c.rgb * (1.0 + s * a.z * 4.0), c.a) / max(1.0, 1.0 + s * a.z * 4.0);
    }`,
  },
  tiles: {
    label: 'Repeat in tiles',
    params: { across: slider('Across', 3, 1, 16, 1), down: slider('Down', 3, 1, 16, 1), flip: toggle('Mirror every other one'), shift: slider('Shift rows', 0, 0, 1) },
    a: (v, on) => [Math.round(v('across')), Math.round(v('down')), on('flip'), v('shift')],
    body: `vec4 fx(vec2 p) {
      vec2 q = p * a.xy;
      q.x += floor(q.y) * a.w;
      vec2 f = fract(q), odd = mod(floor(q), 2.0);
      return textureLod(src, a.z > 0.5 ? mix(f, 1.0 - f, odd) : f, 0.0);
    }`,
  },
  flyeye: {
    label: 'Insect eye',
    params: { size: slider('Lens', 0.35, 0.05, 1), zoom: slider('Zoom', 0.6, 0, 1), rim: slider('Rim', 0.4, 0, 1) },
    a: (v) => [0.02 + v('size') * 0.2, v('zoom'), v('rim')],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec2 q = p * square() / a.x, r = vec2(1.0, 1.732);
      vec2 h = mod(q, r) - r * 0.5, k = mod(q + r * 0.5, r) - r * 0.5;
      vec2 f = dot(h, h) < dot(k, k) ? h : k;
      vec2 middle = (q - f) * a.x / square();
      float d = max(abs(f.x), dot(abs(f), vec2(0.5, 0.866))) * 2.0;
      vec4 c = at(middle + f * a.x / square() * (1.0 + a.y * 4.0) * (0.7 + 0.3 * d));
      return vec4(c.rgb * (1.0 - a.z * smoothstep(0.7, 1.0, d)), c.a);
    }`,
  },
  droplets: {
    label: 'Rain on the glass',
    params: { amount: slider('Drops', 0.5, 0, 1), size: slider('Size', 0.4, 0.1, 1), speed: slider('Speed', 0.5, 0, 2), mist: slider('Mist', 0.3, 0, 1) },
    a: (v) => [v('amount'), 0.03 + v('size') * 0.12, v('mist'), 0],
    b: (v, on, t) => [t * v('speed'), 0, 0, 0],
    body: `${NOISE}${READ}
    // Drops of one size: xy is how they bend the light, z how much of the glass they wiped.
    vec3 fall(vec2 q, float speed) {
      vec2 g = vec2(1.0, 0.5) , u = q * g;
      float column = floor(u.x);
      u.y -= b.x * speed + hash(vec2(column, 3.0));
      vec2 n = vec2(column, floor(u.y)), f = fract(u) - 0.5;
      float r = hash(n);
      if (r > a.x) return vec3(0.0);
      float s = fract(b.x * speed * 0.7 + r * 9.0);
      float y = 0.38 * (smoothstep(0.0, 0.85, s) * 2.0 - 1.0), x = (hash(n + 4.0) - 0.5) * 0.5;
      vec2 d = (f - vec2(x, y)) / g;
      float bead = smoothstep(0.24, 0.12, length(d));
      float trail = smoothstep(0.1, 0.03, abs(d.x)) * step(f.y, y) * smoothstep(-0.5, y, f.y);
      return vec3(d * bead, max(bead, trail * 0.8));
    }
    vec4 fx(vec2 p) {
      vec2 q = p * square() / a.y;
      vec3 d = fall(q, 0.45) + fall(q * 1.9 + 7.3, 0.7);
      vec2 m = p - d.xy * a.y * 7.0 / square();
      float blur = a.z * 0.02 * (1.0 - clamp(d.z, 0.0, 1.0));
      vec4 sum = at(m) * 2.0;
      for (int i = 0; i < 12; i++) sum += at(m + vec2(cos(float(i) * 2.4), sin(float(i) * 2.4)) * sqrt(float(i + 1) / 12.0) * blur / square());
      return sum / 14.0;
    }`,
  },
  endless: {
    label: 'Endless zoom',
    params: { speed: slider('Speed', 0.3, -2, 2), ratio: slider('Smaller each time', 0.5, 0.15, 0.9), turn: slider('Turn each time °', 0, -180, 180, 1), x: slider('Across', 0.5, 0, 1), y: slider('Down', 0.5, 0, 1), spiral: toggle('Spiral') },
    a: (v) => [v('x'), v('y'), -Math.log(v('ratio')), rad(v('turn'))],
    b: (v, on, t) => [(((t * v('speed')) % 1) + 1) % 1, on('spiral'), 0, 0],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec2 k = square(), q = (p - a.xy) * k;
      if (b.y > 0.5) {
        // Droste: a turn round the middle is one step deeper.
        float r = log(max(length(q), 1e-5)) - b.x * a.z, w = atan(q.y, q.x);
        float s = r + w * a.z / 6.28318;
        s = mod(s, a.z) - a.z + log(0.5);
        return at(vec2(cos(w), sin(w)) * exp(s) / k + a.xy);
      }
      // The picture inside itself: the deepest copy that covers this point wins.
      vec4 c = vec4(0.0);
      for (int i = -1; i < 9; i++) {
        float n = float(i) + 1.0 - b.x, z = exp(n * a.z), w = n * a.w;
        vec2 m = vec2(cos(w) * q.x - sin(w) * q.y, sin(w) * q.x + cos(w) * q.y) * z / k + a.xy;
        if (m.x < 0.0 || m.y < 0.0 || m.x > 1.0 || m.y > 1.0) { if (i > -1) break; continue; }
        vec4 l = at(m);
        vec2 e = min(m, 1.0 - m);
        float in2 = smoothstep(0.0, 0.03, min(e.x, e.y));
        c = i == -1 ? l : mix(c, l, in2);
      }
      return c;
    }`,
  },
  stretch: {
    label: 'Stretched edge',
    params: { at: slider('From', 0.6, 0, 1), side: choice('Side', [['right', 'To the right'], ['left', 'To the left'], ['down', 'Downwards'], ['up', 'Upwards']]), soft: slider('Keep some shape', 0, 0, 1) },
    a: (v) => [v('at'), ['right', 'left', 'down', 'up'].indexOf(v('side')), v('soft')],
    body: `vec4 fx(vec2 p) {
      bool across = a.y < 1.5, back = mod(a.y, 2.0) > 0.5;
      float s = across ? p.x : p.y;
      if (back ? s < a.x : s > a.x) s = mix(a.x, s, a.z * 0.5);
      return texture(src, across ? vec2(s, p.y) : vec2(p.x, s));
    }`,
  },
  tiltshift: {
    label: 'Miniature (tilt-shift)',
    params: { at: slider('Sharp at', 0.5, 0, 1), width: slider('Sharp band', 0.2, 0, 1), blur: slider('Blur', 0.5, 0, 1), rich: slider('Colour ×', 1.3, 0.5, 2) },
    a: (v) => [v('at'), v('width') * 0.5, v('blur') * 0.03, v('rich')],
    body: `${READ}${DISC}
    vec4 fx(vec2 p) {
      float r = a.z * smoothstep(a.y, a.y + 0.35, abs(p.y - a.x));
      vec4 sum = vec4(0.0);
      for (int i = 0; i < 32; i++) sum += at(p + spot(i, 32.0) * r / square());
      sum /= 32.0;
      return vec4(clamp(mix(vec3(luma(sum.rgb)), sum.rgb, a.w), 0.0, sum.a), sum.a);
    }`,
  },
  sharpen: {
    label: 'Sharpen',
    params: { amount: slider('Amount', 0.5, 0, 2) },
    a: (v) => [v('amount') * 1.5],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec2 d = max(1.0, size.y / 1080.0) / size;
      vec4 c = at(p), soft = (at(p + vec2(d.x, 0.0)) + at(p - vec2(d.x, 0.0)) + at(p + vec2(0.0, d.y)) + at(p - vec2(0.0, d.y))) / 4.0;
      return vec4(clamp(c.rgb + (c.rgb - soft.rgb) * a.x, 0.0, c.a), c.a);
    }`,
  },
  thicken: {
    label: 'Thicken or thin',
    params: { amount: slider('Amount', 0.3, -1, 1) },
    a: (v) => [v('amount') * 0.02],
    body: `${READ}${DISC}
    vec4 fx(vec2 p) {
      vec4 c = at(p);
      for (int i = 0; i < 24; i++) {
        vec4 n = at(p + spot(i, 24.0) * a.x / square());
        c = a.x > 0.0 ? max(c, n) : min(c, n);
      }
      return c;
    }`,
  },
  emboss: {
    label: 'Relief',
    params: { height: slider('Height', 0.5, 0, 1), angle: slider('Light from °', 45, -180, 180, 1), tint: slider('Keep colour', 0.5, 0, 1), shine: slider('Shine', 0.2, 0, 1) },
    a: (v) => [v('height') * 6, rad(v('angle')), v('tint'), v('shine')],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec4 c = straight(at(p));
      vec3 n = normalize(vec3(-slope(p, max(1.0, size.y / 540.0)) * a.x, 0.5));
      vec3 l = normalize(vec3(-cos(a.y), -sin(a.y), 0.9));
      float lit = max(dot(n, l), 0.0);
      vec3 base = mix(vec3(0.62), c.rgb, a.z);
      return premul(base * (0.25 + 1.1 * lit) + a.w * pow(max(reflect(-l, n).z, 0.0), 24.0), c.a);
    }`,
  },
  glass: {
    label: 'Patterned glass',
    params: { size: slider('Pattern size', 0.3, 0.02, 1), amount: slider('Bend', 0.4, 0, 1), kind: choice('Pattern', [['frost', 'Frosted'], ['reeds', 'Reeded'], ['blocks', 'Blocks'], ['waves', 'Wavy']]) },
    a: (v) => [0.01 + v('size') * 0.1, v('amount'), ['frost', 'reeds', 'blocks', 'waves'].indexOf(v('kind'))],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec2 q = p * square() / a.x, d;
      if (a.z < 0.5) d = vec2(hash(p * size), hash(p * size + 5.0)) - 0.5;
      else if (a.z < 1.5) d = vec2(fract(q.x) - 0.5, 0.0) * 2.0;
      else if (a.z < 2.5) { vec2 f = fract(q) - 0.5; d = f * 2.0 * dot(f, f) * 4.0; }
      else d = vec2(noise(q), noise(q + 17.0)) - 0.5;
      return at(p + d * a.y * a.x * 1.5 / square());
    }`,
  },
  shuffle: {
    label: 'Shuffled tiles',
    params: { tiles: slider('Tiles each way', 6, 2, 24, 1), amount: slider('How many move', 0.5, 0, 1), rate: slider('Times a second', 2, 0, 15, 0.1), turn: toggle('Turn them too') },
    a: (v, on, t) => [Math.round(v('tiles')), v('amount'), Math.floor(t * v('rate')) % 1009, on('turn')],
    body: `${NOISE}
    vec4 fx(vec2 p) {
      vec2 q = p * a.x, n = floor(q), f = fract(q);
      if (hash(n + a.z * 0.37) < a.y) {
        if (a.w > 0.5) { float r = hash(n + a.z + 2.0); f = r < 0.33 ? 1.0 - f : r < 0.66 ? vec2(f.x, 1.0 - f.y) : vec2(1.0 - f.x, f.y); }
        n = floor(vec2(hash(n + a.z * 0.71 + 5.0), hash(n + a.z * 0.53 + 9.0)) * a.x);
      }
      return textureLod(src, (n + f) / a.x, 0.0);
    }`,
  },
  hologram: {
    label: 'Four sides (glass pyramid)',
    params: { size: slider('Size', 0.9, 0.2, 1.5), gap: slider('Space in the middle', 0.1, 0, 0.6), out: toggle('Heads outwards', true) },
    a: (v, on) => [v('size'), v('gap'), on('out')],
    body: `vec4 fx(vec2 p) {
      // Turned to the nearest side, and mirrored: the glass mirrors it back.
      vec2 q = (p - 0.5) * vec2(size.x / size.y, 1.0) * 2.0;
      vec2 s = abs(q.x) > abs(q.y) ? (q.x > 0.0 ? vec2(-q.y, q.x) : vec2(q.y, -q.x)) : (q.y > 0.0 ? q : -q);
      float high = (1.0 - a.y) * a.x, y = (s.y - a.y) / high;
      float x = s.x / (high * size.x / size.y);
      vec2 m = vec2((a.z > 0.5 ? x : -x) + 0.5, a.z > 0.5 ? 1.0 - y : y);
      return m.x < 0.0 || m.y < 0.0 || m.x > 1.0 || m.y > 1.0 ? vec4(0.0) : textureLod(src, m, 0.0);
    }`,
  },
  // ── Screens ──
  ledwall: {
    label: 'LED wall',
    params: { size: slider('LED size', 0.2, 0.02, 1), glow: slider('Glow', 0.3, 0, 1), panels: slider('Panel lines', 0.15, 0, 1), square: toggle('Square LEDs') },
    a: (v, on) => [0.003 + v('size') * 0.03, v('glow'), v('panels'), on('square')],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec2 cell = a.x / square(), n = floor(p / cell), f = fract(p / cell) - 0.5;
      vec4 c = at((n + 0.5) * cell);
      float d = a.w > 0.5 ? max(abs(f.x), abs(f.y)) : length(f);
      float lit = smoothstep(0.42, 0.3, d) + a.y * 0.5 * smoothstep(0.7, 0.2, d);
      vec2 edge = step(mod(n, 16.0), vec2(0.5));
      return vec4(min(c.rgb * lit * 1.25 * (1.0 - a.z * max(edge.x, edge.y)), c.a), c.a);
    }`,
  },
  lcd: {
    label: 'LCD pixels',
    params: { size: slider('Pixel size', 0.15, 0.02, 1), gap: slider('Dark lines', 0.5, 0, 1) },
    a: (v) => [0.003 + v('size') * 0.03, v('gap')],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec2 cell = a.x / square(), n = floor(p / cell), f = fract(p / cell);
      vec4 c = at((n + 0.5) * cell);
      float third = floor(f.x * 3.0), s = fract(f.x * 3.0);
      vec3 pick = vec3(third < 0.5, abs(third - 1.0) < 0.5, third > 1.5);
      float bars = mix(1.0, smoothstep(0.0, 0.2, s) * smoothstep(1.0, 0.8, s) * smoothstep(0.0, 0.1, f.y) * smoothstep(1.0, 0.9, f.y), a.y);
      return vec4(min(c.rgb * mix(vec3(0.08), vec3(2.4), pick) * bars, c.a), c.a);
    }`,
  },
  tube: {
    label: 'Picture tube',
    params: {
      mask: choice('Mask', [['grille', 'Stripes (aperture grille)'], ['slot', 'Slots'], ['dots', 'Dots (shadow mask)'], ['none', 'None']]),
      lines: slider('Lines', 240, 100, 720, 1), dark: slider('Dark between lines', 0.6, 0, 1), curve: slider('Curved glass', 0.3, 0, 1), glow: slider('Glow', 0.3, 0, 1),
    },
    a: (v) => [['grille', 'slot', 'dots', 'none'].indexOf(v('mask')), Math.round(v('lines')), v('dark'), v('curve')],
    b: (v) => [v('glow'), 0, 0, 0],
    body: `${READ}
    vec4 fx(vec2 p) {
      vec2 q = p * 2.0 - 1.0;
      q *= 1.0 + a.w * 0.12 * q.yx * q.yx;
      p = q * 0.5 + 0.5;
      if (${OUT}) return vec4(0.0, 0.0, 0.0, 1.0);
      float y = p.y * a.y, line = floor(y) + 0.5;
      vec4 c = at(vec2(p.x, line / a.y));
      vec4 near = at(vec2(p.x, (line + sign(fract(y) - 0.5)) / a.y));
      float d = fract(y) - 0.5, wide = mix(0.35, 0.6, luma(c.rgb));
      vec3 beam = c.rgb * mix(1.0, exp(-d * d / (wide * wide) * 3.0), a.z) + near.rgb * a.z * 0.15;
      vec2 at2 = p * square() * a.y;
      float slot = at2.x * 1.5;
      if (a.x > 0.5 && a.x < 1.5) at2.y += mod(floor(slot), 2.0) * 0.5;
      if (a.x > 1.5) slot += mod(floor(at2.y * 2.0), 2.0) * 0.5;
      float third = fract(slot) * 3.0;
      vec3 pick = clamp(1.4 - 1.4 * abs(vec3(third) - vec3(0.5, 1.5, 2.5)), 0.12, 1.0);
      if (a.x > 0.5 && a.x < 1.5) pick *= 0.35 + 0.65 * smoothstep(0.08, 0.2, abs(fract(at2.y) - 0.5) * 2.0 < 0.85 ? 1.0 : 0.0);
      if (a.x < 2.5) beam *= pick * 1.9;
      vec3 halo = (at(p + vec2(0.006, 0.0)).rgb + at(p - vec2(0.006, 0.0)).rgb + at(p + vec2(0.0, 0.01)).rgb + at(p - vec2(0.0, 0.01)).rgb) * 0.25;
      vec2 e = smoothstep(0.0, 0.02, min(p, 1.0 - p));
      return vec4(clamp((beam + halo * b.x * 0.6) * mix(1.0, e.x * e.y, step(0.001, a.w)), 0.0, 1.0), 1.0);
    }`,
  },
  tvwall: {
    label: 'Wall of TVs',
    params: { across: slider('Across', 4, 1, 12, 1), down: slider('Down', 3, 1, 12, 1), frame: slider('Frames', 0.3, 0, 1), whole: slider('One picture', 1, 0, 1, 1), vary: slider('Each a little different', 0.3, 0, 1) },
    a: (v) => [Math.round(v('across')), Math.round(v('down')), v('frame') * 0.12, v('whole')],
    b: (v, on, t) => [v('vary'), t, 0, 0],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      vec2 q = p * a.xy, n = floor(q), f = fract(q), e = min(f, 1.0 - f);
      float in2 = smoothstep(a.z, a.z + 0.02, min(e.x * a.y / a.x * square().x, e.y));
      vec4 c = at(a.w > 0.5 ? p : f);
      vec3 hue = 1.0 + (vec3(hash(n), hash(n + 3.0), hash(n + 6.0)) - 0.5) * b.x * 0.7;
      float flick = 1.0 - b.x * 0.15 * step(0.93, hash(n + floor(b.y * 12.0)));
      return vec4(mix(vec3(0.02), clamp(c.rgb * hue * flick, 0.0, 1.0), in2), 1.0);
    }`,
  },
  composite: {
    label: 'TV signal (NTSC, tape)',
    params: { bleed: slider('Colour bleed', 0.5, 0, 1), crawl: slider('Dot crawl', 0.3, 0, 1), noise: slider('Noise', 0.25, 0, 1), head: slider('Tape head switch', 0.4, 0, 1), wobble: slider('Wobble', 0.3, 0, 1) },
    a: (v) => [v('bleed'), v('crawl'), v('noise'), v('head')],
    b: (v, on, t) => [v('wobble'), Math.floor(t * 30) % 1021, 0, 0],
    body: `${NOISE}${READ}
    vec3 yiq(vec3 c) { return vec3(luma(c), 0.596 * c.r - 0.274 * c.g - 0.322 * c.b, 0.211 * c.r - 0.523 * c.g + 0.312 * c.b); }
    vec4 fx(vec2 p) {
      float line = floor(p.y * 480.0);
      p.x += (noise(vec2(line * 0.06, b.y * 0.7)) - 0.5) * b.x * 0.012;
      float low = smoothstep(0.93, 1.0, p.y) * a.w;
      p.x += low * (0.06 + 0.12 * hash(vec2(line, b.y))) ;
      vec4 c = at(p);
      float y = yiq(at(p).rgb).x * 0.5 + 0.25 * (grey(p + vec2(0.0012, 0.0)) + grey(p - vec2(0.0012, 0.0)));
      vec2 tint = vec2(0.0);
      for (int i = 0; i < 12; i++) tint += yiq(at(p - vec2(float(i) * a.x * 0.0025 - 0.002, 0.0)).rgb).yz * (1.0 - float(i) / 14.0);
      tint /= 7.3;
      float wave = sin(p.x * 640.0 * 3.0 + line * 3.14159 + b.y * 1.57);
      y += wave * length(tint) * a.y * 0.6;
      float n = hash(vec2(floor(p.x * 640.0), line) + b.y);
      y += (n - 0.5) * a.z * 0.35 + step(0.9985 - low * 0.15, n) * a.z;
      tint += (vec2(noise(vec2(p.x * 40.0, line + b.y)), noise(vec2(p.x * 40.0 + 9.0, line + b.y))) - 0.5) * a.z * 0.25;
      return premul(vec3(y + 0.956 * tint.x + 0.621 * tint.y, y - 0.272 * tint.x - 0.647 * tint.y, y - 1.106 * tint.x + 1.703 * tint.y), c.a);
    }`,
  },
  // ── Damage ──
  badtv: {
    label: 'Bad reception',
    params: { amount: slider('Amount', 0.5, 0, 1), roll: slider('Rolling', 0.1, 0, 2), snow: slider('Snow', 0.3, 0, 1), ghost: slider('Ghost picture', 0.3, 0, 1) },
    a: (v, on, t) => [v('amount'), (t * v('roll')) % 1, v('snow'), v('ghost')],
    b: (v, on, t) => [t, 0, 0, 0],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      p.y = fract(p.y + a.y);
      float tear = pow(noise(vec2(p.y * 6.0, b.x * 1.7)), 3.0) * a.x;
      p.x = fract(p.x + tear * (noise(vec2(p.y * 90.0, b.x * 9.0)) - 0.35) * 0.5);
      vec4 c = at(p);
      c.rgb = mix(c.rgb, max(c.rgb, at(p - vec2(0.03, 0.0)).rgb * 0.6), a.w);
      float s = hash(floor(p * vec2(480.0, 360.0)) + floor(b.x * 30.0));
      float bar = smoothstep(0.03, 0.0, abs(p.y - 0.985) - 0.01) * step(0.0001, a.y);
      c.rgb = mix(c.rgb, vec3(s), clamp(a.z * (0.35 + tear * 3.0), 0.0, 1.0)) * (1.0 - bar);
      return vec4(c.rgb, max(c.a, a.z));
    }`,
  },
  interlace: {
    label: 'Interlaced',
    params: { shift: slider('Shift', 0.2, -1, 1), lines: slider('Lines', 270, 40, 1080, 1), dark: slider('Dark lines', 0.2, 0, 1) },
    a: (v) => [v('shift') * 0.1, Math.round(v('lines')), v('dark')],
    body: `vec4 fx(vec2 p) {
      float odd = mod(floor(p.y * a.y), 2.0);
      vec4 c = texture(src, vec2(clamp(p.x + (odd - 0.5) * a.x, 0.0, 1.0), p.y));
      return vec4(c.rgb * (1.0 - odd * a.z), c.a);
    }`,
  },
  oldfilm: {
    label: 'Old film',
    params: { dirt: slider('Dust and scratches', 0.5, 0, 1), jump: slider('Jumping', 0.3, 0, 1), flicker: slider('Flicker', 0.3, 0, 1), grain: slider('Grain', 0.4, 0, 1), grey: toggle('Black and white', true) },
    a: (v) => [v('dirt'), v('jump'), v('flicker'), v('grain')],
    b: (v, on, t) => [Math.floor(t * 18) % 1013, on('grey'), 0, 0],
    body: `${NOISE}${READ}
    vec4 fx(vec2 p) {
      float n = b.x;
      vec2 m = p + (vec2(hash(vec2(n, 1.0)), hash(vec2(n, 2.0))) - 0.5) * vec2(0.004, 0.012) * a.y;
      m.y += step(0.985, hash(vec2(n, 3.0))) * a.y * 0.08;
      vec4 c = straight(at(m));
      if (b.y > 0.5) c.rgb = vec3(luma(c.rgb)) * vec3(1.03, 0.98, 0.88);
      c.rgb = (c.rgb - 0.5) * 1.15 + 0.5;
      c.rgb *= 1.0 - a.z * 0.35 * hash(vec2(n, 4.0));
      c.rgb += (hash(p * size + n) - 0.5) * a.w * 0.3;
      vec2 q = p * square();
      for (int i = 0; i < 3; i++) {
        float k = float(i), x = hash(vec2(floor(n / 7.0), k + 5.0));
        float line = smoothstep(0.0012, 0.0, abs(p.x - x - 0.002 * sin(p.y * 9.0 + k))) * step(hash(vec2(floor(n / 7.0), k + 9.0)), a.x * 0.6);
        c.rgb += line * (hash(vec2(k, n)) - 0.3) * 0.8;
        vec2 spot = vec2(hash(vec2(n, k + 13.0)) * square().x, hash(vec2(n, k + 17.0)));
        float r = 0.004 + 0.012 * hash(vec2(n, k + 19.0));
        c.rgb *= 1.0 - smoothstep(r, r * 0.6, length(q - spot) + 0.004 * noise(q * 200.0)) * step(hash(vec2(n, k + 23.0)), a.x);
      }
      c.rgb *= 1.0 - 0.5 * smoothstep(0.55, 1.05, length((p - 0.5) * 1.5));
      return premul(c.rgb, c.a);
    }`,
  },
  lineshift: {
    label: 'Shifted lines',
    params: { amount: slider('Amount', 0.2, 0, 1), size: slider('Line height', 0.2, 0, 1), rate: slider('Times a second', 8, 0, 30, 0.5), some: slider('How many', 0.4, 0, 1), upright: toggle('Upright lines') },
    a: (v) => [v('amount') * 0.5, 0.002 + v('size') * 0.12, v('some'), 0],
    b: (v, on, t) => [Math.floor(t * v('rate')) % 1019, on('upright'), 0, 0],
    body: `${NOISE}
    vec4 fx(vec2 p) {
      if (b.y > 0.5) p = p.yx;
      float n = floor(p.y / a.y);
      if (hash(vec2(n, b.x)) < a.z) p.x = fract(p.x + (hash(vec2(n, b.x + 31.0)) - 0.5) * a.x);
      if (b.y > 0.5) p = p.yx;
      return textureLod(src, p, 0.0);
    }`,
  },
  jpeg: {
    label: 'JPEG damage',
    params: { amount: slider('Amount', 0.6, 0, 1), size: slider('Block size', 0.25, 0.05, 1), wrong: slider('Blocks gone wrong', 0.1, 0, 1), rate: slider('Times a second', 4, 0, 30, 0.5) },
    a: (v) => [v('amount'), 0.01 + v('size') * 0.06, v('wrong'), 0],
    b: (v, on, t) => [Math.floor(t * v('rate')) % 1019, 0, 0, 0],
    body: `${NOISE}${READ}
    // One picture block: its mean and slopes, with what is left rounded off.
    vec4 fx(vec2 p) {
      vec2 cell = a.y / square(), n = floor(p / cell), f = fract(p / cell);
      float r = hash(n + b.x), run = hash(vec2(floor(n.x / 5.0), n.y) + b.x);
      vec2 from = n;
      if (run < a.z * 0.6) from.x -= floor(4.0 * hash(vec2(n.y, b.x)));
      if (r < a.z * 0.3) from += vec2(3.0, -2.0);
      vec3 mean = vec3(0.0), across = vec3(0.0), down = vec3(0.0);
      for (int i = 0; i < 16; i++) {
        vec2 k = (vec2(i % 4, i / 4) + 0.5) / 4.0;
        vec3 c = at((from + k) * cell).rgb;
        mean += c;
        across += c * cos(3.14159 * k.x);
        down += c * cos(3.14159 * k.y);
      }
      mean /= 16.0;
      across /= 8.0;
      down /= 8.0;
      float q = 0.02 + a.x * 0.3;
      vec3 coarse = mean + floor(across / q + 0.5) * q * cos(3.14159 * f.x) + floor(down / q + 0.5) * q * cos(3.14159 * f.y);
      vec4 c = at((from + f) * cell);
      vec3 rest = floor((c.rgb - coarse) / q + 0.5) * q;
      // Colour is kept for whole blocks only.
      float y = luma(coarse + rest * (1.0 - a.x * 0.5));
      vec3 o = mix(c.rgb, mean + (y - luma(mean)), min(1.0, a.x * 1.6));
      if (r < a.z * 0.12) o = o.brg;
      return vec4(clamp(o, 0.0, c.a), c.a);
    }`,
  },
  crush: {
    label: 'Old computer',
    params: { size: slider('Pixel size', 0.2, 0.02, 1), palette: choice('Colours', [['cga', 'CGA'], ['gameboy', 'Four greens'], ['c64', 'Sixteen, home computer'], ['amber', 'Amber screen'], ['bits', 'Three bits']]), dither: slider('Dither', 0.6, 0, 1) },
    a: (v) => [0.002 + v('size') * 0.02, ['cga', 'gameboy', 'c64', 'amber', 'bits'].indexOf(v('palette')), v('dither')],
    body: `${READ}
    const vec3 C64[16] = vec3[16](vec3(0), vec3(1), vec3(.53,.22,.2), vec3(.4,.71,.74), vec3(.55,.25,.59), vec3(.33,.63,.29), vec3(.25,.19,.55), vec3(.75,.81,.45), vec3(.55,.33,.16), vec3(.34,.26,0), vec3(.72,.41,.38), vec3(.31), vec3(.47), vec3(.58,.88,.54), vec3(.47,.41,.77), vec3(.62));
    vec4 fx(vec2 p) {
      vec2 cell = a.x / square();
      ivec2 n = ivec2(floor(p / cell));
      vec4 c = straight(at((vec2(n) + 0.5) * cell));
      int x = n.x & 3, y = n.y & 3, v = 0;
      for (int bit = 0; bit < 2; bit++) {
        int bx = (x >> bit) & 1, by = (y >> bit) & 1;
        v |= (((bx ^ by) << 1) | by) << (2 * (1 - bit));
      }
      float d = ((float(v) + 0.5) / 16.0 - 0.5) * a.z;
      vec3 o;
      if (a.y < 0.5) {
        vec3 q = c.rgb + d * 0.6;
        vec3 best = vec3(0.0), pick = vec3(0.33, 1.0, 1.0);
        if (distance(q, pick) < distance(q, best)) best = pick;
        pick = vec3(1.0, 0.33, 1.0);
        if (distance(q, pick) < distance(q, best)) best = pick;
        if (distance(q, vec3(1.0)) < distance(q, best)) best = vec3(1.0);
        o = best;
      } else if (a.y < 1.5) {
        float s = floor(clamp(luma(c.rgb) + d * 0.33, 0.0, 0.999) * 4.0);
        o = s < 0.5 ? vec3(0.06, 0.22, 0.06) : s < 1.5 ? vec3(0.19, 0.38, 0.19) : s < 2.5 ? vec3(0.55, 0.67, 0.06) : vec3(0.61, 0.74, 0.06);
      } else if (a.y < 2.5) {
        vec3 q = c.rgb + d * 0.35;
        float near = 9.0;
        for (int i = 0; i < 16; i++) { float s = distance(q, C64[i]); if (s < near) { near = s; o = C64[i]; } }
      } else if (a.y < 3.5) o = vec3(1.0, 0.69, 0.0) * step(0.5, luma(c.rgb) + d);
      else o = step(0.5, c.rgb + d);
      return premul(o, c.a);
    }`,
  },
  // ── Time ──
  colourdelay: {
    label: 'Colours at different times',
    params: { seconds: slider('Seconds', 0.3, 0.05, 3, 0.05) },
    past: (v) => v('seconds'),
    pastBody: `vec4 fx(vec2 p) {
      vec4 r = texture(src, p), g = before(p, a.x * 0.5), l = before(p, a.x);
      return vec4(r.r, g.g, l.b, max(r.a, max(g.a, l.a)));
    }`,
  },
  stutter: {
    label: 'Fewer frames',
    params: { rate: slider('Pictures a second', 6, 0.5, 24, 0.5) },
    past: (v) => 23 / v('rate'),
    pastBody: 'vec4 fx(vec2 p) { return kept(p, 0.0); }',
  },
  echo: {
    label: 'Echoes',
    params: { seconds: slider('Seconds', 1, 0.1, 5, 0.1), copies: slider('Copies', 4, 1, 8, 1), grow: slider('Grow each time', 0, -0.5, 0.5), fade: slider('Fade', 0.6, 0, 1) },
    past: (v) => v('seconds'),
    b: (v) => [0, Math.round(v('copies')), v('grow'), v('fade')],
    pastBody: `vec4 fx(vec2 p) {
      vec4 c = texture(src, p);
      for (int i = 1; i <= 8; i++) {
        float k = float(i);
        if (k > b.y) break;
        vec2 q = (p - 0.5) / (1.0 + b.z * k) + 0.5;
        if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
        c = max(c, kept(q, clamp(floor(k / b.y * (a.w - 1.0)), 0.0, a.w - 1.0)) * pow(1.0 - b.w * 0.7, k));
      }
      return c;
    }`,
  },
  timering: {
    label: 'Time from the middle',
    params: { seconds: slider('Seconds', 1.5, 0.1, 6, 0.1), reverse: toggle('From the edge') },
    past: (v) => v('seconds'),
    b: (v, on) => [0, on('reverse'), 0, 0],
    pastBody: `vec4 fx(vec2 p) {
      float d = clamp(length((p - 0.5) * vec2(size.x / size.y, 1.0)) * 1.1, 0.0, 1.0);
      return before(p, (b.y > 0.5 ? 1.0 - d : d) * a.x);
    }`,
  },
  // keeps: `other` holds this effect's own last picture, and b.w is 1 once there is one.
  freeze: {
    label: 'Freeze',
    params: { hold: toggle('Frozen', true), every: slider('New picture every (s), 0 never', 0, 0, 10, 0.05) },
    keeps: true,
    a: (v, on, t, dt) => [on('hold') && !turned(t, dt, v('every')) ? 1 : 0, 0, 0, 0],
    body: 'vec4 fx(vec2 p) { return a.x * b.w > 0.5 ? texture(other, p) : texture(src, p); }',
  },
  scanline: {
    label: 'Scanning line',
    params: {
      seconds: slider('Seconds to cross', 6, 0.5, 60, 0.5),
      rest: slider('Then hold it for (s)', 2, 0, 30, 0.5),
      way: choice('Goes', [['right', 'Right'], ['left', 'Left'], ['down', 'Down'], ['up', 'Up']]),
      width: slider('Line width', 0.004, 0, 0.03, 0.001),
      color: colour('Line colour', '#7de3ff'),
    },
    keeps: true,
    // a: where the line is and was, the direction, and its width. b: its colour.
    a: (v, on, t, dt) => {
      const round = v('seconds') + v('rest'),
        now = t % round,
        way = ['right', 'left', 'down', 'up'].indexOf(v('way'));
      return [Math.min(1.1, now / v('seconds')), Math.min(1.1, Math.max(0, now - dt) / v('seconds')), way, v('width')];
    },
    b: (v) => rgb(v('color')),
    body: `vec4 fx(vec2 p) {
      float s = a.z < 0.5 ? p.x : a.z < 1.5 ? 1.0 - p.x : a.z < 2.5 ? p.y : 1.0 - p.y;
      if (s < a.y && b.w > 0.5) return texture(other, p);
      vec4 c = texture(src, p);
      // The line is drawn on the part that still moves, so it never stays in the picture.
      return s > a.x && s < a.x + a.w ? vec4(b.rgb, 1.0) : c;
    }`,
  },
  pile: {
    label: 'Pile up',
    params: {
      low: slider('Keep what is brighter than', 0.25, 0, 1),
      soft: slider('Soft edge', 0.1, 0, 1),
      grow: slider('Grow', 0, -0.5, 0.5),
      turn: slider('Turn °', 0, -45, 45, 0.5),
      fade: slider('Fade', 0, 0, 1),
      clear: slider('Start again every (s), 0 never', 0, 0, 120, 1),
    },
    keeps: true,
    a: (v, on, t, dt) => [v('low'), v('soft') * 0.5 + 0.004, 1 + v('grow') * dt, turned(t, dt, v('clear')) ? 0 : Math.exp(-dt * 3 * v('fade') * v('fade'))],
    b: (v, on, t, dt) => [(v('turn') * Math.PI * dt) / 180, 0, 0, 0],
    body: `vec4 fx(vec2 p) {
      vec2 q = (p - 0.5) * size;
      float s = sin(b.x), k = cos(b.x);
      q = vec2(k * q.x + s * q.y, -s * q.x + k * q.y) / a.z / size + 0.5;
      vec4 c = texture(src, p), old = b.w < 0.5 || q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 ? vec4(0.0) : texture(other, q) * a.w;
      float on = smoothstep(a.x - a.y, a.x + a.y, luma(straight(c).rgb)) * c.a;
      return mix(old, c, on);
    }`,
  },
  // ── Drawn in several steps by clip-fx.js ──
  marks: {
    label: 'Tracking marks',
    params: {
      what: choice('Marks', [['moves', 'What moves'], ['bright', 'Bright parts'], ['dark', 'Dark parts']]),
      level: slider('Sensitivity', 0.5, 0, 1),
      least: slider('Smallest (% of the picture)', 0.5, 0.05, 20, 0.05),
      most: slider('At most', 12, 1, 32, 1),
      shape: choice('Drawn as', [['box', 'Box'], ['corners', 'Corners'], ['ring', 'Ring'], ['cross', 'Cross'], ['dot', 'Dot'], ['none', 'Nothing']]),
      lines: choice('Lines between them', [['near', 'To the two nearest'], ['chain', 'One after another'], ['all', 'All to all'], ['none', 'None']]),
      text: choice('Text', [['number', 'Number'], ['place', 'Place'], ['size', 'Size'], ['all', 'Number, place and size'], ['none', 'None']]),
      width: slider('Line width', 0.003, 0.001, 0.02, 0.0005),
      letters: slider('Text size', 0.022, 0.01, 0.1, 0.001),
      color: colour('Colour', '#ffffff'),
      rest: slider('Darken the rest', 0, 0, 1),
    },
  },
  pixelsort: {
    label: 'Pixel sorting',
    params: {
      length: slider('Longest run', 7, 3, 8, 1),
      low: slider('Sort from', 0.2, 0, 1),
      high: slider('Sort up to', 0.9, 0, 1),
      way: choice('Direction', [['down', 'Up and down'], ['across', 'Across']]),
      reverse: toggle('The other way round'),
    },
  },
  datamosh: {
    label: 'Datamosh',
    params: {
      hold: slider('Smear', 0.9, 0, 1),
      block: slider('Block size', 0.25, 0.02, 1),
      push: slider('Movement ×', 1.5, 0, 6, 0.1),
      clean: slider('Clean picture every (s)', 4, 0, 30, 0.5),
    },
  },
};
export const MORE_GROUPS = [
  ['Paint and drawing', ['oil', 'cartoon', 'sketch', 'hatch', 'engrave', 'watercolour', 'points', 'stained']],
  ['Print and characters', ['halftone', 'rings', 'ascii']],
  ['Light', ['glow', 'halation', 'rays', 'streaks', 'vignette', 'leak', 'spotlight']],
  ['Colour looks', ['thermal', 'night', 'solarize', 'threshold', 'vibrance', 'oldcolour', 'keepcolour', 'rainbow', 'lut']],
  ['Lens and shape', ['twirl', 'bulge', 'fisheye', 'ripple', 'tiles', 'flyeye', 'droplets', 'endless', 'stretch', 'tiltshift', 'sharpen', 'thicken', 'emboss', 'glass', 'shuffle', 'hologram']],
  ['Screens', ['ledwall', 'lcd', 'tube', 'tvwall', 'composite']],
  ['Marks', ['marks']],
  ['Damage', ['pixelsort', 'datamosh', 'badtv', 'interlace', 'oldfilm', 'lineshift', 'jpeg', 'crush']],
  ['Time', ['colourdelay', 'stutter', 'echo', 'timering', 'freeze', 'scanline', 'pile']],
];

// The steps of pixel sorting. In "mark" the alpha of a pixel becomes the number of its run
// within a stretch of 2^length pixels; "swap" is one step of a bitonic sort by run, then
// brightness. Stretches start elsewhere in every line, so their ends do not show.
const LINE = `${NOISE}
  ivec2 own() { return ivec2(gl_FragCoord.xy); }
  int offset(ivec2 at) { return int(hash(vec2(a.w > 0.5 ? at.y : at.x, 7.0)) * b.x); }
  int along(ivec2 at) { return (a.w > 0.5 ? at.x : at.y) + offset(at); }
  ivec2 moved(ivec2 at, int by) { return a.w > 0.5 ? at + ivec2(by, 0) : at + ivec2(0, by); }
  bool inside(ivec2 at) { return at.x >= 0 && at.y >= 0 && at.x < int(size.x) && at.y < int(size.y); }
`;
export const SORT_BODIES = {
  // The picture as a few cells, each the mean of 16 spots.
  cells: `vec4 fx(vec2 p) {
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 16; i++) sum += textureLod(src, p + (vec2(i % 4, i / 4) - 1.5) / 4.0 / size, 0.0);
    return sum / 16.0;
  }`,
  over: 'vec4 fx(vec2 p) { vec4 top = texture(other, p); return top + texture(src, p) * (1.0 - top.a); }',
  // a: low, high, 0, across. b.x: how long a stretch is.
  sortmark: `${LINE}
  bool stays(ivec2 at) { float y = luma(texelFetch(src, at, 0).rgb); return y < a.x || y > a.y; }
  vec4 fx(vec2 p) {
    ivec2 at = own();
    int before = along(at) % int(b.x);
    float run = stays(at) ? 1.0 : 0.0;
    for (int i = 1; i <= before; i++) {
      ivec2 n = moved(at, -i);
      if (!inside(n)) break;
      if (stays(n)) run += 2.0;
    }
    return vec4(texelFetch(src, at, 0).rgb, min(run, 255.0) / 255.0);
  }`,
  // a: the bits that lead to the partner, 0, brightest first, across.
  sortswap: `${LINE}
  float key(vec4 c) { return floor(c.a * 255.0 + 0.5) * 2.0 + (a.z > 0.5 ? luma(c.rgb) : 1.0 - luma(c.rgb)); }
  vec4 fx(vec2 p) {
    ivec2 at = own();
    int i = along(at), j = i ^ int(a.x);
    ivec2 n = moved(at, j - i);
    vec4 mine = texelFetch(src, at, 0);
    if (!inside(n)) return mine;
    vec4 theirs = texelFetch(src, n, 0);
    float d = key(theirs) - key(mine);
    return i < j ? (d < 0.0 ? theirs : mine) : (d > 0.0 ? theirs : mine);
  }`,
  sortdone: 'vec4 fx(vec2 p) { float alpha = texture(other, p).a; return vec4(min(texture(src, p).rgb, alpha), alpha); }',
  // Where a block came from: src is now, other the picture before. The shift is found by
  // least squares over the block and packed into red and green, how sure it is into blue.
  moshmove: `${READ}
  float was(vec2 p) { return luma(textureLod(other, clamp(p, 0.0, 1.0), 0.0).rgb); }
  vec4 fx(vec2 p) {
    float xx = 0.0, xy = 0.0, yy = 0.0, xt = 0.0, yt = 0.0;
    vec2 cell = 1.0 / size, d = cell * 0.18;
    for (int i = 0; i < 49; i++) {
      vec2 q = p + (vec2(i % 7, i / 7) / 6.0 - 0.5) * cell * 1.2;
      vec2 g = vec2(grey(q + vec2(d.x, 0.0)) - grey(q - vec2(d.x, 0.0)), grey(q + vec2(0.0, d.y)) - grey(q - vec2(0.0, d.y))) * 0.5;
      float s = grey(q) - was(q);
      xx += g.x * g.x; xy += g.x * g.y; yy += g.y * g.y; xt += g.x * s; yt += g.y * s;
    }
    float more = 0.002, det = (xx + more) * (yy + more) - xy * xy;
    vec2 m = -vec2((yy + more) * xt - xy * yt, (xx + more) * yt - xy * xt) / det * 0.18;
    return vec4(clamp(m * 0.5 + 0.5, 0.0, 1.0), clamp((xx + yy) * 4.0, 0.0, 1.0), 1.0);
  }`,
  // src: the smeared picture so far, other: the moves. a: how far a full move is, strength.
  moshpull: `vec4 fx(vec2 p) {
    ivec2 grid = textureSize(other, 0);
    vec4 m = texelFetch(other, clamp(ivec2(p * vec2(grid)), ivec2(0), grid - 1), 0);
    vec2 s = m.xy * 2.0 - 1.0;
    // A still block reads as almost nothing; without this it would creep.
    if (length(s) < 0.03) s = vec2(0.0);
    return textureLod(src, clamp(p - s * a.xy, 0.0, 1.0), 0.0);
  }`,
};
// Which partners a bitonic sort of 2^n things compares, step by step, always the lower
// place first: so runs that stick out past the picture's edge stay sorted.
export function sortSteps(n) {
  const steps = [];
  for (let k = 1; k <= n; k++) {
    steps.push(2 ** k - 1);
    for (let j = k - 2; j >= 0; j--) steps.push(2 ** j);
  }
  return steps;
}

export const GLYPHS = {
  classic: ' .,:;+*?%S#@',
  blocks: ' ░▒▓█',
  digits: ' 1723546908',
  letters: ' ilrvxoahkbdNMW',
  kana: ' ノフリイトコヨタネオヌホ',
  braille: ' ⠁⠃⠇⡇⡏⡟⡿⣿',
};
// The characters side by side, 48 x 80 each, in white.
export function glyphStrip(set) {
  const chars = [...(GLYPHS[set] || GLYPHS.classic)];
  const c = document.createElement('canvas');
  c.width = chars.length * 48;
  c.height = 80;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = (set === 'kana' ? 46 : 72) + 'px "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace';
  chars.forEach((ch, i) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(i * 48, 0, 48, 80);
    ctx.clip();
    if (set === 'blocks') {
      // Drawn, not typed: fonts leave gaps between blocks.
      ctx.globalAlpha = i / (chars.length - 1);
      ctx.fillRect(i * 48, 0, 48, 80);
    } else ctx.fillText(ch, i * 48 + 24, 42);
    ctx.restore();
  });
  return c;
}

// A .cube file as 32 slices of 32 x 32 side by side: the pixels, red across, green down.
export function readCube(text) {
  let n = 0,
    line = 0,
    low = [0, 0, 0],
    high = [1, 1, 1];
  const rows = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const words = raw.trim().split(/\s+/);
    if (!words[0] || words[0][0] === '#') continue;
    if (words[0] === 'LUT_3D_SIZE') n = Number(words[1]);
    else if (words[0] === 'LUT_1D_SIZE') line = Number(words[1]);
    else if (words[0] === 'DOMAIN_MIN') low = words.slice(1, 4).map(Number);
    else if (words[0] === 'DOMAIN_MAX') high = words.slice(1, 4).map(Number);
    else if (/^[-+.\d]/.test(words[0])) rows.push(words.slice(0, 3).map(Number));
  }
  const cube = n >= 2 && n <= 129;
  const want = cube ? n ** 3 : line;
  if (!(want >= 2) || rows.length < want || rows.some((r) => r.length < 3 || !r.every(Number.isFinite))) throw new Error('This is not a .cube colour table.');
  const side = cube ? n : line;
  const at = (r, g, b) => rows[r + n * (g + n * b)];
  const data = new Uint8ClampedArray(1024 * 32 * 4);
  for (let b = 0; b < 32; b++)
    for (let g = 0; g < 32; g++)
      for (let r = 0; r < 32; r++) {
        const place = [r, g, b].map((x, i) => Math.min(1, Math.max(0, (x / 31 - low[i]) / (high[i] - low[i] || 1))) * (side - 1));
        const out = [0, 0, 0];
        if (cube) {
          const base = place.map((x) => Math.min(side - 2, Math.floor(x)));
          for (let k = 0; k < 8; k++) {
            const step = [k & 1, (k >> 1) & 1, k >> 2];
            const weight = step.reduce((w, s, i) => w * (s ? place[i] - base[i] : 1 - place[i] + base[i]), 1);
            if (weight) at(...base.map((x, i) => x + step[i])).forEach((x, i) => (out[i] += x * weight));
          }
        } else
          place.forEach((x, i) => {
            const k = Math.min(side - 2, Math.floor(x));
            out[i] = rows[k][i] + (rows[k + 1][i] - rows[k][i]) * (x - k);
          });
        const px = (g * 1024 + b * 32 + r) * 4;
        out.forEach((x, i) => (data[px + i] = Math.round(x * 255)));
        data[px + 3] = 255;
      }
  return data;
}
