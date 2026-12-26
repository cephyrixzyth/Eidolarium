// DMX fixtures that take their colour from the picture. Pure logic so it can
// be unit tested; the panel and the network send live in connections-ui.js.
export const FIXTURES_KEY = 'eidolarium.dmx-fixtures.v1';
export const FIXTURE_TYPES = [
  ['rgb', 'RGB light', 3],
  ['rgbw', 'RGBW light', 4],
  ['drgb', 'Dimmer + RGB', 4],
  ['rgbd', 'RGB + dimmer', 4],
  ['dimmer', 'Dimmer only (brightness)', 1],
  ['strip', 'LED strip (pixels along a line)', 3],
  // Moving heads: pan, tilt, dimmer, red, green, blue (8-bit), or with fine pan and tilt.
  ['mover', 'Moving head (pan, tilt, dimmer, RGB)', 6],
  ['mover16', 'Moving head, 16-bit (pan, fine, tilt, fine, dimmer, RGB)', 8],
  // Any other channel layout, typed in or read from a fixture file (fixture-files.js).
  ['custom', 'Custom channels', 1],
];
// What a channel of a custom fixture does. `fixed` holds a value you set.
export const ROLES = [
  ['red', 'Red'],
  ['green', 'Green'],
  ['blue', 'Blue'],
  ['white', 'White'],
  ['amber', 'Amber'],
  ['cyan', 'Cyan'],
  ['magenta', 'Magenta'],
  ['yellow', 'Yellow'],
  ['dimmer', 'Dimmer'],
  ['dimmerFine', 'Dimmer, fine'],
  ['pan', 'Pan'],
  ['panFine', 'Pan, fine'],
  ['tilt', 'Tilt'],
  ['tiltFine', 'Tilt, fine'],
  ['fixed', 'Fixed value'],
];
export const MAX_ROLES = 64;
// How a strip's pixels lie on the picture.
export const LAYOUTS = [
  ['line', 'Straight line'],
  ['curve', 'Curve'],
  ['ring', 'Ring'],
  ['grid', 'Grid, every row the same way'],
  ['snake', 'Grid, snake wiring'],
  ['points', 'Own places (camera or file)'],
];
export const TESTS = [
  ['white', 'White'],
  ['order', 'Red, green, blue in turn'],
  ['chase', 'One pixel at a time'],
];
// How a moving head aims: at its spot on the picture, at the brightest part of
// the picture, or in a figure in time with the tempo.
export const MOVES = [
  ['aim', 'Point at its square on the picture'],
  ['follow', 'Follow the brightest part of the picture'],
  ['sweep', 'Figure of eight'],
  ['circle', 'Circle'],
  ['pan', 'Side to side'],
  ['tilt', 'Up and down'],
];
// The figures from -1 to 1, by how far round they are (radians).
const FIGURES = {
  sweep: (a) => [Math.sin(a), Math.sin(2 * a)],
  circle: (a) => [Math.sin(a), -Math.cos(a)],
  pan: (a) => [Math.sin(a), 0],
  tilt: (a) => [0, Math.sin(a)],
};
export const isFigure = (move) => move in FIGURES;
// Which head is in the same figure as this one: the heads of its group doing the same.
const together = (a, b) => isMover(b) && b.move === a.move && (b.group || '') === (a.group || '');
/** Heads doing a figure together, each starting a little later than the one to its left. */
export function fanHeads(fixtures, index) {
  const heads = fixtures.filter((f) => together(fixtures[index], f)).sort((a, b) => a.x - b.x || a.y - b.y);
  return fixtures.map((f) => (heads.includes(f) ? { ...f, movePhase: heads.indexOf(f) / heads.length } : f));
}
export const isMover = (f) => f.type === 'mover' || f.type === 'mover16' || (f.type === 'custom' && f.channels.some((c) => c.role === 'pan' || c.role === 'tilt'));
// Channels per pixel: an RGBW strip takes four.
export const pixelSize = (f) => (f.white ? 4 : 3);
export const ORDERS = [
  ['rgb', 'RGB'],
  ['grb', 'GRB'],
  ['brg', 'BRG'],
  ['rbg', 'RBG'],
  ['gbr', 'GBR'],
  ['bgr', 'BGR'],
];
const TYPE = new Map(FIXTURE_TYPES.map(([id, label, channels]) => [id, { id, label, channels }]));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (x, a, b, d) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, a, b) : d);
const int = (x, a, b, d) => Math.round(num(x, a, b, d));

