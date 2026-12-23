// The Plan page's room: screens, LED walls, projectors, trusses, lights,
// people and cameras in metres, and what the projectors do to every surface.
// Pure numbers, so the page, the study document, exports and tests agree.
// Axes: x right, y up, z towards the audience. A thing turned [0, 0, 0] with a
// lens looks along -z; a screen turned [0, 0, 0] faces +z.
import { LENSES, RESOLUTIONS, PLAN_LIMITS, ACUITY_FINE, ACUITY_COARSE, CONTRAST_MIN, CONTRAST_IDEAL, arcminutes } from './plan-model.js';
import { axes, makeShape, cleanModel, geometryOf } from './model3d.js';

export const VENUE_LIMITS = { objects: 200, projectors: 16, layers: 16, marks: 40, plate: 1200000, cells: 24000, ink: 4000 };
const RAD = Math.PI / 180;
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const n = length(a);
  return n > 1e-12 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- What can stand in the room ----
// Number fields: [key, label, unit, lowest, highest, step, default, scale].
// scale 100 shows 0.25 as 25 %. Choices: [key, label, options, default].
const SIZE = (w, h, d) => [
  ['w', 'Width', 'm', 0.01, 500, 0.1, w],
  ['h', 'Height', 'm', 0.01, 500, 0.1, h],
  ...(d === undefined ? [] : [['d', 'Depth', 'm', 0.01, 500, 0.1, d]]),
];
const SURFACE = [['gain', 'Surface gain', '×', 0.05, 5, 0.1, 0.8]];
export const TRUSSES = [
  ['span', 'Straight span'],
  ['tower', 'Tower'],
  ['goal', 'Goal post'],
  ['aframe', 'A-frame'],
  ['ladder', 'Ladder'],
  ['arc', 'Arc'],
  ['ring', 'Ring'],
];
export const THINGS = {
  screen: { label: 'Screen', target: true, numbers: [...SIZE(6, 3.375), ['gain', 'Surface gain', '×', 0.05, 5, 0.1, 1], ['curve', 'Curve (minus bulges out)', '°', -180, 180, 5, 0]], flags: [['rear', 'Can be lit from behind', false]], texts: [['source', 'Shows', 24, 'program']] },
  box: { label: 'Box or stage', target: false, numbers: [...SIZE(4, 1, 3), ...SURFACE] },
  steps: { label: 'Steps', target: false, numbers: [...SIZE(2, 1, 2), ...SURFACE] },
  cylinder: { label: 'Column', target: false, numbers: [...SIZE(0.6, 4, 0.6), ...SURFACE] },
  sphere: { label: 'Ball', target: true, numbers: [...SIZE(2, 2, 2), ...SURFACE] },
  dome: { label: 'Dome', target: true, numbers: [...SIZE(10, 5, 10), ...SURFACE] },
  model: { label: 'Model file', target: true, numbers: [['size', 'Size', '%', 1, 10000, 10, 1, 100], ...SURFACE] },
  led: {
    label: 'LED wall',
    target: false,
    numbers: [
      ['cols', 'Tiles across', '', 1, 200, 1, 10],
      ['rows', 'Tiles up', '', 1, 100, 1, 6],
      ['tileW', 'Tile width', 'mm', 50, 2000, 10, 0.5, 1000],
      ['tileH', 'Tile height', 'mm', 50, 2000, 10, 0.5, 1000],
      ['pxW', 'Pixels across a tile', 'px', 4, 1024, 8, 128],
      ['pxH', 'Pixels up a tile', 'px', 4, 1024, 8, 128],
      ['angle', 'Angle between tiles (minus bulges out)', '°', -45, 45, 0.5, 0],
      ['nits', 'Full brightness', 'nits', 10, 20000, 100, 1200],
      ['brightness', 'Run at', '%', 1, 100, 5, 1, 100],
      ['weight', 'Tile weight', 'kg', 0, 200, 0.5, 8],
      ['power', 'Tile power, at most', 'W', 0, 2000, 10, 150],
    ],
    texts: [['source', 'Shows', 24, 'program']],
  },
  projector: {
    label: 'Projector',
    numbers: [
      ['throw', 'Throw ratio', ':1', 0.1, 20, 0.05, 1.5],
      ['throwMin', 'Lens from', ':1', 0.1, 20, 0.05, 1.2],
      ['throwMax', 'Lens to', ':1', 0.1, 20, 0.05, 2],
      ['shiftV', 'Vertical shift', '%', -200, 200, 1, 0, 100],
      ['shiftH', 'Horizontal shift', '%', -200, 200, 1, 0, 100],
      ['shiftUp', 'Shift limit, up', '%', 0, 200, 5, 0.6, 100],
      ['shiftDown', 'Shift limit, down', '%', 0, 200, 5, 0.6, 100],
      ['shiftLeft', 'Shift limit, left', '%', 0, 200, 5, 0.25, 100],
      ['shiftRight', 'Shift limit, right', '%', 0, 200, 5, 0.25, 100],
      ['offset', 'Fixed upward offset', '%', -200, 200, 5, 0, 100],
      ['pxW', 'Pixels across', 'px', 100, PLAN_LIMITS.resolution, 1, 1920],
      ['pxH', 'Pixels down', 'px', 100, PLAN_LIMITS.resolution, 1, 1200],
      ['lumens', 'Lumens per unit', 'lm', 1, PLAN_LIMITS.lumens, 500, 10000],
      ['brightness', 'Lamp brightness', '%', 1, 200, 5, 1, 100],
      ['stack', 'Units stacked', '×', 1, PLAN_LIMITS.stack, 1, 1],
      ['stackX', 'Next unit, sideways', 'm', -5, 5, 0.05, 0],
      ['stackY', 'Next unit, upwards', 'm', -5, 5, 0.05, 0.35],
      ['focus', 'Focus distance (0 is automatic)', 'm', 0, 500, 0.1, 0],
      ['fstop', 'Lens f-number', 'f/', 0.8, 16, 0.1, 2.4],
      ['chip', 'Imaging chip width', 'mm', 2, 60, 0.1, 0.0142, 1000],
      ['bodyW', 'Body width', 'm', 0.05, 3, 0.05, 0.5],
      ['bodyH', 'Body height', 'm', 0.05, 3, 0.05, 0.2],
      ['bodyD', 'Body depth', 'm', 0.05, 3, 0.05, 0.55],
      ['weight', 'Weight per unit', 'kg', 0, 500, 1, 18],
      ['power', 'Power per unit, at most', 'W', 0, 20000, 50, 900],
    ],
    flags: [['hung', 'Hung upside down', false], ['off', 'Switched off', false]],
    texts: [['lens', 'Lens', 20, 'standard'], ['mirror', 'Fold mirror', 24, '']],
  },
  mirror: { label: 'Fold mirror', numbers: SIZE(1, 0.7) },
  truss: { label: 'Truss', numbers: [...SIZE(6, 4), ['section', 'Truss width', 'm', 0.05, 2, 0.05, 0.3], ['sweep', 'Arc angle', '°', 10, 360, 10, 180]], texts: [['shape', 'Shape', 10, 'span']] },
  light: {
    label: 'Moving light',
    numbers: [
      ['pan', 'Pan', '°', -360, 360, 5, 0],
      ['tilt', 'Tilt from straight down', '°', -180, 180, 5, 30],
      ['beam', 'Beam angle', '°', 1, 120, 1, 12],
      ['lumens', 'Lumens', 'lm', 1, PLAN_LIMITS.lumens, 500, 8000],
      ['fixture', 'Follow light number (0 is none)', '', 0, 512, 1, 0],
      ['weight', 'Weight', 'kg', 0, 200, 1, 20],
      ['power', 'Power, at most', 'W', 0, 5000, 10, 400],
    ],
    colours: [['colour', 'Colour', '#ffd9a0']],
  },
  camera: { label: 'Camera', numbers: [['focal', 'Focal length (full frame)', 'mm', 6, 800, 1, 35], ['pxW', 'Pixels across', 'px', 160, 8192, 1, 1920], ['pxH', 'Pixels down', 'px', 120, 8192, 1, 1080]] },
  person: { label: 'Person', numbers: [['eye', 'Eye height', 'm', 0.3, 2.5, 0.05, 1.65]] },
  note: { label: 'Note', texts: [['text', 'Note', 240, 'Note']] },
  measure: { label: 'Measurement' },
  ink: { label: 'Drawing', colours: [['colour', 'Colour', '#ffd166']] },
};
export const BLOCKING = ['screen', 'box', 'steps', 'cylinder', 'sphere', 'dome', 'model', 'led', 'person'];
const RECEIVING = ['screen', 'box', 'steps', 'cylinder', 'sphere', 'dome', 'model'];
export const MOUNTED = ['projector', 'light', 'led', 'camera', 'screen'];
export const canReceive = (kind) => RECEIVING.includes(kind);

export const MODES = [
  ['picture', 'The picture'],
  ['projection', 'Which projector'],
  ['overlap', 'Overlap'],
  ['lux', 'Light on the surface (lux)'],
  ['nits', 'Brightness seen (nits)'],
  ['contrast', 'Contrast against the room light'],
  ['density', 'Pixels per metre'],
  ['stretch', 'Pixel stretch'],
  ['focus', 'Focus'],
  ['acuity', 'What a person can resolve'],
];
export const RAMP_MODES = ['lux', 'nits', 'density', 'stretch'];

