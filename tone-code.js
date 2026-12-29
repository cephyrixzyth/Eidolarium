// Music written as code: s("bd [sn hh]*2"), note("c3 e3 g3").sound("sawtooth").lpf(800).
// The code is read word by word here and never run as JavaScript, so a show from
// somebody else can hold it safely.
import { Pattern, chance, fastcat, pure, readNotation, signal, silence, slowcat, stack, sequence } from './pattern.js';

const TOKEN = /(\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)|('(?:[^'\\]|\\.)*')|(\d+\.?\d*|\.\d+)|(_?\$(?=\s*:)|[A-Za-z_][\w]*)|(=>|[().,:=+\-*/;[\]])/y;
function tokensOf(code) {
  const out = [];
  TOKEN.lastIndex = 0;
  let line = 1,
    fresh = true;
  while (TOKEN.lastIndex < code.length) {
    const at = TOKEN.lastIndex,
      m = TOKEN.exec(code);
    if (!m) throw Object.assign(new Error('Line ' + line + ': “' + code[at] + '” is not understood.'), { line });
    const t = { line, fresh };
    if (m[1]) {
      line += m[1].split('\n').length - 1;
      fresh ||= m[1].includes('\n');
      continue;
    }
    if (m[2]) Object.assign(t, { type: 'pattern', value: m[2].slice(1, -1) });
    else if (m[3]) Object.assign(t, { type: 'text', value: m[3].slice(1, -1) });
    else if (m[4]) Object.assign(t, { type: 'number', value: Number(m[4]) });
    else if (m[5]) Object.assign(t, { type: 'name', value: m[5] });
    else Object.assign(t, { type: 'sign', value: m[6] });
    line += m[0].split('\n').length - 1;
    out.push(t);
    fresh = false;
  }
  return out;
}
// Reads the code into statements: { label, name, tree }.
function parse(code) {
  const tokens = tokensOf(code);
  let i = 0,
    depth = 0;
  const fail = (what, t = tokens[i] || tokens.at(-1)) => {
    throw Object.assign(new Error('Line ' + (t?.line || 1) + ': ' + what), { line: t?.line || 1 });
  };
  const is = (value, k = i) => tokens[k]?.type === 'sign' && tokens[k].value === value;
  const sign = (value) => is(value) && ++i;
  const need = (value) => sign(value) || fail('a “' + value + '” is missing.');
  const list = (end) => {
    const out = [];
    depth++;
    while (!is(end)) {
      if (i >= tokens.length) fail('a “' + end + '” is missing.');
      out.push(expression());
      if (!sign(',')) break;
    }
    need(end);
    depth--;
    return out;
  };
  function first() {
    const t = tokens[i++];
    if (!t) fail('the code stops too early.');
    const line = t.line;
    if (t.type === 'number' || t.type === 'text' || t.type === 'pattern') return { is: t.type, value: t.value, line };
    if (t.type === 'name') {
      if (sign('=>')) return { is: 'way', name: t.value, body: expression(), line };
      if (sign('(')) return { is: 'call', name: t.value, args: list(')'), line };
      return { is: 'name', name: t.value, line };
    }
    if (t.value === '-') return { is: 'math', op: '-', a: { is: 'number', value: 0 }, b: chained(), line };
    if (t.value === '[') return { is: 'list', items: list(']'), line };
    if (t.value === '(') {
      if (tokens[i]?.type === 'name' && is(')', i + 1) && is('=>', i + 2)) {
        const name = tokens[i].value;
        i += 3;
        return { is: 'way', name, body: expression(), line };
      }
      depth++;
      const inside = expression();
      need(')');
      depth--;
      return inside;
    }
    return fail('“' + t.value + '” does not fit there.', t);
  }
  function chained() {
    let left = first();
    while (is('.')) {
      i++;
      const t = tokens[i++];
      if (t?.type !== 'name') fail('a name must follow the “.”');
      left = { is: 'call', on: left, name: t.value, args: sign('(') ? list(')') : [], line: t.line };
    }
    return left;
  }
  const math = (signs, next) => () => {
    let a = next();
    // A line that starts with "-" is a new statement, unless brackets are open.
    while (signs.some((s) => is(s)) && (depth || !tokens[i].fresh)) {
      const op = tokens[i++];
      a = { is: 'math', op: op.value, a, b: next(), line: op.line };
    }
    return a;
  };
  const expression = math(['+', '-'], math(['*', '/'], chained));
  const out = [];
  while (i < tokens.length) {
    if (sign(';')) continue;
    const t = tokens[i];
    if (!t.fresh && out.length && !is(';', i - 1)) fail('“' + t.value + '” does not fit there.');
    if (t.type === 'name' && ['const', 'let', 'var'].includes(t.value)) {
      const name = tokens[i + 1]?.value;
      i += 2;
      need('=');
      out.push({ name, tree: expression(), line: t.line });
    } else if (t.type === 'name' && is(':', i + 1)) {
      i += 2;
      out.push({ label: t.value, tree: expression(), line: t.line });
    } else out.push({ tree: expression(), line: t.line });
  }
  return out;
}

