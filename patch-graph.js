// Patches: a look wired together from blocks. Every block is a picture or a
// number that can be asked for at any point, so a patch turns into one ISF
// shader (shader-lab.js runs it). This file is the blocks, the checks and the
// translation; patch-lab.js is the editor. Pure logic.

export const MAX_NODES = 60;
export const MAX_SHOWN = 20;
// How often one pixel may ask its blocks, before a patch counts as too heavy.
export const MAX_COST = 3000;

const n = (id, label, value, min, max) => ({ id, label, type: 'number', value, min, max });
const image = (id, label = 'Picture') => ({ id, label, type: 'image' });
const color = (id, label, value) => ({ id, label, type: 'color', value });
const menu = (id, label, value, options) => ({ id, label, type: 'menu', value, options });
// Code: $name is an input at this point, $name(q) at the point q. p runs from
// -0.5 to 0.5 up the picture and in the same scale across; t is the time.
const warp = (label, params, code, help) => ({ group: 'Bend', label, out: 'image', inputs: [image('in'), ...params], code: code + ' return $in(q);', help });
const blend = (label, code, help) => ({ group: 'Mix', label, out: 'image', inputs: [image('a', 'A'), image('b', 'B'), n('amount', 'Amount', 1, 0, 1)], code: 'vec4 a = $a; vec4 b = $b; ' + code + ' return vec4(mix(a.rgb, c, $amount), max(a.a, b.a * $amount));', help });