const LENS_NUMBERS = (l) => ({ lens: l.id, throwMin: l.min, throwMax: l.max, shiftUp: l.shiftV, shiftDown: l.shiftV, shiftLeft: l.shiftH, shiftRight: l.shiftH, offset: l.offset || 0 });
export const useLens = (p, id) => {
  const lens = LENSES.find((l) => l.id === id);
  if (!lens) return { ...p, lens: 'custom' };
  return { ...p, ...LENS_NUMBERS(lens), throw: clamp(p.throw, lens.min, lens.max), ...(lens.offset !== undefined && { shiftV: 0, shiftH: 0 }) };
};
export const lensChoices = () => [...LENSES.map((l) => [l.id, l.label]), ['custom', 'Own figures']];
export const resolutionChoices = () => RESOLUTIONS;

let counter = 0;
export function freshId(objects = []) {
  const used = new Set(objects.map((o) => o.id));
  let id;
  do id = 'v' + (++counter).toString(36);
  while (used.has(id));
  return id;
}
export function newThing(kind, objects = [], extra = {}) {
  const spec = THINGS[kind];
  if (!spec) throw new Error('Unknown kind of object.');
  const count = objects.filter((o) => o.kind === kind).length + 1;
  const o = { id: freshId(objects), kind, name: spec.label + ' ' + count, layer: 'main', pos: [0, 0, 0], turn: [0, 0, 0] };
  for (const [key, , , , , , value] of spec.numbers || []) o[key] = value;
  for (const [key, , value] of spec.flags || []) o[key] = value;
  for (const [key, , , value] of spec.texts || []) o[key] = value;
  for (const [key, , value] of spec.colours || []) o[key] = value;
  if (canReceive(kind)) o.target = spec.target;
  if (kind === 'screen') o.pos = [0, 0.8, 0];
  if (kind === 'led') o.pos = [0, 1, 0];
  if (kind === 'projector') o.pos = [0, 2.5, 9];
  if (kind === 'light') o.pos = [0, 4, 2];
  if (kind === 'camera') o.pos = [0, 1.7, 10];
  if (kind === 'person') o.pos = [0, 0, 7];
  if (kind === 'mirror') Object.assign(o, { pos: [0, 2.2, 7], turn: [45, 0, 0] });
  if (kind === 'measure') o.points = [{ at: [0, 0, 0] }, { at: [1, 0, 0] }];
  if (kind === 'ink') o.lines = [];
  return { ...o, ...extra };
}
export function defaultVenue() {
  return {
    version: 1,
    floor: { w: 20, d: 20, light: true },
    ambient: 20,
    exposure: 1,
    haze: 0.4,
    plate: null,
    layers: [{ id: 'main', name: 'Everything' }],
    objects: [],
    view: { mode: 'picture', blend: true, log: false, low: null, high: null, who: '', shadows: true },
    flight: { loop: false, marks: [] },
    title: { project: '', client: '', author: '', revision: '', date: '' },
    study: { pages: ['cover', 'overview', 'projectors', 'led', 'people', 'light'], mode: 'picture', detail: 'density', person: 'acuity' },
  };
}
export const usesVenue = (v) => !!v && (v.objects.length > 0 || !!v.plate);

// ---- Reading a saved room ----
const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const three = (v, far = 5000) => Array.isArray(v) && v.length === 3 && v.every((n) => num(n, -far, far));
const word = (v, max) => typeof v === 'string' && v.length <= max;
const ident = (v) => word(v, 24) && /^[\w-]+$/.test(v);
const colour = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const bad = (what) => {
  throw new Error('Invalid plan: ' + what + '.');
};
export const STUDY_PAGES = [
  ['cover', 'Cover'],
  ['overview', 'Overview from four sides'],
  ['projectors', 'One page for each projector'],
  ['led', 'One page for each LED wall'],
  ['people', 'One page for each person and camera'],
  ['light', 'Light, contrast and overlap'],
  ['notes', 'Your own text'],
];
function cleanThing(o) {
  const spec = THINGS[o?.kind];
  if (!spec) bad('unknown object');
  const what = String(o.name || spec.label).slice(0, 40);
  if (!ident(o.id) || !word(o.name, 60) || !ident(o.layer) || !three(o.pos) || !three(o.turn, 720)) bad(what);
  const out = { id: o.id, kind: o.kind, name: o.name, layer: o.layer, pos: [...o.pos], turn: [...o.turn] };
  for (const [key, label, , lo, hi, , value, scale = 1] of spec.numbers || []) {
    const v = o[key] === undefined ? value : o[key];
    if (!num(v, lo / scale - 1e-9, hi / scale + 1e-9)) bad(what + ', ' + label.toLowerCase());
    out[key] = v;
  }
  for (const [key, , value] of spec.flags || []) out[key] = o[key] === undefined ? value : o[key] === true;
  for (const [key, label, max, value] of spec.texts || []) {
    const v = o[key] === undefined ? value : o[key];
    if (!word(v, max)) bad(what + ', ' + label.toLowerCase());
    out[key] = v;
  }
  for (const [key, , value] of spec.colours || []) out[key] = colour(o[key]) ? o[key] : value;
  if (canReceive(o.kind)) out.target = o.target === undefined ? spec.target : o.target === true;
  if (o.locked === true) out.locked = true;
  if (o.kind === 'projector') for (const key of ['stack', 'pxW', 'pxH']) if (!Number.isInteger(out[key])) bad(what);
  if (o.kind === 'led') for (const key of ['cols', 'rows', 'pxW', 'pxH']) if (!Number.isInteger(out[key])) bad(what);
  if (o.kind === 'truss' && !TRUSSES.some(([id]) => id === out.shape)) bad(what);
  if (o.kind === 'model') out.file = cleanModel({ kind: 'file', size: [1, 1, 1], map: 'front', look: 'none', colour: '#ffffff', width: 0.03, beats: 4, shade: 0, pairs: [], file: o.file }).file;
  if (o.mount) {
    if (!ident(o.mount.to) || !num(o.mount.along, 0, 1) || !num(o.mount.drop, -20, 50)) bad(what + ', mounting');
    out.mount = { to: o.mount.to, along: o.mount.along, drop: o.mount.drop, ...(o.mount.chord === 1 && { chord: 1 }) };
  }
  if (o.kind === 'measure') {
    if (!Array.isArray(o.points) || o.points.length < 2 || o.points.length > 3) bad(what);
    out.points = o.points.map((p) => {
      if (!three(p?.at) || (p.on !== undefined && !ident(p.on))) bad(what);
      return { at: [...p.at], ...(p.on && { on: p.on }) };
    });
  }
  if (o.kind === 'ink') {
    if (!Array.isArray(o.lines) || o.lines.some((l) => !Array.isArray(l) || !l.every((n) => num(n, -5000, 5000))) || o.lines.flat().length > VENUE_LIMITS.ink) bad(what);
    out.lines = o.lines.map((l) => [...l]);
  }
  return out;
}
export function validateVenue(data) {
  const base = defaultVenue();
  if (data === undefined || data === null) return base;
  if (typeof data !== 'object' || data.version !== 1) bad('unknown version');
  const floor = data.floor || base.floor;
  if (!num(floor.w, 1, 1000) || !num(floor.d, 1, 1000)) bad('floor');
  if (!num(data.ambient, 0, 100000) || !num(data.exposure, 0.001, 1000) || !num(data.haze, 0, 1)) bad('room light');
  if (!Array.isArray(data.layers) || !data.layers.length || data.layers.length > VENUE_LIMITS.layers) bad('layers');
  const layers = data.layers.map((l) => {
    if (!ident(l?.id) || !word(l.name, 40)) bad('layers');
    return { id: l.id, name: l.name, ...(l.hidden === true && { hidden: true }) };
  });
  if (!Array.isArray(data.objects) || data.objects.length > VENUE_LIMITS.objects) bad('too many objects');
  const objects = data.objects.map(cleanThing);
  if (new Set(objects.map((o) => o.id)).size !== objects.length || new Set(layers.map((l) => l.id)).size !== layers.length) bad('two objects share an id');
  if (objects.filter((o) => o.kind === 'projector').length > VENUE_LIMITS.projectors) bad('more than ' + VENUE_LIMITS.projectors + ' projectors');
  for (const o of objects) if (!layers.some((l) => l.id === o.layer)) o.layer = layers[0].id;
  let plate = null;
  if (data.plate) {
    const p = data.plate;
    if (typeof p.src !== 'string' || p.src.length > VENUE_LIMITS.plate || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(p.src)) bad('floor plan picture');
    if (!num(p.w, 0.1, 5000) || !num(p.aspect, 0.01, 100) || !num(p.x, -5000, 5000) || !num(p.z, -5000, 5000) || !num(p.turn, -360, 360) || !num(p.opacity, 0, 1) || !word(p.name, 80)) bad('floor plan');
    plate = { name: p.name, src: p.src, w: p.w, aspect: p.aspect, x: p.x, z: p.z, turn: p.turn, opacity: p.opacity };
  }
  const v = { ...base.view, ...data.view };
  if (!MODES.some(([id]) => id === v.mode) || !word(v.who, 24) || (v.low !== null && !num(v.low, 0, 1e6)) || (v.high !== null && !num(v.high, 0, 1e6))) bad('view');
  const flight = data.flight || base.flight;
  if (!Array.isArray(flight.marks) || flight.marks.length > VENUE_LIMITS.marks) bad('flythrough');
  const marks = flight.marks.map((m) => {
    if (!word(m?.name, 40) || !three(m.pos) || !three(m.turn, 7200) || !num(m.focal, 6, 800) || !num(m.seconds, 0.1, 120)) bad('flythrough');
    return { name: m.name, pos: [...m.pos], turn: [...m.turn], focal: m.focal, seconds: m.seconds };
  });
  const title = Object.fromEntries(Object.keys(base.title).map((k) => [k, word(data.title?.[k], 80) ? data.title[k] : '']));
  const study = { ...base.study, ...data.study },
    mode = (m, other) => (MODES.some(([id]) => id === m) ? m : other);
  return {
    version: 1,
    floor: { w: floor.w, d: floor.d, light: floor.light !== false },
    ambient: data.ambient,
    exposure: data.exposure,
    haze: data.haze,
    plate,
    layers,
    objects,
    view: { mode: v.mode, blend: v.blend !== false, log: v.log === true, low: v.low, high: v.high, who: v.who, shadows: v.shadows !== false },
    flight: { loop: flight.loop === true, marks },
    title,
    study: {
      // In the order they were put in.
      pages: [...new Set(Array.isArray(study.pages) ? study.pages : [])].filter((id) => STUDY_PAGES.some(([known]) => known === id)),
      heading: word(study.heading, 80) ? study.heading : 'Notes',
      notes: typeof study.notes === 'string' ? study.notes.slice(0, 6000) : '',
      mode: mode(study.mode, 'picture'),
      detail: mode(study.detail, 'density'),
      person: mode(study.person, 'acuity'),
    },
  };
}

