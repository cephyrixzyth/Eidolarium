// Control surfaces: pages of faders, buttons, multi-sliders, colour wheels, XY
// pads and text that a person lays out on a grid. Pure logic, shared by the
// studio and the phone remote; surface-view.js draws a page.
//
// What a widget moves is an address:
//   set:look.dimmer   a studio control      macro:0        a macro
//   action:blackout   a studio action       cue:3          a cue
//   clip:0:2          layer 1, slot 3       column:2       a clip column
//   clips:stop        stop every layer      scene:<id>     a scene
//   param:0           the running scene's first parameter (param:0:x, param:0:y)
//   color:text        a colour (text, scope, param.0)

export const WIDGETS = [
  ['fader', 'Fader'],
  ['button', 'Button'],
  ['multi', 'Multi-slider'],
  ['xy', 'XY pad'],
  ['wheel', 'Colour wheel'],
  ['label', 'Text'],
  ['input', 'Text field'],
];
export const WIDGET_SIZE = { fader: [2, 6], button: [3, 2], multi: [8, 6], xy: [6, 6], wheel: [6, 6], label: [6, 1], input: [8, 1] };
export const BUTTON_MODES = [
  ['press', 'On while pressed'],
  ['toggle', 'On and off'],
];
export const MAX_PAGES = 12;
export const MAX_WIDGETS = 80;
export const MAX_BARS = 16;
export const GRID = { columns: 24, rows: 14 };
export const SURFACE_KIND = 'eidolarium-control-surface';

const ADDRESS =
  /^(set:[A-Za-z][\w.-]{0,47}|macro:\d{1,2}|action:[A-Za-z]\w{0,47}|cue:\d{1,4}|clip:\d{1,2}:(\d{1,2}|stop)|column:\d{1,2}|clips:stop|scene:[A-Za-z][\w-]{0,109}|param:\d{1,3}(:[xy])?|color:(text|scope|param\.\d{1,3}))$/;