export function channelCount(f) {
  if (f.type === 'custom') return f.channels.length;
  return f.type === 'strip' ? f.count * pixelSize(f) : TYPE.get(f.type).channels;
}

// Long LED strips run on into the next universes, 170 pixels (510 channels)
// to a universe, the way pixel controllers and WLED expect. Returns where
// each part lands: [{ universe, address, pixels, first }], first being the
// strip's first pixel in that part.
export const PIXELS_PER_UNIVERSE = 170;
export const MAX_STRIP = 1020;
export function stripParts(f) {
  if (f.type !== 'strip') return [{ universe: f.universe, address: f.address, pixels: 0, first: 0, channels: channelCount(f) }];
  const parts = [];
  let left = f.count,
    first = 0,
    universe = f.universe,
    address = f.address;
  while (left > 0) {
    const room = Math.floor((513 - address) / pixelSize(f));
    const pixels = Math.min(left, Math.max(0, room));
    if (pixels) parts.push({ universe, address, pixels, first, channels: pixels * pixelSize(f) });
    left -= pixels;
    first += pixels;
    universe += 1;
    address = 1;
  }
  return parts;
}

export function defaultFixture(i = 0, previous = null) {
  const address = previous ? previous.address + channelCount(previous) : 1;
  const fits = address + 2 <= 512;
  return {
    name: 'Light ' + (i + 1),
    type: 'rgb',
    universe: previous ? (fits ? previous.universe : previous.universe + 1) : 0,
    address: fits ? address : 1,
    x: 0.5,
    y: 0.5,
    x2: 0.9,
    y2: 0.5,
    size: 0.1,
    count: 30,
    order: 'rgb',
    move: 'aim',
    panMin: 0.25,
    panMax: 0.75,
    tiltMin: 0.2,
    tiltMax: 0.6,
  };
}

