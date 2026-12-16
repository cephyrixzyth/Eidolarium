// The XR control panel: a cue strip and the live look sliders, drawn on a 2D
// canvas that the XR workspace shows as a second panel beside the program.
// Layout and hit logic are pure so they run under node; drawControls needs a
// 2D context.
//
// Panel positions are uv in [0, 1] with v = 0 at the bottom edge, the same as
// the program panel. Rows are laid out from the top.

export const CUE_ROWS = 6;
const HEADER = 1;
const HEADING = 0.7;
const SLIDER_ROWS = 4;
const UNITS = HEADER + CUE_ROWS + HEADING + SLIDER_ROWS;
const UNIT_PX = 60;
export const CONTROLS_SIZE = [480, Math.round(UNITS * UNIT_PX)];
export const CONTROLS_HALF_WIDTH = 0.45;
export const CONTROLS_HALF_HEIGHT = (CONTROLS_HALF_WIDTH * CONTROLS_SIZE[1]) / CONTROLS_SIZE[0];
export const CONTROL_TOOLS = ['Up', 'Down', 'Take'];
const TOOL_EDGES = [0.2, 0.4];
const SLIDER_INSET = 0.06;

const units = ([, v]) => (1 - v) * UNITS;

// Which cue occupies the first visible row so that index stays in view.
export function scrollTo(top, index, count) {
  const last = Math.max(0, count - CUE_ROWS);
  let next = Math.min(Math.max(0, top), last);
  if (Number.isInteger(index) && index >= 0) {
    if (index < next) next = index;
    else if (index >= next + CUE_ROWS) next = index - CUE_ROWS + 1;
  }
  return Math.min(Math.max(0, next), last);
}

// view: { count, top, params } where params is the number of sliders shown.
export function controlsTarget(uv, { count = 0, top = 0, params = SLIDER_ROWS } = {}) {
  const t = units(uv);
  if (t < HEADER) {
    const i = TOOL_EDGES.findIndex((edge) => uv[0] < edge);
    return { tool: CONTROL_TOOLS[i < 0 ? 2 : i] };
  }
  if (t < HEADER + CUE_ROWS) {
    const index = top + Math.floor(t - HEADER);
    return index < count ? { drag: { kind: 'cue', index } } : {};
  }
  const row = Math.floor(t - HEADER - CUE_ROWS - HEADING);
  return t >= HEADER + CUE_ROWS + HEADING && row < Math.min(params, SLIDER_ROWS)
    ? { drag: { kind: 'param', index: row } }
    : {};
}

// Where a dragged cue would land for a ray at uv: rows above or below the strip
// clamp to its first or last visible row.
export function cueSlotAt(uv, { count = 0, top = 0 } = {}) {
  const row = Math.min(CUE_ROWS - 1, Math.max(0, Math.floor(units(uv) - HEADER)));
  return Math.min(count - 1, Math.max(0, top + row));
}

export const sliderValue = ([u]) => Math.min(1, Math.max(0, (u - SLIDER_INSET) / (1 - 2 * SLIDER_INSET)));

// Moves one entry of a list to a new position, as the cue strip reorder does.
export function moved(list, from, to) {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// A cheap key that changes whenever the panel would look different.
export function controlsKey(view) {
  return JSON.stringify([view.cues, view.live, view.armed, view.top, view.params, view.drag]);
}

// view: { cues: [name], live, armed, top, params: [{ label, value, text }],
//         drag: { from, to } | null }
export function drawControls(ctx, view) {
  const [w, h] = CONTROLS_SIZE;
  const u = UNIT_PX;
  ctx.fillStyle = '#0e1622';
  ctx.fillRect(0, 0, w, h);
  ctx.textBaseline = 'middle';
  ctx.font = '600 24px system-ui';
  CONTROL_TOOLS.forEach((name, i) => {
    const x0 = (i ? TOOL_EDGES[i - 1] : 0) * w, x1 = (TOOL_EDGES[i] ?? 1) * w;
    const takeable = name !== 'Take' || Number.isInteger(view.armed);
    ctx.fillStyle = name === 'Take' ? (takeable ? '#2c5f3b' : '#1d2a24') : i % 2 ? '#263244' : '#182434';
    ctx.fillRect(x0, 0, x1 - x0, u);
    ctx.fillStyle = takeable ? '#eef7ff' : '#6f8093';
    ctx.textAlign = 'center';
    const label = name === 'Up' ? '▲' : name === 'Down' ? '▼' : takeable ? 'Take cue ' + (view.armed + 1) : 'Point at a cue';
    ctx.fillText(label, (x0 + x1) / 2, u / 2);
  });
  ctx.textAlign = 'left';
  const { cues, top, drag } = view;
  const order = drag ? moved(cues.map((_, i) => i), drag.from, drag.to) : cues.map((_, i) => i);
  for (let r = 0; r < CUE_ROWS; r++) {
    const slot = top + r;
    const y = (HEADER + r) * u;
    if (slot >= cues.length) {
      if (!cues.length && !r) {
        ctx.fillStyle = '#6f8093';
        ctx.fillText('No cues yet', 20, y + u / 2);
      }
      continue;
    }
    const index = order[slot];
    const lifted = drag && index === drag.from;
    ctx.fillStyle = lifted ? '#4a3a1c' : index === view.armed ? '#24405e' : r % 2 ? '#152030' : '#111b28';
    ctx.fillRect(0, y, w, u - 2);
    if (index === view.live) {
      ctx.fillStyle = '#e8463b';
      ctx.fillRect(0, y, 8, u - 2);
    }
    ctx.fillStyle = '#9fb3c8';
    ctx.fillText(String(index + 1), 20, y + u / 2);
    ctx.fillStyle = '#eef7ff';
    ctx.fillText(fit(ctx, cues[index], w - 90), 70, y + u / 2);
  }
  if (cues.length > CUE_ROWS) {
    ctx.fillStyle = '#6f8093';
    ctx.textAlign = 'right';
    ctx.font = '500 18px system-ui';
    ctx.fillText(top + 1 + '–' + Math.min(cues.length, top + CUE_ROWS) + ' of ' + cues.length, w - 14, (HEADER + CUE_ROWS + HEADING / 2) * u);
    ctx.textAlign = 'left';
  }
  ctx.font = '600 20px system-ui';
  ctx.fillStyle = '#9fb3c8';
  ctx.fillText('Live look', 20, (HEADER + CUE_ROWS + HEADING / 2) * u);
  view.params.slice(0, SLIDER_ROWS).forEach((param, r) => {
    const y = (HEADER + CUE_ROWS + HEADING + r) * u;
    const x0 = SLIDER_INSET * w, span = (1 - 2 * SLIDER_INSET) * w;
    ctx.fillStyle = '#182434';
    ctx.fillRect(x0, y + u * 0.55, span, u * 0.22);
    ctx.fillStyle = '#6aa6dd';
    ctx.fillRect(x0, y + u * 0.55, span * param.value, u * 0.22);
    ctx.fillStyle = '#eef7ff';
    ctx.fillRect(x0 + span * param.value - 3, y + u * 0.45, 6, u * 0.42);
    ctx.font = '500 20px system-ui';
    ctx.fillText(param.label, x0, y + u * 0.27);
    ctx.textAlign = 'right';
    ctx.fillText(param.text, x0 + span, y + u * 0.27);
    ctx.textAlign = 'left';
  });
}

function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(cut + '…').width > width) cut = cut.slice(0, -1);
  return cut + '…';
}
