// Projector planning: will these projectors cover this screen, bright enough and
// sharp enough for the audience? Everything here is plain numbers in metres, so
// the Plan panel, its tests and the CSV export all agree.
//
// The screen is a flat rectangle on the front wall. Each projector sits at a
// distance in front of it and throws an image whose width is distance / throw
// ratio. Lens shift moves the image as a fraction of its own size: vertical
// shift +0.5 puts the bottom edge of the image level with the lens, as in
// projector spec sheets.

export const PLAN_LIMITS = {
  projectors: 16,
  stack: 20,
  size: 200, // metres
  lumens: 100000,
  resolution: 16384,
};

// Generic lens classes, not one maker's specification: check the real
// projector's throw and shift chart before rigging.
export const LENSES = [
  { id: 'ust', label: 'Ultra short throw (0.25, fixed)', min: 0.25, max: 0.25, shiftV: 0, shiftH: 0, offset: 0.55 },
  { id: 'short', label: 'Short throw (0.5–0.8)', min: 0.5, max: 0.8, shiftV: 0.3, shiftH: 0.1 },
  { id: 'standard', label: 'Standard zoom (1.2–2.0)', min: 1.2, max: 2.0, shiftV: 0.6, shiftH: 0.25 },
  { id: 'wide', label: 'Wide zoom (0.8–1.2)', min: 0.8, max: 1.2, shiftV: 0.5, shiftH: 0.2 },
  { id: 'long', label: 'Long zoom (2.0–4.0)', min: 2.0, max: 4.0, shiftV: 0.6, shiftH: 0.25 },
  { id: 'very-long', label: 'Very long zoom (4.0–7.5)', min: 4.0, max: 7.5, shiftV: 0.5, shiftH: 0.2 },
];
export const RESOLUTIONS = [
  ['1920x1080', 'Full HD 1920 × 1080'],
  ['1920x1200', 'WUXGA 1920 × 1200'],
  ['2560x1600', 'WQXGA 2560 × 1600'],
  ['3840x2160', '4K UHD 3840 × 2160'],
  ['4096x2160', '4K DCI 4096 × 2160'],
];
export const HEATMAPS = [
  ['projection', 'Projectors'],
  ['lux', 'Brightness (lux)'],
  ['density', 'Pixel density'],
  ['acuity', 'Audience acuity'],
  ['overlap', 'Overlap'],
];
// Arcminutes a pixel may span for a seated viewer before it reads as a grid.
// Below ACUITY_FINE the extra resolution is invisible from there.
export const ACUITY_FINE = 0.7;
export const ACUITY_COARSE = 1.3;
export const CONTRAST_MIN = 5;
export const CONTRAST_IDEAL = 10;

export function defaultProjector(n = 0) {
  return {
    name: 'Projector ' + (n + 1),
    lens: 'standard',
    throw: 1.5,
    x: 0,
    distance: 9,
    height: 2.5,
    shiftV: 0,
    shiftH: 0,
    resolution: '1920x1200',
    lumens: 10000,
    stack: 1,
    brightness: 1,
  };
}
export function defaultPlan() {
  return {
    screen: { width: 6, height: 3.75, bottom: 0.6, gain: 1 },
    ambient: 20,
    observer: { distance: 8, eye: 1.65 },
    heatmap: 'projection',
    projectors: [defaultProjector()],
  };
}

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
export function validatePlan(data) {
  if (data === undefined || data === null) return defaultPlan();
  const ok =
    typeof data === 'object' &&
    data.screen &&
    num(data.screen.width, 0.1, PLAN_LIMITS.size) &&
    num(data.screen.height, 0.1, PLAN_LIMITS.size) &&
    num(data.screen.bottom, 0, PLAN_LIMITS.size) &&
    num(data.screen.gain, 0.1, 5) &&
    num(data.ambient, 0, 100000) &&
    data.observer &&
    num(data.observer.distance, 0.1, PLAN_LIMITS.size) &&
    num(data.observer.eye, 0, 20) &&
    HEATMAPS.some(([id]) => id === data.heatmap) &&
    Array.isArray(data.projectors) &&
    data.projectors.length <= PLAN_LIMITS.projectors &&
    data.projectors.every(validProjector);
  if (!ok) throw new Error('Invalid projector plan.');
  return {
    screen: { ...data.screen },
    ambient: data.ambient,
    observer: { ...data.observer },
    heatmap: data.heatmap,
    projectors: data.projectors.map((p) => ({ ...p })),
  };
}
function validProjector(p) {
  return (
    p &&
    typeof p.name === 'string' &&
    p.name.length <= 40 &&
    LENSES.some((l) => l.id === p.lens) &&
    num(p.throw, 0.1, 20) &&
    num(p.x, -PLAN_LIMITS.size, PLAN_LIMITS.size) &&
    num(p.distance, 0.05, PLAN_LIMITS.size) &&
    num(p.height, -PLAN_LIMITS.size, PLAN_LIMITS.size) &&
    num(p.shiftV, -2, 2) &&
    num(p.shiftH, -2, 2) &&
    parseResolution(p.resolution) !== null &&
    num(p.lumens, 1, PLAN_LIMITS.lumens) &&
    Number.isInteger(p.stack) &&
    p.stack >= 1 &&
    p.stack <= PLAN_LIMITS.stack &&
    num(p.brightness, 0.01, 2)
  );
}
export function parseResolution(text) {
  const m = /^(\d{3,5})x(\d{3,5})$/.exec(String(text));
  if (!m) return null;
  const [w, h] = [+m[1], +m[2]];
  return w <= PLAN_LIMITS.resolution && h <= PLAN_LIMITS.resolution ? [w, h] : null;
}
export const lensOf = (p) => LENSES.find((l) => l.id === p.lens) || LENSES[2];