export const BLOCKS = {
  out: { group: '', label: 'Picture out', out: '', inputs: [image('in')], code: 'return $in;' },
  below: { group: 'Pictures', label: 'Layers below', out: 'image', inputs: [], code: 'vec2 u = p / vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0) + 0.5; return u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0 ? vec4(0.0) : IMG_NORM_PIXEL(layersBelow, u);' },
  before: { group: 'Pictures', label: 'The frame before', out: 'image', inputs: [n('keep', 'Keep', 0.95, 0, 1)], code: 'vec2 u = p / vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0) + 0.5; vec4 c = IMG_NORM_PIXEL(frameBefore, clamp(u, 0.0, 1.0)); return vec4(c.rgb * $keep, 1.0);', help: 'What the whole patch showed a frame ago, for trails and echoes.' },
  color: { group: 'Pictures', label: 'One colour', out: 'image', inputs: [color('color', 'Colour', '#46dfb8')], code: 'return vec4($color, 1.0);' },
  gradient: { group: 'Pictures', label: 'Gradient', out: 'image', inputs: [color('a', 'From', '#0b1026'), color('b', 'To', '#ff7a3d'), n('angle', 'Angle, turns', 0.25, 0, 1)], code: 'float a = $angle * 6.2832; return vec4(mix($a, $b, clamp(dot(p, vec2(cos(a), sin(a))) + 0.5, 0.0, 1.0)), 1.0);' },
  stripes: { group: 'Shapes', label: 'Stripes', out: 'number', inputs: [n('count', 'Count', 8, 1, 60), n('width', 'Width', 0.5, 0, 1), n('soft', 'Softness', 0.05, 0, 1), n('move', 'Move', 0, -10, 10)], code: 'float d = abs(fract(p.x * $count + $move) - 0.5) * 2.0; float s = max($soft, 0.01); return 1.0 - smoothstep($width - s, $width + s, d);' },
  shape: { group: 'Shapes', label: 'Round or cornered shape', out: 'number', inputs: [n('sides', 'Corners (0 is round)', 0, 0, 12), n('size', 'Size', 0.3, 0, 1), n('soft', 'Softness', 0.01, 0, 0.5), n('hollow', 'Hollow', 0, 0, 1)], code: 'float k = floor($sides + 0.5); float d = length(p); if (k >= 3.0) { float a = atan(p.x, p.y); float w = 6.2832 / k; d *= cos(floor(0.5 + a / w) * w - a) / cos(0.5 * w) * cos(0.5 * w); } float s = max($soft, 0.002); float r = $size; float o = 1.0 - smoothstep(r - s, r + s, d); float h = r * $hollow; return h > 0.0 ? o * smoothstep(h - s, h + s, d) : o;' },
  clouds: { group: 'Shapes', label: 'Clouds', out: 'number', inputs: [n('scale', 'Scale', 3, 0.2, 30), n('move', 'Move', 0, -100, 100), n('contrast', 'Contrast', 1.4, 0.2, 6)], code: 'return clamp((pt_clouds(vec3(p * $scale, $move)) - 0.5) * $contrast + 0.5, 0.0, 1.0);' },
  cells: { group: 'Shapes', label: 'Cells', out: 'number', inputs: [n('scale', 'Scale', 5, 0.5, 40), n('move', 'Move', 0, -100, 100)], code: 'vec2 g = p * $scale; float m = $move; vec2 c = floor(g); float d = 9.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = c + vec2(x, y); vec2 r = pt_random2(o); d = min(d, length(o + 0.5 + 0.42 * sin(m + 6.2832 * r) - g)); } return clamp(d, 0.0, 1.0);' },
  bars: { group: 'Shapes', label: 'Sound bars', out: 'number', inputs: [n('count', 'Count', 24, 2, 64), n('gap', 'Gap', 0.25, 0, 0.9), n('height', 'Height', 0.9, 0, 2)], code: 'float a = RENDERSIZE.x / RENDERSIZE.y; float x = clamp(p.x / a + 0.5, 0.0, 0.9999) * $count; float v = texture(eidolariumSpectrum, vec2((floor(x) + 0.5) / $count, 0.5)).r; float gap = $gap * 0.5; return step(gap, fract(x)) * step(fract(x), 1.0 - gap) * step(p.y + 0.5, v * $height);' },
  spot: { group: 'Shapes', label: 'Across and up', out: 'number', inputs: [n('angle', 'Direction, turns', 0, 0, 1)], code: 'float a = $angle * 6.2832; return dot(p, vec2(cos(a), sin(a))) + 0.5;', help: 'Goes from 0 to 1 over the picture.' },
  distance: { group: 'Shapes', label: 'Distance from the middle', out: 'number', inputs: [], code: 'return length(p);' },

  move: warp('Move', [n('x', 'Across', 0, -2, 2), n('y', 'Up', 0, -2, 2)], 'vec2 q = p - vec2($x, $y);'),
  turn: warp('Turn', [n('angle', 'Turns', 0.1, -10, 10)], 'float a = $angle * 6.2832; vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;'),
  zoom: warp('Zoom', [n('zoom', 'Zoom', 1.5, 0.05, 10)], 'vec2 q = p / max($zoom, 0.01);'),
  mirror: warp('Kaleidoscope', [n('sides', 'Mirrors', 6, 1, 24), n('angle', 'Turns', 0, -10, 10)], 'float w = 3.14159 / max(1.0, floor($sides + 0.5)); float a = atan(p.y, p.x) + 6.2832; float r = length(p); a = abs(mod(a, 2.0 * w) - w) + $angle * 6.2832; vec2 q = r * vec2(cos(a), sin(a));'),
  tile: warp('Repeat', [n('count', 'Times', 3, 1, 30)], 'vec2 g = p * $count; vec2 q = fract(g + 0.5) - 0.5;'),
  ripple: warp('Ripples', [n('amount', 'Amount', 0.03, 0, 0.5), n('waves', 'Waves', 8, 0, 60), n('move', 'Move', 0, -100, 100)], 'float r = length(p); vec2 q = p + (r > 0.001 ? p / r : vec2(0.0)) * sin(r * $waves * 6.2832 - $move * 6.2832) * $amount;'),
  swirl: warp('Swirl', [n('amount', 'Turns', 0.5, -3, 3), n('size', 'Size', 0.6, 0.05, 2)], 'float f = max(0.0, 1.0 - length(p) / $size); float a = f * f * $amount * 6.2832; vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;'),
  push: warp('Push by', [n('by', 'By', 0, -10, 10), n('amount', 'Amount', 0.1, -1, 1), n('angle', 'Direction, turns', 0, 0, 1)], 'float a = $angle * 6.2832; vec2 q = p + ($by - 0.5) * $amount * vec2(cos(a), sin(a));', 'Shifts the picture where By is bright, for glass, smoke and heat.'),
  pixels: warp('Big pixels', [n('count', 'Rows', 40, 2, 400)], 'float k = max(1.0, floor($count)); vec2 q = (floor(p * k) + 0.5) / k;'),
  tunnel: warp('Tunnel', [n('move', 'Move', 0, -100, 100), n('repeat', 'Repeat', 2, 1, 12)], 'float a = atan(p.y, p.x) / 6.2832; vec2 q = vec2(fract(a * floor($repeat + 0.5)) - 0.5, fract(0.15 / max(length(p), 0.004) + $move) - 0.5);'),

  tint: { group: 'Colour', label: 'Two colours', out: 'image', inputs: [n('in', 'By', 0, 0, 1), color('a', 'Dark', '#07131c'), color('b', 'Bright', '#7de8ff')], code: 'return vec4(mix($a, $b, clamp($in, 0.0, 1.0)), 1.0);' },
  rainbow: { group: 'Colour', label: 'Rainbow', out: 'image', inputs: [n('in', 'By', 0, 0, 1), n('shift', 'Shift', 0, -10, 10), n('soft', 'Softness', 0.2, 0, 1)], code: 'return vec4(mix(0.5 + 0.5 * cos(6.2832 * ($in + $shift + vec3(0.0, 0.33, 0.67))), vec3(1.0), $soft), 1.0);' },
  hue: { group: 'Colour', label: 'Turn the hues', out: 'image', inputs: [image('in'), n('shift', 'Shift', 0.2, -10, 10), n('rich', 'Richness', 1, 0, 3)], code: 'vec4 c = $in; float a = $shift * 6.2832; vec3 k = vec3(0.57735); vec3 r = c.rgb * cos(a) + cross(k, c.rgb) * sin(a) + k * dot(k, c.rgb) * (1.0 - cos(a)); return vec4(max(vec3(0.0), mix(vec3(dot(r, vec3(0.299, 0.587, 0.114))), r, $rich)), c.a);' },
  levels: { group: 'Colour', label: 'Light and contrast', out: 'image', inputs: [image('in'), n('light', 'Light', 1, 0, 4), n('contrast', 'Contrast', 1, 0, 4), n('gamma', 'Midtones', 1, 0.2, 4)], code: 'vec4 c = $in; return vec4(pow(max(vec3(0.0), (c.rgb * $light - 0.5) * $contrast + 0.5), vec3(1.0 / max($gamma, 0.05))), c.a);' },
  invert: { group: 'Colour', label: 'Invert', out: 'image', inputs: [image('in')], code: 'vec4 c = $in; return vec4(1.0 - clamp(c.rgb, 0.0, 1.0), c.a);' },
  steps: { group: 'Colour', label: 'Few colours', out: 'image', inputs: [image('in'), n('steps', 'Steps', 4, 2, 24)], code: 'vec4 c = $in; float k = max(1.0, floor($steps) - 1.0); return vec4(floor(clamp(c.rgb, 0.0, 1.0) * k + 0.5) / k, c.a);' },
  edges: { group: 'Colour', label: 'Outlines', out: 'image', cost: 4, inputs: [image('in'), n('width', 'Width', 0.004, 0.001, 0.03), n('strength', 'Strength', 3, 0, 20)], code: 'float w = $width; vec3 x = $in(p + vec2(w, 0.0)).rgb - $in(p - vec2(w, 0.0)).rgb; vec3 y = $in(p + vec2(0.0, w)).rgb - $in(p - vec2(0.0, w)).rgb; return vec4(sqrt(x * x + y * y) * $strength, 1.0);' },
  blur: { group: 'Colour', label: 'Blur', out: 'image', cost: 8, inputs: [image('in'), n('size', 'Size', 0.01, 0, 0.1)], code: 'vec4 c = vec4(0.0); float s = $size; for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996; c += $in(p + sqrt((float(i) + 0.5) / 8.0) * s * vec2(cos(a), sin(a))); } return c / 8.0;' },

  mix: blend('Mix', 'vec3 c = b.rgb;'),
  add: blend('Add', 'vec3 c = a.rgb + b.rgb;'),
  multiply: blend('Multiply', 'vec3 c = a.rgb * b.rgb;'),
  screen: blend('Screen', 'vec3 c = 1.0 - (1.0 - clamp(a.rgb, 0.0, 1.0)) * (1.0 - clamp(b.rgb, 0.0, 1.0));'),
  difference: blend('Difference', 'vec3 c = abs(a.rgb - b.rgb);'),
  lighter: blend('Lighter of both', 'vec3 c = max(a.rgb, b.rgb);'),
  see: { group: 'Mix', label: 'See-through', out: 'image', inputs: [image('in'), n('by', 'Visible', 1, 0, 1)], code: 'vec4 c = $in; return vec4(c.rgb, c.a * clamp($by, 0.0, 1.0));', help: 'Lets the layers below through where Visible is low.' },

  number: { group: 'Numbers', label: 'Number', out: 'number', inputs: [n('value', 'Value', 0.5, -100, 100)], code: 'return $value;' },
  time: { group: 'Numbers', label: 'Time', out: 'number', inputs: [n('speed', 'Speed', 0.2, -10, 10)], code: 'return t * $speed;' },
  sound: { group: 'Numbers', label: 'Sound', out: 'number', inputs: [menu('band', 'Listen to', 'bass', [['bass', 'Bass'], ['mid', 'Mids'], ['treble', 'Treble'], ['level', 'Level'], ['hit', 'Hits'], ['beat', 'Beat, 0 to 1'], ['bar', 'Bar, 0 to 1']]), n('from', 'Quiet', 0, -10, 10), n('to', 'Loud', 1, -10, 10)], code: 'return mix($from, $to, $band);' },
  wave: { group: 'Numbers', label: 'Wave', out: 'number', inputs: [n('in', 'By', 0, -100, 100), menu('form', 'Form', 'sine', [['sine', 'Sine'], ['saw', 'Saw'], ['square', 'Square'], ['triangle', 'Triangle']]), n('from', 'From', 0, -10, 10), n('to', 'To', 1, -10, 10)], code: 'float x = fract($in); return mix($from, $to, $form);', help: 'Turns a growing number, such as Time, into a repeating one.' },
  maths: { group: 'Numbers', label: 'Calculate', out: 'number', inputs: [n('a', 'A', 0, -100, 100), menu('how', 'How', 'add', [['add', 'A + B'], ['subtract', 'A − B'], ['multiply', 'A × B'], ['divide', 'A ÷ B'], ['smaller', 'Smaller'], ['larger', 'Larger'], ['power', 'A to the power B'], ['above', '1 where A is above B']]), n('b', 'B', 1, -100, 100)], code: 'float a = $a; float b = $b; return $how;' },
  brightness: { group: 'Numbers', label: 'Brightness of', out: 'number', inputs: [image('in')], code: 'vec4 c = $in; return dot(c.rgb, vec3(0.299, 0.587, 0.114)) * c.a;' },
};
// What a menu choice means in code.
const CHOICES = {
  band: { bass: 'eidolariumAudio.x', mid: 'eidolariumAudio.y', treble: 'eidolariumAudio.z', level: 'eidolariumAudio.w', hit: 'eidolariumBeat.w', beat: 'eidolariumBeat.x', bar: 'eidolariumBeat.y' },
  form: { sine: '0.5 - 0.5 * cos(x * 6.2832)', saw: 'x', square: 'step(0.5, x)', triangle: '1.0 - abs(x * 2.0 - 1.0)' },
  how: { add: 'a + b', subtract: 'a - b', multiply: 'a * b', divide: 'a / (abs(b) < 0.0001 ? 0.0001 : b)', smaller: 'min(a, b)', larger: 'max(a, b)', power: 'pow(max(a, 0.0), b)', above: 'step(b, a)' },
};
export const GROUPS = ['Pictures', 'Shapes', 'Bend', 'Colour', 'Mix', 'Numbers'];

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^b\d{1,4}$/;
const clean = (input, v) => {
  if (input.type === 'number') return typeof v === 'number' && Number.isFinite(v) ? Math.min(input.max, Math.max(input.min, v)) : input.value;
  if (input.type === 'color') return HEX.test(v) ? v.toLowerCase() : input.value;
  if (input.type === 'menu') return input.options.some(([o]) => o === v) ? v : input.value;
  return undefined;
};
export const inputOf = (node, id) => BLOCKS[node.type].inputs.find((i) => i.id === id);
/** The name of a shown control in the shader and for keyframes. */
export const shownName = (node, input) => node.id + '_' + input;

