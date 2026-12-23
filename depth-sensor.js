// Depth sensors through the launcher (depth_in.py) as live video. The launcher sends
// distances; here they become a picture: near bright and far dark, or everything in front
// of the empty room as a white shape. Camera layers and zones use it like any camera.
import { openFrameStream } from './ndi-input.js';

export const DEPTH_PREFIX = 'depth:';
export const DEPTH_KEY = 'eidolarium.depth-sensor.v1';
export const LOOKS = [['depth', 'Near bright, far dark'], ['shape', 'White shapes']];
const ROOM_KEY = 'eidolarium.depth-room.v1';
const ROOM_W = 160;
const LEARN_FRAMES = 45;

export const isDepthChoice = (choice) => typeof choice === 'string' && /^depth:[a-z]+:./.test(choice);
const MAKERS = { realsense: 'RealSense', zed: 'ZED', kinect: 'Kinect', openni: 'OpenNI sensor' };
export const depthLabel = (choice) => 'Depth: ' + (MAKERS[choice.split(':')[1]] || 'sensor');

const num = (v, a, b, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);
export function sanitizeDepth(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const near = num(s.near, 0.1, 19.9, 0.5);
  return {
    near,
    far: Math.max(near + 0.1, num(s.far, 0.2, 20, 4)),
    look: LOOKS.some(([k]) => k === s.look) ? s.look : 'depth',
    smooth: num(s.smooth, 0, 0.9, 0.4),
    margin: num(s.margin, 0.02, 1, 0.1),
    mirror: s.mirror !== false,
  };
}
let settings = null;
export function depthSettings() {
  if (!settings)
    try {
      settings = sanitizeDepth(JSON.parse(localStorage.getItem(DEPTH_KEY) || 'null'));
    } catch {
      settings = sanitizeDepth(null);
    }
  return settings;
}
export function setDepthSettings(patch) {
  settings = sanitizeDepth({ ...depthSettings(), ...patch });
  localStorage.setItem(DEPTH_KEY, JSON.stringify(settings));
}

// -- The empty room --------------------------------------------------------------
// The nearest distance seen in each cell while nobody is there, in millimetres, one per
// sensor. 0 is a cell without a reading: whatever shows up there is in front of it.
export function learnRoom(room, raw, width, height, scale) {
  const w = Math.min(ROOM_W, width),
    h = Math.max(1, Math.round((w * height) / width));
  const next = room?.w === w && room.h === h ? room : { w, h, cells: new Uint16Array(w * h) };
  for (let y = 0; y < height; y++) {
    const row = Math.min(h - 1, Math.floor((y * h) / height)) * w;
    for (let x = 0; x < width; x++) {
      const d = raw[y * width + x] * scale;
      if (!d) continue;
      const i = row + Math.min(w - 1, Math.floor((x * w) / width));
      if (!next.cells[i] || d < next.cells[i]) next.cells[i] = Math.max(1, d);
    }
  }
  return next;
}
let rooms = null;
const learning = new Map();
function allRooms() {
  if (rooms) return rooms;
  rooms = {};
  try {
    for (const [choice, r] of Object.entries(JSON.parse(localStorage.getItem(ROOM_KEY) || '{}'))) {
      const bytes = Uint8Array.from(atob(r.cells), (c) => c.charCodeAt(0));
      if (r.w > 0 && r.h > 0 && bytes.length === r.w * r.h * 2) rooms[choice] = { w: r.w, h: r.h, cells: new Uint16Array(bytes.buffer) };
    }
  } catch {
    /* learned again */
  }
  return rooms;
}
function saveRooms() {
  const out = {};
  for (const [choice, r] of Object.entries(allRooms())) {
    let text = '';
    for (const b of new Uint8Array(r.cells.buffer)) text += String.fromCharCode(b);
    out[choice] = { w: r.w, h: r.h, cells: btoa(text) };
  }
  localStorage.setItem(ROOM_KEY, JSON.stringify(out));
}
export const knowsRoom = (choice) => !!allRooms()[choice];
export function forgetRoom(choice) {
  delete allRooms()[choice];
  saveRooms();
}
/** Learns from the next frames of this sensor. Resolves when done. */
export const startLearning = (choice) => new Promise((done) => learning.set(choice, { left: LEARN_FRAMES, room: null, done }));

/** Distances as a picture. `last` holds the brightness of the picture before, for smoothing. */
export function depthPicture(raw, width, height, scale, s, room = null, last = null) {
  const pixels = new Uint8ClampedArray(raw.length * 4),
    out32 = new Uint32Array(pixels.buffer),
    values = new Float32Array(raw.length),
    near = s.near * 1000, far = s.far * 1000, margin = s.margin * 1000,
    keep = last?.length === raw.length ? s.smooth : 0;
  for (let y = 0; y < height; y++) {
    const row = room ? Math.min(room.h - 1, Math.floor((y * room.h) / height)) * room.w : 0;
    for (let x = 0; x < width; x++) {
      const from = y * width + x,
        d = raw[from] * scale;
      let v = 0;
      if (d >= near && d <= far) {
        const back = room ? room.cells[row + Math.min(room.w - 1, Math.floor((x * room.w) / width))] : 0;
        if (!back || d < back - margin) v = s.look === 'shape' ? 255 : 40 + (215 * (far - d)) / (far - near);
      }
      const to = s.mirror ? y * width + width - 1 - x : from;
      if (keep) v = last[to] * keep + v * (1 - keep);
      values[to] = v;
      out32[to] = 0xff000000 | (Math.round(v) * 0x010101);
    }
  }
  return { pixels, values };
}

export async function listDepthSensors(fetcher = globalThis.fetch) {
  try {
    const res = await fetcher('/api/depth-in/sources', { cache: 'no-store' });
    const info = res.ok ? await res.json() : null;
    return {
      sources: (Array.isArray(info?.sources) ? info.sources : []).map((s) => ({ choice: DEPTH_PREFIX + s.source, name: 'Depth: ' + s.name })).filter((s) => isDepthChoice(s.choice)),
      makers: Array.isArray(info?.makers) ? info.makers : [],
      error: String(info?.error || ''),
    };
  } catch {
    return { sources: [], makers: [], error: '' };
  }
}
export function openDepthStream(choice, options) {
  const source = choice.slice(DEPTH_PREFIX.length);
  let last = null;
  return openFrameStream((after) => '/api/depth-in/frame?source=' + encodeURIComponent(source) + '&after=' + Math.max(0, after | 0), 'the depth sensor', {
    ...options,
    async decode(res) {
      if (res.status === 204) return null;
      if (!res.ok) throw new Error('The launcher refused the depth sensor (' + res.status + ').');
      const [width, height, seq, scale] = ['X-Frame-Width', 'X-Frame-Height', 'X-Frame-Seq', 'X-Depth-Scale'].map((k) => Number(res.headers.get(k)));
      const bytes = await res.arrayBuffer();
      if (!(width > 0 && height > 0 && scale > 0) || bytes.byteLength !== width * height * 2) throw new Error('The depth picture had the wrong size.');
      const raw = new Uint16Array(bytes),
        lesson = learning.get(choice);
      if (lesson) {
        lesson.room = learnRoom(lesson.room, raw, width, height, scale);
        if (--lesson.left <= 0) {
          learning.delete(choice);
          allRooms()[choice] = lesson.room;
          try {
            saveRooms();
          } catch {
            /* It still counts until the page is closed. */
          }
          lesson.done();
        }
      }
      const picture = depthPicture(raw, width, height, scale, depthSettings(), allRooms()[choice], last);
      last = picture.values;
      return { seq, width, height, pixels: picture.pixels };
    },
  });
}
