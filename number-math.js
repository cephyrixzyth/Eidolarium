// Number fields that take maths: "40+40", "3*2.5", "(6-1)/2". A leading
// operator works on the current value: "*2" doubles it, "/2" halves it, "+-40"
// takes 40 off. Only numbers, + - * / and brackets are read; anything else
// returns null and the field keeps its old value.
export function evaluateNumber(text, current = 0) {
  let source = String(text).trim().replace(/,/g, '.');
  if (!source) return null;
  if (/^[*/]/.test(source) || /^\+/.test(source)) source = '(' + current + ')' + source;
  if (!/^[\d.+\-*/()\s eE]*$/.test(source)) return null;
  let i = 0;
  const peek = () => {
    while (source[i] === ' ') i++;
    return source[i];
  };
  function primary() {
    const c = peek();
    if (c === '(') {
      i++;
      const v = sum();
      if (peek() !== ')') throw new Error();
      i++;
      return v;
    }
    if (c === '-') {
      i++;
      return -primary();
    }
    if (c === '+') {
      i++;
      return primary();
    }
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(source.slice(i));
    if (!m) throw new Error();
    i += m[0].length;
    return Number(m[0]);
  }
  function product() {
    let v = primary();
    for (let c = peek(); c === '*' || c === '/'; c = peek()) {
      i++;
      v = c === '*' ? v * primary() : v / primary();
    }
    return v;
  }
  function sum() {
    let v = product();
    for (let c = peek(); c === '+' || c === '-'; c = peek()) {
      i++;
      v = c === '+' ? v + product() : v - product();
    }
    return v;
  }
  try {
    const v = sum();
    if (peek() !== undefined) return null;
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

// Wheel steps on a focused maths field; Shift steps a tenth as far.
export function wheelStep(value, deltaY, step, fine) {
  const s = fine ? step / 10 : step;
  return value + (deltaY < 0 ? s : -s);
}