export function newBlock(type, nodes, x = 40, y = 40) {
  let k = 1;
  while (nodes.some((b) => b.id === 'b' + k)) k++;
  return { id: 'b' + k, type, x, y, values: Object.fromEntries(BLOCKS[type].inputs.filter((i) => i.type !== 'image').map((i) => [i.id, i.value])), links: {}, shown: [] };
}

/** Whether `from` already needs `to`, so that a link the other way would run in a circle. */
export function needs(nodes, from, to) {
  const seen = new Set();
  const visit = (id) => {
    if (id === to) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    const b = nodes.find((x) => x.id === id);
    return !!b && Object.values(b.links).some(visit);
  };
  return visit(from);
}

export function validatePatch(raw) {
  if (!raw || !Array.isArray(raw.nodes)) throw new Error('Invalid patch.');
  const ids = new Set(),
    nodes = [];
  let shown = 0;
  for (const b of raw.nodes.slice(0, MAX_NODES)) {
    if (!b || !Object.hasOwn(BLOCKS, b.type) || !ID.test(b.id) || ids.has(b.id) || (b.type === 'out' && nodes.some((x) => x.type === 'out'))) continue;
    ids.add(b.id);
    const block = BLOCKS[b.type];
    const at = (v) => (Number.isFinite(v) ? Math.min(6000, Math.max(0, Math.round(v))) : 40);
    nodes.push({
      id: b.id,
      type: b.type,
      x: at(b.x),
      y: at(b.y),
      values: Object.fromEntries(block.inputs.filter((i) => i.type !== 'image').map((i) => [i.id, clean(i, b.values?.[i.id])])),
      links: b.links && typeof b.links === 'object' ? { ...b.links } : {},
      shown: block.inputs.filter((i) => ['number', 'color'].includes(i.type) && Array.isArray(b.shown) && b.shown.includes(i.id) && ++shown <= MAX_SHOWN).map((i) => i.id),
    });
  }
  if (!nodes.some((b) => b.type === 'out')) nodes.push(newBlock('out', nodes, 640, 120));
  // Links: only to what exists and fits, and never in a circle.
  for (const b of nodes) {
    const wanted = b.links;
    b.links = {};
    for (const i of BLOCKS[b.type].inputs) {
      const from = nodes.find((x) => x.id === wanted[i.id]);
      if (from && BLOCKS[from.type].out && ['image', 'number'].includes(i.type) && !needs(nodes.map((x) => (x === b || nodes.indexOf(x) < nodes.indexOf(b) ? x : { ...x, links: {} })), from.id, b.id)) b.links[i.id] = from.id;
    }
    b.shown = b.shown.filter((id) => !b.links[id]);
  }
  const values = {};
  for (const b of nodes)
    for (const id of b.shown) {
      const i = inputOf(b, id),
        name = shownName(b, id),
        v = raw.values?.[name];
      values[name] = i.type === 'color' ? (Array.isArray(v) && v.length === 4 && v.every((x) => x >= 0 && x <= 1) ? [...v] : hexToRgba(b.values[id])) : clean(i, v ?? b.values[id]);
    }
  return { nodes, values };
}
export const hexToRgba = (hex) => [1, 3, 5].map((k) => Math.round((parseInt(hex.slice(k, k + 2), 16) / 255) * 1000) / 1000).concat(1);
export const rgbaToHex = (v) => '#' + v.slice(0, 3).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');

