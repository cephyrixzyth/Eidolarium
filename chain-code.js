// Short chained code for live coding: osc(10).rotate(0.2).kaleid(5).out()
// becomes an ISF shader, so it plays, exports and takes controls like any other
// shader layer. The functions carry the names live coders know from video
// synthesisers and Hydra; everything here, the parser and the picture code, is
// Eidolarium's own. The text is parsed, never run as a program.

const MAX_TEXT = 20000;
const MAX_COST = 400;

// Every step: kind, then [name, default] for each value. A default of null
// means a picture (another chain), which must be given.
//   source: vec4 from uv     move: uv from uv     tint: vec4 from vec4
//   mix: vec4 from two pictures     bend: uv from uv and a second picture
const S = {
  osc: ['source', [['bands', 10], ['speed', 0.1], ['spread', 0]], 'vec3 at=uv.x*bands+vec3(-1.0,0.0,1.0)*spread+TIME*speed;return vec4(0.5-0.5*cos(6.28318*at),1.0);'],
  noise: ['source', [['size', 10], ['speed', 0.1]], 'return vec4(vec3(0.5+0.5*chNoise(vec3((uv-0.5)*chRatio()*size,TIME*speed))),1.0);'],
  voronoi: ['source', [['size', 5], ['speed', 0.3], ['blend', 0.3]], 'return chCells(uv,size,speed,blend);'],
  shape: ['source', [['sides', 3], ['radius', 0.3], ['soft', 0.01]], 'vec2 p=(uv-0.5)*chRatio()*2.0;float n=max(3.0,floor(sides+0.5)),part=6.28318/n,a=atan(p.x,p.y)+3.14159;float d=cos(floor(0.5+a/part)*part-a)*length(p);return vec4(vec3(1.0-smoothstep(radius,radius+max(soft,0.0005),d)),1.0);'],
  gradient: ['source', [['speed', 0]], 'return vec4(uv,0.5+0.5*sin(TIME*speed),1.0);'],
  solid: ['source', [['r', 0], ['g', 0], ['b', 0], ['a', 1]], 'return vec4(r,g,b,a);'],
  spectrum: ['source', [['gain', 1]], 'float v=texture(eidolariumSpectrum,vec2(clamp(uv.x,0.01,0.99),0.5)).r*gain;return vec4(vec3(1.0-smoothstep(v,v+0.01,uv.y)),1.0);'],

  rotate: ['move', [['turn', 0.1], ['speed', 0]], 'float a=6.28318*(turn+TIME*speed);vec2 r=chRatio(),p=(uv-0.5)*r;return mat2(cos(a),-sin(a),sin(a),cos(a))*p/r+0.5;'],
  scale: ['move', [['amount', 1.5], ['x', 1], ['y', 1]], 'return (uv-0.5)/chSafe(amount*vec2(x,y))+0.5;'],
  pixelate: ['move', [['x', 20], ['y', 20]], 'vec2 n=max(vec2(x,y),1.0);return (floor(uv*n)+0.5)/n;'],
  repeat: ['move', [['x', 3], ['y', 3], ['shiftX', 0], ['shiftY', 0]], 'vec2 p=uv*vec2(x,y);p+=vec2(step(1.0,mod(p.y,2.0))*shiftX,step(1.0,mod(p.x,2.0))*shiftY);return fract(p);'],
  kaleid: ['move', [['sides', 4]], 'vec2 r=chRatio(),p=(uv-0.5)*r;float part=6.28318/max(1.0,sides),a=mod(atan(p.y,p.x),part);a=abs(a-part*0.5);return length(p)*vec2(cos(a),sin(a))/r+0.5;'],
  scroll: ['move', [['x', 0.1], ['y', 0], ['speedX', 0], ['speedY', 0]], 'return fract(uv+vec2(x,y)+TIME*vec2(speedX,speedY));'],
  scrollX: ['move', [['x', 0.5], ['speed', 0]], 'return vec2(fract(uv.x+x+TIME*speed),uv.y);'],
  scrollY: ['move', [['y', 0.5], ['speed', 0]], 'return vec2(uv.x,fract(uv.y+y+TIME*speed));'],
  mirror: ['move', [], 'return vec2(0.5-abs(uv.x-0.5),uv.y);'],
  swirl: ['move', [['amount', 0.3], ['radius', 0.7]], 'vec2 r=chRatio(),p=(uv-0.5)*r;float k=max(0.0,1.0-length(p)/max(radius,0.001)),a=6.28318*amount*k*k;return mat2(cos(a),-sin(a),sin(a),cos(a))*p/r+0.5;'],

  color: ['tint', [['r', 1], ['g', 1], ['b', 1]], 'return vec4(c.rgb*vec3(r,g,b),c.a);'],
  brightness: ['tint', [['amount', 0.4]], 'return vec4(c.rgb+amount,c.a);'],
  contrast: ['tint', [['amount', 1.6]], 'return vec4((c.rgb-0.5)*amount+0.5,c.a);'],
  saturate: ['tint', [['amount', 2]], 'return vec4(mix(vec3(chLuma(c.rgb)),c.rgb,amount),c.a);'],
  hue: ['tint', [['turn', 0.4]], 'float a=6.28318*turn;vec3 k=vec3(0.57735);return vec4(c.rgb*cos(a)+cross(k,c.rgb)*sin(a)+k*dot(k,c.rgb)*(1.0-cos(a)),c.a);'],
  invert: ['tint', [['amount', 1]], 'return vec4(mix(c.rgb,1.0-c.rgb,amount),c.a);'],
  posterize: ['tint', [['steps', 3], ['gamma', 0.6]], 'float g=max(gamma,0.01),n=max(steps,1.0);return vec4(pow((floor(pow(max(c.rgb,0.0),vec3(g))*n)+0.5)/n,vec3(1.0/g)),c.a);'],
  thresh: ['tint', [['level', 0.5], ['soft', 0.04]], 'return vec4(vec3(smoothstep(level-soft-0.0005,level+soft+0.0005,chLuma(c.rgb))),c.a);'],
  luma: ['tint', [['level', 0.5], ['soft', 0.1]], 'float k=smoothstep(level-soft-0.0005,level+soft+0.0005,chLuma(c.rgb));return vec4(c.rgb*k,c.a*k);'],
  palette: ['tint', [['shift', 0], ['cycles', 1]], 'return vec4(0.5+0.5*cos(6.28318*(chLuma(c.rgb)*cycles+shift+vec3(0.0,0.33,0.67))),c.a);'],

  add: ['mix', [['with', null], ['amount', 1]], 'return vec4(c.rgb+o.rgb*amount,max(c.a,o.a*clamp(amount,0.0,1.0)));'],
  sub: ['mix', [['with', null], ['amount', 1]], 'return vec4(c.rgb-o.rgb*amount,c.a);'],
  mult: ['mix', [['with', null], ['amount', 1]], 'return vec4(c.rgb*mix(vec3(1.0),o.rgb,amount),c.a);'],
  blend: ['mix', [['with', null], ['amount', 0.5]], 'return mix(c,o,amount);'],
  diff: ['mix', [['with', null]], 'return vec4(abs(c.rgb-o.rgb),max(c.a,o.a));'],
  layer: ['mix', [['with', null]], 'return vec4(mix(c.rgb,o.a>0.0?o.rgb/o.a:vec3(0.0),clamp(o.a,0.0,1.0)),max(c.a,o.a));'],
  mask: ['mix', [['with', null]], 'float k=clamp(chLuma(o.rgb)*o.a,0.0,1.0);return vec4(c.rgb*k,c.a*k);'],

  modulate: ['bend', [['with', null], ['amount', 0.1]], 'return uv+(o.rg-0.5)*amount;'],
  modulateScale: ['bend', [['with', null], ['amount', 1], ['base', 1]], 'return (uv-0.5)/chSafe(vec2(base+amount*o.r))+0.5;'],
  modulateRotate: ['bend', [['with', null], ['amount', 0.2], ['base', 0]], 'float a=6.28318*(base+amount*o.r);vec2 r=chRatio(),p=(uv-0.5)*r;return mat2(cos(a),-sin(a),sin(a),cos(a))*p/r+0.5;'],
  modulatePixelate: ['bend', [['with', null], ['amount', 10], ['base', 3]], 'vec2 n=max(vec2(base+amount*o.r),1.0);return (floor(uv*n)+0.5)/n;'],
  modulateKaleid: ['bend', [['with', null], ['sides', 4]], 'vec2 r=chRatio(),p=(uv-0.5)*r;float part=6.28318/max(1.0,sides),a=mod(atan(p.y,p.x),part);a=abs(a-part*0.5);return (o.r+length(p))*vec2(cos(a),sin(a))/r+0.5;'],
};
const HELPERS = `vec2 chRatio(){return vec2(RENDERSIZE.x/RENDERSIZE.y,1.0);}
float chLuma(vec3 c){return dot(c,vec3(0.2126,0.7152,0.0722));}
vec2 chSafe(vec2 v){return mix(vec2(-1.0),vec2(1.0),step(0.0,v))*max(abs(v),0.0001);}
vec3 chHash(vec3 p){uvec3 q=uvec3(ivec3(p)+32768)*uvec3(1597334673u,3812015801u,2798796415u);uvec3 n=(q.x^q.y^q.z)*uvec3(1597334673u,3812015801u,2798796415u);n^=n>>15;return vec3(n)/4294967295.0;}
float chCorner(vec3 cell,vec3 f,vec3 k){return dot(chHash(cell+k)*2.0-1.0,f-k);}
float chNoise(vec3 p){vec3 i=floor(p),f=p-i,s=f*f*f*(f*(f*6.0-15.0)+10.0);vec2 k=vec2(0.0,1.0);
return 1.4*mix(mix(mix(chCorner(i,f,k.xxx),chCorner(i,f,k.yxx),s.x),mix(chCorner(i,f,k.xyx),chCorner(i,f,k.yyx),s.x),s.y),mix(mix(chCorner(i,f,k.xxy),chCorner(i,f,k.yxy),s.x),mix(chCorner(i,f,k.xyy),chCorner(i,f,k.yyy),s.x),s.y),s.z);}
vec4 chCells(vec2 uv,float size,float speed,float blend){vec2 p=(uv-0.5)*chRatio()*size,i=floor(p),f=p-i;float best=9.0;vec3 tone=vec3(0.0);
for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 k=vec2(x,y);vec3 h=chHash(vec3(i+k,7.0));vec2 at=k+0.5+0.4*sin(TIME*speed+6.28318*h.xy)-f;float d=dot(at,at);if(d<best){best=d;tone=h;}}
return vec4(tone*mix(1.0,max(0.0,1.0-sqrt(best)),blend),1.0);}
float chBeat(){float n=TIME*(eidolariumBeat.z>0.0?eidolariumBeat.z:120.0)/60.0;return floor(n-eidolariumBeat.x+0.5);}
`;
const NAMES = {
  time: 'TIME', bass: 'eidolariumAudio.x', mid: 'eidolariumAudio.y', high: 'eidolariumAudio.z', level: 'eidolariumAudio.w',
  beat: 'eidolariumBeat.x', bar: 'eidolariumBeat.y', bpm: 'eidolariumBeat.z', hit: 'eidolariumBeat.w', width: 'RENDERSIZE.x', height: 'RENDERSIZE.y', PI: '3.14159265',
};
const MATHS = { sin: 1, cos: 1, tan: 1, abs: 1, floor: 1, ceil: 1, fract: 1, sqrt: 1, exp: 1, sign: 1, min: 2, max: 2, mod: 2, pow: 2, step: 2, mix: 3, clamp: 3, smoothstep: 3 };
const SOURCES = [...Object.keys(S).filter((k) => S[k][0] === 'source'), 'src'];