// ---- Where everything stands ----
export const frameOf = (o) => {
  const [right, up, back] = axes(o.turn);
  return { pos: o.pos, right, up, back };
};
export const toWorld = (f, [x, y, z]) => [0, 1, 2].map((k) => f.pos[k] + f.right[k] * x + f.up[k] * y + f.back[k] * z);
export const toLocal = (f, p) => {
  const d = sub(p, f.pos);
  return [dot(d, f.right), dot(d, f.up), dot(d, f.back)];
};
// The line a truss carries its load on, in its own axes, from along 0 to 1.
export function trussPoint(o, along, chord = 0) {
  const { w, h, section: s } = o,
    lift = chord ? s : 0;
  if (o.shape === 'tower') return [0, along * h, s / 2];
  if (o.shape === 'ring') return [(Math.sin(along * 2 * Math.PI) * w) / 2, h + lift, (Math.cos(along * 2 * Math.PI) * w) / 2];
  if (o.shape === 'arc') {
    const a = (along - 0.5) * o.sweep * RAD;
    return [(Math.sin(a) * w) / 2, h + lift, (Math.cos(a) * w) / 2];
  }
  if (o.shape === 'ladder') return [(along - 0.5) * w, h + (chord ? 1 : 0), 0];
  return [(along - 0.5) * w, h + lift, 0];
}
// Straight pieces of a truss, for drawing: [from, to] in its own axes.
export function trussPieces(o) {
  const { w, h } = o,
    x = w / 2;
  if (o.shape === 'tower') return [[[0, 0, 0], [0, h, 0]]];
  if (o.shape === 'goal') return [[[-x, 0, 0], [-x, h, 0]], [[x, 0, 0], [x, h, 0]], [[-x, h, 0], [x, h, 0]]];
  if (o.shape === 'aframe') {
    const z = h * 0.35;
    return [[[-x, h, 0], [x, h, 0]], ...[-x, x].flatMap((side) => [[[side, 0, -z], [side, h, 0]], [[side, 0, z], [side, h, 0]]])];
  }
  if (o.shape === 'ladder') {
    const rungs = Math.max(2, Math.round(w / 0.8));
    return [[[-x, h, 0], [x, h, 0]], [[-x, h + 1, 0], [x, h + 1, 0]], ...Array.from({ length: rungs + 1 }, (_, i) => [[-x + (w * i) / rungs, h, 0], [-x + (w * i) / rungs, h + 1, 0]])];
  }
  if (o.shape === 'arc' || o.shape === 'ring') {
    const n = o.shape === 'ring' ? 24 : Math.max(4, Math.round(o.sweep / 12));
    return Array.from({ length: n }, (_, i) => [trussPoint(o, i / n), trussPoint(o, (i + 1) / n)]);
  }
  return [[[-x, h, 0], [x, h, 0]]];
}
// The room with mounted things moved to where their truss holds them and only
// the layers that show (all: every layer).
export function resolveVenue(venue, { all = false } = {}) {
  const hidden = new Set(all ? [] : venue.layers.filter((l) => l.hidden).map((l) => l.id));
  const byId = new Map(venue.objects.map((o) => [o.id, o]));
  const objects = venue.objects
    .filter((o) => !hidden.has(o.layer))
    .map((o) => {
      const truss = o.mount && byId.get(o.mount.to);
      if (truss?.kind !== 'truss') return o;
      const p = toWorld(frameOf(truss), trussPoint(truss, o.mount.along, o.mount.chord));
      // Screens and LED walls hang by their top edge.
      const own = o.kind === 'screen' ? o.h : o.kind === 'led' ? o.rows * o.tileH : 0;
      return { ...o, pos: [p[0], p[1] - o.mount.drop - own, p[2]] };
    });
  return { ...venue, objects };
}

// ---- Shapes ----
// A bent strip: x across 0..1, y up in metres. angle is the whole bend; plus
// brings the edges towards the audience.
function bend(width, height, angle, columns, rows) {
  const points = [], faces = [], uvs = [],
    t = angle * RAD,
    r = Math.abs(t) > 1e-6 ? width / t : 0;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= columns; i++) {
      const a = (i / columns - 0.5) * t;
      points.push([r ? r * Math.sin(a) : (i / columns - 0.5) * width, height * (1 - j / rows), r ? r * (1 - Math.cos(a)) : 0]);
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const k = j * (columns + 1) + i,
        uv = (c, d) => [(i + c) / columns, (j + d) / rows];
      faces.push([k, k + columns + 1, k + 1], [k + 1, k + columns + 1, k + columns + 2]);
      uvs.push([uv(0, 0), uv(0, 1), uv(1, 0)], [uv(1, 0), uv(0, 1), uv(1, 1)]);
    }
  return { points, faces, uvs };
}
export function ledSize(o) {
  const width = o.cols * o.tileW,
    height = o.rows * o.tileH,
    a = Math.abs(o.angle) * RAD,
    radius = a ? o.tileW / 2 / Math.tan(a / 2) : Infinity,
    half = (o.cols * a) / 2;
  const chord = a ? 2 * (o.tileW / 2 / Math.sin(a / 2)) * Math.sin(half) : width,
    depth = a ? (o.tileW / 2 / Math.sin(a / 2)) * (1 - Math.cos(half)) : 0;
  return {
    width,
    height,
    pxW: o.cols * o.pxW,
    pxH: o.rows * o.pxH,
    pitch: o.tileW / o.pxW,
    radius,
    chord,
    depth,
    nits: o.nits * o.brightness,
    weight: o.cols * o.rows * o.weight,
    power: o.cols * o.rows * o.power,
  };
}
const shapes = new Map();
// The object's own shape, unmoved: { points, faces, uvs }.
export function shapeOf(o) {
  if (o.kind === 'model') {
    const g = geometryOf({ kind: 'file', file: o.file });
    if (o.size === 1) return g;
    return { ...g, points: g.points.map((p) => p.map((v) => v * o.size)) };
  }
  const key = [o.kind, o.w, o.h, o.d, o.curve, o.cols, o.rows, o.tileW, o.tileH, o.angle, o.eye].join();
  if (shapes.has(key)) return shapes.get(key);
  let g;
  if (o.kind === 'screen') g = bend(o.w, o.h, o.curve, o.curve ? Math.max(8, Math.ceil(Math.abs(o.curve) / 4)) : 1, 1);
  else if (o.kind === 'led') g = bend(o.cols * o.tileW, o.rows * o.tileH, o.angle * o.cols, o.angle ? o.cols : 1, 1);
  else if (o.kind === 'mirror') {
    g = bend(o.w, o.h, 0, 1, 1);
    g.points = g.points.map(([x, y, z]) => [x, y - o.h / 2, z]);
  } else if (o.kind === 'person') g = makeShape('cylinder', [0.42, o.eye + 0.12, 0.28]);
  else if (['box', 'steps', 'cylinder', 'sphere', 'dome'].includes(o.kind)) g = makeShape(o.kind, [o.w, o.h, o.d]);
  else g = { points: [], faces: [] };
  if (shapes.size > 200) shapes.clear();
  shapes.set(key, g);
  return g;
}
export function meshOf(o) {
  const g = shapeOf(o),
    f = frameOf(o);
  return { ...g, points: g.points.map((p) => toWorld(f, p)) };
}