export function sanitizeFixtures(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 128).flatMap((f, i) => {
    if (!f || typeof f !== 'object' || !TYPE.has(f.type)) return [];
    const count = int(f.count, 1, MAX_STRIP, 30);
    const fixture = {
      name: typeof f.name === 'string' && f.name.trim() ? f.name.slice(0, 60) : 'Light ' + (i + 1),
      type: f.type,
      universe: int(f.universe, 0, 32767, 0),
      address: 1,
      x: num(f.x, 0, 1, 0.5),
      y: num(f.y, 0, 1, 0.5),
      x2: num(f.x2, 0, 1, 0.9),
      y2: num(f.y2, 0, 1, 0.5),
      size: num(f.size, 0.01, 1, 0.1),
      count,
      order: ORDERS.some(([o]) => o === f.order) ? f.order : 'rgb',
    };
    if (typeof f.group === 'string' && f.group.trim()) fixture.group = f.group.trim().slice(0, 40);
    // Below 1.02 the correction is not visible.
    if (num(f.gamma, 1, 3, 1) > 1.02) fixture.gamma = num(f.gamma, 1, 3, 1);
    if (f.type === 'custom')
      fixture.channels = (Array.isArray(f.channels) ? f.channels : [])
        .slice(0, MAX_ROLES)
        .filter((c) => ROLES.some(([id]) => id === c?.role))
        .map((c) => (c.role === 'fixed' ? { role: 'fixed', value: int(c.value, 0, 255, 0) } : { role: c.role }));
    if (f.type === 'custom' && !fixture.channels.length) fixture.channels = [{ role: 'red' }, { role: 'green' }, { role: 'blue' }];
    if (f.type === 'strip') {
      if (f.white === true) fixture.white = true;
      if (LAYOUTS.some(([id]) => id === f.layout) && f.layout !== 'line') fixture.layout = f.layout;
      if (fixture.layout === 'curve') Object.assign(fixture, { cx: num(f.cx, -1, 2, (fixture.x + fixture.x2) / 2), cy: num(f.cy, -1, 2, (fixture.y + fixture.y2) / 2 - 0.2) });
      // Each pixel's own place. A strip whose length has changed since goes back to a line.
      if (fixture.layout === 'points') {
        const points = Array.isArray(f.points) && f.points.length === count ? f.points : [];
        if (points.length && points.every((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) fixture.points = points.map((p) => [clamp(p[0], 0, 1), clamp(p[1], 0, 1)]);
        else delete fixture.layout;
      }
      if (['grid', 'snake'].includes(fixture.layout)) fixture.cols = int(f.cols, 1, count, Math.ceil(Math.sqrt(count)));
      if (num(f.maxAmps, 0, 200, 0)) fixture.maxAmps = num(f.maxAmps, 0, 200, 0);
    }
    if (isMover(fixture))
      Object.assign(fixture, {
        move: MOVES.some(([m]) => m === f.move) ? f.move : 'aim',
        panMin: num(f.panMin, 0, 1, 0.25),
        panMax: num(f.panMax, 0, 1, 0.75),
        tiltMin: num(f.tiltMin, 0, 1, 0.2),
        tiltMax: num(f.tiltMax, 0, 1, 0.6),
        ...(isFigure(f.move) && {
          moveBeats: num(f.moveBeats, 0.5, 64, 4),
          moveSize: num(f.moveSize, 0, 1, 1),
          movePhase: num(f.movePhase, 0, 1, 0),
        }),
      });
    fixture.address = int(f.address, 1, fixture.type === 'strip' ? 513 - pixelSize(fixture) : 513 - channelCount(fixture), 1);
    return [fixture];
  });
}

// Mean colour of a square region (cx, cy, half-size in picture fractions).
export function sampleRegion(pixels, width, height, cx, cy, half) {
  const x0 = clamp(Math.floor((cx - half) * width), 0, width - 1),
    x1 = clamp(Math.ceil((cx + half) * width), x0 + 1, width),
    y0 = clamp(Math.floor((cy - half) * height), 0, height - 1),
    y1 = clamp(Math.ceil((cy + half) * height), y0 + 1, height);
  let r = 0,
    g = 0,
    b = 0,
    n = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      r += pixels[i];
      g += pixels[i + 1];
      b += pixels[i + 2];
      n++;
    }
  return n ? [r / n, g / n, b / n] : [0, 0, 0];
}

// Where a strip's pixels are on the picture (0 to 1), in wiring order.
export function pixelPlaces(f, aspect = 16 / 9) {
  const at = (t) => [f.x + (f.x2 - f.x) * t, f.y + (f.y2 - f.y) * t];
  const n = f.count;
  if (f.layout === 'points') return f.points;
  if (f.layout === 'curve') {
    // Even steps along the curve, not along its parameter.
    const point = (t) => [0, 1].map((k) => (1 - t) ** 2 * [f.x, f.y][k] + 2 * t * (1 - t) * [f.cx, f.cy][k] + t * t * [f.x2, f.y2][k]);
    const steps = 100,
      run = [0];
    let before = point(0);
    for (let i = 1; i <= steps; i++) {
      const p = point(i / steps);
      run.push(run[i - 1] + Math.hypot((p[0] - before[0]) * aspect, p[1] - before[1]));
      before = p;
    }
    let k = 0;
    return Array.from({ length: n }, (_, i) => {
      const want = n === 1 ? run[steps] / 2 : (i / (n - 1)) * run[steps];
      while (k < steps - 1 && run[k + 1] < want) k++;
      return point((k + (want - run[k]) / (run[k + 1] - run[k] || 1)) / steps);
    });
  }
  if (f.layout === 'ring') {
    const dx = (f.x2 - f.x) * aspect,
      dy = f.y2 - f.y,
      r = Math.hypot(dx, dy),
      a = Math.atan2(dy, dx);
    return Array.from({ length: n }, (_, i) => [f.x + (r * Math.cos(a + (2 * Math.PI * i) / n)) / aspect, f.y + r * Math.sin(a + (2 * Math.PI * i) / n)]);
  }
  if (f.layout === 'grid' || f.layout === 'snake') {
    const rows = Math.ceil(n / f.cols);
    return Array.from({ length: n }, (_, i) => {
      const row = Math.floor(i / f.cols);
      let col = i % f.cols;
      if (f.layout === 'snake' && row % 2) col = f.cols - 1 - col;
      return [f.x + (f.x2 - f.x) * (f.cols === 1 ? 0.5 : col / (f.cols - 1)), f.y + (f.y2 - f.y) * (rows === 1 ? 0.5 : row / (rows - 1))];
    });
  }
  return Array.from({ length: n }, (_, i) => at(n === 1 ? 0.5 : i / (n - 1)));
}

