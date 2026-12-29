// Light patterns for a projector used as a spotlight, as an engine of the Workshop.
import { buildForm, colorAt, element, targets, validStops, validateOptions } from './lab-form.js';
import { turnHue } from './dot-painter.js';
import { embedImage, prepareImage } from './media-assets.js';
import { validatePicture } from './media-model.js';
import { MOST_POINTS, PATTERNS, drawGobo, patternNames, validateStrokes } from './gobo-patterns.js';

const limits = {
  count: [1, 300, 1],
  seed: [1, 65535, 1],
  copies: [1, 24, 1],
  spin: [-1, 1, 0.005],
  turn: [-180, 180, 0.5],
  zoom: [0.2, 3, 0.01],
  count2: [1, 300, 1],
  spin2: [-1, 1, 0.005],
  blur: [0, 1, 0.005],
  blur2: [0, 1, 0.005],
  iris: [0, 1, 0.005],
  edge: [0, 1, 0.005],
  fringe: [0, 1, 0.005],
  size: [0.1, 4, 0.01],
  x: [-1, 1, 0.001],
  y: [-1, 1, 0.001],
  stretch: [1, 4, 0.01],
  lean: [-180, 180, 0.5],
  lights: [1, 12, 1],
  apart: [0, 2, 0.01],
  facets: [1, 9, 1],
  prism: [0, 1.5, 0.01],
  prismSpin: [-1, 1, 0.005],
  reach: [0, 1, 0.01],
  pace: [0, 4, 0.01],
  fan: [0, 1, 0.01],
  shake: [0, 1, 0.01],
  flow: [-1, 1, 0.01],
  response: [0, 2, 0.01],
};
const NAMES = {
  count: 'How many',
  seed: 'Chance',
  copies: 'Copies around the middle',
  spin: 'Turns, times in 4 seconds',
  turn: 'Turned',
  zoom: 'Size inside the light',
  count2: 'How many on the second wheel',
  spin2: 'The second one turns',
  blur: 'Out of focus',
  blur2: 'The second one out of focus',
  iris: 'Iris closed',
  edge: 'Soft edge',
  fringe: 'Coloured edges, as from a simple lens',
  size: 'Size of the light',
  x: 'Left or right',
  y: 'Down or up',
  stretch: 'Stretched, as light falling at an angle',
  lean: 'Way it is stretched',
  lights: 'Lights',
  apart: 'Apart',
  facets: 'Prism, copies',
  prism: 'Prism, spread',
  prismSpin: 'Prism turns',
  reach: 'How far they swing',
  pace: 'Speed of the swing',
  fan: 'One after the other',
  shake: 'Shake',
  flow: 'Colours flow',
  response: 'Audio response',
};
const OWN = { draw: 'Drawn by hand', text: 'Words', picture: 'My own picture' };
const FIRST = { ...patternNames, ...OWN };
const SECOND = { none: 'Empty', ...patternNames };
const MOVES = { still: 'Still', circle: 'In circles', eight: 'In a figure of eight', sweep: 'From side to side', nod: 'Up and down', wander: 'Wandering', jump: 'To another place on beats' };
const PLACES = { row: 'In a row', circle: 'In a circle', grid: 'In rows', middle: 'All in the middle' };
const COLOURING = { each: 'One colour for each light', time: 'All the same, changing', half: 'Half and half', split: 'Slices of all colours', ring: 'From the middle to the rim' };
const WHEEL = { stay: 'Stays', beat: 'The next one on loud beats', time: 'The next one every 8 seconds' };
const PRISMS = { round: 'In a ring', line: 'In a line' };