// ---- What is in the way ----
// Boxes in boxes round triangles, so a ray meets only a few of them.
export function buildTree(triangles) {
  const mid = triangles.map((t) => [0, 1, 2].map((k) => (t.a[k] + t.b[k] + t.c[k]) / 3));
  const build = (list, depth) => {
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const i of list) for (const p of [triangles[i].a, triangles[i].b, triangles[i].c]) for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], p[k]);
      high[k] = Math.max(high[k], p[k]);
    }
    if (list.length <= 6 || depth > 24) return { low, high, list };
    const k = [0, 1, 2].reduce((best, i) => (high[i] - low[i] > high[best] - low[best] ? i : best), 0);
    list.sort((a, b) => mid[a][k] - mid[b][k]);
    const half = list.length >> 1;
    return { low, high, kids: [build(list.slice(0, half), depth + 1), build(list.slice(half), depth + 1)] };
  };
  return { triangles, root: triangles.length ? build(triangles.map((_, i) => i), 0) : null };
}
// The first triangle on the way from `from` along `dir` before `far` (in
// lengths of dir), or null. any: stop at the first found.
export function castRay(tree, from, dir, far = Infinity, { any = false, skip = null } = {}) {
  let hit = null;
  const stack = tree.root ? [tree.root] : [];
  while (stack.length) {
    const node = stack.pop();
    let t0 = 1e-6, t1 = far;
    for (let k = 0; k < 3 && t0 <= t1; k++) {
      const inv = 1 / dir[k],
        a = (node.low[k] - 1e-6 - from[k]) * inv,
        b = (node.high[k] + 1e-6 - from[k]) * inv;
      if (Number.isNaN(a) || Number.isNaN(b)) continue;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 > t1) continue;
    if (node.kids) {
      stack.push(...node.kids);
      continue;
    }
    for (const i of node.list) {
      const { a, b, c, id } = tree.triangles[i];
      if (skip?.(id)) continue;
      const e1 = sub(b, a), e2 = sub(c, a), p = cross(dir, e2), det = dot(e1, p);
      if (Math.abs(det) < 1e-14) continue;
      const s = sub(from, a), u = dot(s, p) / det;
      if (u < 0 || u > 1) continue;
      const q = cross(s, e1), v = dot(dir, q) / det;
      if (v < 0 || u + v > 1) continue;
      const t = dot(e2, q) / det;
      if (t > 1e-6 && t < far) {
        far = t;
        hit = { t, id, at: add(from, dir, t) };
        if (any) return hit;
      }
    }
  }
  return hit;
}
const treeOf = (objects) => {
  const triangles = [];
  for (const o of objects) {
    const m = meshOf(o);
    for (const f of m.faces) triangles.push({ a: m.points[f[0]], b: m.points[f[1]], c: m.points[f[2]], id: o.id });
  }
  return buildTree(triangles);
};
// Screens are thin: seen from above a click would miss them, so their middle
// line counts too.
const edgeSpots = (o) => {
  const points = shapeOf(o).points, f = frameOf(o), n = points.length / 2;
  return Array.from({ length: 13 }, (_, i) => {
    const k = (i / 12) * (n - 1), j = Math.min(n - 2, Math.floor(k)), at = (m) => points[m].map((v, q) => (v + points[n + m][q]) / 2), [a, b] = [at(j), at(j + 1)];
    return [toWorld(f, a.map((v, q) => v + (b[q] - v) * (k - j))), 0.2];
  });
};
// What a click meets: { id, at } in the room. Projectors, lights and cameras
// count as small balls.
export function pickThing(room, from, dir) {
  const hit = castRay(treeOf(room.objects.filter((o) => BLOCKING.includes(o.kind) || o.kind === 'mirror')), from, dir);
  let best = hit;
  for (const o of room.objects) {
    const spots = o.kind === 'projector' ? [[o.pos, Math.max(0.25, o.bodyW / 2)]] : o.kind === 'light' || o.kind === 'camera' || o.kind === 'note' ? [[o.pos, 0.3]] : o.kind === 'truss' ? trussPieces(o).flatMap(([a, b]) => Array.from({ length: 9 }, (_, i) => [toWorld(frameOf(o), [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * i) / 8)), Math.max(o.section, length(sub(b, a)) / 14)])) : o.kind === 'measure' ? [[measureOf(room, o).middle, 0.25]] : o.kind === 'screen' || o.kind === 'led' ? edgeSpots(o) : [];
    for (const [centre, r] of spots) {
      const d = sub(centre, from), along = dot(d, dir) / dot(dir, dir);
      if (along <= 0 || length(sub(d, dir.map((v) => v * along))) > r) continue;
      if (!best || along - r < best.t) best = { t: along, id: o.id, at: centre };
    }
  }
  return best;
}

// ---- Projectors ----
const band = (v, lo, hi) => {
  const room = (hi - lo) * 0.1;
  if (v < lo - 1e-9 || v > hi + 1e-9) return 'out';
  return hi - lo > 1e-9 && ((v < lo + room - 1e-9 && lo !== 0) || (v > hi - room + 1e-9 && hi !== 0)) ? 'near' : 'ok';
};
const shiftBand = (v, minus, plus) => {
  const limit = v < 0 ? minus : plus;
  return Math.abs(v) > limit + 1e-9 ? 'out' : v && Math.abs(v) > limit * 0.9 + 1e-9 ? 'near' : 'ok';
};
const reflect = (v, n) => add(v, n, -2 * dot(v, n));
// Everything the light sums need to know about one projector. With a fold
// mirror this is its image behind the mirror.
export function lensOfThing(o, room) {
  const { right, up, back } = frameOf(o),
    aspect = o.pxW / o.pxH,
    ratio = o.throw,
    lift = (o.shiftV + o.offset) * (o.hung ? -1 : 1);
  const lens = { id: o.id, pos: o.pos, right, up, axis: back.map((v) => -v), ratio, aspect, sx: o.shiftH, sy: lift, lumens: o.off ? 0 : o.lumens * o.stack * o.brightness, pxW: o.pxW, pxH: o.pxH, flip: false, mirror: null };
  const mirror = o.mirror && room.objects.find((m) => m.id === o.mirror && m.kind === 'mirror');
  if (mirror) {
    const f = frameOf(mirror), n = f.back;
    lens.mirror = { frame: f, w: mirror.w, h: mirror.h, real: { pos: lens.pos, right: lens.right, up: lens.up, axis: lens.axis } };
    lens.pos = add(o.pos, n, -2 * dot(sub(o.pos, f.pos), n));
    lens.right = reflect(right, n);
    lens.up = reflect(up, n);
    lens.axis = reflect(lens.axis, n);
    lens.flip = true;
  }
  return lens;
}
// Where a point lands in the projector's picture, 0..1 from its top left, and
// how far in front it is.
export function seeFrom(lens, p) {
  const d = sub(p, lens.pos),
    z = dot(d, lens.axis);
  if (z <= 1e-6) return null;
  return [0.5 + (dot(d, lens.right) / z) * lens.ratio - lens.sx, 0.5 - (dot(d, lens.up) / z) * lens.ratio * lens.aspect + lens.sy, z];
}
// The direction of a spot of the picture, with a length of 1 along the axis.
export function rayOf(lens, u, v) {
  const x = (u - 0.5 + lens.sx) / lens.ratio,
    y = (0.5 - v + lens.sy) / lens.ratio / lens.aspect;
  return [0, 1, 2].map((k) => lens.axis[k] + lens.right[k] * x + lens.up[k] * y);
}
export const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];
// Where the beam crosses the mirror: its corners in the mirror's own axes.
export function mirrorFootprint(o, room) {
  const lens = lensOfThing(o, room);
  if (!lens.mirror) return null;
  const { frame, w, h, real } = lens.mirror,
    direct = { ...lens, ...real };
  const corners = CORNERS.map(([u, v]) => {
    const d = rayOf(direct, u, v),
      t = dot(sub(frame.pos, real.pos), frame.back) / dot(d, frame.back);
    return t > 0 && Number.isFinite(t) ? toLocal(frame, add(real.pos, d, t)) : null;
  });
  if (corners.includes(null)) return { corners: null, over: true };
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  return { corners, over: Math.max(...xs.map(Math.abs)) > w / 2 + 1e-6 || Math.max(...ys.map(Math.abs)) > h / 2 + 1e-6, low: [Math.min(...xs), Math.min(...ys)], high: [Math.max(...xs), Math.max(...ys)] };
}
// The mirror just large enough for its projector's beam, with a margin.
export function fitMirror(o, room, margin = 0.03) {
  const mirror = room.objects.find((m) => m.id === o.mirror),
    foot = mirror && mirrorFootprint(o, room);
  if (!foot?.corners) return null;
  const centre = [(foot.low[0] + foot.high[0]) / 2, (foot.low[1] + foot.high[1]) / 2, 0];
  return { ...mirror, pos: toWorld(frameOf(mirror), centre), w: clamp(foot.high[0] - foot.low[0] + 2 * margin, 0.01, 500), h: clamp(foot.high[1] - foot.low[1] + 2 * margin, 0.01, 500) };
}
// Turns a projector so that the middle of its picture lands on a point, and
// zooms so the picture is `width` wide there when the lens can.
export function aimProjector(o, target, width = 0) {
  const d = sub(target, o.pos), far = length(d);
  const turn = [Math.atan2(d[0], -d[2]) / RAD, Math.atan2(d[1], Math.hypot(d[0], d[2])) / RAD, 0];
  const out = { ...o, turn };
  if (width) out.throw = clamp(far / width, o.throwMin, o.throwMax);
  // The middle of a shifted picture is off the axis; undo that with the tilt and pan.
  const lift = (o.shiftV + o.offset) * (o.hung ? -1 : 1), aspect = o.pxW / o.pxH;
  out.turn[1] -= Math.atan(lift / out.throw / aspect) / RAD;
  out.turn[0] -= Math.atan(o.shiftH / out.throw) / RAD;
  return out;
}