export const isAddress = (a) => typeof a === 'string' && ADDRESS.test(a);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const int = (v, lo, hi, d) => (Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d);
const text = (v, max, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const color = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');

// How many addresses each widget has.
export const slotsOf = (w) => ({ fader: 1, button: 1, xy: 2, wheel: 1, multi: w.to?.length || 0 })[w.type] ?? 0;

export function cleanWidget(raw, page = GRID) {
  if (!raw || !WIDGETS.some(([t]) => t === raw.type)) return null;
  const { type } = raw;
  const w = int(raw.w, 1, page.columns, WIDGET_SIZE[type][0]);
  const h = int(raw.h, 1, page.rows, WIDGET_SIZE[type][1]);
  const out = { type, x: int(raw.x, 0, page.columns - w, 0), y: int(raw.y, 0, page.rows - h, 0), w, h, label: text(raw.label, 120) };
  const tint = color(raw.color);
  if (tint) out.color = tint;
  const given = Array.isArray(raw.to) ? raw.to : [];
  const slots = type === 'multi' ? int(given.length, 1, MAX_BARS, 1) : slotsOf({ type });
  if (slots) out.to = Array.from({ length: slots }, (_, i) => (isAddress(given[i]) ? given[i] : ''));
  if (type === 'button') out.mode = raw.mode === 'toggle' ? 'toggle' : 'press';
  if (type === 'fader' && raw.across === true) out.across = true;
  return out;
}

export function validateSurfaces(data) {
  const pages = Array.isArray(data?.pages) ? data.pages : Array.isArray(data) ? data : [];
  return {
    pages: pages.slice(0, MAX_PAGES).flatMap((p) => {
      if (!p || typeof p !== 'object') return [];
      const page = { name: text(p.name, 40).trim() || 'Page', columns: int(p.columns, 4, 64, GRID.columns), rows: int(p.rows, 2, 64, GRID.rows) };
      page.widgets = (Array.isArray(p.widgets) ? p.widgets : []).slice(0, MAX_WIDGETS).flatMap((w) => cleanWidget(w, page) || []);
      return [page];
    }),
  };
}

// A first page to change rather than an empty grid.
export function starterPage() {
  const page = { name: 'Main', ...GRID, widgets: [] };
  const put = (type, x, y, w, h, label, to, more = {}) => page.widgets.push(cleanWidget({ type, x, y, w, h, label, to, ...more }, page));
  put('label', 0, 0, 12, 1, '{scene}');
  put('label', 12, 0, 12, 1, '{cue}');
  put('multi', 0, 1, 12, 7, 'Macros', Array.from({ length: 8 }, (_, i) => 'macro:' + i));
  put('fader', 12, 1, 2, 7, 'Dimmer', ['set:look.dimmer']);
  put('fader', 14, 1, 2, 7, 'Speed', ['set:playback.speed']);
  put('xy', 16, 1, 8, 7, 'Scale and motion', ['set:control.scale', 'set:control.motion']);
  put('fader', 0, 8, 24, 2, 'A/B crossfader', ['set:perf.crossfader'], { across: true });
  put('button', 0, 10, 6, 4, 'Back', ['action:prevCue']);
  put('button', 6, 10, 6, 4, 'Go', ['action:nextCue'], { color: '#a6c7a5' });
  put('button', 12, 10, 4, 4, 'Tap', ['action:tap']);
  put('button', 16, 10, 4, 4, 'Strobe', ['action:strobe']);
  put('button', 20, 10, 4, 4, 'Blackout', ['action:blackout'], { color: '#d9673f' });
  return page;
}

// The first free place for a w × h widget, reading left to right; the top left
// corner when the page is full.
export function freePlace(page, w, h) {
  for (let y = 0; y + h <= page.rows; y++)
    for (let x = 0; x + w <= page.columns; x++)
      if (!page.widgets.some((o) => x < o.x + o.w && o.x < x + w && y < o.y + o.h && o.y < y + h)) return { x, y };
  return { x: 0, y: 0 };
}

// ── Sending ──
// The studio command for a new value at an address, as the bridge takes it.
export function commandFor(address, value) {
  if (!isAddress(address)) return null;
  const at = address.indexOf(':');
  const kind = address.slice(0, at),
    rest = address.slice(at + 1);
  const unit = clamp(Number(value) || 0, 0, 1);
  switch (kind) {
    case 'set':
      return { type: 'set', target: rest, value: unit, normalized: true };
    case 'macro':
      return { type: 'macro', index: Number(rest), value: unit };
    case 'param': {
      const [n, axis] = rest.split(':');
      return { type: 'param', index: Number(n), axis: axis || null, value: unit };
    }
    case 'color':
      return color(value) ? { type: 'color', target: rest, value: color(value) } : null;
    case 'action':
      return { type: 'action', id: rest };
    case 'cue':
      return { type: 'cue', index: Number(rest) };
    case 'scene':
      return { type: 'scene', id: rest };
    case 'column':
      return { type: 'clip', column: Number(rest) };
    case 'clips':
      return { type: 'clip', layer: null, slot: null };
    default: {
      const [layer, slot] = rest.split(':');
      return { type: 'clip', layer: Number(layer), slot: slot === 'stop' ? null : Number(slot) };
    }
  }
}
// Addresses that hold a value, as against ones that only fire.
export const holdsValue = (address) => /^(set|macro|param):/.test(address);

// ── Showing ──
const ACTION_STATE = { blackout: 'blackout', freeze: 'frozen', togglePlay: 'playing', strobe: 'strobe', autopilot: 'autopilot' };
const unitOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : null);
// The present value of an address in the bridge state: 0..1, a colour, true or
// false for things that light up, or null when there is nothing to show.
export function valueFor(address, state) {
  if (!isAddress(address) || !state) return null;
  const at = address.indexOf(':');
  const kind = address.slice(0, at),
    rest = address.slice(at + 1);
  switch (kind) {
    case 'set':
      return unitOf(state.controls?.[rest]);
    case 'macro':
      return unitOf(state.macros?.[rest]?.value);
    case 'param': {
      const [n, axis] = rest.split(':');
      const v = state.params?.[n]?.v;
      return unitOf(Array.isArray(v) ? v[axis === 'y' ? 1 : 0] : v);
    }
    case 'color':
      return (rest.startsWith('param.') ? color(state.params?.[rest.slice(6)]?.v) : color(state.colors?.[rest])) || null;
    case 'action':
      return ACTION_STATE[rest] ? !!state[ACTION_STATE[rest]] : null;
    case 'cue':
      return state.cueIndex === Number(rest);
    case 'scene':
      return state.sceneId === rest;
    case 'clip': {
      const [layer, slot] = rest.split(':');
      return slot === 'stop' ? null : state.clipsOn?.[layer] === Number(slot);
    }
    default:
      return null;
  }
}
// Text with {scene}, {cue}, {track}, {artist}, {title}, {bpm} and {show} filled in.
export function labelText(label, state) {
  const words = {
    scene: state?.scene,
    cue: state?.cue,
    show: state?.show,
    bpm: state?.bpm,
    title: state?.track?.title,
    artist: state?.track?.artist,
    track: [state?.track?.artist, state?.track?.title].filter(Boolean).join(' - '),
  };
  return String(label || '').replace(/\{(\w+)\}/g, (all, k) => (k in words ? (words[k] ?? '') : all));
}

// ── Colour ──
export function hsvToHex(h, s, v = 1) {
  const f = (n) => {
    const k = (n + h * 6) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, '0');
  };
  return '#' + f(5) + f(3) + f(1);
}
export function hexToHsv(hex) {
  const n = parseInt(String(hex).slice(1), 16) || 0;
  const r = (n >> 16) / 255,
    g = ((n >> 8) & 255) / 255,
    b = (n & 255) / 255;
  const v = Math.max(r, g, b),
    d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h / 6, s: v ? d / v : 0, v };
}

// ── Files ──
export const surfaceFile = (surfaces) => JSON.stringify({ kind: SURFACE_KIND, version: 1, pages: surfaces.pages }, null, 2);
export function readSurfaceFile(source) {
  let data;
  try {
    data = JSON.parse(source);
  } catch {
    throw new Error('This is not a control surface file.');
  }
  if (data?.kind !== SURFACE_KIND) throw new Error('This is not a control surface file.');
  const { pages } = validateSurfaces(data);
  if (!pages.length) throw new Error('The file has no pages.');
  return pages;
}