export function goboDefaults() {
  return {
    pattern: 'breakup', count: 70, seed: 3, copies: 6, mirror: true, dark: false, words: 'EIDOLARIUM', strokes: [], picture: null, inside: false,
    wheel: 'stay', spin: 0.04, turn: 0, zoom: 1,
    second: 'none', count2: 11, spin2: -0.06,
    blur: 0.06, blur2: 0.25, iris: 0, edge: 0.12, fringe: 0.25,
    size: 1, x: 0, y: 0, stretch: 1, lean: 0, lights: 3, place: 'row', apart: 0.7,
    facets: 1, facetsIn: 'round', prism: 0.5, prismSpin: 0.1,
    move: 'circle', reach: 0.12, pace: 0.6, fan: 0.6, shake: 0,
    colouring: 'each', flow: 0.05, response: 0.6,
    palette: ['#ffd9a0', '#ff7a3c', '#e0409f', '#5a5cff', '#35d0e8'].map((color, i) => ({ color, at: i / 4 })),
  };
}
export function validateGobo(value) {
  const s = validateOptions(value, goboDefaults(), limits, { pattern: Object.keys(FIRST), second: Object.keys(SECOND), move: Object.keys(MOVES), place: Object.keys(PLACES), colouring: Object.keys(COLOURING), wheel: Object.keys(WHEEL), facetsIn: Object.keys(PRISMS) }, ['mirror', 'dark', 'inside']);
  s.words = String(value.words ?? s.words).slice(0, 200);
  s.strokes = validateStrokes(value.strokes);
  s.picture = validatePicture(value.picture);
  return { ...s, palette: validStops(value.palette ?? s.palette) };
}
const goboOf = (s, picture, pattern = s.pattern) => ({ pattern, count: pattern === s.pattern ? s.count : (PATTERNS[pattern]?.[1] ?? 1), seed: s.seed, copies: s.copies, mirror: s.mirror, dark: s.dark, text: s.words, strokes: s.strokes, picture, inside: s.inside });
const offscreen = (w, read) => {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: w });
  return c.getContext('2d', { willReadFrequently: read });
};

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateGobo, edit);
  let closed = false,
    picture = null;
  form.cleanups.push(() => (closed = true));
  const first = form.group('Pattern');
  const pick = form.select(first, 'pattern', 'Pattern', FIRST);
  // Another pattern starts with as many as suit it.
  pick.onchange = () => form.change({ pattern: pick.value, ...(PATTERNS[pick.value] && { count: PATTERNS[pick.value][1] }) });
  const pad = element('canvas'),
    pen = { wide: 0.08, off: false };
  Object.assign(pad, { width: 512, height: 512, className: 'gobo-pad' });
  pad.setAttribute('role', 'img');
  pad.setAttribute('aria-label', 'The pattern. Draw on it to make your own.');
  const g = pad.getContext('2d', { willReadFrequently: true });
  first.append(pad);
  const show = (s = form.get(), extra = null) => drawGobo(g, 512, goboOf(extra ? { ...s, pattern: 'draw', strokes: [...s.strokes, extra] } : s, picture));
  form.bindings.push((s) => {
    show(s);
    const data = s.picture?.data;
    if (data !== show.data) {
      show.data = data;
      picture = null;
      if (data)
        prepareImage(s.picture).then(
          (got) => {
            if (closed || form.get().picture?.data !== data) return;
            picture = got;
            show();
          },
          () => {},
        );
    }
  });
  let line = null;
  const point = (e) => {
    const b = pad.getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * 2 - 1, ((e.clientY - b.top) / b.height) * 2 - 1].map((v) => Math.max(-1.2, Math.min(1.2, v)));
  };
  pad.onpointerdown = (e) => {
    if (e.button) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    line = { ...pen, at: point(e) };
    show(form.get(), line);
  };
  pad.onpointermove = (e) => {
    if (!line) return;
    const p = point(e),
      [x, y] = line.at.slice(-2);
    if (Math.hypot(p[0] - x, p[1] - y) < 0.012) return;
    line.at.push(...p);
    show(form.get(), line);
  };
  pad.onpointerup = () => {
    if (!line) return;
    const strokes = [...form.get().strokes, line],
      many = strokes.reduce((n, s) => n + s.at.length / 2, 0);
    line = null;
    if (many > MOST_POINTS) {
      note.textContent = 'This drawing is full. Take away some lines first.';
      show();
    } else form.change({ pattern: 'draw', strokes });
  };
  pad.onpointercancel = () => {
    line = null;
    show();
  };
  form.range(first, 'count', NAMES.count, limits.count);
  form.range(first, 'seed', NAMES.seed, limits.seed);
  form.check(first, 'dark', 'Dark and light the other way round');
  form.select(first, 'wheel', 'Changes', WHEEL);
  const save = element('button', 'Save as a picture');
  save.type = 'button';
  save.title = 'White on black, 2048 points wide, for a gobo made of glass or steel';
  save.onclick = () => {
    const s = form.get(),
      k = offscreen(2048, true);
    drawGobo(k, 2048, goboOf(s, picture));
    k.setTransform(1, 0, 0, 1, 0, 0);
    k.globalCompositeOperation = 'destination-over';
    k.fillStyle = '#000';
    k.fillRect(0, 0, 2048, 2048);
    k.canvas.toBlob((blob) => {
      const a = element('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'gobo-' + s.pattern + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    });
  };
  first.append(save);

  const own = form.group('Your own pattern'),
    note = element('p', 'Draw on the round picture above. Copies around the middle make a pattern out of a few lines.');
  note.className = 'hint';
  const wide = element('input'),
    off = element('input');
  Object.assign(wide, { type: 'range', min: 0.01, max: 0.6, step: 0.01, value: pen.wide });
  wide.oninput = () => (pen.wide = wide.valueAsNumber);
  off.type = 'checkbox';
  off.onchange = () => (pen.off = off.checked);
  form.row(own, 'Width of the pen', wide);
  form.row(own, 'Take light away', off);
  form.range(own, 'copies', NAMES.copies, limits.copies);
  form.check(own, 'mirror', 'Mirrored');
  const button = (label, act, off) => {
    const b = element('button', label);
    b.type = 'button';
    b.onclick = act;
    form.bindings.push((s) => (b.disabled = off(s)));
    return b;
  };
  own.append(
    button('Take back the last line', () => form.change({ strokes: form.get().strokes.slice(0, -1) }), (s) => !s.strokes.length),
    button('Start again', () => form.change({ strokes: [] }), (s) => !s.strokes.length),
  );
  const text = element('textarea');
  Object.assign(text, { rows: 2, maxLength: 200 });
  text.dataset.param = 'words';
  text.oninput = () => form.change({ words: text.value, pattern: 'text' });
  form.row(own, 'Words', text);
  form.bindings.push((s) => {
    if (text.value !== s.words) text.value = s.words;
  });
  const file = element('input');
  Object.assign(file, { type: 'file', accept: 'image/*' });
  file.dataset.param = 'picture';
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      const got = await embedImage(f);
      if (!closed) form.change({ picture: got, pattern: 'picture' });
    } catch (e) {
      note.textContent = e.message;
    }
  };
  form.row(own, 'Picture (its bright parts let light through)', file);
  form.check(own, 'inside', 'Show the whole picture, not cut by the round light');
  own.append(note);

  const beam = form.group('Light');
  for (const key of ['spin', 'turn', 'zoom', 'blur', 'iris', 'edge', 'fringe']) form.range(beam, key, NAMES[key], limits[key], key === 'turn' ? '°' : '');
  const second = form.group('A second wheel in front of it');
  const pick2 = form.select(second, 'second', 'Pattern', SECOND);
  pick2.onchange = () => form.change({ second: pick2.value, ...(PATTERNS[pick2.value] && { count2: PATTERNS[pick2.value][1] }) });
  for (const key of ['count2', 'spin2', 'blur2']) form.range(second, key, NAMES[key], limits[key]);
  const prism = form.group('Prism');
  for (const key of ['facets', 'prism', 'prismSpin']) form.range(prism, key, NAMES[key], limits[key]);
  form.select(prism, 'facetsIn', 'Copies stand', PRISMS);
  const place = form.group('Lights and how they move');
  form.range(place, 'lights', NAMES.lights, limits.lights);
  form.select(place, 'place', 'They stand', PLACES);
  for (const key of ['apart', 'size', 'x', 'y', 'stretch', 'lean']) form.range(place, key, NAMES[key], limits[key], key === 'lean' ? '°' : '');
  form.select(place, 'move', 'They move', MOVES);
  for (const key of ['reach', 'pace', 'fan', 'shake', 'response']) form.range(place, key, NAMES[key], limits[key]);
  const look = form.group('Colours');
  form.select(look, 'colouring', 'Coloured', COLOURING);
  form.range(look, 'flow', NAMES.flow, limits.flow);
  form.palette(look);
  form.sync();
  return () => form.dispose();
}