// Colours (0–255 floats) for each fixture: one per light, `count` per strip.
export function sampleFixtures(fixtures, pixels, width, height) {
  return fixtures.map((f) => {
    const half = f.size / 2;
    if (f.type !== 'strip') return [sampleRegion(pixels, width, height, f.x, f.y, half)];
    const across = f.cols || f.count;
    const reach = Math.min(half, 0.5 / Math.max(1, across - 1) + 0.002);
    return pixelPlaces(f, width / height).map(([x, y]) => sampleRegion(pixels, width, height, x, y, reach));
  });
}

// The brightest point of the picture (0 to 1), weighted over its brightest
// pixels so one hot pixel does not throw the beam around; null when dark.
export function brightestPoint(pixels, width, height) {
  let max = 0;
  for (let i = 0; i < pixels.length; i += 4) max = Math.max(max, pixels[i] + pixels[i + 1] + pixels[i + 2]);
  if (max < 60) return null;
  let sx = 0,
    sy = 0,
    sw = 0;
  const floor = max * 0.85;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const v = pixels[o] + pixels[o + 1] + pixels[o + 2];
      if (v < floor) continue;
      const w = v - floor + 1;
      sx += (x + 0.5) * w;
      sy += (y + 0.5) * w;
      sw += w;
    }
  return [sx / sw / width, sy / sw / height];
}

// Where each moving head points, as [pan, tilt] from 0 to 1 of its DMX range
// (null for other fixtures). x across the picture maps to pan, y down it to tilt,
// inside each fixture's pan and tilt limits.
export function moverAims(fixtures, { brightest = null, beats = 0 } = {}) {
  return fixtures.map((f) => {
    if (!isMover(f)) return null;
    let x = f.x,
      y = f.y;
    if (f.move === 'follow' && brightest) [x, y] = brightest;
    if (isFigure(f.move)) {
      const a = ((beats / (f.moveBeats || 4) - (f.movePhase || 0)) % 1) * Math.PI * 2;
      [x, y] = FIGURES[f.move](a).map((v) => 0.5 + 0.5 * v * (f.moveSize ?? 1));
    }
    return [f.panMin + (f.panMax - f.panMin) * clamp(x, 0, 1), f.tiltMin + (f.tiltMax - f.tiltMin) * clamp(y, 0, 1)];
  });
}
// Eases aims like colours, so heads glide instead of snapping.
export function smoothAims(previous, next, smoothing) {
  if (!previous || smoothing <= 0) return next;
  return next.map((a, i) => (a && previous[i] ? a.map((v, k) => previous[i][k] + (v - previous[i][k]) * (1 - smoothing)) : a));
}

// Eases each colour toward the new sample; smoothing 0 follows instantly.
export function smoothColours(previous, next, smoothing) {
  if (!previous || smoothing <= 0) return next;
  return next.map((list, i) =>
    list.map((c, j) => {
      const p = previous[i]?.[j];
      return p ? c.map((v, k) => p[k] + (v - p[k]) * (1 - smoothing)) : c;
    }),
  );
}