// How close a value sits to its allowed range: ok, near (within the last tenth),
// or out.
function band(value, lo, hi) {
  const eps = 1e-9;
  if (value < lo - eps || value > hi + eps) return 'out';
  const room = Math.max(hi - lo, 0) * 0.1;
  if (hi > lo && (value < lo + room || value > hi - room) && !(value === lo && value === hi)) return 'near';
  return 'ok';
}

// Shift is fine anywhere up to the last tenth of the lens's range either way.
function shiftBand(value, max) {
  const v = Math.abs(value);
  return v > max + 1e-9 ? 'out' : v > max * 0.9 ? 'near' : 'ok';
}

// One projector's image on the wall plane and its figures.
export function projectorImage(p, plan) {
  const lens = lensOf(p),
    [resW, resH] = parseResolution(p.resolution),
    aspect = resW / resH;
  const ratio = lens.min === lens.max ? lens.min : p.throw;
  const width = p.distance / ratio,
    height = width / aspect;
  // A UST lens throws upward from below the image: its optical offset is fixed.
  const shiftV = lens.offset !== undefined ? lens.offset : p.shiftV,
    shiftH = lens.offset !== undefined ? 0 : p.shiftH;
  const cx = p.x + shiftH * width,
    cy = p.height + shiftV * height;
  const rect = { left: cx - width / 2, right: cx + width / 2, bottom: cy - height / 2, top: cy + height / 2 };
  const lumens = p.lumens * p.stack * p.brightness,
    area = width * height,
    lux = lumens / area,
    nits = (lux * plan.screen.gain) / Math.PI;
  const pixel = width / resW; // metres per pixel
  const fovH = 2 * Math.atan(1 / (2 * ratio)),
    fovV = 2 * Math.atan(1 / (2 * ratio * aspect));
  const status = {
    throw: lens.min === lens.max ? 'ok' : band(p.throw, lens.min, lens.max),
    shiftV: lens.offset !== undefined ? 'ok' : shiftBand(p.shiftV, lens.shiftV),
    shiftH: lens.offset !== undefined ? 'ok' : shiftBand(p.shiftH, lens.shiftH),
  };
  return {
    ratio,
    width,
    height,
    rect,
    lumens,
    lux,
    nits,
    contrast: plan.ambient > 0 ? (lux + plan.ambient) / plan.ambient : Infinity,
    pixel,
    pixelsPerMetre: 1 / pixel,
    acuity: arcminutes(pixel, viewDistance(plan)),
    fovH: (fovH * 180) / Math.PI,
    fovV: (fovV * 180) / Math.PI,
    // Focal length of a 35 mm-equivalent frame with the same horizontal view.
    focal35: 36 / (2 * Math.tan(fovH / 2)),
    status,
    worst: ['out', 'near', 'ok'].find((s) => Object.values(status).includes(s)),
  };
}
// The observer stands at the centre line looking at the screen.
function viewDistance(plan) {
  return plan.observer.distance;
}
export function arcminutes(size, distance) {
  return ((2 * Math.atan(size / (2 * distance)) * 180) / Math.PI) * 60;
}
export function acuityBand(arcmin) {
  return arcmin < ACUITY_FINE ? 'fine' : arcmin <= ACUITY_COARSE ? 'ideal' : 'coarse';
}