// ---- Light on every surface ----
// Splits triangles until no side is longer than `side`.
function pieces(mesh, side, budget) {
  const out = [];
  const stack = mesh.faces.map((f, i) => [...f.map((v) => mesh.points[v]), ...(mesh.uvs?.[i] || [[0, 0], [0, 0], [0, 0]])]);
  while (stack.length) {
    const [a, b, c, ta, tb, tc] = stack.pop(),
      l = [length(sub(b, a)), length(sub(c, b)), length(sub(a, c))],
      longest = l.indexOf(Math.max(...l));
    if (l[longest] <= side || out.length + stack.length > budget) {
      out.push([a, b, c, ta, tb, tc]);
      continue;
    }
    const half = (p, q) => p.map((v, k) => (v + q[k]) / 2);
    if (longest === 0) stack.push([a, half(a, b), c, ta, half(ta, tb), tc], [half(a, b), b, c, half(ta, tb), tb, tc]);
    else if (longest === 1) stack.push([a, b, half(b, c), ta, tb, half(tb, tc)], [a, half(b, c), c, ta, half(tb, tc), tc]);
    else stack.push([a, b, half(c, a), ta, tb, half(tc, ta)], [half(c, a), b, c, half(tc, ta), tb, tc]);
  }
  return out;
}
export const floorThing = (venue) => ({ id: 'floor', kind: 'floor', name: 'Floor', gain: 0.4, target: false });
function floorMesh({ w, d }) {
  const [x, z] = [w / 2, d / 2];
  return { points: [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]], faces: [[0, 3, 1], [1, 3, 2]], uvs: [[[0, 0], [0, 1], [1, 0]], [[1, 0], [0, 1], [1, 1]]] };
}
const RESOLVED = new Set(['person', 'camera']);
// Whose eyes the acuity picture uses: the chosen one, else the first person.
export function viewerOf(room, who = room.view.who) {
  const o = room.objects.find((x) => x.id === who && RESOLVED.has(x.kind)) || room.objects.find((x) => x.kind === 'person');
  if (!o) return null;
  if (o.kind === 'person') return { id: o.id, name: o.name, pos: [o.pos[0], o.pos[1] + o.eye, o.pos[2]], limit: 1 };
  // A camera resolves one of its own pixels.
  return { id: o.id, name: o.name, pos: o.pos, limit: arcminutes(36 / o.focal / o.pxW, 1) };
}
export const acuityState = (arc, limit = 1) => (arc / limit < ACUITY_FINE ? 'fine' : arc / limit <= ACUITY_COARSE ? 'ideal' : 'coarse');

// Lights every surface. Each surface gets cells { a, b, c, uv, n, p, area, mask,
// edge (figures of a picture that only touches the cell), count, lux, nits, density, stretch, blur, arc, index }.
export function lightRoom(room, { detail = 1 } = {}) {
  const lenses = room.objects.filter((o) => o.kind === 'projector').slice(0, VENUE_LIMITS.projectors).map((o) => ({ thing: o, ...lensOfThing(o, room) }));
  const receivers = room.objects.filter((o) => canReceive(o.kind)).map((o) => ({ thing: o, mesh: meshOf(o) }));
  if (room.floor.light) receivers.push({ thing: floorThing(room), mesh: floorMesh(room.floor) });
  const blockers = treeOf(room.objects.filter((o) => BLOCKING.includes(o.kind)));
  const viewer = viewerOf(room);
  const budget = Math.floor((VENUE_LIMITS.cells * detail) / Math.max(1, receivers.length));
  // Automatic focus is the distance at the middle of the picture.
  for (const lens of lenses) {
    const o = lens.thing;
    let z = o.focus;
    if (!z) {
      const from = lens.mirror ? null : lens.pos,
        d = rayOf(lens, 0.5, 0.5),
        hit = from ? castRay(blockers, from, d) : castRay(blockers, add(lens.pos, d, mirrorDistance(lens, d) + 1e-3), d);
      z = hit ? hit.t + (from ? 0 : mirrorDistance(lens, d)) : 10;
    }
    lens.focus = z;
    // The lens's opening in metres: focal length over f-number.
    lens.opening = (o.chip * o.throw) / o.fstop;
  }
  const surfaces = receivers.map(({ thing, mesh }) => {
    const size = mesh.points.reduce((s, p) => Math.max(s, length(sub(p, mesh.points[0]))), 0);
    const cells = pieces(mesh, size / (thing.kind === 'floor' ? 28 : 36), Math.max(mesh.faces.length, budget)).map(([a, b, c, ta, tb, tc]) => {
      const e1 = sub(b, a), e2 = sub(c, a), n = cross(e1, e2), twice = length(n);
      const p = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
      return { a, b, c, uv: [ta, tb, tc], n: unit(n), p, area: twice / 2 };
    });
    for (const cell of cells) lightCell(cell, thing, lenses, blockers, room, viewer);
    return { thing, cells };
  });
  return { surfaces, lenses, viewer, ...sumRoom(surfaces, room) };
}
function mirrorDistance(lens, d) {
  const { frame } = lens.mirror;
  return dot(sub(frame.pos, lens.pos), frame.back) / dot(d, frame.back);
}
function lightCell(cell, thing, lenses, blockers, room, viewer) {
  Object.assign(cell, { mask: 0, shade: 0, count: 0, lux: 0, nits: 0, density: 0, stretch: 1, blur: 0, arc: 0, index: -1 });
  let best = 0;
  lenses.forEach((lens, i) => {
    if (!lens.lumens) return;
    const seen = seeFrom(lens, cell.p);
    // Just outside the picture only shadows matter: drawing needs them for the
    // cells its edge runs through.
    const reach = 0.15;
    if (!seen || seen[0] < -reach || seen[0] > 1 + reach || seen[1] < -reach || seen[1] > 1 + reach) return;
    const inside = seen[0] >= 0 && seen[0] <= 1 && seen[1] >= 0 && seen[1] <= 1,
      dark = () => void (cell.shade |= 1 << i);
    const d = sub(cell.p, lens.pos),
      far = length(d),
      facing = -dot(d, cell.n) / far;
    const lit = thing.rear || thing.kind === 'model' ? Math.abs(facing) : thing.kind === 'dome' ? Math.abs(facing) : facing;
    if (lit <= 1e-4) return;
    let start = lens.pos;
    if (lens.mirror) {
      const t = mirrorDistance(lens, d);
      if (!(t > 0 && t < 1)) return dark();
      start = add(lens.pos, d, t);
      const at = toLocal(lens.mirror.frame, start);
      if (Math.abs(at[0]) > lens.mirror.w / 2 || Math.abs(at[1]) > lens.mirror.h / 2) return dark();
    }
    if (room.view.shadows) {
      const way = sub(cell.p, start);
      if (castRay(blockers, start, way, 1 - 1e-3 - 0.002 / Math.max(0.01, length(way)), { any: true })) return dark();
    }
    // Lumens spread evenly over the picture; the picture's area grows with the
    // square of the distance and leans on a slanted surface.
    const slant = (lit * far) / seen[2],
      share = (lens.ratio * lens.ratio * lens.aspect * slant) / (seen[2] * seen[2]),
      lux = lens.lumens * share;
    let to = cell;
    if (inside) {
      cell.mask |= 1 << i;
      cell.count++;
      if (!room.view.blend) cell.lux += lux;
      if (lux <= best) return;
      best = lux;
      if (room.view.blend) cell.lux = lux;
    } else if (!cell.count && lux > (cell.edge?.lux || 0)) to = cell.edge = { count: 1, lux };
    else return;
    to.index = i;
    // How the picture's pixels lie on the surface: the lengths of the longest
    // and shortest side of the oval one round pixel makes.
    const t1 = unit(sub(cell.b, cell.a)), t2 = cross(cell.n, t1), step = far * 1e-4,
      along = [t1, t2].map((t) => seeFrom(lens, add(cell.p, t, step)));
    const [ax, ay, bx, by] = along.flatMap((s) => [((s[0] - seen[0]) * lens.pxW) / step, ((s[1] - seen[1]) * lens.pxH) / step]);
    const sum = ax * ax + ay * ay + bx * bx + by * by, det = Math.abs(ax * by - ay * bx),
      root = Math.sqrt(Math.max(0, sum * sum - 4 * det * det)),
      most = Math.sqrt((sum + root) / 2), least = Math.sqrt(Math.max(1e-12, (sum - root) / 2));
    to.density = least; // pixels per metre along the most stretched direction
    to.stretch = most / least;
    to.blur = (lens.opening * Math.abs(seen[2] - lens.focus)) / lens.focus / (seen[2] / lens.ratio / lens.pxW);
  });
  cell.nits = ((cell.lux + room.ambient) * thing.gain) / Math.PI;
  if (cell.edge) cell.edge.nits = ((cell.edge.lux + room.ambient) * thing.gain) / Math.PI;
  // Seen at an angle a pixel looks smaller; count the direction it does not.
  if (viewer) for (const c of [cell, cell.edge]) if (c?.density) c.arc = arcminutes(1 / c.density, length(sub(viewer.pos, cell.p))) / viewer.limit;
}
export const FOCUS_SHARP = 1; // pixels of blur
export const FOCUS_NEAR = 2.5;
export const focusState = (blur) => (blur <= FOCUS_SHARP ? 'sharp' : blur <= FOCUS_NEAR ? 'near' : 'soft');

