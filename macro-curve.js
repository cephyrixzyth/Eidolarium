// Response curves for macro targets: an expression in x, the macro position
// from 0 to 1, whose result (clamped to 0 to 1) is then mapped across the
// target's from–to range. "x" is the straight line; "x*x" eases in, "1 - x"
// turns the knob around, "step(x, 0.5)" makes a switch, "sin(x * pi)" rises
// and falls back. Uses the shared bounded grammar, so it never runs code.

import { parseScalar } from './scalar-expression.js';

const variables = ['x', 'pi'];
const unary = {
  sin: Math.sin,
  cos: Math.cos,
  abs: Math.abs,
  sqrt: (n) => Math.sqrt(Math.max(0, n)),
  floor: Math.floor,
  fract: (n) => n - Math.floor(n),
  smooth: (n) => {
    const t = Math.min(1, Math.max(0, n));
    return t * t * (3 - 2 * t);
  },
};
const binary = {
  min: Math.min,
  max: Math.max,
  pow: (a, b) => {
    const v = Math.pow(Math.abs(a), b);
    return Number.isFinite(v) ? v : 0;
  },
  step: (x, edge) => (x >= edge ? 1 : 0),
};
const signatures = Object.fromEntries([
  ...Object.keys(unary).map((name) => [name, 1]),
  ...Object.keys(binary).map((name) => [name, 2]),
]);
const operations = {
  ...binary,
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => (Math.abs(b) < 1e-9 ? 0 : a / b),
};
export const CURVE_FUNCTIONS = Object.keys(signatures);
export const CURVE_MAX = 120;

function build(node) {
  const [op, left, right] = node;
  if (op === 'number') return () => left;
  if (op === 'pi') return () => Math.PI;
  if (op === 'x') return (x) => x;
  const a = build(left);
  if (op === 'neg') return (x) => -a(x);
  if (Object.hasOwn(unary, op)) {
    const fn = unary[op];
    return (x) => fn(a(x));
  }
  const b = build(right),
    fn = operations[op];
  return (x) => fn(a(x), b(x));
}

const compiled = new Map();
// Returns (x) => value in [0, 1], or throws with a readable message.
export function compileCurve(source) {
  if (typeof source !== 'string' || source.length > CURVE_MAX) throw new Error('Use a curve of up to ' + CURVE_MAX + ' characters.');
  const key = source.trim();
  if (compiled.has(key)) return compiled.get(key);
  const raw = build(parseScalar(key, variables, signatures));
  const fn = (x) => {
    const v = raw(x);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  };
  if (compiled.size >= 64) compiled.delete(compiled.keys().next().value);
  compiled.set(key, fn);
  return fn;
}

// A stored curve, or '' when it is empty, the plain line, or does not parse.
export function cleanCurve(source) {
  if (typeof source !== 'string') return '';
  const text = source.trim();
  if (!text || text === 'x' || text.length > CURVE_MAX) return '';
  try {
    compileCurve(text);
    return text;
  } catch {
    return '';
  }
}