// The random-number function follows "Hash without Sine", Copyright (c) 2014
// David Hoskins, MIT: vendor/adapted-code.LICENSE.
const HELPERS = `float pt_random(vec3 v) { v = fract(v * vec3(0.1031, 0.11369, 0.13787)); v += dot(v, v.yzx + 19.19); return fract((v.x + v.y) * v.z); }
vec2 pt_random2(vec2 v) { return vec2(pt_random(vec3(v, 1.7)), pt_random(vec3(v, 8.3))); }
float pt_noise(vec3 v) {
  vec3 i = floor(v), f = fract(v);
  f = f * f * (3.0 - 2.0 * f);
  vec2 o = vec2(0.0, 1.0);
  return mix(mix(mix(pt_random(i), pt_random(i + o.yxx), f.x), mix(pt_random(i + o.xyx), pt_random(i + o.yyx), f.x), f.y),
    mix(mix(pt_random(i + o.xxy), pt_random(i + o.yxy), f.x), mix(pt_random(i + o.xyy), pt_random(i + o.yyy), f.x), f.y), f.z);
}
float pt_clouds(vec3 v) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * pt_noise(v); v = v * 2.03 + 11.7; a *= 0.5; } return s / 0.97; }
float pt_light(vec4 c) { return dot(c.rgb, vec3(0.299, 0.587, 0.114)) * c.a; }
`;
// Replaces every $name, or $name(at) that asks at another point.
function eachInput(code, fn) {
  let out = '',
    done = 0;
  for (const m of code.matchAll(/\$([a-z]+)/g)) {
    let end = m.index + m[0].length;
    const start = end;
    if (code[end] === '(')
      for (let depth = 0; ; end++) {
        if (code[end] === '(') depth++;
        if (code[end] === ')' && --depth === 0) {
          end++;
          break;
        }
      }
    out += code.slice(done, m.index) + fn(m[1], code.slice(start, end));
    done = end;
  }
  return out + code.slice(done);
}
const glsl = (v) => {
  const s = String(Math.round(v * 1e6) / 1e6);
  return s.includes('e') ? Number(s).toFixed(6) : s.includes('.') ? s : s + '.0';
};