function sumCells(cells, ambient) {
  const s = { area: 0, covered: 0, overlap: 0, soft: 0, minLux: Infinity, maxLux: 0, lux: 0, minDensity: Infinity, maxStretch: 1, maxArc: 0 };
  for (const c of cells) {
    s.area += c.area;
    if (!c.count) continue;
    s.covered += c.area;
    if (c.count > 1) s.overlap += c.area;
    if (c.blur > FOCUS_NEAR) s.soft += c.area;
    s.lux += c.lux * c.area;
    s.minLux = Math.min(s.minLux, c.lux);
    s.maxLux = Math.max(s.maxLux, c.lux);
    s.minDensity = Math.min(s.minDensity, c.density);
    s.maxStretch = Math.max(s.maxStretch, c.stretch);
    s.maxArc = Math.max(s.maxArc, c.arc);
  }
  const part = (v) => (s.area ? v / s.area : 0);
  return {
    area: s.area,
    coverage: part(s.covered),
    overlap: part(s.overlap),
    soft: s.covered ? s.soft / s.covered : 0,
    minLux: s.covered ? s.minLux : 0,
    maxLux: s.maxLux,
    meanLux: s.covered ? s.lux / s.covered : 0,
    contrast: !s.covered ? 0 : ambient > 0 ? (s.minLux + ambient) / ambient : Infinity,
    minDensity: s.covered ? s.minDensity : 0,
    maxStretch: s.maxStretch,
    maxArc: s.maxArc,
  };
}
function sumRoom(surfaces, room) {
  const targets = surfaces.filter((s) => s.thing.target);
  return { total: sumCells(targets.flatMap((s) => s.cells), room.ambient), each: targets.map((s) => ({ thing: s.thing, ...sumCells(s.cells, room.ambient) })) };
}

// ---- Figures for people ----
export function projectorFigures(o, room, lit) {
  const lens = lit?.lenses.find((l) => l.id === o.id) || { ...lensOfThing(o, room), focus: o.focus || 10 },
    far = lens.focus,
    width = far / o.throw,
    height = width / lens.aspect,
    lumens = o.lumens * o.stack * o.brightness;
  const status = {
    throw: band(o.throw, o.throwMin, o.throwMax),
    shiftV: shiftBand(o.shiftV, o.shiftDown, o.shiftUp),
    shiftH: shiftBand(o.shiftH, o.shiftLeft, o.shiftRight),
  };
  // The outer units of a stack stand away from the first, so each needs more
  // shift to lie on the same picture.
  const units = Array.from({ length: o.stack }, (_, i) => {
    const v = o.shiftV - (o.hung ? -1 : 1) * ((i * o.stackY) / height), h = o.shiftH - (i * o.stackX) / width;
    return { shiftV: v, shiftH: h, ok: shiftBand(v, o.shiftDown, o.shiftUp) !== 'out' && shiftBand(h, o.shiftLeft, o.shiftRight) !== 'out' };
  });
  return {
    far,
    width,
    height,
    lumens,
    lux: lumens / (width * height),
    fovH: (2 * Math.atan(1 / (2 * o.throw))) / RAD,
    fovV: (2 * Math.atan(1 / (2 * o.throw * lens.aspect))) / RAD,
    focal: o.chip * o.throw * 1000,
    pixel: width / o.pxW,
    weight: o.weight * o.stack,
    power: o.power * o.stack,
    status,
    worst: ['out', 'near', 'ok'].find((s) => Object.values(status).includes(s)),
    units,
    foot: o.mirror ? mirrorFootprint(o, room) : null,
  };
}
export function measureOf(room, o) {
  const points = o.points.map((p) => {
    const thing = p.on && room.objects.find((x) => x.id === p.on);
    return thing ? toWorld(frameOf(thing), p.at) : p.at;
  });
  const [a, b, c] = points;
  if (c) {
    const [p, q] = [unit(sub(a, b)), unit(sub(c, b))];
    return { points, middle: b, angle: Math.acos(clamp(dot(p, q), -1, 1)) / RAD, text: (Math.acos(clamp(dot(p, q), -1, 1)) / RAD).toFixed(1) + '°' };
  }
  const far = length(sub(b, a));
  return { points, middle: a.map((v, k) => (v + b[k]) / 2), distance: far, text: far < 1 ? Math.round(far * 1000) + ' mm' : far.toFixed(2) + ' m' };
}
// The nearest corner of any object to a point, within reach: { on, at, world }.
export function snapCorner(room, p, reach = 0.25, skip = '') {
  let best = null;
  for (const o of room.objects) {
    if (o.id === skip) continue;
    const g = ['projector', 'light', 'camera'].includes(o.kind) ? { points: [[0, 0, 0]] } : o.kind === 'truss' ? { points: trussPieces(o).flat() } : shapeOf(o);
    if (g.points.length > 5000) continue;
    const f = frameOf(o);
    for (const at of g.points) {
      const world = toWorld(f, at), d = length(sub(world, p));
      if (d <= reach && (!best || d < best.d)) best = { d, on: o.id, at: [...at], world };
    }
  }
  return best;
}
// Where a moving light would hit a counted surface: its pan and tilt limits,
// with half the beam added. Pan and tilt as in the light's own fields.
export function aimLight(o, target) {
  const [x, y, z] = toLocal(frameOf(o), target);
  return [Math.atan2(x, -z) / RAD, Math.atan2(Math.hypot(x, z), -y) / RAD];
}
export function lightAxis(o) {
  const f = frameOf(o), p = o.pan * RAD, t = o.tilt * RAD;
  return sub(toWorld(f, [Math.sin(p) * Math.sin(t), -Math.cos(t), -Math.cos(p) * Math.sin(t)]), f.pos);
}
export function deadZones(room) {
  const screens = room.objects.filter((o) => o.target && canReceive(o.kind));
  return room.objects
    .filter((o) => o.kind === 'light')
    .map((light) => ({
      light,
      zones: screens.map((s) => {
        const points = meshOf(s).points,
          mid = aimLight(light, points.reduce((m, p) => add(m, p, 1 / points.length), [0, 0, 0]))[0],
          near = (a) => mid + ((((a - mid + 180) % 360) + 360) % 360) - 180;
        const aims = points.slice(0, 4000).map((p) => aimLight(light, p)).map(([p, t]) => [near(p), t]);
        const [pans, tilts] = [0, 1].map((k) => [Math.min(...aims.map((a) => a[k])) - light.beam / 2, Math.max(...aims.map((a) => a[k])) + light.beam / 2]);
        const pan = near(light.pan), inside = light.tilt >= 0 ? pan >= pans[0] && pan <= pans[1] && light.tilt >= tilts[0] && light.tilt <= tilts[1] : false;
        return { screen: s, pan: pans, tilt: tilts, inside };
      }),
    }));
}
export function venueNotes(room, lit) {
  const notes = [], say = (level, text, id) => notes.push({ level, text, id });
  const projectors = room.objects.filter((o) => o.kind === 'projector'), pct = (v) => Math.round(v * 1000) / 10 + '%';
  if (projectors.length && lit.each.length) {
    for (const s of lit.each) {
      if (s.coverage < 0.995) say('near', s.thing.name + ': ' + pct(1 - s.coverage) + ' gets no picture.', s.thing.id);
      if (s.coverage && s.contrast < CONTRAST_MIN) say('out', s.thing.name + ': contrast is ' + s.contrast.toFixed(1) + ':1 at its darkest. Aim for 5:1, better 10:1.', s.thing.id);
      else if (s.coverage && s.contrast < CONTRAST_IDEAL) say('near', s.thing.name + ': contrast is ' + s.contrast.toFixed(1) + ':1. 10:1 would look richer.', s.thing.id);
      if (s.soft > 0.01) say('near', s.thing.name + ': ' + pct(s.soft) + ' of the picture is out of focus.', s.thing.id);
      if (s.maxStretch > 2) say('near', s.thing.name + ': pixels are stretched up to ' + s.maxStretch.toFixed(1) + ' times.', s.thing.id);
    }
  }
  for (const o of projectors) {
    const f = projectorFigures(o, room, lit);
    if (f.status.throw === 'out') say('out', o.name + ': the lens cannot zoom to ' + o.throw.toFixed(2) + ':1.', o.id);
    if (f.status.shiftV === 'out' || f.status.shiftH === 'out') say('out', o.name + ': lens shift is beyond what this lens allows.', o.id);
    if (f.worst === 'near') say('near', o.name + ': close to the lens limit. Leave room for rigging error.', o.id);
    if (o.stack > 1 && f.units.some((u) => !u.ok)) say('out', o.name + ': the outer units of the stack need more lens shift than the lens has.', o.id);
    if (f.foot?.over) say('out', o.name + ': the beam is larger than its fold mirror.', o.id);
    if (o.mirror && !f.foot) say('out', o.name + ': its fold mirror is gone.', o.id);
  }
  for (const { light, zones } of deadZones(room)) for (const z of zones) if (z.inside) say('near', light.name + ' shines on ' + z.screen.name + '.', light.id);
  for (const o of room.objects) if (o.mount && !room.objects.some((t) => t.id === o.mount.to)) say('near', o.name + ': its truss is hidden or gone.', o.id);
  return notes;
}
export function loadFigures(room) {
  const by = { projector: (o) => [o.weight * o.stack, o.power * o.stack], led: (o) => [o.cols * o.rows * o.weight, o.cols * o.rows * o.power], light: (o) => [o.weight, o.power] };
  const sum = { weight: 0, power: 0, trusses: new Map() };
  for (const o of room.objects) {
    if (!by[o.kind]) continue;
    const [weight, power] = by[o.kind](o);
    sum.weight += weight;
    sum.power += power;
    if (o.mount) sum.trusses.set(o.mount.to, (sum.trusses.get(o.mount.to) || 0) + weight);
  }
  return sum;
}