const noise = (n) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
};
const smooth = (t, way) => {
  const i = Math.floor(t),
    k = t - i,
    e = k * k * (3 - 2 * k);
  return noise(i + way * 57) * (1 - e) + noise(i + 1 + way * 57) * e;
};
/** Where light i of n stands, and where its swing has taken it (parts of half the height). */
export function lightAt(s, i, n, time, jumps = 0) {
  const k = n > 1 ? i / (n - 1) - 0.5 : 0;
  let [x, y] = [0, 0];
  if (s.place === 'row') x = k * s.apart * (n - 1);
  else if (s.place === 'circle' && n > 1) (x = Math.sin((i / n) * 2 * Math.PI) * s.apart), (y = -Math.cos((i / n) * 2 * Math.PI) * s.apart);
  else if (s.place === 'grid') {
    const across = Math.ceil(Math.sqrt(n * 1.6)),
      down = Math.ceil(n / across),
      row = Math.floor(i / across),
      here = row === down - 1 ? n - row * across : across;
    x = ((i % across) - (here - 1) / 2) * s.apart;
    y = (row - (down - 1) / 2) * s.apart;
  }
  const a = (time - (i * s.fan) / n) * 2 * Math.PI * 0.25,
    r = s.reach * 1.2;
  if (s.move === 'circle') (x += Math.cos(a) * r), (y += Math.sin(a) * r);
  else if (s.move === 'eight') (x += Math.sin(a) * r * 1.4), (y += Math.sin(2 * a) * r * 0.7);
  else if (s.move === 'sweep') x += Math.sin(a) * r * 1.6;
  else if (s.move === 'nod') y += Math.sin(a) * r;
  else if (s.move === 'wander') (x += smooth(time * 0.4 + i * 9.7 * s.fan, 1) * r * 1.7), (y += smooth(time * 0.4 + i * 9.7 * s.fan, 2) * r);
  else if (s.move === 'jump') (x += noise(jumps * 3 + (s.fan ? i * 7 : 0)) * r * 1.7), (y += noise(jumps * 5 + (s.fan ? i * 11 : 0) + 1) * r);
  return [x, y];
}

