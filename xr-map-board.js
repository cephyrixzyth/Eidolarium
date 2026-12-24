// The mapping panel of the XR workspace: pick an output and a shape, drag its
// points on a small copy of the output, and mark the real wall. Layout and hit
// logic are pure so they run under node; drawMapBoard needs a 2D context.
// Panel positions are uv in [0, 1] with v = 0 at the bottom edge. Output
// positions have y down, as everywhere in projection mapping.

const PX = 60;
const WIDTH = 640;
const PICTURE_ROWS = 6;
const INSET = 30;
const ROWS = 2 + PICTURE_ROWS + 3;
export const MAP_SIZE = [WIDTH, ROWS * PX];
export const MAP_HALF_WIDTH = 0.55;
export const MAP_HALF_HEIGHT = (MAP_HALF_WIDTH * MAP_SIZE[1]) / MAP_SIZE[0];
export const MARK_NAMES = ['top left', 'top right', 'bottom right', 'bottom left'];
const REACH = 26; // pixels round a point that still take it

const TOP = 2 * PX;
const PICTURE = { x: INSET, y: TOP + 20, w: WIDTH - 2 * INSET, h: PICTURE_ROWS * PX - 40 };
const BUTTON_ROW = TOP + PICTURE_ROWS * PX;
const BUTTONS = ['Mark', 'Trace', 'Grid', 'Fine', 'Undo'];
export const MAX_TRACED = 64; // corners of one traced surface, as in bridge.py

const pixel = ([u, v]) => [u * MAP_SIZE[0], (1 - v) * MAP_SIZE[1]];
export const boardPoint = (uv) => {
  const [x, y] = pixel(uv);
  return [(x - PICTURE.x) / PICTURE.w, (y - PICTURE.y) / PICTURE.h];
};
// The panel uv of an output position, the inverse of boardPoint.
export const boardUv = ([x, y]) => [(PICTURE.x + x * PICTURE.w) / MAP_SIZE[0], 1 - (PICTURE.y + y * PICTURE.h) / MAP_SIZE[1]];

// points are those of the chosen shape, on the output. Returns the same kind of
// target as the other XR panels: { tool }, { drag } or {}.
// While tracing (points is null) the picture takes corners: { trace: [x, y] }.
export function mapTarget(uv, points = []) {
  const [x, y] = pixel(uv);
  if (y < TOP) {
    const what = y < PX ? 'output' : 'shape';
    return x < WIDTH * 0.2 ? { tool: 'Previous ' + what } : x > WIDTH * 0.8 ? { tool: 'Next ' + what } : {};
  }
  if (y < BUTTON_ROW) {
    if (!points) return { trace: boardPoint(uv) };
    let best = null;
    points.forEach(([px, py], index) => {
      const off = Math.hypot(PICTURE.x + px * PICTURE.w - x, PICTURE.y + py * PICTURE.h - y);
      if (off <= REACH && (!best || off < best.off)) best = { index, off };
    });
    return best ? { drag: { kind: 'point', index: best.index } } : {};
  }
  if (y < BUTTON_ROW + PX) return { tool: BUTTONS[Math.min(4, Math.floor((x / WIDTH) * 5))] };
  return y >= BUTTON_ROW + 2 * PX ? { tool: 'Done' } : {};
}

// Where a dragged point goes: it moves as far as the ray does, from where it
// was, so taking it never makes it jump. Fine moves it a fifth as far.
export const draggedPoint = (start, from, at, fine) => start.map((v, i) => v + (at[i] - from[i]) * (fine ? 0.2 : 1));

// Corners traced so far with one more: { points }, or { closed: true } when the
// new one is the first again. Only spots on the output count.
export function tracePoint(points, [x, y], near = 0.03) {
  if (x < -0.03 || y < -0.03 || x > 1.03 || y > 1.03) return { points };
  const at = [x, y].map((v) => Math.min(1, Math.max(0, v)));
  if (points.length > 2 && Math.hypot(at[0] - points[0][0], at[1] - points[0][1]) <= near) return { points, closed: true };
  return points.length >= MAX_TRACED ? { points } : { points: [...points, at] };
}

export function mapStatus({ marks, trace, wall, canMark, problem, locked }) {
  if (trace) return trace.length > 2 ? 'Go on, or select the first corner to finish' : 'Select the corners of the new surface, here' + (wall ? ' or on the wall' : '') + ' (' + trace.length + ')';
  if (Number.isInteger(marks)) return 'Aim at the ' + MARK_NAMES[marks] + ' of the light, select (' + (marks + 1) + ' of 4)';
  if (problem) return problem;
  if (locked) return 'This surface is locked or hidden';
  if (wall) return 'Drag the points here or on the wall';
  return canMark ? 'Drag the points, or mark the wall first' : 'Drag the points on this panel';
}