// ---- Copies ----
export function copyThing(o, objects, move = [0.5, 0, 0]) {
  const out = structuredClone(o);
  out.id = freshId(objects);
  out.name = (o.name.replace(/ copy( \d+)?$/, '') + ' copy').slice(0, 60);
  out.pos = add(o.pos, move);
  return out;
}
// The same object on the other side of the room's middle line.
export function mirrorCopy(o, objects) {
  const out = copyThing(o, objects, [0, 0, 0]);
  out.pos[0] = -o.pos[0];
  out.turn = [-o.turn[0], o.turn[1], -o.turn[2]];
  if (o.kind === 'projector') Object.assign(out, { shiftH: -o.shiftH, shiftLeft: o.shiftRight, shiftRight: o.shiftLeft, stackX: -o.stackX });
  if (o.kind === 'light') out.pan = -o.pan;
  if (o.mount) out.mount = { ...o.mount, along: 1 - o.mount.along };
  return out;
}

export const COPY_WAYS = [['row', 'In a row'], ['ring', 'In a ring round the room’s middle'], ['fan', 'In a fan on the spot'], ['stack', 'One above the other']];
/** `count` in all, with the first one staying: a step in metres for a row or stack, in degrees for a fan. */
export function repeatThing(o, objects, way, count, step) {
  const out = [];
  const turned = ([x, y, z], a) => {
    const c = Math.cos(a * RAD), s = Math.sin(a * RAD);
    return [x * c - z * s, y, x * s + z * c];
  };
  for (let k = 1; k < count; k++) {
    const next = copyThing(o, [...objects, ...out], [0, 0, 0]), angle = way === 'ring' ? (360 / count) * k : step * k;
    next.name = (o.name.replace(/ \d+$/, '') + ' ' + (k + 1)).slice(0, 60);
    delete next.mount; // each stands on its own, where the first one hangs
    if (way === 'row') {
      const [right] = axes([o.turn[0], 0, 0]);
      next.pos = o.pos.map((p, i) => p + right[i] * step * k);
    } else if (way === 'stack') next.pos[1] += step * k;
    else next.turn[0] = ((o.turn[0] + angle + 540) % 360) - 180;
    if (way === 'ring') next.pos = turned(o.pos, angle);
    out.push(next);
  }
  return out;
}
/** What copies share: everything but the name and the place. */
export function sharedSettings(o) {
  const out = structuredClone(o);
  for (const key of ['id', 'name', 'layer', 'pos', 'turn', 'mount', 'locked']) delete out[key];
  return out;
}

// ---- Camera path ----
export const focalZoom = (focal) => focal / 20.25; // full frame, 16:9: focal length in picture heights
export const flightSeconds = ({ marks, loop }) => marks.reduce((n, m, i) => n + (i || loop ? m.seconds : 0), 0);
const curve = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
// Where the camera is `t` seconds into the path. A mark's seconds are the
// travel to it from the one before; a loop travels back to the first.
export function flightAt({ marks, loop }, t) {
  if (!marks.length) return null;
  const total = flightSeconds({ marks, loop });
  if (marks.length === 1 || !total) return { ...marks[0] };
  t = loop ? ((t % total) + total) % total : clamp(t, 0, total);
  let i = 0;
  const legs = loop ? marks.length : marks.length - 1, secondsTo = (k) => marks[(k + 1) % marks.length].seconds;
  while (i < legs - 1 && t >= secondsTo(i)) t -= secondsTo(i++);
  const at = (k) => (loop ? marks[(k + marks.length) % marks.length] : marks[clamp(k, 0, marks.length - 1)]), k = clamp(t / secondsTo(i), 0, 1);
  const four = [at(i - 1), at(i), at(i + 1), at(i + 2)], near = (v, to) => to + ((((v - to + 180) % 360) + 360) % 360) - 180;
  const mix = (get) => curve(...four.map(get), k);
  const pan = [0, 0, 0, 0];
  pan[1] = four[1].turn[0];
  pan[0] = near(four[0].turn[0], pan[1]);
  pan[2] = near(four[2].turn[0], pan[1]);
  pan[3] = near(four[3].turn[0], pan[2]);
  return { pos: [0, 1, 2].map((n) => mix((m) => m.pos[n])), turn: [curve(...pan, k), mix((m) => m.turn[1]), mix((m) => m.turn[2])], focal: mix((m) => m.focal) };
}

// ---- Between the plan and the show ----
// What each projector must show of a flat screen, as Projection outputs:
// { crop, corners, feather } for every projector that reaches it.
export function outputsFor(room, screen) {
  const f = frameOf(screen), at = (u, v) => toWorld(f, [(u - 0.5) * screen.w, (1 - v) * screen.h, 0]);
  const found = [];
  for (const o of room.objects) {
    if (o.kind !== 'projector' || o.off) continue;
    const lens = lensOfThing(o, room), n = f.back;
    const hits = CORNERS.map(([u, v]) => {
      const d = rayOf(lens, u, v), t = dot(sub(f.pos, lens.pos), n) / dot(d, n);
      if (!(t > 0)) return null;
      const [x, y] = toLocal(f, add(lens.pos, d, t));
      return [x / screen.w + 0.5, 1 - y / screen.h];
    });
    if (hits.includes(null)) continue;
    const xs = hits.map((h) => h[0]), ys = hits.map((h) => h[1]);
    let [l, r, t, b] = [Math.max(0, Math.min(...xs)), Math.min(1, Math.max(...xs)), Math.max(0, Math.min(...ys)), Math.min(1, Math.max(...ys))];
    if (r - l < 0.02 || b - t < 0.02) continue;
    // Shrink the part until all four of its corners are inside the picture.
    let corners;
    const inside = (p) => p && p[0] > -1e-6 && p[0] < 1 + 1e-6 && p[1] > -1e-6 && p[1] < 1 + 1e-6;
    for (let i = 0; i < 400; i++) {
      corners = [[l, t], [r, t], [r, b], [l, b]].map(([u, v]) => seeFrom(lens, at(u, v)));
      const out = corners.map((c) => !inside(c));
      if (!out.includes(true)) break;
      const s = 0.004;
      if (out[0] || out[3]) l += s * (r - l);
      if (out[1] || out[2]) r -= s * (r - l);
      if (out[0] || out[1]) t += s * (b - t);
      if (out[2] || out[3]) b -= s * (b - t);
    }
    if (corners.some((c) => !inside(c)) || r - l < 0.01 || b - t < 0.01) continue;
    found.push({ id: o.id, name: o.name, crop: [l, t, r - l, b - t], corners: corners.map(([u, v]) => [clamp(u, 0, 1), clamp(v, 0, 1)]), flip: lens.flip });
  }
  return found.map((o) => {
    const [l, t, w, h] = o.crop, feather = { left: 0, right: 0, top: 0, bottom: 0 };
    for (const other of found) {
      if (other === o) continue;
      const [ol, ot, ow, oh] = other.crop, wide = Math.min(l + w, ol + ow) - Math.max(l, ol), tall = Math.min(t + h, ot + oh) - Math.max(t, ot);
      if (wide <= 0 || tall <= 0) continue;
      if (tall > h * 0.6 && wide < w * 0.9) feather[ol < l ? 'left' : 'right'] = Math.max(feather[ol < l ? 'left' : 'right'], Math.min(0.5, wide / w));
      else if (wide > w * 0.6 && tall < h * 0.9) feather[ot < t ? 'top' : 'bottom'] = Math.max(feather[ot < t ? 'top' : 'bottom'], Math.min(0.5, tall / h));
    }
    return { ...o, feather };
  });
}
// The flat-screen sum on the Projection page as a room.
export function venueFromPlan(plan) {
  const v = defaultVenue();
  v.ambient = plan.ambient;
  const s = plan.screen;
  v.objects.push(newThing('screen', v.objects, { w: s.width, h: s.height, gain: s.gain, pos: [0, s.bottom, 0] }));
  for (const p of plan.projectors) {
    const [pxW, pxH] = p.resolution.split('x').map(Number);
    v.objects.push(useLens(newThing('projector', v.objects, { name: p.name, pos: [p.x, p.height, p.distance], throw: p.throw, shiftV: p.shiftV, shiftH: p.shiftH, pxW, pxH, lumens: p.lumens, stack: p.stack, brightness: p.brightness }), p.lens));
  }
  v.objects.push(newThing('person', v.objects, { eye: clamp(plan.observer.eye, 0.3, 2.5), pos: [0, 0, plan.observer.distance] }));
  v.floor.d = Math.max(20, 2 * Math.ceil(Math.max(plan.observer.distance, ...plan.projectors.map((p) => p.distance)) + 2));
  v.floor.w = Math.max(20, Math.ceil(s.width * 1.5));
  return v;
}