/** Words of the chained language, for completion while typing. */
export const CHAIN_WORDS = [...Object.keys(S), 'src', 'out', 'knob', 'last', 'below', 'let', ...Object.keys(NAMES), ...Object.keys(MATHS)];
/** One line of help for each step: 'rotate(turn = 0.1, speed = 0)'. */
export const chainHelp = () => Object.entries(S).map(([name, [kind, values]]) => ({ kind, text: name + '(' + values.map(([n, d]) => (d === null ? 'picture' : n + ' = ' + d)).join(', ') + ')' }));

const bare = (text) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
/** Is this chained code, and not a shader? */
export function isChain(text) {
  if (typeof text !== 'string' || /^\s*\/\*\s*\{/.test(text)) return false;
  const code = bare(text);
  return !/\bvoid\s+\w+\s*\(|#\s*version/.test(code) && new RegExp('^\\s*(?:(?:let|const|var)\\s+\\w+\\s*=[^\\n]*|(?:' + SOURCES.join('|') + ')\\s*\\()').test(code);
}

const fail = (line, text) => {
  throw new Error('ERROR: 0:' + line + ': ' + text);
};
function tokens(text) {
  const list = [];
  let line = 1;
  const rule = /(\n)|([ \t\r]+)|(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([A-Za-z_]\w*)|("[^"\n]*"|'[^'\n]*')|(=>|[-+*/%().,=;[\]])|([\s\S])/giy;
  for (const m of bare(text).matchAll(rule)) {
    if (m[1]) line++;
    else if (m[3]) list.push({ type: 'number', value: Number(m[3]), line });
    else if (m[4]) list.push({ type: 'name', value: m[4], line });
    else if (m[5]) list.push({ type: 'text', value: m[5].slice(1, -1), line });
    else if (m[6]) list.push({ type: m[6], value: m[6], line });
    else if (m[7]) fail(line, "'" + m[7] + "' has no meaning here.");
  }
  list.push({ type: 'end', value: 'the end', line });
  return list;
}
const float = (n) => {
  const s = String(n);
  return /[.e]/.test(s) ? s : s + '.0';
};
/** ISF source for chained code. Throws 'ERROR: 0:LINE: …' for a mistake. */
export function chainToIsf(text) {
  if (text.length > MAX_TEXT) fail(1, 'Keep the code under 20,000 characters.');
  const list = tokens(text);
  let at = 0,
    depth = 0;
  // .out() only ends a statement: there is one output.
  for (let i = 0, open = 0; i < list.length - 3; i++) {
    if (list[i].type === '(' || list[i].type === '[') open++;
    else if (list[i].type === ')' || list[i].type === ']') open--;
    else if (!open && list[i].type === '.' && list[i + 1].value === 'out' && list[i + 2].type === '(') {
      if (list[i + 3].type !== ')') fail(list[i].line, 'out() takes no value: there is one output.');
      list.splice(i, 4, { type: ';', value: ';', line: list[i].line });
    }
  }
  const functions = [],
    used = new Set(),
    knobs = new Map(),
    names = new Map();
  let last = false,
    below = false;
  const peek = (type) => list[at].type === type,
    take = (type) => (peek(type) ? list[at++] : null);
  const need = (type, why) => take(type) || fail(list[at].line, "Expected '" + type + "' " + why + ", found '" + list[at].value + "'.");
  const deeper = (work) => {
    if (++depth > 60) fail(list[at].line, 'Too many brackets inside each other.');
    const result = work();
    depth--;
    return result;
  };
  // A picture is { fn, cost }, a value is { code }.
  const picture = (kind, body, cost, line) => {
    if (cost > MAX_COST) fail(line, 'This picture uses itself too often to draw in time. Shorten the chain.');
    const fn = 'chStep' + functions.length;
    functions.push((kind === 'vec4' ? 'vec4 ' : '') + fn + '(vec2 uv){' + body + '}');
    return { fn, cost };
  };
  const asPicture = (v, line) => (v.fn ? v : picture('vec4', 'return vec4(vec3(' + v.code + '),1.0);', 1, line));
  function values(name, line) {
    const spec = S[name][1],
      given = [];
    if (!peek(')')) do given.push(expression()); while (take(','));
    need(')', 'after the values of ' + name);
    if (given.length > spec.length) fail(line, name + ' takes ' + (spec.length ? 'at most ' + spec.length : 'no') + ' value' + (spec.length === 1 ? '' : 's') + '.');
    return spec.map(([label, standard], i) => {
      const v = given[i];
      if (standard === null) return v ? asPicture(v, line) : fail(line, name + ' needs a picture, for example ' + name + '(noise(3)).');
      if (v?.fn) fail(line, name + ': ' + label + ' must be a number, not a picture.');
      return v ? v.code : float(standard);
    });
  }
  function step(name, before, line) {
    const kind = S[name][0],
      args = values(name, line),
      other = args.find((a) => a.fn),
      plain = args.filter((a) => !a.fn).map((a) => ',' + a).join('');
    used.add(name);
    if (kind === 'source') return picture('vec4', 'return ch_' + name + '(uv' + plain + ');', 1, line);
    if (kind === 'move') return picture('vec4', 'return ' + before.fn + '(ch_' + name + '(uv' + plain + '));', before.cost, line);
    if (kind === 'tint') return picture('vec4', 'return ch_' + name + '(' + before.fn + '(uv)' + plain + ');', before.cost, line);
    const cost = before.cost + other.cost;
    if (kind === 'mix') return picture('vec4', 'return ch_' + name + '(' + before.fn + '(uv),' + other.fn + '(uv)' + plain + ');', cost, line);
    return picture('vec4', 'return ' + before.fn + '(ch_' + name + '(uv,' + other.fn + '(uv)' + plain + '));', cost, line);
  }
  function src(line) {
    const name = need('name', 'in src(last) or src(below)').value;
    need(')', 'after src(' + name);
    if (name === 'last') {
      last = true;
      return picture('vec4', 'return IMG_NORM_PIXEL(chainLast,fract(uv));', 1, line);
    }
    if (name !== 'below') fail(line, 'src takes last (the picture one frame ago) or below (the layer under this one).');
    below = true;
    return picture('vec4', 'return IMG_NORM_PIXEL(chainBelow,fract(uv));', 1, line);
  }
  function knob(line) {
    const name = need('text', 'as the name of the knob').value.trim(),
      numbers = [];
    while (take(',')) {
      const minus = take('-');
      numbers.push(need('number', 'in knob("name", start, lowest, highest)').value * (minus ? -1 : 1));
    }
    need(')', 'after the knob');
    const [start = 0.5, low = Math.min(0, start), high = Math.max(1, start)] = numbers;
    const id = 'knob_' + name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    if (!/[A-Za-z0-9]/.test(name)) fail(line, 'Give the knob a name with a letter or a number in it.');
    if (!(low < high) || start < low || start > high) fail(line, 'The start of a knob lies between its lowest and highest value.');
    if (!knobs.has(id)) {
      if (knobs.size === 20) fail(line, 'Use up to 20 knobs.');
      knobs.set(id, { NAME: id, LABEL: name, TYPE: 'float', MIN: low, MAX: high, DEFAULT: start });
    }
    return { code: id };
  }
  function chain(value) {
    while (take('.')) {
      const { value: name, line } = need('name', 'after the dot');
      need('(', 'after ' + name);
      if (name === 'out') fail(line, 'out() stands at the end of a line.');
      if (!value.fn) fail(line, '.' + name + '() needs a picture before it, such as osc() or noise().');
      const known = Object.hasOwn(S, name) || name === 'src';
      if (!known || name === 'src' || S[name][0] === 'source') fail(line, known ? name + ' starts a chain; it cannot follow a dot.' : 'There is no step called ' + name + '.');
      value = step(name, value, line);
    }
    return value;
  }
  function single() {
    const t = list[at++];
    if (t.type === 'number') return { code: float(t.value) };
    if (t.type === '-' || t.type === '+') {
      const v = single();
      if (v.fn) fail(t.line, 'Use .invert() or .sub() on a picture.');
      return { code: '(' + t.type + v.code + ')' };
    }
    if (t.type === '(') {
      // () => value, as other live coding tools write a changing number.
      if (take(')')) {
        need('=>', 'after ()');
        return expression();
      }
      const v = expression();
      need(')', 'to close the bracket');
      return v.fn ? v : { code: '(' + v.code + ')' };
    }
    if (t.type === '[') {
      const steps = [];
      do steps.push(expression()); while (take(','));
      need(']', 'to close the list');
      if (steps.length > 32) fail(t.line, 'A list holds up to 32 numbers.');
      if (steps.some((v) => v.fn)) fail(t.line, 'A list holds numbers, not pictures.');
      return { code: 'float[](' + steps.map((v) => v.code).join(',') + ')[int(mod(chBeat(),' + float(steps.length) + '))]' };
    }
    if (t.type !== 'name') fail(t.line, "Expected a number or a picture, found '" + t.value + "'.");
    if (t.value === 'Math' && take('.')) return single();
    const name = t.value;
    if (take('(')) {
      if (name === 'src') return src(t.line);
      if (name === 'knob') return knob(t.line);
      if (Object.hasOwn(S, name)) return S[name][0] === 'source' ? step(name, null, t.line) : fail(t.line, name + ' follows a picture: osc().' + name + '().');
      if (!Object.hasOwn(MATHS, name)) fail(t.line, 'There is nothing called ' + name + '.');
      const args = [];
      if (!peek(')')) do args.push(expression()); while (take(','));
      need(')', 'after ' + name);
      if (args.length !== MATHS[name] || args.some((v) => v.fn)) fail(t.line, name + ' takes ' + MATHS[name] + ' number' + (MATHS[name] > 1 ? 's' : '') + '.');
      return { code: name + '(' + args.map((v) => v.code).join(',') + ')' };
    }
    if (names.has(name)) return names.get(name);
    if (Object.hasOwn(NAMES, name)) return { code: NAMES[name] };
    return fail(t.line, 'There is nothing called ' + name + '.' + (Object.hasOwn(S, name) ? ' Write ' + name + '() with brackets.' : ''));
  }
  const link = () => deeper(() => chain(single()));
  function sums(next, signs) {
    let left = next();
    for (;;) {
      const sign = signs.map(take).find(Boolean);
      if (!sign) return left;
      const right = next();
      if (left.fn || right.fn) fail(sign.line, 'Combine pictures with .add(), .mult() or .blend().');
      left = { code: sign.type === '%' ? 'mod(' + left.code + ',' + right.code + ')' : '(' + left.code + sign.type + right.code + ')' };
    }
  }
  const expression = () => deeper(() => sums(() => sums(link, ['*', '/', '%']), ['+', '-']));

  let shown = null;
  while (!peek('end')) {
    if (take(';')) continue;
    const first = list[at];
    if (first.type === 'name' && ['let', 'const', 'var'].includes(first.value)) {
      at++;
      const name = need('name', 'after ' + first.value).value;
      if (Object.hasOwn(S, name) || Object.hasOwn(NAMES, name) || Object.hasOwn(MATHS, name) || ['src', 'knob', 'out', 'last', 'below'].includes(name)) fail(first.line, name + ' already has a meaning. Choose another name.');
      need('=', 'after ' + name);
      names.set(name, expression());
      continue;
    }
    const v = expression();
    if (!v.fn) fail(first.line, 'This line gives a number, not a picture.');
    if (!peek('end') && !peek(';') && list[at].line === list[at - 1].line) fail(list[at].line, "Unexpected '" + list[at].value + "'.");
    shown = v;
  }
  if (!shown) fail(list[at].line, 'Nothing to show yet. Start with osc(), noise(), shape() or src(last).');

  const header = { ISFVSN: '2', DESCRIPTION: 'Chained code', INPUTS: [...knobs.values(), ...(below ? [{ NAME: 'chainBelow', TYPE: 'image' }] : [])] };
  if (last) header.PASSES = [{ TARGET: 'chainLast', PERSISTENT: true, FLOAT: true }, {}];
  const steps = [...used].map((name) => {
    const [kind, spec, body] = S[name];
    const first = { source: 'vec2 uv', move: 'vec2 uv', tint: 'vec4 c', mix: 'vec4 c,vec4 o', bend: 'vec2 uv,vec4 o' }[kind];
    return (kind === 'move' || kind === 'bend' ? 'vec2' : 'vec4') + ' ch_' + name + '(' + first + spec.filter((v) => v[1] !== null).map(([n]) => ',float ' + n).join('') + '){' + body + '}';
  });
  const draw = 'vec4 c=' + shown.fn + '(isf_FragNormCoord);gl_FragColor=vec4(clamp(c.rgb,0.0,1.0),clamp(c.a,0.0,1.0));';
  return (
    '/*' + JSON.stringify(header).replaceAll('*/', '* /') + '*/\n' + HELPERS + steps.join('\n') + '\n' + functions.join('\n') + '\nvoid main(){' +
    (last ? 'if(PASSINDEX==1){gl_FragColor=IMG_THIS_NORM_PIXEL(chainLast);return;}' : '') + draw + '}\n'
  );
}

export const CHAIN_STARTERS = {
  'chain-weave': {
    name: 'Chained code: woven light',
    source: `// Chained code: each step changes the picture before it. Change a number and look.
osc(12, 0.1, 0.15)
  .rotate(0.1, 0.01)
  .modulate(noise(3, 0.2), 0.2 + bass * 0.3)
  .kaleid([3, 4, 6, 8])
  .color(1.1, 0.7, 1.3)
  .out()
`,
  },
  'chain-feedback': {
    name: 'Chained code: melting feedback',
    source: `// src(last) is the picture one frame ago.
let ring = shape(knob("Sides", 5, 3, 12), 0.25 + bass * 0.2, 0.02)
  .rotate(0, 0.05)
  .color(0.2, 0.7, 1)

src(last)
  .scale(1.02)
  .rotate(0.002)
  .hue(0.004)
  .modulate(noise(2, 0.1), 0.01)
  .color(0.96, 0.96, 0.96)
  .add(ring, 0.25)
  .out()
`,
  },
  'chain-cells': {
    name: 'Chained code: cells over the layer below',
    source: `// src(below) is the layer under this one.
let cells = voronoi(6, 0.4, 0.8)

src(below)
  .modulate(cells, knob("Bend", 0.15, 0, 1))
  .add(cells.palette(time * 0.05).thresh(0.6, 0.2), knob("Edges", 0.3))
  .out()
`,
  },
};