const step = (list, i, by) => (i + by + list) % list;
export const stepShape = (count, at, by) => (count ? step(count, at, by) : 0);

export const mapKey = (view) => JSON.stringify(view);

// view: { name, output, outputs, targets, shape, hover, grid, fine, canUndo,
//         marks, trace, wall, canMark, problem }
export function drawMapBoard(ctx, view) {
  const [w, h] = MAP_SIZE;
  const shape = view.targets[view.shape];
  ctx.fillStyle = '#0e1622';
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  const label = (text, x, y, width, colour = '#eef7ff', size = 24) => {
    ctx.fillStyle = colour;
    ctx.font = '600 ' + size + 'px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(text, x, y, width);
  };
  const box = (x, y, bw, colour) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x + 1, y + 1, bw - 2, PX - 2);
  };
  [[view.name, view.outputs > 1], [shape?.name ?? '', view.targets.length > 1]].forEach(([text, more], r) => {
    box(0, r * PX, w, r ? '#152030' : '#182434');
    label(text, w / 2, (r + 0.5) * PX, w * 0.58);
    if (!more) return;
    box(0, r * PX, w * 0.2, '#263244');
    box(w * 0.8, r * PX, w * 0.2, '#263244');
    label('◀', w * 0.1, (r + 0.5) * PX);
    label('▶', w * 0.9, (r + 0.5) * PX);
  });
  const { x, y, w: pw, h: ph } = PICTURE;
  ctx.fillStyle = '#05080c';
  ctx.fillRect(x, y, pw, ph);
  ctx.strokeStyle = '#3a4a5e';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, pw, ph);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, TOP, w, PICTURE_ROWS * PX);
  ctx.clip();
  view.targets.forEach((t, i) => {
    ctx.strokeStyle = i === view.shape ? '#ffcf8f' : '#5e7a94';
    ctx.lineWidth = i === view.shape ? 4 : 2;
    ctx.beginPath();
    t.points.forEach(([px, py], k) => (k ? ctx.lineTo(x + px * pw, y + py * ph) : ctx.moveTo(x + px * pw, y + py * ph)));
    if (t.closed) ctx.closePath();
    ctx.stroke();
  });
  if (view.trace?.length) {
    ctx.strokeStyle = '#7be0a0';
    ctx.lineWidth = 4;
    ctx.beginPath();
    view.trace.forEach(([px, py], k) => (k ? ctx.lineTo(x + px * pw, y + py * ph) : ctx.moveTo(x + px * pw, y + py * ph)));
    ctx.stroke();
    view.trace.forEach(([px, py], k) => {
      ctx.fillStyle = k ? '#7be0a0' : '#ffffff';
      ctx.beginPath();
      ctx.arc(x + px * pw, y + py * ph, k ? 9 : 13, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  if (shape && !shape.locked && !view.trace)
    shape.points.forEach(([px, py], i) => {
      ctx.fillStyle = i === view.hover ? '#ffffff' : '#ffb547';
      ctx.beginPath();
      ctx.arc(x + px * pw, y + py * ph, i === view.hover ? 15 : 11, 0, Math.PI * 2);
      ctx.fill();
    });
  ctx.restore();
  const marking = Number.isInteger(view.marks);
  const buttons = [
    [marking ? 'Stop' : view.wall ? 'Mark again' : 'Mark wall', view.canMark, marking],
    [view.trace ? (view.trace.length > 2 ? 'Finish' : 'Stop') : 'Trace', !marking, Boolean(view.trace)],
    ['Grid', true, view.grid],
    ['Fine', true, view.fine],
    ['Undo', view.trace ? view.trace.length > 0 : view.canUndo, false],
  ];
  buttons.forEach(([text, usable, on], i) => {
    box((i * w) / 5, BUTTON_ROW, w / 5, on ? '#2f5f8f' : i % 2 ? '#263244' : '#182434');
    label(text, ((i + 0.5) * w) / 5, BUTTON_ROW + PX / 2, w / 5 - 10, usable ? '#eef7ff' : '#6f8093');
  });
  label(mapStatus({ ...view, locked: shape?.locked }), w / 2, BUTTON_ROW + 1.5 * PX, w - 20, view.problem ? '#ffb0a0' : '#9fb3c8', 21);
  box(0, BUTTON_ROW + 2 * PX, w, '#2c5f3b');
  label('Done', w / 2, BUTTON_ROW + 2.5 * PX);
}
