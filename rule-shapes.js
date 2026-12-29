// Shapes that grow from rules. Two ways to write them, told apart by the arrow:
// drawing rules (a shape is made of smaller copies of shapes) and letter rules
// (a line of letters is rewritten again and again, then walked by a pen).
// Both give one tree of nodes that knows its parents, so it can grow and sway.

export const SHAPES = ['SQUARE', 'CIRCLE', 'TRIANGLE', 'HEXAGON', 'STAR', 'LEAF', 'RING', 'LINE'];
export const MOST_TEXT = 8000;
const LETTERS = 300000; // of the rewritten line
const rad = Math.PI / 180;

export const EXAMPLES = {
  'Old oak': `start TREE
rule TREE 6 {
  LINE { s 0.22 1.05 }
  TREE { y 1 s 0.96 r 3 }
}
rule TREE 6 {
  LINE { s 0.22 1.05 }
  TREE { y 1 s 0.96 r -4 }
}
rule TREE 8 {
  LINE { s 0.22 1.05 }
  TREE { y 1 r 24 s 0.82 }
  TREE { y 1 r -22 s 0.8 }
}
rule TREE 0.6 {
  LINE { s 0.22 1.05 }
  LEAF { y 0.8 s 1.6 r 20 hue 60 }
  LEAF { y 0.8 s 1.6 r -40 hue 60 }
}`,
  Fern: `start FERN
rule FERN {
  LINE { s 0.09 1.05 }
  FROND { y 0.8 r 58 s 0.36 }
  FROND { y 1 r -58 s 0.36 flip 90 }
  FERN { y 1 r 2.5 s 0.93 }
}
rule FROND {
  LINE { s 0.1 1.05 }
  LEAF { y 0.6 r 55 s 0.9 }
  LEAF { y 0.8 r -55 s 0.9 }
  FROND { y 1 r -3 s 0.9 }
}`,
  Rosette: `start ROSE
rule ROSE {
  7* { r 51.43 } ARM { y 1.2 }
  CIRCLE { s 0.8 hue 40 }
}
rule ARM {
  RING { s 1.1 }
  LEAF { y 0.5 s 0.9 hue 30 }
  ARM { y 0.95 r 17 s 0.86 }
  SMALL { x 0.5 r -50 s 0.42 }
}
rule SMALL {
  RING { s 1.1 }
  SMALL { y 1 r -24 s 0.82 }
}`,
  'Shell spiral': `start SHELL
rule SHELL {
  CIRCLE { }
  CIRCLE { x 0.9 s 0.35 hue 50 }
  SHELL { y 0.6 r 13 s 0.975 }
}`,
  'Thorn bush': `start SEED
rule SEED {
  6* { r 60 } VINE { }
}
rule VINE 12 {
  SQUARE { s 0.25 0.7 }
  VINE { y 0.5 r 9 s 0.975 }
}
rule VINE 12 {
  SQUARE { s 0.25 0.7 }
  VINE { y 0.5 r -9 s 0.975 }
}
rule VINE 2 {
  VINE { r 32 s 0.85 }
  VINE { flip 90 r 32 s 0.85 }
  TRIANGLE { s 1.1 hue 40 }
}`,
  Skyline: `start TOWN
rule TOWN {
  14* { x 1.05 } HOUSE { }
}
rule HOUSE { SQUARE { s 1 1 } HOUSE { y 0.9 s 0.98 1 } }
rule HOUSE 2 { SQUARE { s 1 1 } HOUSE { y 0.9 } }
rule HOUSE 0.7 { SQUARE { y 0.2 s 0.5 1.2 hue 40 } LINE { y 0.7 s 0.08 1.5 } }
rule HOUSE 0.6 { TRIANGLE { y -0.1 s 1 0.9 hue 60 } }`,
  'Wind-bent weed': `start F
angle 22.5
steps 4
F -> FF-[-F+F+FL]+[+F-F-FL]`,
  'Flowering branch': `start X
angle 24
steps 6
X 3 -> F[+X]F[-X]+XO
X 1 -> F[-X]FXL
F -> FF`,
  Snowflake: `start F--F--F
angle 60
steps 4
F -> F+F--F+F`,
  'Dragon curve': `start FX
angle 90
steps 11
X -> X+YF+
Y -> -FX-Y`,
  'Woven square': `start A
angle 90
steps 5
A -> +BF-AFA-FB+
B -> -AF+BFB+FA-`,
  'Six-sided path': `start F
angle 60
steps 4
F -> F-G--G+F++FF+G-
G -> +F-GG--G-F++F+G`,
};

