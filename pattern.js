// Patterns in time. A pattern answers "what sounds between b and e?", counted in
// cycles, with events { from, to, b, e, value }: the whole note, and the part asked for.
// Short notation: "bd [sn hh]*2 <c e>(3,8) ~ a? b@3 c!2 {a b c}%4".
const SMALL = 1e-7;
const snap = (t) => {
  const r = Math.round(t * 2520) / 2520; // thirds, fifths, sevenths and halves come out whole
  return Math.abs(r - t) < SMALL ? r : t;
};
const floor = (t) => Math.floor(t + SMALL);
/** A number from 0 to 1 that always is the same at the same time. */
export function chance(t, seed = 0) {
  const x = Math.sin((snap(t) + 1) * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export class Pattern {
  constructor(query) {
    this.ask = query;
  }
  query(b, e) {
    const out = [];
    for (let at = b, i = 0; at < e - SMALL && i < 512; i++) {
      const next = Math.min(e, floor(at) + 1);
      out.push(...this.ask(at, next));
      at = next;
    }
    return out;
  }
  /** Events that begin between b and e. */
  starts(b, e) {
    return this.query(b, e).filter((h) => h.from !== null && h.from >= b - SMALL && h.from < e - SMALL && Math.abs(h.b - h.from) < SMALL);
  }
  at(t) {
    return this.query(t, t + 1 / 4096).find((h) => h.b <= t + SMALL && h.e > t + SMALL)?.value;
  }
  map(f) {
    return new Pattern((b, e) => this.query(b, e).map((h) => ({ ...h, value: f(h.value, h) })));
  }
  keep(f) {
    return new Pattern((b, e) => this.query(b, e).filter((h) => f(h.value, h)));
  }
  /** Each event read together with what the other pattern holds where it begins. */
  with(other, f) {
    return new Pattern((b, e) =>
      this.query(b, e).flatMap((h) => {
        const v = other.at(h.from ?? h.b);
        return v === undefined ? [] : [{ ...h, value: f(h.value, v) }];
      }),
    );
  }
  /** Runs f with each value of a pattern of settings, while that value lasts. */
  by(setting, f) {
    if (!(setting instanceof Pattern)) return f(this, setting);
    return new Pattern((b, e) => setting.query(b, e).flatMap((h) => f(this, h.value).query(h.b, h.e)));
  }
  time(out, back) {
    // `out` turns asked time into this pattern's time, `back` the other way.
    return new Pattern((b, e) => this.query(snap(out(b)), snap(out(e))).map((h) => ({ value: h.value, from: h.from === null ? null : snap(back(h.from)), to: h.to === null ? null : snap(back(h.to)), b: snap(back(h.b)), e: snap(back(h.e)) })));
  }
  fast(k) {
    return this.by(k, (p, n) => (Number(n) > 0 ? p.time((t) => t * Math.min(256, n), (t) => t / Math.min(256, n)) : silence));
  }
  slow(k) {
    return this.by(k, (p, n) => (Number(n) > 0 ? p.fast(1 / n) : silence));
  }
  late(d) {
    return this.by(d, (p, n) => p.time((t) => t - n, (t) => t + Number(n)));
  }
  early(d) {
    return this.by(d, (p, n) => p.late(-n));
  }
  rev() {
    return new Pattern((b, e) => {
      const c = floor(b),
        turn = (t) => (t === null ? null : snap(2 * c + 1 - t));
      return this.query(turn(e), turn(b)).map((h) => ({ value: h.value, from: turn(h.to), to: turn(h.from), b: turn(h.e), e: turn(h.b) }));
    });
  }
  /** f only in some cycles. */
  when(test, f) {
    const other = f(this);
    return new Pattern((b, e) => (test(floor(b)) ? other : this).query(b, e));
  }
  struct(shape) {
    return new Pattern((b, e) =>
      shape.query(b, e).flatMap((h) => {
        if (!h.value || h.value === '~') return [];
        const v = this.at(h.from ?? h.b);
        return v === undefined ? [] : [{ ...h, value: v }];
      }),
    );
  }
  mask(shape) {
    return new Pattern((b, e) => this.query(b, e).filter((h) => Number(shape.at(h.from ?? h.b)) > 0));
  }
  euclid(k, n, turn = 0) {
    return this.by(k, (p, kk) => p.by(n, (q, nn) => q.by(turn, (r, tt) => r.struct(sequence(euclid(Number(kk), Number(nn), Number(tt)).map((on) => [1, on ? pure(1) : silence]))))));
  }
  ply(k) {
    return this.by(k, (p, n) => new Pattern((b, e) => p.query(b, e).flatMap((h) => split(h, Math.min(64, Math.max(1, Math.round(n)))))));
  }
  segment(k) {
    return this.by(k, (p, n) => p.struct(pure(1).fast(n)));
  }
}
const split = (h, n) => {
  if (h.from === null) return [h];
  const long = (h.to - h.from) / n,
    out = [];
  for (let i = 0; i < n; i++) {
    const from = snap(h.from + i * long),
      to = snap(from + long),
      [b, e] = [Math.max(from, h.b), Math.min(to, h.e)];
    if (e > b + SMALL) out.push({ value: h.value, from, to, b, e });
  }
  return out;
};
export const silence = new Pattern(() => []);
export const pure = (value) => new Pattern((b, e) => [{ from: floor(b), to: floor(b) + 1, b, e, value }]);
export const signal = (f) => new Pattern((b, e) => [{ from: null, to: null, b, e, value: f((b + e) / 2) }]);
export const stack = (...list) => new Pattern((b, e) => list.flatMap((p) => p.query(b, e)));
/** Parts of one cycle one after the other: [[weight, pattern], …]. */
export function sequence(parts) {
  const total = parts.reduce((s, [w]) => s + w, 0);
  if (!total) return silence;
  let at = 0;
  const places = parts.map(([w, p]) => [snap(at / total), snap((at += w) / total), p]);
  return new Pattern((b, e) => {
    const c = floor(b);
    return places.flatMap(([from, to, p]) => {
      const [x, y] = [Math.max(b, c + from), Math.min(e, c + to)];
      if (y <= x + SMALL) return [];
      const long = to - from,
        back = (t) => (t === null ? null : snap(c + from + (t - c) * long));
      return p.query(snap(c + (x - c - from) / long), snap(c + (y - c - from) / long)).map((h) => ({ value: h.value, from: back(h.from), to: back(h.to), b: back(h.b), e: back(h.e) }));
    });
  });
}
export const fastcat = (...list) => sequence(list.map((p) => [1, p]));
/** One pattern to a cycle, in turn; each goes on where it left off. */
export const slowcat = (...list) =>
  !list.length
    ? silence
    : new Pattern((b, e) => {
        const c = floor(b),
          n = list.length,
          i = ((c % n) + n) % n,
          shift = c - Math.floor(c / n);
        return list[i].query(b - shift, e - shift).map((h) => ({ value: h.value, from: h.from === null ? null : h.from + shift, to: h.to === null ? null : h.to + shift, b: h.b + shift, e: h.e + shift }));
      });
/** k hits spread as evenly as can be over n steps. */
export function euclid(k, n, turn = 0) {
  n = Math.min(256, Math.max(1, Math.round(n) || 1));
  const flip = k < 0;
  k = Math.min(n, Math.abs(Math.round(k) || 0));
  const out = Array.from({ length: n }, (_, i) => ((i * k) % n < k) !== flip);
  const by = ((Math.round(turn) % n) + n) % n;
  return [...out.slice(by), ...out.slice(0, by)];
}

// ── The short notation ──
const TOKEN = /\s+|([~-](?=[\s\]>},]|$))|(\.\.)|([A-Za-z0-9.#^'][A-Za-z0-9.#^':_-]*|-?[0-9.]+[0-9.:]*)|([[\]<>{}(),|*/!@?%_])/y;
export function readNotation(text, value = (word) => (word.trim() !== '' && !Number.isNaN(Number(word)) ? Number(word) : word)) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex,
      m = TOKEN.exec(text);
    if (!m) throw new Error('“' + text[at] + '” does not fit in "' + text + '".');
    if (m[1]) tokens.push({ rest: true });
    else if (m[2]) tokens.push({ sign: '..' });
    else if (m[3]) tokens.push({ word: m[3] });
    else if (m[4]) tokens.push({ sign: m[4] });
  }
  let i = 0,
    dice = 0;
  const sign = (s) => tokens[i]?.sign === s && ++i;
  const need = (s) => {
    if (!sign(s)) throw new Error('A “' + s + '” is missing in "' + text + '".');
  };
  // Steps up to a closing sign: a list of [weight, pattern].
  function steps(ends) {
    const out = [];
    while (i < tokens.length && !ends.includes(tokens[i].sign)) {
      if (sign('_')) {
        if (out.length) out.at(-1)[0]++;
        continue;
      }
      if (sign('..')) {
        const [a, b] = [out.at(-1)?.[1].at(0), Number(tokens[i++]?.word)];
        if (!Number.isInteger(a) || !Number.isInteger(b)) throw new Error('“..” stands between two whole numbers in "' + text + '".');
        for (let n = a; n !== b && out.length < 256; ) out.push([1, pure((n += Math.sign(b - a)))]);
        continue;
      }
      let p = atom(),
        weight = 1,
        times = 1;
      for (;;) {
        const now = p;
        if (sign('*')) p = now.fast(atom());
        else if (sign('/')) p = now.slow(atom());
        else if (sign('!')) times += tokens[i]?.word ? Math.min(64, Math.max(1, Math.round(Number(tokens[i++].word)) || 1)) - 1 : 1;
        else if (sign('@')) weight = Math.min(256, Math.max(0.01, Number(tokens[i++]?.word) || 1));
        else if (sign('?')) {
          const least = tokens[i]?.word && Number(tokens[i].word) <= 1 ? Number(tokens[i++].word) : 0.5,
            seed = ++dice;
          p = now.keep((_, h) => chance(h.from ?? h.b, seed) >= least);
        } else if (sign('(')) {
          const k = one(),
            n = (need(','), one()),
            turn = sign(',') ? one() : 0;
          need(')');
          p = now.euclid(k, n, turn);
        } else break;
      }
      for (let n = 0; n < times; n++) out.push([weight, p]);
      if (out.length > 1024) throw new Error('That is too long.');
    }
    return out;
  }
  const one = () => sequence(steps([',', ')']));
  // Parts beside each other with "," or one of them by chance with "|".
  function parts(end, make) {
    const all = [steps([',', '|', end])];
    let pick = false;
    while (tokens[i]?.sign === ',' || tokens[i]?.sign === '|') {
      pick = tokens[i++].sign === '|';
      all.push(steps([',', '|', end]));
    }
    if (end) need(end);
    const made = all.map(make);
    if (made.length === 1) return made[0];
    if (!pick) return stack(...made);
    const seed = ++dice;
    return new Pattern((b, e) => made[Math.floor(chance(floor(b), seed) * made.length)].query(b, e));
  }
  const inTurn = (list) => slowcat(...list.flatMap(([w, p]) => Array(Math.max(1, Math.round(w))).fill(p)));
  function atom() {
    const t = tokens[i++];
    if (!t) throw new Error('Something is missing at the end of "' + text + '".');
    if (t.rest) return silence;
    if (t.word !== undefined) return pure(value(t.word));
    if (t.sign === '[') return parts(']', sequence);
    if (t.sign === '<') return parts('>', inTurn);
    if (t.sign === '{') {
      let size = 0;
      const from = i;
      const lists = [];
      parts('}', (l) => (lists.push(l), silence));
      if (sign('%')) size = Number(tokens[i++]?.word) || 0;
      if (i === from) return silence;
      size ||= lists[0].length;
      return stack(...lists.map((l) => (l.length ? sequence(l).fast(size / l.length) : silence)));
    }
    throw new Error('“' + t.sign + '” does not fit there in "' + text + '".');
  }
  const out = parts('', sequence);
  if (i < tokens.length) throw new Error('“' + (tokens[i].sign || tokens[i].word) + '” does not fit there in "' + text + '".');
  return out;
}