/** The patch as an ISF shader. Throws in plain words when it cannot be one. */
export function patchSource({ nodes }) {
  const byId = new Map(nodes.map((b) => [b.id, b]));
  const out = nodes.find((b) => b.type === 'out');
  const order = [],
    costs = new Map(),
    open = new Set();
  const visit = (b) => {
    if (costs.has(b.id)) return costs.get(b.id);
    if (open.has(b.id)) throw new Error('This patch runs in a circle. Use The frame before for feedback.');
    open.add(b.id);
    let cost = 1;
    const code = BLOCKS[b.type].code;
    for (const [input, id] of Object.entries(b.links)) {
      const uses = code.split(new RegExp('\\$' + input + '(?![a-z])')).length - 1;
      cost += visit(byId.get(id)) * (inputOf(b, input).type === 'image' && BLOCKS[b.type].cost ? BLOCKS[b.type].cost : uses);
    }
    open.delete(b.id);
    costs.set(b.id, cost);
    order.push(b);
    return cost;
  };
  if (visit(out) > MAX_COST) throw new Error('This patch is too heavy: one point is worked out more than ' + MAX_COST + ' times. Use fewer Blur and Outlines blocks behind each other.');
  const inputs = [];
  if (order.some((b) => b.type === 'below')) inputs.push({ NAME: 'layersBelow', TYPE: 'image' });
  const feedback = order.some((b) => b.type === 'before');
  const body = order.map((b) => {
    const block = BLOCKS[b.type];
    const code = eachInput(block.code, (id, at) => {
      const i = inputOf(b, id);
      const where = at || '(p)';
      const from = byId.get(b.links[id]);
      if (from) {
        const call = 'pt_' + from.id + where;
        const kind = BLOCKS[from.type].out;
        return i.type === 'image' ? (kind === 'image' ? call : 'vec4(vec3(' + call + '), 1.0)') : kind === 'number' ? call : 'pt_light(' + call + ')';
      }
      if (i.type === 'image') return 'vec4(0.0)';
      if (i.type === 'menu') return '(' + CHOICES[id][b.values[id]] + ')';
      if (b.shown.includes(id)) return i.type === 'color' ? shownName(b, id) + '.rgb' : shownName(b, id);
      return i.type === 'color' ? 'vec3(' + hexToRgba(b.values[id]).slice(0, 3).map(glsl).join(', ') + ')' : '(' + glsl(b.values[id]) + ')';
    });
    for (const id of b.shown) {
      const i = inputOf(b, id);
      inputs.push({ NAME: shownName(b, id), LABEL: block.label + ': ' + i.label, TYPE: i.type === 'color' ? 'color' : 'float', ...(i.type === 'number' ? { MIN: i.min, MAX: i.max } : {}), DEFAULT: i.type === 'color' ? hexToRgba(b.values[id]) : b.values[id] });
    }
    return '// ' + block.label + '\n' + (block.out === 'number' ? 'float' : 'vec4') + ' pt_' + b.id + '(vec2 p) { float t = TIME; ' + code + ' }';
  });
  const main = 'vec2 p = (isf_FragNormCoord - 0.5) * vec2(RENDERSIZE.x / RENDERSIZE.y, 1.0);';
  const header = { ISFVSN: '2', DESCRIPTION: 'Made with a patch in Eidolarium', INPUTS: inputs, ...(feedback ? { PASSES: [{ TARGET: 'frameBefore', PERSISTENT: true, FLOAT: true }, {}] } : {}) };
  return '/*' + JSON.stringify(header) + '*/\n' + HELPERS + body.join('\n') + '\nvoid main() {\n  ' + (feedback ? 'if (PASSINDEX == 1) { gl_FragColor = IMG_THIS_NORM_PIXEL(frameBefore); return; }\n  ' : '') + main + '\n  gl_FragColor = clamp(pt_' + out.id + '(p), 0.0, 1.0);\n}\n';
}