const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(\/\/|#).*$/gm, '');
export const usesLetters = (text) => /->|→/.test(strip(text));

function rng(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Reads drawing rules. Throws with the line where it stops making sense. */
export function parseDrawing(text) {
  const tokens = [];
  strip(text)
    .split('\n')
    .forEach((line, i) => {
      for (const m of line.matchAll(/\d*\.?\d+(?:[eE][-+]?\d+)?|[A-Za-z_][\w]*|\S/g)) tokens.push({ t: m[0], line: i + 1 });
    });
  let at = 0;
  const peek = () => tokens[at]?.t,
    fail = (what) => {
      throw new Error('Line ' + (tokens[Math.min(at, tokens.length - 1)]?.line || 1) + ': ' + what);
    },
    take = (want) => {
      if (at >= tokens.length) fail('The rules end too early.');
      if (want && peek() !== want) fail('Expected “' + want + '” but found “' + peek() + '”.');
      return tokens[at++].t;
    },
    word = (what) => (/^[A-Za-z_]/.test(peek() || '') ? take() : fail('Expected ' + what + '.'));
  // Sums, for sizes such as (360/7) or (rand(5, 10)).
  function sum() {
    let a = product();
    while (peek() === '+' || peek() === '-') {
      const op = take(),
        l = a,
        r = product();
      a = op === '+' ? (d) => l(d) + r(d) : (d) => l(d) - r(d);
    }
    return a;
  }
  function product() {
    let a = value();
    while (peek() === '*' || peek() === '/') {
      const op = take(),
        l = a,
        r = value();
      a = op === '*' ? (d) => l(d) * r(d) : (d) => l(d) / r(d);
    }
    return a;
  }
  function value() {
    if (peek() === '-') {
      take();
      const v = value();
      return (d) => -v(d);
    }
    if (peek() === '+') take();
    if (peek() === '(') {
      take();
      const v = sum();
      take(')');
      return v;
    }
    if (peek() === 'rand') {
      take();
      const parts = [];
      if (peek() === '(') {
        take();
        while (peek() !== ')') {
          parts.push(sum());
          if (peek() === ',') take();
        }
        take(')');
      }
      const [lo, hi] = parts.length > 1 ? parts : [() => 0, parts[0] || (() => 1)];
      return (d) => lo(d) + (hi(d) - lo(d)) * d();
    }
    const n = Number(take());
    if (!Number.isFinite(n)) at--, fail('Expected a number.');
    return () => n;
  }
  const isValue = () => /^[-+(\d.]/.test(peek() || '') || peek() === 'rand';
  function adjust() {
    const open = take(),
      close = open === '{' ? '}' : ']';
    if (open !== '{' && open !== '[') at--, fail('Expected { after the shape.');
    const list = [];
    while (peek() !== close) {
      if (peek() === '|') take(); // “|” marks a target colour in some files; it is ignored.
      const name = word('x, y, s, r, flip, skew, hue, sat, b, a or z');
      const key = { x: 'x', y: 'y', z: 'z', s: 's', size: 's', r: 'r', rotate: 'r', rot: 'r', flip: 'f', f: 'f', skew: 'k', hue: 'h', h: 'h', saturation: 't', sat: 't', brightness: 'b', b: 'b', alpha: 'a', a: 'a' }[name];
      if (!key) at--, fail('Unknown change “' + name + '”.');
      const values = [value()];
      while (isValue() && values.length < 3) values.push(value());
      if (key === 'k' && values.length < 2) values.push(() => 0);
      list.push([key, values]);
    }
    take(close);
    // Curly brackets always move, turn, size, skew and flip in that order; square ones as written.
    if (open === '{') list.sort((a, b) => 'xyrskfhtbaz'.indexOf(a[0]) - 'xyrskfhtbaz'.indexOf(b[0]));
    return list;
  }
  function block() {
    take('{');
    const out = [];
    while (peek() !== '}') {
      if (/^[\d.]/.test(peek() || '')) {
        const n = Number(take());
        if (!Number.isInteger(n) || n < 1 || n > 1000) fail('A repeat is a whole number from 1 to 1000.');
        take('*');
        const step = adjust();
        out.push({ n, step, body: peek() === '{' ? block() : [call()] });
      } else out.push(call());
    }
    take('}');
    return out;
  }
  const call = () => {
    const name = word('a shape');
    if (['path', 'if', 'switch', 'transform', 'loop', 'let'].includes(name)) fail('“' + name + '” is not known here.');
    return { name: SHAPES.includes(name.toUpperCase()) && !rules.has(name) ? name.toUpperCase() : name, line: tokens[at - 1].line, adjust: adjust() };
  };
  const rules = new Map();
  for (const m of strip(text).matchAll(/\b(?:rule|shape)\s+([A-Za-z_]\w*)/g)) rules.set(m[1], []);
  let start = '',
    paper = null,
    shape = '';
  while (at < tokens.length) {
    const what = word('rule or start');
    if (what === 'start' || what === 'startshape') {
      start = word('the shape to start with');
      if (peek() === '{' || peek() === '[') adjust();
    } else if (what === 'background') paper = adjust();
    else if (what === 'shape' || what === 'rule') {
      let name = what === 'rule' && /^[A-Za-z_]/.test(peek() || '') ? take() : what === 'shape' ? word('a name') : shape;
      if (!name) fail('Expected a name after rule.');
      let weight = 1;
      if (what === 'shape') {
        shape = name;
        if (peek() !== '{') continue;
      } else if (/^[\d.]/.test(peek() || '')) {
        weight = Number(take());
        if (peek() === '%') take();
      }
      rules.get(name) ?? rules.set(name, []);
      rules.get(name).push({ weight, body: block() });
    } else if (what === 'include' || what === 'import') fail('Files cannot bring in other files here.');
    else at--, fail('Expected rule or start but found “' + what + '”.');
  }
  if (!rules.size) throw new Error('Write at least one rule.');
  start ||= rules.keys().next().value;
  if (!rules.has(start) && !SHAPES.includes(start)) throw new Error('There is no rule for “' + start + '”.');
  const check = (body) => {
    for (const c of body)
      if (c.body) check(c.body);
      else if (!rules.has(c.name) && !SHAPES.includes(c.name)) throw new Error('Line ' + c.line + ': There is no rule for “' + c.name + '”.');
  };
  for (const list of rules.values()) for (const r of list) check(r.body);
  return { start, rules, paper };
}

/** Reads letter rules: start, angle, steps, turn, thin and lines such as F 2 -> F[+F]. */
export function parseLetters(text) {
  const out = { start: '', angle: 25, steps: 4, thin: 0.75, short: 1, rules: new Map() };
  strip(text)
    .split('\n')
    .forEach((raw, i) => {
      const line = raw.trim(),
        fail = (what) => {
          throw new Error('Line ' + (i + 1) + ': ' + what);
        };
      if (!line) return;
      const rule = line.match(/^(\S)\s*([\d.]+)?\s*(?:->|→)\s*(.*)$/u);
      if (rule) {
        const weight = rule[2] === undefined ? 1 : Number(rule[2]);
        if (!(weight >= 0)) fail('The chance must be a number.');
        if (!out.rules.has(rule[1])) out.rules.set(rule[1], []);
        return out.rules.get(rule[1]).push({ weight, to: rule[3].replace(/\s+/g, '') });
      }
      const set = line.match(/^([a-z]+)\s*[:=]?\s*(.+)$/);
      if (!set) fail('Write a rule such as F -> F[+F]F.');
      const [, key, value] = set,
        n = Number(value);
      if (key === 'start' || key === 'axiom') out.start = value.replace(/\s+/g, '');
      else if (key === 'angle' && Number.isFinite(n)) out.angle = n;
      else if (key === 'steps' && Number.isInteger(n) && n >= 0 && n <= 20) out.steps = n;
      else if ((key === 'thin' || key === 'short') && n > 0 && n <= 1) out[key] = n;
      else fail('Expected start, angle, steps (0 to 20), thin or short with a good number.');
    });
  if (!out.start) throw new Error('Say what to start with, such as: start F');
  if (!out.rules.size) throw new Error('Write at least one rule.');
  return out;
}

export function checkRules(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Write some rules, or choose an example.');
  if (text.length > MOST_TEXT) throw new Error('Rules hold up to ' + MOST_TEXT + ' characters.');
  return usesLetters(text) ? { letters: parseLetters(text) } : { drawing: parseDrawing(text) };
}

const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const toward = (v, by) => Math.max(0, Math.min(1, by >= 0 ? v + (1 - v) * by : v * (1 + by)));
function apply(from, list, chance) {
  let m = [1, 0, 0, 1, 0, 0];
  const c = { ...from };
  for (const [key, values] of list) {
    const [a, b] = values.map((v) => v(chance));
    if (key === 'x') m = mul(m, [1, 0, 0, 1, a, b ?? 0]);
    else if (key === 'y') m = mul(m, [1, 0, 0, 1, 0, a]);
    else if (key === 'r') m = mul(m, [Math.cos(a * rad), Math.sin(a * rad), -Math.sin(a * rad), Math.cos(a * rad), 0, 0]);
    else if (key === 's') m = mul(m, [a, 0, 0, b ?? a, 0, 0]);
    else if (key === 'k') m = mul(m, [1, Math.tan(b * rad), Math.tan(a * rad), 1, 0, 0]);
    else if (key === 'f') m = mul(m, [Math.cos(2 * a * rad), Math.sin(2 * a * rad), Math.sin(2 * a * rad), -Math.cos(2 * a * rad), 0, 0]);
    else if (key === 'h') c.hue += a;
    else if (key === 't') c.sat = toward(c.sat, a);
    else if (key === 'b') c.bright = toward(c.bright, a);
    else if (key === 'a') c.alpha = toward(c.alpha, a);
    else c.z += a;
  }
  return { m, c };
}
function choose(list, chance) {
  let at = chance() * list.reduce((a, r) => a + r.weight, 0);
  for (const r of list) if ((at -= r.weight) < 0) return r;
  return list.at(-1);
}

/**
 * Lets the rules grow. Gives { nodes, order, deepest, box, paper }: every node has its
 * parent's index, its own matrix, a shape or null, and its colour. Parents come first.
 */
export function grow(text, { seed = 1, most = 5000, more = 0 } = {}) {
  const read = checkRules(text),
    chance = rng(seed),
    plain = { hue: 0, sat: 0, bright: 0, alpha: 1, z: 0 },
    nodes = [],
    box = [Infinity, Infinity, -Infinity, -Infinity];
  let drawn = 0,
    deepest = 0;
  const add = (parent, m, c, shape, deeper = 1) => {
    const up = nodes[parent],
      node = { parent, m, world: up ? mul(up.world, m) : m, c, shape, depth: up ? up.depth + deeper : 0 };
    nodes.push(node);
    if (node.depth > deepest) deepest = node.depth;
    if (shape) {
      drawn++;
      const [a, b, cc, d, e, f] = node.world,
        // A line stands on its foot; the others lie around their middle.
        [low, high] = shape === 'LINE' || shape === 'LEAF' ? [0, 1] : [-0.5, 0.5];
      for (const x of [-0.5, 0.5])
        for (const y of [low, high]) {
          const X = a * x + cc * y + e,
            Y = b * x + d * y + f;
          if (X < box[0]) box[0] = X;
          if (Y < box[1]) box[1] = Y;
          if (X > box[2]) box[2] = X;
          if (Y > box[3]) box[3] = Y;
        }
    }
    return nodes.length - 1;
  };
  let paper = null;
  if (read.drawing) {
    const { start, rules } = read.drawing;
    paper = apply({ ...plain, bright: 1 }, read.drawing.paper || [], chance).c;
    const waiting = [];
    const root = add(-1, [1, 0, 0, 1, 0, 0], plain, SHAPES.includes(start) && !rules.has(start) ? start : null);
    if (rules.has(start)) waiting.push([root, start]);
    const run = (body, parent) => {
      for (const it of body) {
        if (nodes.length > most * 4 || drawn >= most) return;
        if (it.body) {
          let here = parent;
          for (let i = 0; i < it.n && drawn < most; i++) {
            run(it.body, here);
            const step = apply(nodes[here].c, it.step, chance);
            if (i < it.n - 1) here = add(here, step.m, step.c, null, 0);
          }
          continue;
        }
        const { m, c } = apply(nodes[parent].c, it.adjust, chance),
          simple = !rules.has(it.name),
          i = add(parent, m, c, simple ? it.name : null);
        if (simple) continue;
        const w = nodes[i].world,
          size = Math.sqrt(Math.abs(w[0] * w[3] - w[1] * w[2])),
          whole = Math.max(box[2] - box[0], box[3] - box[1], 1e-9);
        // Too small to see, or so big that it never ends.
        if (size > 1e-12 && size < 1e9 && !(size < whole * 0.0012)) waiting.push([i, it.name]);
      }
    };
    for (let k = 0; k < waiting.length && drawn < most && nodes.length < most * 4; k++) run(choose(rules.get(waiting[k][1]), chance).body, waiting[k][0]);
  } else {
    const L = read.letters;
    let line = L.start;
    for (let i = 0; i < Math.max(0, L.steps + more); i++) {
      let next = '';
      for (const ch of line) {
        const list = L.rules.get(ch);
        next += list ? choose(list, chance).to : ch;
        if (next.length > LETTERS) break;
      }
      if (next.length > LETTERS) break;
      line = next;
    }
    const turn = (deg) => [Math.cos(deg * rad), Math.sin(deg * rad), -Math.sin(deg * rad), Math.cos(deg * rad), 0, 0];
    let pen = { at: add(-1, [1, 0, 0, 1, 0, 0], plain, null), m: [1, 0, 0, 1, 0, 0], wide: 0.16, long: 1, c: plain };
    const kept = [];
    for (const ch of line) {
      if (drawn >= most) break;
      if (ch === 'F' || ch === 'G') {
        const i = add(pen.at, pen.m, pen.c, 'LINE');
        nodes[i].wide = pen.wide;
        nodes[i].long = pen.long;
        pen.at = i;
        pen.m = [1, 0, 0, 1, 0, pen.long];
      } else if (ch === 'f') pen.m = mul(pen.m, [1, 0, 0, 1, 0, pen.long]);
      else if (ch === '+') pen.m = mul(pen.m, turn(L.angle));
      else if (ch === '-') pen.m = mul(pen.m, turn(-L.angle));
      else if (ch === '|') pen.m = mul(pen.m, turn(180));
      else if (ch === '[') {
        kept.push({ ...pen });
        pen.wide *= L.thin;
        pen.long *= L.short;
      } else if (ch === ']') pen = kept.pop() || pen;
      else if (ch === '!') pen.wide *= L.thin;
      else if (ch === "'") pen.c = { ...pen.c, hue: pen.c.hue + 30 };
      else if (ch === 'L') add(pen.at, mul(pen.m, [0.8, 0, 0, 0.8, 0, 0]), { ...pen.c, hue: pen.c.hue + 60 }, 'LEAF');
      else if (ch === 'O') add(pen.at, mul(pen.m, [0.7, 0, 0, 0.7, 0, 0]), { ...pen.c, hue: pen.c.hue + 150 }, 'CIRCLE');
    }
  }
  if (read.letters && drawn) {
    // A long walk keeps a line that can be seen.
    const wider = Math.max(box[2] - box[0], box[3] - box[1]) / 38;
    if (wider > 1) for (const n of nodes) if (n.wide) n.wide *= Math.min(wider, 3.2);
  }
  if (!drawn) throw new Error('These rules draw nothing yet.');
  const order = nodes.map((_, i) => i).filter((i) => nodes[i].shape);
  if (nodes.some((n) => n.c.z)) order.sort((a, b) => nodes[a].c.z - nodes[b].c.z || a - b);
  return { nodes, order, deepest, box, paper, letters: !!read.letters };
}