// ---- A room from the words of a rider ----
const amount = '(?:(\\d+)(?:\\s*(?:x|×|\\*|pcs\\.?|pieces|units)\\s*|\\s+)(?!(?:m|mm|cm|ft|k|lm)\\b))?';
const metres = (v, u) => +v.replace(',', '.') * ({ mm: 0.001, cm: 0.01, m: 1, ft: 0.3048, "'": 0.3048 }[u || 'm'] || 1);
const PAIR = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m|ft|')?\s*(?:x|×|by)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m|ft|')?(?:\s*(?:x|×|by)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m|ft|')?)?/i;
const SIZES = [[/4k|uhd|2160/i, 3840, 2160], [/wqxga|1600/i, 2560, 1600], [/wuxga|1200/i, 1920, 1200], [/full ?hd|1080/i, 1920, 1080]];
// Reads lines such as "2x 12k WUXGA projectors at 9 m", "screen 8 x 4.5 m",
// "LED wall 10 x 6 m 2.9 mm", "8 moving heads", "12 m truss at 5 m".
export function venueFromText(text) {
  const venue = defaultVenue(), read = [], missed = [];
  const put = (kind, extra) => {
    const o = newThing(kind, venue.objects, extra);
    venue.objects.push(o);
    return o;
  };
  const wanted = { projector: [], light: [] };
  for (const raw of String(text).split(/\r?\n|;/).slice(0, 300)) {
    const line = raw.trim();
    if (!line) continue;
    const l = line.toLowerCase(), many = clamp(+(new RegExp('^[-*•\\s]*' + amount).exec(l)?.[1] || 1), 1, 32), pair = PAIR.exec(l);
    const unitOf = pair && (pair[6] || pair[4] || pair[2] || 'm'), size = pair && [metres(pair[1], pair[2] || unitOf), metres(pair[3], pair[4] || unitOf), pair[5] ? metres(pair[5], pair[6] || unitOf) : null];
    const far = /(?:at|@|distance|height|trim)\s*:?\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m|ft|')/.exec(l), at = far && metres(far[1], far[2]);
    const one = /(\d+(?:[.,]\d+)?)\s*(m|ft|')(?![a-z])/.exec(l);
    if (/projector|beamer/.test(l)) {
      const k = /(\d+(?:[.,]\d+)?)\s*k(?:\s*(?:lm|lumens?|ansi))?\b/.exec(l.replace(/\b[248]k\b(?!\s*(lm|lum|ansi))/, '')), lm = /(\d[\d.,\s]*\d|\d)\s*(?:lm|lumens?|ansi)/.exec(l);
      const lumens = k ? +k[1].replace(',', '.') * 1000 : lm ? +lm[1].replace(/[.,\s]/g, '') : 10000, res = SIZES.find(([re]) => re.test(l)) || SIZES[2];
      for (let i = 0; i < many; i++) wanted.projector.push({ lumens: clamp(lumens, 1, PLAN_LIMITS.lumens), pxW: res[1], pxH: res[2], at });
    } else if (/\bled\b/.test(l) && size && !/par|wash|spot/.test(l)) {
      const tiles = /tile|panel/.test(l) && !pair[2] && !pair[4], pitch = /(\d+(?:[.,]\d+)?)\s*mm/.exec(l) || /\bp\s?(\d+(?:[.,]\d+)?)/.exec(l), px = pitch ? clamp(Math.round(500 / +pitch[1].replace(',', '.')), 4, 1024) : 128;
      for (let i = 0; i < Math.min(many, 6); i++) put('led', { cols: Math.max(1, Math.round(tiles ? +pair[1] : size[0] / 0.5)), rows: Math.max(1, Math.round(tiles ? +pair[3] : size[1] / 0.5)), pxW: px, pxH: px });
    } else if (/screen|gauze|scrim|cyc/.test(l) && size) for (let i = 0; i < Math.min(many, 6); i++) put('screen', { w: size[0], h: size[1] });
    else if (/moving|spot|wash|beam|profile|fixture|light/.test(l)) for (let i = 0; i < many; i++) wanted.light.push({});
    else if (/truss|goal ?post|tower/.test(l)) {
      const shape = /goal/.test(l) ? 'goal' : /tower/.test(l) ? 'tower' : /ring|circ/.test(l) ? 'ring' : 'span';
      for (let i = 0; i < Math.min(many, 8); i++) put('truss', { shape, w: size ? size[0] : one ? metres(one[1], one[2]) : 6, h: at || (size ? size[1] : 5), pos: [0, 0, 2 + i * 2] });
    } else if (/stage|riser|deck/.test(l) && size) put('box', { name: 'Stage', w: size[0], d: size[1], h: size[2] || 1, pos: [0, 0, 0] });
    else if (/room|hall|venue|floor/.test(l) && size) venue.floor = { ...venue.floor, w: clamp(size[0], 1, 1000), d: clamp(size[1], 1, 1000) };
    else if (/camera/.test(l)) for (let i = 0; i < Math.min(many, 6); i++) put('camera', { pos: [i * 1.5 - (many - 1) * 0.75, 1.7, 12] });
    else {
      missed.push(line);
      continue;
    }
    read.push(line);
  }
  // Stand things where they would usually be.
  const stage = venue.objects.find((o) => o.kind === 'box'), top = stage ? stage.h : 0;
  if (stage) stage.pos[2] = stage.d / 2;
  const walls = venue.objects.filter((o) => o.kind === 'screen' || o.kind === 'led'), wide = (o) => (o.kind === 'led' ? o.cols * o.tileW : o.w);
  let x = -(walls.reduce((n, o) => n + wide(o) + 1, 0) - 1) / 2;
  for (const o of walls) {
    o.pos = [x + wide(o) / 2, top + 0.5, 0.05];
    x += wide(o) + 1;
  }
  const screens = walls.filter((o) => o.kind === 'screen');
  wanted.projector.slice(0, VENUE_LIMITS.projectors).forEach(({ at, ...p }, i, all) => {
    const s = screens[Math.floor((i * screens.length) / all.length)] || null, same = all.filter((_, k) => screens[Math.floor((k * screens.length) / all.length)] === s).length, k = s ? all.slice(0, i).filter((_, j) => screens[Math.floor((j * screens.length) / all.length)] === s).length : i;
    // Wide enough for its share of the width, and for the whole height.
    const part = s ? Math.max(s.w / (same - (same - 1) * 0.15), (s.h * p.pxW) / p.pxH) : 4, step = s && same > 1 ? (s.w - part) / (same - 1) : 0, aim = s ? [same > 1 ? s.pos[0] - s.w / 2 + part / 2 + k * step : s.pos[0], s.pos[1] + s.h / 2, 0] : [i * 2, 2, 0], far = at || part * 1.5;
    const o = put('projector', { ...p, pos: [aim[0], aim[1], aim[2] + far] });
    const lens = LENSES.filter((n) => n.offset === undefined).find((n) => far / part >= n.min && far / part <= n.max);
    Object.assign(o, useLens({ ...o, throw: clamp(far / part, 0.1, 20) }, lens?.id || 'custom'));
  });
  const truss = venue.objects.find((o) => o.kind === 'truss' && o.shape !== 'tower');
  wanted.light.slice(0, 64).forEach((p, i, all) => {
    const along = all.length > 1 ? 0.04 + (0.92 * i) / (all.length - 1) : 0.5;
    put('light', truss ? { mount: { to: truss.id, along, drop: 0.3 }, tilt: 20 } : { pos: [(along - 0.5) * 8, 5, 3], tilt: 20 });
  });
  if (read.length) put('person', { pos: [0, 0, Math.max(8, venue.floor.d / 3)] });
  const reach = Math.max(venue.floor.d / 2, ...venue.objects.map((o) => Math.abs(o.pos[2]) + 2));
  venue.floor.d = clamp(Math.ceil(reach * 2), 1, 1000);
  return { venue: validateVenue(venue), read, missed };
}