const canBlur = () => (canBlur.known ??= 'filter' in CanvasRenderingContext2D.prototype);
/** Draws `from` into the middle of g, turned, and out of focus by `blur` parts of its size. */
function throwIt(g, from, turn, zoom, blur) {
  const w = g.canvas.width;
  g.save();
  g.translate(w / 2, w / 2);
  g.rotate(turn);
  g.scale(zoom, zoom);
  let picture = from.canvas;
  if (blur > 0.002) {
    if (canBlur()) g.filter = 'blur(' + (blur * w * 0.09).toFixed(2) + 'px)';
    else {
      // Without filters: made small and large again.
      const n = Math.max(6, Math.round(w / (1 + blur * w * 0.12))),
        k = offscreen(n);
      k.drawImage(from.canvas, 0, 0, n, n);
      picture = k.canvas;
    }
  }
  g.drawImage(picture, -w / 2, -w / 2, w, w);
  g.restore();
}

function player(canvas, initial, prepared, options = {}) {
  const g = canvas.getContext('2d'),
    order = Object.keys(PATTERNS).filter((k) => k !== 'open'),
    wheels = [offscreen(512, true), offscreen(512, true)],
    mask = offscreen(512),
    tint = offscreen(512),
    layer = offscreen(512),
    made = ['', ''];
  let s = initial,
    picture = prepared || null,
    last = null,
    clock = 0,
    steps = 0,
    heardHit = 0,
    beatAt = 0,
    bump = 0,
    gone = false;
  const load = () => {
    const of = s.picture;
    if (!of) return (picture = null);
    prepareImage(of).then((got) => !gone && s.picture?.data === of.data && ((picture = got), (made[0] = '')), () => {});
  };
  if (!prepared && s.picture) load();
  const wheel = (i, w, what) => {
    const key = JSON.stringify([w, what, what.picture ? s.picture.data.length : 0]);
    if (key === made[i]) return;
    made[i] = key;
    if (wheels[i].canvas.width !== w) wheels[i].canvas.width = wheels[i].canvas.height = w;
    drawGobo(wheels[i], w, what);
  };
  const colour = (k, hue) => 'rgb(' + turnHue(colorAt(s.palette, Math.abs(((((k + 1) % 2) + 2) % 2) - 1)), hue).map(Math.round).join() + ')';
  const paint = (k, w, hue) => {
    // The colour wheel in front of the light.
    const at = clock * s.flow;
    if (s.colouring === 'each' || s.colouring === 'time') return colour(k + at, hue);
    if (s.colouring === 'ring') {
      const r = tint.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
      for (let i = 0; i <= 8; i++) r.addColorStop(i / 8, colour(i / 8 + at, hue));
      return r;
    }
    const c = tint.createConicGradient(at * 2 * Math.PI, w / 2, w / 2),
      n = s.colouring === 'half' ? 2 : 8;
    for (let i = 0; i < n; i++) for (const e of [0.001, 0.999]) c.addColorStop((i + e) / n, colour(s.colouring === 'half' ? i + k * 0.5 : i / (n - 1), hue));
    return c;
  };
  return {
    setSettings(next) {
      const other = next.picture?.data !== s.picture?.data;
      s = next;
      if (other) load();
    },
    clearHistory() {
      last = null;
      clock = steps = beatAt = bump = 0;
      return true;
    },
    render(t, controls, audio, animated = {}) {
      const v = { ...s, ...animated },
        heard = audio || {},
        { width: w, height: h } = canvas,
        dt = last === null ? (options.offline ? t : 0) : t < last ? 0 : Math.min(options.offline ? 60 : 0.1, t - last);
      last = t;
      clock += dt * (0.45 + 1.375 * controls.motion);
      const hit = heard.hit || 0;
      if (hit > 0.6 && heardHit <= 0.6 && clock - beatAt > 0.3) steps++, (beatAt = clock);
      heardHit = hit;
      bump = Math.max(hit, bump * Math.exp(-dt * 6));
      const loud = v.response * bump;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.clearRect(0, 0, w, h);
      const half = h / 2,
        radius = half * 0.62 * v.size * (0.5 + controls.scale) * (1 + 0.12 * loud),
        n = Math.round(v.lights),
        facets = Math.round(v.facets),
        res = radius > 300 && n * facets < 13 ? 1024 : 512;
      const moved = s.wheel === 'beat' ? steps : s.wheel === 'time' ? Math.floor(clock / 8) : 0,
        pattern = moved ? order[(Math.max(0, order.indexOf(s.pattern)) + moved) % order.length] : s.pattern;
      wheel(0, res, goboOf(s, pattern === 'picture' ? picture : null, pattern));
      for (const k of [mask, tint, layer]) if (k.canvas.width !== res) k.canvas.width = k.canvas.height = res;
      mask.setTransform(1, 0, 0, 1, 0, 0);
      mask.globalCompositeOperation = 'source-over';
      mask.clearRect(0, 0, res, res);
      throwIt(mask, wheels[0], (v.turn * Math.PI) / 180 + clock * v.spin * Math.PI * 0.5, v.zoom, v.blur);
      if (s.second !== 'none') {
        wheel(1, res, { pattern: s.second, count: s.count2, seed: s.seed + 1 });
        layer.clearRect(0, 0, res, res);
        throwIt(layer, wheels[1], clock * v.spin2 * Math.PI * 0.5, 1, v.blur2);
        mask.globalCompositeOperation = 'destination-in';
        mask.drawImage(layer.canvas, 0, 0);
      }
      // The iris and the edge of the light.
      const open = (res / 2) * Math.max(0.02, 1 - v.iris),
        rim = mask.createRadialGradient(res / 2, res / 2, open * Math.min(0.985, 1 - v.edge), res / 2, res / 2, open);
      rim.addColorStop(0, '#fff');
      rim.addColorStop(1, 'rgba(255,255,255,0)');
      mask.globalCompositeOperation = 'destination-in';
      mask.fillStyle = rim;
      mask.fillRect(0, 0, res, res);

      const glow = Math.min(1, 0.61 + 0.6 * controls.intensity + 0.25 * loud),
        lean = (v.lean * Math.PI) / 180;
      let shown = null;
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < n; i++) {
        const k = s.colouring === 'time' || n < 2 ? 0 : i / (n - 1);
        if (k !== shown && (shown === null || (s.colouring !== 'time' && s.colouring !== 'split' && s.colouring !== 'ring'))) {
          shown = k;
          const fill = paint(k, res, controls.hue),
            over = v.fringe * 0.03;
          tint.setTransform(1, 0, 0, 1, 0, 0);
          tint.globalCompositeOperation = 'source-over';
          tint.clearRect(0, 0, res, res);
          if (over < 0.001) {
            tint.drawImage(mask.canvas, 0, 0);
            tint.globalCompositeOperation = 'source-in';
            tint.fillStyle = fill;
            tint.fillRect(0, 0, res, res);
          } else {
            // Red, green and blue bend by different amounts.
            for (const [j, only] of ['#f00', '#0f0', '#00f'].entries()) {
              const big = 1 - (j * over) / 2,
                e = ((1 - big) * res) / 2;
              layer.globalCompositeOperation = 'copy';
              layer.fillStyle = fill;
              layer.fillRect(0, 0, res, res);
              layer.globalCompositeOperation = 'multiply';
              layer.fillStyle = only;
              layer.fillRect(0, 0, res, res);
              layer.globalCompositeOperation = 'destination-in';
              layer.drawImage(mask.canvas, e, e, big * res, big * res);
              tint.globalCompositeOperation = 'lighter';
              tint.drawImage(layer.canvas, 0, 0);
            }
            layer.globalCompositeOperation = 'source-over';
          }
        }
        const [px, py] = lightAt(v, i, n, clock * v.pace, steps),
          jolt = v.shake * 0.12;
        const cx = w / 2 + (v.x * w) / 2 + (px + jolt * smooth(clock * 14 + i * 5, 3)) * half,
          cy = h / 2 - (v.y * h) / 2 + (py + jolt * smooth(clock * 14 + i * 5, 4)) * half;
        g.globalAlpha = glow / Math.sqrt(facets);
        for (let f = 0; f < facets; f++) {
          g.setTransform(1, 0, 0, 1, cx, cy);
          g.rotate(lean);
          g.scale(v.stretch, 1);
          g.rotate(-lean);
          if (facets > 1) {
            g.rotate(clock * v.prismSpin * Math.PI * 0.5);
            const out = v.prism * radius;
            if (s.facetsIn === 'line') g.translate((f / (facets - 1) - 0.5) * 2 * out, 0);
            else g.translate(Math.cos((f / facets) * 2 * Math.PI) * out, Math.sin((f / facets) * 2 * Math.PI) * out);
            g.rotate(-clock * v.prismSpin * Math.PI * 0.5);
          }
          g.drawImage(tint.canvas, -radius, -radius, radius * 2, radius * 2);
        }
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    },
    dispose() {
      gone = true;
    },
  };
}

export const goboLab = {
  id: 'gobo',
  title: 'Spotlight patterns (gobos)',
  defaults: goboDefaults,
  validate: validateGobo,
  motionTargets: targets(Object.fromEntries(['spin', 'turn', 'zoom', 'spin2', 'blur', 'blur2', 'iris', 'edge', 'fringe', 'size', 'x', 'y', 'stretch', 'lean', 'apart', 'prism', 'prismSpin', 'reach', 'pace', 'fan', 'shake', 'flow', 'response'].map((k) => [k, NAMES[k]])), limits, goboDefaults()),
  mountEditor: editor,
  createPlayer: player,
  prepare: (s) => (s.picture ? prepareImage(s.picture).catch(() => null) : null),
};
