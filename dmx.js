// DMX fixtures that take their colour from the picture. Pure logic so it can
// be unit tested; the panel and the network send live in connections-ui.js.
export const FIXTURES_KEY = 'prism-stage.dmx-fixtures.v1';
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
];
// How a moving head aims: at its spot on the picture, at the brightest part of
// the picture, or in a figure of eight that takes one bar of the tempo.
export const MOVES = [
  ['aim', 'Point at its square on the picture'],
  ['follow', 'Follow the brightest part of the picture'],
  ['sweep', 'Figure of eight, one per bar'],
];
export const isMover = (f) => f.type === 'mover' || f.type === 'mover16';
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
  return f.type === 'strip' ? f.count * 3 : TYPE.get(f.type).channels;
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
    const room = Math.floor((513 - address) / 3);
    const pixels = Math.min(left, Math.max(0, room));
    if (pixels) parts.push({ universe, address, pixels, first, channels: pixels * 3 });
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
    if (isMover(fixture))
      Object.assign(fixture, {
        move: MOVES.some(([m]) => m === f.move) ? f.move : 'aim',
        panMin: num(f.panMin, 0, 1, 0.25),
        panMax: num(f.panMax, 0, 1, 0.75),
        tiltMin: num(f.tiltMin, 0, 1, 0.2),
        tiltMax: num(f.tiltMax, 0, 1, 0.6),
      });
    fixture.address = int(f.address, 1, fixture.type === 'strip' ? 510 : 513 - channelCount(fixture), 1);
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

// Colours (0–255 floats) for each fixture: one per light, `count` per strip.
export function sampleFixtures(fixtures, pixels, width, height) {
  return fixtures.map((f) => {
    const half = f.size / 2;
    if (f.type !== 'strip') return [sampleRegion(pixels, width, height, f.x, f.y, half)];
    const out = [];
    const span = Math.max(1, f.count - 1);
    for (let i = 0; i < f.count; i++) {
      const t = f.count === 1 ? 0.5 : i / span;
      out.push(sampleRegion(pixels, width, height, f.x + (f.x2 - f.x) * t, f.y + (f.y2 - f.y) * t, Math.min(half, 0.5 / span + 0.002)));
    }
    return out;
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
    if (f.move === 'sweep') {
      const a = ((beats / 4) % 1) * Math.PI * 2;
      x = 0.5 + 0.5 * Math.sin(a);
      y = 0.5 + 0.5 * Math.sin(2 * a);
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
// Writes every fixture into 512-slot universes. Later fixtures win overlaps.
export function buildUniverses(fixtures, colours, master = 1, identify = -1, aims = []) {
  const universes = new Map();
  fixtures.forEach((f, i) => {
    let data = universes.get(f.universe);
    if (!data) universes.set(f.universe, (data = new Uint8Array(512)));
    const list = i === identify ? colours[i].map(() => [255, 255, 255]) : colours[i] || [];
    const m = i === identify ? 1 : master;
    const at = f.address - 1;
    const put = (offset, value) => {
      if (at + offset < 512) data[at + offset] = clamp(Math.round(value), 0, 255);
    };
    const order = [...f.order].map((ch) => ORDER_INDEX[ch]);
    const [r, g, b] = list[0] || [0, 0, 0];
    switch (f.type) {
      case 'rgb':
        order.forEach((c, k) => put(k, [r, g, b][c] * m));
        break;
      case 'rgbw': {
        const w = Math.min(r, g, b);
        order.forEach((c, k) => put(k, ([r, g, b][c] - w) * m));
        put(3, w * m);
        break;
      }
      case 'drgb':
        put(0, 255 * m);
        order.forEach((c, k) => put(k + 1, [r, g, b][c]));
        break;
      case 'rgbd':
        order.forEach((c, k) => put(k, [r, g, b][c]));
        put(3, 255 * m);
        break;
      case 'dimmer':
        put(0, Math.max(r, g, b) * m);
        break;
      case 'strip':
        for (const part of stripParts(f)) {
          let out = universes.get(part.universe);
          if (!out) universes.set(part.universe, (out = new Uint8Array(512)));
          for (let p = 0; p < part.pixels; p++) {
            const rgb = list[part.first + p];
            if (!rgb) break;
            order.forEach((c, k) => (out[part.address - 1 + p * 3 + k] = clamp(Math.round(rgb[c] * m), 0, 255)));
          }
        }
        break;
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
        order.forEach((c, n) => put(k + n, [r, g, b][c]));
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