const ORDER_INDEX = { r: 0, g: 1, b: 2 };
// Milliamps of one colour of one pixel at full, the usual figure for 5 V strips.
export const PIXEL_MILLIAMPS = 20;
/** How far a strip has to be turned down to stay under its supply: 1 is not at all. */
export function powerScale(f, list, m = 1) {
  if (!f.maxAmps) return 1;
  let sum = 0;
  for (const c of list) {
    const w = f.white ? Math.min(...c) : 0;
    sum += c[0] + c[1] + c[2] - 2 * w;
  }
  const amps = ((sum * m) / 255) * (PIXEL_MILLIAMPS / 1000);
  return amps > f.maxAmps ? f.maxAmps / amps : 1;
}
// What a test shows on a fixture instead of its colours, `ms` after it began.
export function testColours(mode, count, ms) {
  const step = Math.floor(ms / 700) % 3;
  const colour = mode === 'order' ? [0, 1, 2].map((k) => (k === step ? 255 : 0)) : [255, 255, 255];
  const lit = Math.floor(ms / Math.max(20, 4000 / count)) % count;
  return Array.from({ length: count }, (_, i) => (mode === 'chase' && i !== lit ? [0, 0, 0] : colour));
}

// Writes every fixture into 512-slot universes. Later fixtures win overlaps.
// `dither` (a Map kept between frames) carries each channel's rounding error over
// to the next frame, so slow fades on dim lights do not move in steps.
export function buildUniverses(fixtures, colours, master = 1, identify = -1, aims = [], { test = 'white', testMs = 0, dither = null, testList = null } = {}) {
  const universes = new Map();
  const open = (universe) => {
    let data = universes.get(universe);
    if (!data) universes.set(universe, (data = new Uint8Array(512)));
    return data;
  };
  fixtures.forEach((f, i) => {
    const data = open(f.universe);
    const testing = i === identify;
    const list = testing ? testList || testColours(test, colours[i]?.length || 1, testMs) : colours[i] || [];
    const m = testing ? 1 : master;
    const at = f.address - 1;
    const put = (offset, value) => {
      if (at + offset < 512) data[at + offset] = clamp(Math.round(value), 0, 255);
    };
    // A light level: through the fixture's brightness curve, and dithered if asked.
    const light = (out, universe, channel, value) => {
      if (channel >= 512) return;
      let v = clamp(value, 0, 255);
      if (f.gamma && !testing) v = 255 * (v / 255) ** f.gamma;
      if (dither && !testing) {
        const key = universe * 512 + channel;
        v += dither.get(key) || 0;
        const shown = clamp(Math.round(v), 0, 255);
        dither.set(key, clamp(v - shown, -0.5, 0.5));
        v = shown;
      }
      out[channel] = Math.round(v);
    };
    const lamp = (offset, value) => light(data, f.universe, at + offset, value);
    const order = [...f.order].map((ch) => ORDER_INDEX[ch]);
    const [r, g, b] = list[0] || [0, 0, 0];
    switch (f.type) {
      case 'rgb':
        order.forEach((c, k) => lamp(k, [r, g, b][c] * m));
        break;
      case 'rgbw': {
        const w = Math.min(r, g, b);
        order.forEach((c, k) => lamp(k, ([r, g, b][c] - w) * m));
        lamp(3, w * m);
        break;
      }
      case 'drgb':
        put(0, 255 * m);
        order.forEach((c, k) => lamp(k + 1, [r, g, b][c]));
        break;
      case 'rgbd':
        order.forEach((c, k) => lamp(k, [r, g, b][c]));
        put(3, 255 * m);
        break;
      case 'dimmer':
        lamp(0, Math.max(r, g, b) * m);
        break;
      case 'strip': {
        const scale = m * powerScale(f, list, m);
        const size = pixelSize(f);
        for (const part of stripParts(f)) {
          const out = open(part.universe);
          for (let p = 0; p < part.pixels; p++) {
            const rgb = list[part.first + p];
            if (!rgb) break;
            const w = f.white ? Math.min(...rgb) : 0;
            const from = part.address - 1 + p * size;
            order.forEach((c, k) => light(out, part.universe, from + k, (rgb[c] - w) * scale));
            if (f.white) light(out, part.universe, from + 3, w * scale);
          }
        }
        break;
      }
      case 'custom': {
        const [pan, tilt] = aims[i] || [0.5, 0.5];
        const roles = new Set(f.channels.map((c) => c.role));
        const full = Math.max(r, g, b);
        const coloured = ['red', 'cyan'].some((c) => roles.has(c));
        const w = roles.has('white') && roles.has('red') ? Math.min(r, g, b) : 0;
        // With a dimmer channel the master goes there; without colours it carries the brightness too.
        const dim = m * (coloured ? 255 : full);
        const own = roles.has('dimmer') ? 1 : m;
        const fine = (v) => Math.round(clamp(v, 0, 1) * 65535);
        const amber = roles.has('amber') ? Math.min(r - w, (g - w) * 2) : 0;
        const level = {
          red: () => (r - w) * own,
          green: () => (g - w) * own,
          blue: () => (b - w) * own,
          white: () => (roles.has('red') ? w : roles.has('dimmer') ? 255 : full) * own,
          amber: () => Math.max(0, amber) * own,
        };
        f.channels.forEach(({ role, value }, k) => {
          if (level[role]) lamp(k, level[role]());
          else if (role === 'fixed') put(k, value);
          else if (role === 'cyan') put(k, 255 - r * own);
          else if (role === 'magenta') put(k, 255 - g * own);
          else if (role === 'yellow') put(k, 255 - b * own);
          else if (role === 'dimmer') put(k, roles.has('dimmerFine') ? fine(dim / 255) >> 8 : dim);
          else if (role === 'dimmerFine') put(k, fine(dim / 255) & 255);
          else if (role === 'pan') put(k, roles.has('panFine') ? fine(pan) >> 8 : pan * 255);
          else if (role === 'panFine') put(k, fine(pan) & 255);
          else if (role === 'tilt') put(k, roles.has('tiltFine') ? fine(tilt) >> 8 : tilt * 255);
          else if (role === 'tiltFine') put(k, fine(tilt) & 255);
        });
        break;
      }
      case 'mover':
      case 'mover16': {
        const [pan, tilt] = aims[i] || [(f.panMin + f.panMax) / 2, (f.tiltMin + f.tiltMax) / 2];
        let k = 0;
        for (const v of [pan, tilt]) {
          if (f.type === 'mover16') {
            const n = Math.round(clamp(v, 0, 1) * 65535);
            put(k++, n >> 8);
            put(k++, n & 255);
          } else put(k++, clamp(v, 0, 1) * 255);
        }
        put(k++, 255 * m);
        order.forEach((c, n) => lamp(k + n, [r, g, b][c]));
        break;
      }
    }
  });
  return universes;
}

// Wire format for the launcher: repeated [universe u16][length u16][data].
export function encodeUniverses(universes) {
  const entries = [...universes].sort((a, b) => a[0] - b[0]);
  const out = new Uint8Array(entries.reduce((n, [, d]) => n + 4 + d.length, 0));
  const view = new DataView(out.buffer);
  let i = 0;
  for (const [u, data] of entries) {
    view.setUint16(i, u);
    view.setUint16(i + 2, data.length);
    out.set(data, i + 4);
    i += 4 + data.length;
  }
  return out;
}

// Address clashes are allowed but usually a mistake, so the panel lists them.
export function addressClashes(fixtures) {
  const clashes = [];
  fixtures.forEach((a, i) =>
    fixtures.slice(i + 1).forEach((b) => {
      const hit = stripParts(a).some((pa) =>
        stripParts(b).some(
          (pb) => pa.universe === pb.universe && pa.address <= pb.address + pb.channels - 1 && pb.address <= pa.address + pa.channels - 1,
        ),
      );
      if (hit) clashes.push([a.name, b.name]);
    }),
  );
  return clashes;
}