// Samples the screen on a grid. Each cell records how many projectors reach it,
// the brightest one's lux (blend-aware: an edge blend shows only one image at
// full strength) and that projector's pixel size.
export function sampleScreen(plan, columns = 48) {
  const { width, height, bottom } = plan.screen;
  const rows = Math.max(1, Math.round((columns * height) / width));
  const images = plan.projectors.map((p) => projectorImage(p, plan));
  const left = -width / 2,
    cells = [];
  let covered = 0,
    overlapped = 0,
    minLux = Infinity,
    maxLux = 0,
    minDensity = Infinity,
    maxAcuity = 0;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      const x = left + ((c + 0.5) / columns) * width,
        y = bottom + height - ((r + 0.5) / rows) * height;
      let count = 0,
        best = null;
      images.forEach((img, i) => {
        if (x < img.rect.left || x > img.rect.right || y < img.rect.bottom || y > img.rect.top) return;
        count++;
        if (!best || img.lux > best.lux) best = { ...img, index: i };
      });
      const cell = { count, lux: best?.lux || 0, pixel: best?.pixel || 0, acuity: best?.acuity || 0, index: best?.index ?? -1 };
      cells.push(cell);
      if (count) {
        covered++;
        minLux = Math.min(minLux, cell.lux);
        maxLux = Math.max(maxLux, cell.lux);
        minDensity = Math.min(minDensity, 1 / cell.pixel);
        maxAcuity = Math.max(maxAcuity, cell.acuity);
      }
      if (count > 1) overlapped++;
    }
  const total = rows * columns;
  return {
    columns,
    rows,
    cells,
    images,
    coverage: covered / total,
    overlap: overlapped / total,
    minLux: covered ? minLux : 0,
    maxLux,
    // Darkest covered spot against the ambient light on the screen.
    contrast: !covered ? 0 : plan.ambient > 0 ? (minLux + plan.ambient) / plan.ambient : Infinity,
    minDensity: covered ? minDensity : 0,
    maxAcuity,
  };
}

export function planSummary(plan) {
  const s = sampleScreen(plan);
  const notes = [];
  if (!plan.projectors.length) notes.push('Add a projector to start.');
  else {
    if (s.coverage < 0.999) notes.push(Math.round((1 - s.coverage) * 1000) / 10 + '% of the screen gets no image.');
    s.images.forEach((img, i) => {
      const name = plan.projectors[i].name;
      if (img.status.throw === 'out') notes.push(name + ': the lens cannot zoom to this throw ratio.');
      if (img.status.shiftV === 'out' || img.status.shiftH === 'out') notes.push(name + ': lens shift is beyond what this lens allows.');
      if (img.status.throw === 'near' || img.status.shiftV === 'near' || img.status.shiftH === 'near')
        notes.push(name + ': close to the lens limit; leave room for rigging error.');
    });
    if (s.coverage > 0 && s.contrast < CONTRAST_MIN)
      notes.push('Contrast against the room light is ' + s.contrast.toFixed(1) + ':1; aim for at least 5:1 (10:1 is better).');
    else if (s.coverage > 0 && s.contrast < CONTRAST_IDEAL)
      notes.push('Contrast is ' + s.contrast.toFixed(1) + ':1: watchable, 10:1 would look richer.');
    if (s.maxAcuity > ACUITY_COARSE) notes.push('From the audience position some pixels are large enough to see.');
  }
  return { ...s, notes };
}

const csvCell = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
const round = (v, n = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** n) / 10 ** n : '');
export function planCsv(plan) {
  const head = [
    'Name',
    'Lens',
    'Throw ratio',
    'Distance m',
    'Offset x m',
    'Lens height m',
    'Shift V %',
    'Shift H %',
    'Resolution',
    'Lumens each',
    'Stack',
    'Brightness %',
    'Image width m',
    'Image height m',
    'Lux',
    'Nits',
    'Pixels per m',
    'Pixel arcmin',
    'H FOV deg',
    'Lens status',
  ];
  const rows = plan.projectors.map((p) => {
    const img = projectorImage(p, plan);
    return [
      p.name,
      lensOf(p).label,
      round(img.ratio),
      p.distance,
      p.x,
      p.height,
      round(p.shiftV * 100, 1),
      round(p.shiftH * 100, 1),
      p.resolution,
      p.lumens,
      p.stack,
      round(p.brightness * 100, 0),
      round(img.width),
      round(img.height),
      round(img.lux, 0),
      round(img.nits, 0),
      round(img.pixelsPerMetre, 0),
      round(img.acuity),
      round(img.fovH, 1),
      img.worst,
    ];
  });
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

// Solve for the throw distance that gives a wanted image width.
export function distanceForWidth(p, width) {
  const lens = lensOf(p);
  return width * (lens.min === lens.max ? lens.min : p.throw);
}