// ── Notes, scales and chords ──
const LETTERS = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
/** "c#4", "eb", "F" or a number, as a MIDI note. Without an octave it is the third. */
export function noteNumber(v, octave = 3) {
  if (typeof v === 'number') return v;
  const m = /^([a-g])([#bs]*)(-?\d)?$/i.exec(v);
  if (!m) return null;
  const bend = [...m[2]].reduce((s, c) => s + (c === 'b' ? -1 : 1), 0);
  return LETTERS[m[1].toLowerCase()] + bend + 12 * (Number(m[3] ?? octave) + 1);
}
const SCALE_STEPS = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10], locrian: [0, 1, 3, 5, 6, 8, 10], harmonicminor: [0, 2, 3, 5, 7, 8, 11], melodicminor: [0, 2, 3, 5, 7, 9, 11],
  majorpentatonic: [0, 2, 4, 7, 9], minorpentatonic: [0, 3, 5, 7, 10], pentatonic: [0, 2, 4, 7, 9], blues: [0, 3, 5, 6, 7, 10], minorblues: [0, 3, 5, 6, 7, 10], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  wholetone: [0, 2, 4, 6, 8, 10], hijaz: [0, 1, 4, 5, 7, 8, 10], hungarianminor: [0, 2, 3, 6, 7, 8, 11], hirajoshi: [0, 2, 3, 7, 8], insen: [0, 1, 5, 7, 10],
};
SCALE_STEPS.ionian = SCALE_STEPS.major;
SCALE_STEPS.aeolian = SCALE_STEPS.minor;
function readScale(text) {
  const m = /^([a-gA-G][#bs]?-?\d?)[:\s_]+(.+)$/.exec(String(text));
  const steps = m && SCALE_STEPS[m[2].toLowerCase().replace(/[^a-z]/g, '')];
  if (!steps) throw new Error('There is no scale “' + text + '”. Write it as "C:minor".');
  return { root: noteNumber(m[1]), steps };
}
const inScale = (n, { root, steps }) => root + steps[((Math.round(n) % steps.length) + steps.length) % steps.length] + 12 * Math.floor(Math.round(n) / steps.length);
const CHORDS = { '': [0, 4, 7], M: [0, 4, 7], m: [0, 3, 7], '-': [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], '-7': [0, 3, 7, 10], maj7: [0, 4, 7, 11], M7: [0, 4, 7, 11], '^7': [0, 4, 7, 11], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 9: [0, 4, 7, 10, 14], m9: [0, 3, 7, 10, 14], maj9: [0, 4, 7, 11, 14], sus2: [0, 2, 7], sus4: [0, 5, 7], sus: [0, 5, 7], dim: [0, 3, 6], o: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], aug: [0, 4, 8], '+': [0, 4, 8], add9: [0, 4, 7, 14], 5: [0, 7] };
export function chordNotes(name) {
  const m = /^([A-G][#b]?)(.*)$/.exec(String(name));
  if (!m || !Object.hasOwn(CHORDS, m[2])) throw new Error('There is no chord “' + name + '”.');
  const root = noteNumber(m[1]);
  // Kept close together around middle C, so that chords do not jump about.
  return CHORDS[m[2]].map((s) => root + s).map((n) => (n > 65 ? n - 12 : n < 52 ? n + 12 : n)).sort((a, b) => a - b);
}

// ── What can be written ──
const pat = (v) => (v instanceof Pattern ? v : typeof v === 'string' ? readNotation(v) : pure(v));
const same = (v) => v;
const way = (f) => (typeof f === 'function' ? f : same);
const isMap = (v) => v !== null && typeof v === 'object';
const bag = (key, change = same) => (v) => (isMap(v) ? v : { [key]: change(v) });
const soundOf = (word) => {
  const [s, n, gain] = String(word).split(':');
  return { s, ...(n !== undefined && n !== '' && { n: Number(n) || 0 }), ...(gain && { gain: Number(gain) || 0 }) };
};
const KEYS = {
  gain: 'gain', velocity: 'velocity', postgain: 'gain', pan: 'pan', lpf: 'lpf', cutoff: 'lpf', lp: 'lpf', ctf: 'lpf', lpq: 'lpq', resonance: 'lpq', hpf: 'hpf', hcutoff: 'hpf', hp: 'hpf', hpq: 'hpq', bpf: 'bpf', bpq: 'bpq',
  attack: 'attack', att: 'attack', decay: 'decay', dec: 'decay', sustain: 'sustain', sus: 'sustain', release: 'release', rel: 'release', lpenv: 'lpenv', lpa: 'lpa', lpattack: 'lpa', lpd: 'lpd', lpdecay: 'lpd',
  room: 'room', size: 'size', roomsize: 'size', delay: 'delay', delaytime: 'delaytime', delayfeedback: 'delayfeedback', shape: 'shape', distort: 'shape', crush: 'crush', coarse: 'coarse', detune: 'detune', fm: 'fm', fmi: 'fm', fmh: 'fmh',
  speed: 'speed', begin: 'begin', end: 'end', legato: 'clip', clip: 'clip', color: 'color', colour: 'color', hue: 'hue', vib: 'vib', vibmod: 'vibmod', octave: 'octave', penv: 'penv', pdecay: 'pdecay', noise: 'noise', bank: 'bank', orbit: 'orbit', channel: 'channel',
};
const asNumbers = (v) => (isMap(v) ? v.note ?? v.n ?? 0 : typeof v === 'number' ? v : noteNumber(v) ?? 0);
const calc = (f) => (p, x) =>
  p.with(pat(x), (a, b) => {
    if (!isMap(a)) return f(asNumbers(a), asNumbers(b));
    const key = a.note !== undefined ? 'note' : a.n !== undefined ? 'n' : null;
    return key ? { ...a, [key]: f(a[key], asNumbers(b)) } : a;
  });
const often = (share) => (p, f) => stack(p.keep((_, h) => chance(h.from ?? h.b, 77) >= share), way(f)(p.keep((_, h) => chance(h.from ?? h.b, 77) < share)));
const cycle = (n) => (c, k = 0) => ((c % n) + n) % n === k;
const count = (v, most = 64) => Math.min(most, Math.max(1, Math.round(typeof v === 'number' ? v : Number(v?.at?.(0))) || 1));
const METHODS = {
  s: (p, x) => (x === undefined ? p.map((v) => (isMap(v) ? v : soundOf(v))) : p.with(pat(x), (a, b) => ({ ...(isMap(a) ? a : { note: noteNumber(a) }), ...soundOf(b) }))),
  note: (p, x) => (x === undefined ? p.map((v) => (isMap(v) ? { ...v, note: v.note ?? v.n } : { note: noteNumber(v) })) : p.with(pat(x), (a, b) => ({ ...(isMap(a) ? a : {}), note: noteNumber(b) }))),
  n: (p, x) => (x === undefined ? p.map(bag('n', Number)) : p.with(pat(x), (a, b) => ({ ...(isMap(a) ? a : {}), n: Number(b) }))),
  scale: (p, x) =>
    p.with(pat(x), (a, b) => {
      const s = readScale(b);
      return isMap(a) ? (a.n === undefined ? a : { ...a, n: undefined, note: inScale(a.n, s) }) : inScale(asNumbers(a), s);
    }),
  voicing: same,
  fast: (p, k) => p.fast(pat(k)),
  slow: (p, k) => p.slow(pat(k)),
  early: (p, d) => p.early(pat(d)),
  late: (p, d) => p.late(pat(d)),
  rev: (p) => p.rev(),
  palindrome: (p) => p.when((c) => c % 2 !== 0, (q) => q.rev()),
  ply: (p, k) => p.ply(pat(k)),
  segment: (p, k) => p.segment(pat(k)),
  euclid: (p, k, n, r = 0) => p.euclid(pat(k), pat(n), pat(r)),
  struct: (p, s) => p.struct(pat(s)),
  mask: (p, s) => p.mask(pat(s)),
  iter: (p, n) => slowcat(...Array.from({ length: count(n) }, (_, i) => p.early(i / count(n)))),
  every: (p, n, f) => p.when((c) => cycle(count(n))(c), way(f)),
  firstOf: (p, n, f) => p.when((c) => cycle(count(n))(c), way(f)),
  lastOf: (p, n, f) => p.when((c) => cycle(count(n))(c, count(n) - 1), way(f)),
  when: (p, test, f) => {
    const t = pat(test);
    return p.when((c) => Number(t.at(c)) > 0, way(f));
  },
  chunk: (p, n, f) => {
    const parts = count(n),
      other = way(f)(p);
    const here = (h, c) => Math.floor((((h.from ?? h.b) % 1) + 1) % 1 * parts + 1e-6) === ((c % parts) + parts) % parts;
    return stack(p.keep((_, h) => !here(h, Math.floor((h.from ?? h.b) + 1e-6))), other.keep((_, h) => here(h, Math.floor((h.from ?? h.b) + 1e-6))));
  },
  off: (p, d, f) => stack(p, way(f)(p.late(pat(d)))),
  superimpose: (p, ...fs) => stack(p, ...fs.map((f) => way(f)(p))),
  layer: (p, ...fs) => stack(...fs.map((f) => way(f)(p))),
  jux: (p, f) => stack(p.map((v) => ({ ...bag('note', noteNumber)(v), pan: 0 })), way(f)(p).map((v) => ({ ...bag('note', noteNumber)(v), pan: 1 }))),
  echo: (p, n, t = 0.125, less = 0.6) => stack(...Array.from({ length: count(n, 16) }, (_, i) => p.late(i * Number(t)).map((v) => (i && isMap(v) ? { ...v, gain: (v.gain ?? 1) * less ** i } : v)))),
  sometimes: often(0.5),
  often: often(0.75),
  rarely: often(0.25),
  almostAlways: often(0.9),
  almostNever: often(0.1),
  sometimesBy: (p, share, f) => often(Number(share) || 0)(p, f),
  degrade: (p) => p.keep((_, h) => chance(h.from ?? h.b, 5) >= 0.5),
  degradeBy: (p, x) => p.keep((_, h) => chance(h.from ?? h.b, 5) >= Number(x)),
  add: calc((a, b) => a + b),
  sub: calc((a, b) => a - b),
  mul: calc((a, b) => a * b),
  div: calc((a, b) => (b ? a / b : 0)),
  transpose: calc((a, b) => a + b),
  range: (p, low, high) => p.map((v) => Number(low) + (Number(high) - Number(low)) * Number(v)),
  round: (p) => p.map((v) => Math.round(Number(v))),
  floor: (p) => p.map((v) => Math.floor(Number(v))),
  adsr: (p, x) => p.with(pat(x), (v, w) => {
    const [attack = 0.01, decay = 0.1, sustain = 0.6, release = 0.1] = String(w).split(':').map(Number);
    return { ...bag('note', noteNumber)(v), attack, decay, sustain, release };
  }),
};
METHODS.sound = METHODS.s;
METHODS.trans = METHODS.transpose;
METHODS.cpm = (p) => p;
for (const [name, key] of Object.entries(KEYS)) METHODS[name] = (p, x = 0.5) => p.with(pat(x), (v, w) => ({ ...bag('note', noteNumber)(v), [key]: w }));

const wave = (f) => signal((t) => f(((t % 1) + 1) % 1));
const NAMES = {
  sine: wave((t) => 0.5 + 0.5 * Math.sin(2 * Math.PI * t)),
  cosine: wave((t) => 0.5 + 0.5 * Math.cos(2 * Math.PI * t)),
  saw: wave((t) => t),
  isaw: wave((t) => 1 - t),
  tri: wave((t) => 1 - Math.abs(1 - 2 * t)),
  square: wave((t) => (t < 0.5 ? 0 : 1)),
  rand: signal((t) => chance(Math.round(t * 1024) / 1024, 3)),
  perlin: signal((t) => {
    const [i, f] = [Math.floor(t), t - Math.floor(t)];
    return chance(i, 9) + (chance(i + 1, 9) - chance(i, 9)) * f * f * (3 - 2 * f);
  }),
  silence,
  true: 1,
  false: 0,
};
const FUNCTIONS = {
  s: (x) => METHODS.s(pat(x)),
  note: (x) => METHODS.note(pat(x)),
  n: (x) => METHODS.n(pat(x)),
  freq: (x) => pat(x).map((v) => ({ note: 69 + 12 * Math.log2(Math.max(1, Number(v)) / 440) })),
  chord: (x) => new Pattern((b, e) => pat(x).query(b, e).flatMap((h) => chordNotes(h.value).map((note) => ({ ...h, value: { note } })))),
  stack: (...l) => stack(...l.map(pat)),
  cat: (...l) => slowcat(...l.map(pat)),
  seq: (...l) => fastcat(...l.map(pat)),
  timecat: (...l) => sequence(l.map((x) => (Array.isArray(x) ? [Number(x[0]) || 1, pat(x[1])] : [1, pat(x)]))),
  arrange: (...l) => slowcat(...l.flatMap((x) => (Array.isArray(x) ? Array.from({ length: count(x[0], 256) }, () => pat(x[1])) : [pat(x)]))),
  mini: pat,
  run: (n) => sequence(Array.from({ length: count(n, 256) }, (_, i) => [1, pure(i)])),
  irand: (n) => signal((t) => Math.floor(chance(Math.round(t * 1024) / 1024, 3) * count(n, 1024))),
  choose: (...l) => signal((t) => l[Math.floor(chance(Math.round(t * 1024) / 1024, 21) * l.length)]),
};
Object.assign(FUNCTIONS, { sound: FUNCTIONS.s, slowcat: FUNCTIONS.cat, sequence: FUNCTIONS.seq, fastcat: FUNCTIONS.seq, stepcat: FUNCTIONS.timecat });
for (const name of ['fast', 'slow', 'early', 'late', 'add', 'sub', 'mul', 'transpose', 'ply', 'rev', 'gain', 'pan', 'lpf', 'hpf', 'room', 'delay', 'every', 'struct', 'mask', 'jux', 'off', 'segment', 'iter', 'degradeBy', 'shape', 'crush'])
  // rev and fast(2) can also stand where a way of changing is asked for.
  FUNCTIONS[name] ||= (...args) => (p) => METHODS[name](p, ...args);

/** Reads the code: { pattern, voices, cps } or an error that names the line. */
export function readToneCode(code) {
  if (typeof code !== 'string' || code.length > 20000) throw new Error('The code is too long.');
  const names = new Map();
  let cps = null;
  const tempo = { setcps: (v) => v, setCps: (v) => v, setcpm: (v) => v / 60, setCpm: (v) => v / 60 };
  let work = 0;
  function run(t, here) {
    if (++work > 20000) throw new Error('The code does too much.');
    const fail = (what) => {
      throw Object.assign(new Error('Line ' + t.line + ': ' + what), { line: t.line });
    };
    try {
      switch (t.is) {
        case 'number':
        case 'text':
          return t.value;
        case 'pattern':
          return readNotation(t.value);
        case 'list':
          return t.items.map((x) => run(x, here));
        case 'way':
          return (p) => pat(run(t.body, new Map([...here, [t.name, p]])));
        case 'name': {
          if (here.has(t.name)) return here.get(t.name);
          if (names.has(t.name)) return names.get(t.name);
          if (Object.hasOwn(NAMES, t.name)) return NAMES[t.name];
          if (t.name === 'rev' || t.name === 'palindrome' || t.name === 'degrade') return (p) => METHODS[t.name](p);
          return fail('“' + t.name + '” is not known.');
        }
        case 'math': {
          const [a, b] = [run(t.a, here), run(t.b, here)];
          if (a instanceof Pattern || b instanceof Pattern) return METHODS[{ '+': 'add', '-': 'sub', '*': 'mul', '/': 'div' }[t.op]](pat(a), b);
          return t.op === '+' ? a + b : t.op === '-' ? a - b : t.op === '*' ? a * b : b ? a / b : 0;
        }
        case 'call': {
          const args = t.args.map((x) => run(x, here));
          if (t.on) {
            const on = run(t.on, here);
            if (typeof on === 'function' && Object.hasOwn(METHODS, t.name)) return (p) => METHODS[t.name](on(p), ...args);
            if (!Object.hasOwn(METHODS, t.name)) return fail('there is no “.' + t.name + '”.');
            return METHODS[t.name](pat(on), ...args);
          }
          if (Object.hasOwn(tempo, t.name)) {
            const v = tempo[t.name](Number(args[0]));
            if (!(v > 0.02 && v < 8)) fail('that tempo is out of reach.');
            cps = v;
            return silence;
          }
          if (Object.hasOwn(FUNCTIONS, t.name)) return FUNCTIONS[t.name](...args);
          if (typeof names.get(t.name) === 'function') return names.get(t.name)(pat(args[0]));
          return fail('there is no “' + t.name + '()”.');
        }
        default:
          return fail('that is not understood.');
      }
    } catch (e) {
      if (e.line) throw e;
      return fail(e.message);
    }
  }
  const voices = [];
  let loose = null;
  for (const s of parse(code)) {
    const v = run(s.tree, new Map());
    // Mistakes inside a pattern (a scale that is not there) show only when it is asked.
    try {
      if (v instanceof Pattern) for (let c = 0; c < 4; c++) v.query(c, c + 1);
    } catch (e) {
      throw Object.assign(new Error('Line ' + s.line + ': ' + e.message), { line: s.line });
    }
    if (s.name) names.set(s.name, v);
    else if (s.label) {
      if (!s.label.startsWith('_')) voices.push(pat(v));
    } else if (v !== silence && (v instanceof Pattern || typeof v === 'string')) loose = pat(v);
  }
  if (!voices.length && loose) voices.push(loose);
  const pattern = stack(...voices);
  return { pattern, voices: voices.length, cps };
}
/** What sounds between two moments: { at, long, value } in cycles, value ready for the instruments. */
export function eventsBetween(pattern, b, e, most = 256) {
  return pattern.starts(b, e).slice(0, most).flatMap((h) => {
    const v = isMap(h.value) ? h.value : typeof h.value === 'number' || noteNumber(h.value) !== null ? { note: noteNumber(h.value) } : soundOf(h.value);
    return v.s === undefined && v.note === undefined && v.n === undefined ? [] : [{ at: h.from, long: h.to - h.from, value: v }];
  });
}
export const EXAMPLES = [
  ['Four on the floor', '$: s("bd*4, [~ cp]*2, hh*8").gain("1 .7 .9 .7")\n$: note("<c2 c2 eb2 f2>*8").sound("sawtooth")\n  .lpf(sine.range(200, 1800).slow(4)).lpq(8).decay(.15).sustain(0)'],
  ['Broken beat', 's("bd(5,8), ~ sn ~ [sn hh], hh*<8 12 16>?")\n  .every(4, x => x.fast(2)).room(.2)'],
  ['Bells in a scale', 'n("0 [2 4] <7 5> [~ 9]").scale("<C4:minor Eb4:major>/2")\n  .sound("sine").fm(3).fmh(2.01).decay(.6).sustain(0)\n  .off(1/8, x => x.transpose(12).gain(.4)).delay(.4).room(.5)'],
  ['Chords and bass', '$: chord("<Cm7 Fm7 Bb7 Ebmaj7>").sound("supersaw").lpf(900).attack(.3).release(.6).gain(.35).room(.6)\n$: note("<c2 f2 bb1 eb2>").struct("x ~ x [~ x]").sound("triangle")\n$: s("bd ~ ~ bd ~ ~ bd ~, hh*8, ~ ~ rim ~").gain(.7)'],
  ['Slow air', 'note("<[c4,g4] [eb4,bb4] [f4,c5] [d4,a4]>/2").sound("sine")\n  .fm(sine.range(.2, 2).slow(8)).attack(2).release(3).gain(.4).pan(sine.slow(5)).room(.9)'],
];