const build = (list) => {
  const nodes = list.map(([id, type, x, y, links = {}, values = {}, shown = []]) => {
    const b = newBlock(type, [], x, y);
    return { ...b, id, links, values: { ...b.values, ...values }, shown };
  });
  return validatePatch({ nodes, values: {} });
};
export const EXAMPLES = {
  smoke: { name: 'Coloured smoke', patch: () => build([
    ['b1', 'time', 10, 20, {}, { speed: 0.25 }, ['speed']],
    ['b2', 'clouds', 230, 20, { move: 'b1' }, { scale: 2.5 }, ['scale']],
    ['b3', 'clouds', 230, 220, { move: 'b1' }, { scale: 4 }],
    ['b4', 'rainbow', 450, 20, { in: 'b3', shift: 'b1' }, { soft: 0.1 }],
    ['b5', 'push', 670, 20, { in: 'b4', by: 'b2' }, { amount: 0.6 }],
    ['b6', 'out', 890, 20, { in: 'b5' }],
  ]) },
  pulse: { name: 'Beat kaleidoscope', patch: () => build([
    ['b1', 'sound', 10, 20, {}, { band: 'bass', from: 0.12, to: 0.4 }],
    ['b2', 'time', 10, 240, {}, { speed: 0.05 }, ['speed']],
    ['b3', 'shape', 230, 20, { size: 'b1' }, { sides: 3, hollow: 0.7, soft: 0.02 }, ['sides']],
    ['b4', 'tint', 450, 20, { in: 'b3' }, { a: '#000000', b: '#ff5ea8' }, ['b']],
    ['b5', 'move', 670, 20, { in: 'b4' }, { x: 0.22, y: 0.1 }],
    ['b6', 'mirror', 890, 20, { in: 'b5', angle: 'b2' }, { sides: 6 }, ['sides']],
    ['b7', 'before', 670, 260, {}, { keep: 0.94 }, ['keep']],
    ['b8', 'zoom', 890, 260, { in: 'b7' }, { zoom: 1.02 }],
    ['b9', 'lighter', 1110, 120, { a: 'b6', b: 'b8' }],
    ['b10', 'out', 1330, 120, { in: 'b9' }],
  ]) },
  glass: { name: 'Glass over the layers below', patch: () => build([
    ['b1', 'time', 10, 200, {}, { speed: 0.1 }],
    ['b2', 'below', 230, 20],
    ['b3', 'cells', 230, 120, { move: 'b1' }, { scale: 4 }, ['scale']],
    ['b4', 'push', 450, 20, { in: 'b2', by: 'b3' }, { amount: 0.15 }, ['amount']],
    ['b5', 'out', 670, 20, { in: 'b4' }],
  ]) },
};
