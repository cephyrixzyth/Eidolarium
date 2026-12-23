// Geometry for placing the XR workspace in a real room: panels on walls and
// tables, room anchors, and the patch of wall a projector lights. Pure maths
// (4 x 4 matrices are column-major, as WebXR gives them), so it runs under node.

const GAP = 0.01; // metres between a surface and a panel hung on it
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const n = Math.hypot(...a) || 1;
  return a.map((v) => v / n);
};

export const originOf = (m) => [m[12], m[13], m[14]];
// A target ray points down its own -Z axis.
export const aimOf = (m) => [-m[8], -m[9], -m[10]];
// A hit test result's Y axis is the surface normal.
export const normalOf = (m) => [m[4], m[5], m[6]];

// Point (w = 1) or direction (w = 0) through a rigid transform, and back.
export function apply(m, [x, y, z], w = 1) {
  return [0, 1, 2].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i] * w);
}
export function unapply(m, p, w = 1) {
  const d = w ? sub(p, originOf(m)) : p;
  return [0, 1, 2].map((i) => m[i * 4] * d[0] + m[i * 4 + 1] * d[1] + m[i * 4 + 2] * d[2]);
}

// ---- Panels ----

// Where a panel goes for a hit on a real surface: flat against a wall, standing
// on a floor or table, or hanging from a ceiling. viewer is the head position.
export function panelOnSurface(hit, viewer, halfHeight) {
  const [x, y, z] = originOf(hit), n = normalOf(hit);
  if (Math.abs(n[1]) > 0.7) {
    const yaw = Math.atan2(viewer[0] - x, viewer[2] - z);
    return { x, y: y + Math.sign(n[1]) * (halfHeight + GAP), z, yaw };
  }
  // A hit can report a normal on the far side of a thin wall: face the viewer.
  const side = dot(n, sub(viewer, [x, y, z])) < 0 ? -1 : 1;
  const level = Math.hypot(n[0], n[2]);
  const nx = (side * n[0]) / level, nz = (side * n[2]) / level;
  return { x: x + nx * GAP, y, z: z + nz * GAP, yaw: Math.atan2(nx, nz) };
}

// A second panel to the right of the first, on the same plane.
export function besidePanel(panel, halfWidth, otherHalfWidth, gap = 0.06) {
  const step = halfWidth + gap + otherHalfWidth;
  return { ...panel, x: panel.x + Math.cos(panel.yaw) * step, z: panel.z - Math.sin(panel.yaw) * step };
}

// A panel as seen from an anchor, and back, so it follows when the headset
// corrects its idea of the room.
export function panelToAnchor(anchor, { x, y, z, yaw }) {
  return { at: unapply(anchor, [x, y, z]), face: unapply(anchor, [Math.sin(yaw), 0, Math.cos(yaw)], 0) };
}
export function panelFromAnchor(anchor, { at, face }) {
  const [x, y, z] = apply(anchor, at), d = apply(anchor, face, 0);
  return { x, y, z, yaw: Math.atan2(d[0], d[2]) };
}

// ---- The lit wall ----

export function planeOfPanel({ x, y, z, yaw }) {
  return { point: [x, y, z], normal: [Math.sin(yaw), 0, Math.cos(yaw)] };
}
export const planeOfHit = (hit) => ({ point: originOf(hit), normal: unit(normalOf(hit)) });

export function rayOnPlane(ray, { point, normal }) {
  const from = originOf(ray), aim = aimOf(ray), slope = dot(aim, normal);
  if (Math.abs(slope) < 0.0001) return null;
  const distance = dot(sub(point, from), normal) / slope;
  return distance > 0 ? { point: from.map((v, i) => v + aim[i] * distance), distance } : null;
}

const invert3 = ([a, b, c, d, e, f, g, h, i]) => {
  const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / det);
};
const through = (m, [x, y]) => {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
};
// The perspective matrix that sends the unit square to four corners.
function squareTo([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, dx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx * dy2 - dx2 * dy) / det, h = (dx1 * dy - dx * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

// The wall patch one projector lights, from the four real corners of its light
// (top left, top right, bottom right, bottom left). Gives the output position
// (0 to 1, y down) under a wall point and the wall point for an output position.
// Returns null when the corners are out of order, crossed or almost in a line.
export function litWall(corners) {
  const right = unit(sub(corners[1], corners[0]));
  const normal = unit(cross(right, sub(corners[3], corners[0])));
  const down = cross(normal, right);
  const flat = corners.map((p) => [dot(sub(p, corners[0]), right), dot(sub(p, corners[0]), down)]);
  const convex = flat.every(([x, y], i) => {
    const [bx, by] = flat[(i + 1) % 4], [cx, cy] = flat[(i + 2) % 4];
    return (bx - x) * (cy - by) - (by - y) * (cx - bx) > 0.0004;
  });
  if (!convex) return null;
  const forward = squareTo(flat), back = invert3(forward);
  const plane = { point: corners[0], normal };
  return {
    corners,
    plane,
    worldOf(uv) {
      const [a, b] = through(forward, uv);
      return corners[0].map((v, i) => v + right[i] * a + down[i] * b);
    },
    uvOf: (p) => through(back, [dot(sub(p, corners[0]), right), dot(sub(p, corners[0]), down)]),
  };
}

// Is a mark list in the order asked for? Seen from the viewer, top left to
// top right to bottom right to bottom left runs clockwise.
export function clockwise(corners, viewer) {
  const n = cross(sub(corners[1], corners[0]), sub(corners[3], corners[0]));
  return dot(n, sub(viewer, corners[0])) < 0;
}

// The handle closest to where a ray points, if it is close enough to mean it.
// The reach grows with distance, because a hand shakes by an angle.
export function nearestHandle(ray, points) {
  const from = originOf(ray), aim = unit(aimOf(ray));
  let best = null;
  points.forEach((p, index) => {
    const d = sub(p, from), along = dot(d, aim);
    if (along <= 0) return;
    const off = Math.hypot(...sub(d, aim.map((v) => v * along)));
    if (off < Math.max(0.05, along * 0.035) && (!best || off < best.off)) best = { index, off, distance: along };
  });
  return best;
}

// ---- What is remembered between sessions ----

export const ROOM_KEY = 'eidolarium.xr.room.v1';
export const MAX_ROOM_WALLS = 6; // Quest Browser keeps at most 8 anchors for a site.
const vec = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n) && Math.abs(n) < 1000);
const anchorId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;
const spot = (v) => !!v && vec(v.at) && vec(v.face);

export function cleanRoom(data) {
  const room = { stage: null, walls: {} };
  const s = data?.stage;
  if (s && anchorId(s.anchor) && spot(s.program) && spot(s.controls))
    room.stage = { anchor: s.anchor, program: s.program, controls: s.controls, size: Number.isFinite(s.size) ? Math.min(4, Math.max(0.35, s.size)) : 1 };
  for (const [output, w] of Object.entries(data?.walls ?? {}).slice(0, MAX_ROOM_WALLS))
    if (/^\d{1,2}$/.test(output) && w && anchorId(w.anchor) && Array.isArray(w.corners) && w.corners.length === 4 && w.corners.every(vec))
      room.walls[output] = { anchor: w.anchor, corners: w.corners };
  return room;
}
export function readRoom(storage) {
  try {
    return cleanRoom(JSON.parse(storage.getItem(ROOM_KEY)));
  } catch {
    return cleanRoom(null);
  }
}
export function writeRoom(storage, room) {
  try {
    storage.setItem(ROOM_KEY, JSON.stringify(room));
  } catch {
    /* Storage full or off: the placement still holds for this session. */
  }
}
