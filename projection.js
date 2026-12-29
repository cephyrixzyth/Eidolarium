import { stageContext } from './fine-colour.js';
import { dropHdr, presentHdr } from './hdr-output.js';
import {
  extras,
  meshActive,
  meshDimensions,
  normalizeExtras,
  finishMapping,
  releaseSurface,
  fillPattern,
  snapPoint,
  SCREEN_MARK,
} from './projection-advanced.js';
import { screenMarks } from './screen-photo.js';
import { mountScreenPhoto } from './screen-photo-ui.js';
import { blackLift, blendAlpha, neutralBlend, placedCorners, quarterTurn } from './output-depth.js';
import { FULL_CROP } from './cue-outputs.js';
import { drawWithGl } from './output-gl.js';
import { advancedEditor } from './projection-advanced-editor.js';
import { drawSurfaces } from './surface-gl.js';
import { drawModel } from './model-gl.js';
import { mountModel } from './model-ui.js';
import { mountSurfaces } from './surfaces-ui.js';
import { mountOutputTools, mountSourceView, save } from './output-tools.js';
import { mountAutoCalibration } from './auto-calibrate.js';
import { createClipboard, pickWarp, validWarp } from './clipboard.js';
import { cleanWall } from './led-wall.js';
import { cleanSurface } from './surfaces.js';
import { mountLedWall } from './led-wall-ui.js';
import { mappingTargets, movedPoint, tracedSurface } from './mapping-points.js';
const clipboard = createClipboard();
const LAYOUTS = [
  ['solo', 'Single projector', 1, 1],
  ['pair', 'Panorama · 2 × 1', 2, 1],
  ['triptych', 'Triptych · 3 × 1', 3, 1],
  ['wall', 'Video wall · 2 × 2', 2, 2],
  ['six', 'Video wall · 3 × 2', 3, 2],
  ['eight', 'Video wall · 4 × 2', 4, 2],
  ['sixteen', 'Video wall · 4 × 4', 4, 4],
];
const CORNERS = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
const EDGES = ['left', 'right', 'top', 'bottom'];
const fullQuad = () => [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];
const percent = (value) => Math.round(value * 1000) / 10;
const within = (v, low = 0, high = 1) => Number.isFinite(v) && v >= low && v <= high;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));
const pair = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => within(v));
export const unitQuad = (q) =>
  Array.isArray(q) &&
  q.length === 4 &&
  q.every(pair) &&
  q.every(([x, y], i) => {
    const [bx, by] = q[(i + 1) % 4],
      [cx, cy] = q[(i + 2) % 4];
    return (bx - x) * (cy - by) - (by - y) * (cx - bx) > 0.0002;
  });
const clone = (value) => JSON.parse(JSON.stringify(value));
const outputName = (index) => 'Output ' + String(index + 1).padStart(2, '0');

const MAX_OUTPUTS = 16;
const validAxis = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_OUTPUTS;
function layoutShape(layoutId, custom) {
  if (layoutId === 'custom') {
    if (
      !custom ||
      !validAxis(custom.columns) ||
      !validAxis(custom.rows) ||
      !validAxis(custom.count) ||
      custom.count <= (custom.rows - 1) * custom.columns ||
      custom.count > custom.rows * custom.columns
    )
      throw new Error(
        'A custom layout needs 1–16 outputs, with every row used and only the last row partly filled.',
      );
    return { columns: custom.columns, rows: custom.rows, count: custom.count };
  }
  const layout = LAYOUTS.find((row) => row[0] === layoutId);
  if (!layout) throw new Error('Invalid projector layout.');
  return { columns: layout[2], rows: layout[3], count: layout[2] * layout[3] };
}

// A wall of screens with frames between their pictures, in millimetres:
// { width, height } of one picture and the gap { across, down } to the next.
export function validFrames(f) {
  if (f == null) return null;
  if (!within(f.width, 10, 20000) || !within(f.height, 10, 20000) || !within(f.across, 0, 2000) || !within(f.down, 0, 2000))
    throw new Error('Enter the size of one picture and the gaps between screens in millimetres.');
  return f.across || f.down ? { width: f.width, height: f.height, across: f.across, down: f.down } : null;
}
export function layoutConfig(layoutId = 'solo', overlap = 0.12, custom, frames) {
  if (!within(overlap, 0, 0.4)) throw new Error('Invalid projector overlap.');
  const shape = layoutShape(layoutId, custom),
    { columns: cols, rows, count } = shape;
  // The picture goes on behind the frames, so lines stay straight across them.
  const room = validFrames(frames),
    stepX = room ? 1 + room.across / room.width : 1 - overlap,
    stepY = room ? 1 + room.down / room.height : 1 - overlap;
  if (room) overlap = 0;
  const w = 1 / (1 + (cols - 1) * stepX),
    h = 1 / (1 + (rows - 1) * stepY);
  const outputs = Array.from({ length: count }, (_, i) => {
    const col = i % cols,
      row = Math.floor(i / cols);
    return {
      ...extras(),
      crop: [col * w * stepX, row * h * stepY, w, h],
      corners: fullQuad(),
      feather: {
        left: col ? overlap : 0,
        right: col < cols - 1 && i + 1 < count ? overlap : 0,
        top: row ? overlap : 0,
        bottom: i + cols < count ? overlap : 0,
      },
    };
  });
  return {
    version: 1,
    layout: layoutId,
    ...(layoutId === 'custom' ? { custom: shape } : {}),
    ...(room ? { frames: room } : {}),
    overlap,
    selected: 0,
    grid: false,
    outputs,
  };
}

function validCrop(crop) {
  return (
    Array.isArray(crop) &&
    crop.length === 4 &&
    crop.every((n) => within(n, 0, 1.000000001)) &&
    crop[2] >= 0.01 &&
    crop[3] >= 0.01 &&
    crop[0] + crop[2] <= 1.000000001 &&
    crop[1] + crop[3] <= 1.000000001
  );
}

export function validateProjection(config) {
  const shape = layoutShape(config?.layout, config?.custom);
  if (
    !config ||
    config.version !== 1 ||
    !within(config.overlap, 0, 0.4) ||
    typeof config.grid !== 'boolean' ||
    !Array.isArray(config.outputs) ||
    config.outputs.length !== shape.count ||
    !Number.isInteger(config.selected) ||
    !within(config.selected, 0, config.outputs.length - 1)
  )
    throw new Error('Invalid projection layout.');
  const frames = validFrames(config.frames),
    wall = config.wall ? cleanWall(config.wall) : null;
  const outputs = config.outputs.map((o, i) => {
    if (
      !o ||
      !validCrop(o.crop) ||
      !unitQuad(o.corners) ||
      !o.feather ||
      !EDGES.every((edge) => within(o.feather[edge], 0, 0.5))
    )
      throw new Error(outputName(i) + ' has invalid calibration settings.');
    return {
      ...normalizeExtras(o),
      crop: [...o.crop],
      corners: o.corners.map((p) => [...p]),
      feather: Object.fromEntries(EDGES.map((edge) => [edge, o.feather[edge]])),
    };
  });
  return {
    version: 1,
    layout: config.layout,
    ...(config.layout === 'custom' ? { custom: shape } : {}),
    ...(frames ? { frames } : {}),
    ...(wall ? { wall } : {}),
    overlap: config.overlap,
    selected: config.selected,
    grid: config.grid,
    outputs,
  };
}

// Map a rectangular CSS plane to four normalized destination corners using a projective transform.
// The last row performs perspective division; W and H convert unit coordinates to CSS pixels.
export function cornerMatrix(corners, width, height) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners;
  const dx1 = x1 - x2,
    dx2 = x3 - x2,
    dy1 = y1 - y2,
    dy2 = y3 - y2;
  const dx = x0 - x1 + x2 - x3,
    dy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx * dy2 - dx2 * dy) / det,
    h = (dx1 * dy - dx * dy1) / det;
  return [
    x1 - x0 + g * x1,
    ((y1 - y0 + g * y1) * height) / width,
    0,
    g / width,
    ((x3 - x0 + h * x3) * width) / height,
    y3 - y0 + h * y3,
    0,
    h / height,
    0,
    0,
    1,
    0,
    x0 * width,
    y0 * height,
    0,
    1,
  ];
}

function calibrationGrid(width, height) {
  const grid = document.createElement('canvas');
  grid.width = width;
  grid.height = height;
  const ctx = grid.getContext('2d');
  ctx.fillStyle = '#101613';
  ctx.fillRect(0, 0, width, height);
  const tick = Math.max(1, Math.round(Math.min(width, height) / 540));
  ctx.lineWidth = tick;
  ctx.strokeStyle = '#5e7366';
  ctx.beginPath();
  for (let x = 0; x <= 16; x++) {
    ctx.moveTo((width * x) / 16, 0);
    ctx.lineTo((width * x) / 16, height);
  }
  for (let y = 0; y <= 9; y++) {
    ctx.moveTo(0, (height * y) / 9);
    ctx.lineTo(width, (height * y) / 9);
  }
  ctx.stroke();
  ctx.strokeStyle = '#f3c77f';
  ctx.lineWidth = 2 * tick;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, height);
  ctx.moveTo(width, 0);
  ctx.lineTo(0, height);
  ctx.moveTo(width / 2, 0);
  ctx.lineTo(width / 2, height);
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();
  ctx.strokeStyle = '#d9e9d6';
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.29, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeRect(tick, tick, width - 2 * tick, height - 2 * tick);
  ctx.fillStyle = '#cad9c9';
  ctx.font = Math.max(10, Math.round(height / 52)) + 'px monospace';
  for (let y = 0; y < 9; y++)
    for (let x = 0; x < 16; x++) {
      ctx.fillText(
        String.fromCharCode(65 + y) + (x + 1),
        (width * (x + 0.1)) / 16,
        (height * (y + 0.27)) / 9,
      );
    }
  return grid;
}

function surface(canvas) {
  return {
    canvas,
    ctx: stageContext(canvas),
    geometry: '',
    maskKey: '',
    mask: null,
  };
}

function featherMask(width, height, feather, blend = neutralBlend()) {
  if (EDGES.every((edge) => feather[edge] === 0)) return null;
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext('2d');
  for (const edge of EDGES) {
    const f = feather[edge];
    if (!f) continue;
    const x = edge === 'right' ? width : 0,
      y = edge === 'bottom' ? height : 0;
    const endX = x + (edge === 'left' ? f : edge === 'right' ? -f : 0) * width;
    const endY = y + (edge === 'top' ? f : edge === 'bottom' ? -f : 0) * height;
    const grad = ctx.createLinearGradient(x, y, endX, endY);
    // Opposite ramps add in linear light, on a nominal 2.2 gamma display unless set otherwise.
    for (let i = 0; i <= 24; i++) grad.addColorStop(i / 24, 'rgba(0,0,0,' + blendAlpha(i / 24, blend) + ')');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  return mask;
}

const patternCache = new Map();
function patternFrame(sourceW, sourceH, kind = 'grid') {
  const scale = Math.min(1, 2048 / sourceW, 1200 / sourceH);
  const w = Math.max(1, Math.round(sourceW * scale)),
    h = Math.max(1, Math.round(sourceH * scale));
  const key = kind + '/' + w + '/' + h;
  if (patternCache.has(key)) return patternCache.get(key);
  let c;
  if (kind === 'grid') c = calibrationGrid(w, h);
  else {
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    fillPattern(c, kind);
  }
  if (patternCache.size >= 5) patternCache.delete(patternCache.keys().next().value);
  patternCache.set(key, c);
  return c;
}

// Holds a frame back by config.delay frames, to line up a fast projector with a
// slower one. Only the output's own crop is kept.
function delayed(target, frame, config, sourceW, sourceH) {
  if (!config.delay) {
    target.ring = null;
    return null;
  }
  const [x, y, w, h] = config.surfaces || config.model ? [0, 0, 1, 1] : config.crop;
  const cw = Math.max(1, Math.round(w * sourceW)),
    ch = Math.max(1, Math.round(h * sourceH));
  const ring = (target.ring ??= { frames: [], at: 0 });
  ring.frames.length = Math.min(ring.frames.length, config.delay + 1);
  const slot = ring.at % (config.delay + 1);
  const c = (ring.frames[slot] ??= document.createElement('canvas'));
  if (c.width !== cw || c.height !== ch) {
    c.width = cw;
    c.height = ch;
  }
  c.getContext('2d', { alpha: false }).drawImage(frame, x * sourceW, y * sourceH, w * sourceW, h * sourceH, 0, 0, cw, ch);
  ring.at++;
  return ring.frames[ring.at % (config.delay + 1)] ?? c;
}

function paint(target, frame, config, width, height, dpr, blackout, grid = false, live = false, stage = {}) {
  const { canvas, ctx } = target;
  if (live && config.fps && !blackout && !grid) {
    const now = performance.now(),
      gap = 1000 / config.fps;
    // A little early still counts, so a 30 fps cap on a 60 Hz loop is not 20.
    if (now - (target.paintedAt ?? -Infinity) < gap - 3) return;
    target.paintedAt = now - (target.paintedAt ?? 0) < 2 * gap ? target.paintedAt + gap : now;
  } else target.paintedAt = undefined;
  if (blackout) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return;
  }
  let sourceW = frame?.videoWidth ?? frame?.width,
    sourceH = frame?.videoHeight ?? frame?.height;
  if (!width || !height || !sourceW || !sourceH) return;
  const mark = grid && SCREEN_MARK.exec(config.pattern);
  if (mark) return paintRaw(target, screenMarks(Number(mark[1]), Math.round(width), Math.round(height)), width, height, dpr);
  if (grid) {
    frame = patternFrame(sourceW, sourceH, config.pattern);
    sourceW = frame.width;
    sourceH = frame.height;
  }
  const turned = quarterTurn(config.rotate);
  const [boxW, boxH] = turned ? [height, width] : [width, height];
  // The sliced master is the source resolution; browsers can upscale it on a large display.
  // Surfaces are drawn at the display's own resolution, so their edges stay sharp.
  const mapped = config.surfaces?.length || config.model;
  const pixelW = Math.max(1, Math.min(Math.round(boxW * dpr), mapped ? 3840 : Math.ceil(sourceW * config.crop[2])));
  const pixelH = Math.max(1, Math.min(Math.round(boxH * dpr), mapped ? 2400 : Math.ceil(sourceH * config.crop[3])));
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }
  const geometry = width + '/' + height + '/' + config.corners.join('/') + '/' + (config.rotate || 0);
  if (target.geometry !== geometry) {
    target.geometry = geometry;
    canvas.style.transform = 'matrix3d(' + cornerMatrix(placedCorners(config.corners, config.rotate), width, height).join(',') + ')';
  }
  const [x, y, w, h] = config.crop;
  const late = live && !grid ? delayed(target, frame, config, sourceW, sourceH) : null;
  const beatNow = stage.beat ?? (performance.now() / 1000) * 2;
  // A 3D model takes the whole output, so surfaces are not drawn with it.
  const solid = config.model && drawModel({ model: config.model, picture: late ?? frame, crop: config.crop, w: pixelW, h: pixelH, aspect: boxW / boxH, beat: beatNow, eye: config.model.head && stage.viewer ? stage.viewer(config.model) : null });
  const scene =
    config.surfaces?.length &&
    !solid &&
    drawSurfaces({
      surfaces: stage.tracked ? stage.tracked(config, config.surfaces) : config.surfaces,
      groups: config.surfaceGroups,
      master: late ?? frame,
      crop: config.crop,
      background: !!config.surfacesOver,
      w: pixelW,
      h: pixelH,
      aspect: boxW / boxH,
      beat: beatNow,
      pictureOf: grid ? () => frame : stage.pictureOf,
      everything: !!stage.everything,
    });
  if (solid) ctx.drawImage(solid, 0, 0, pixelW, pixelH, 0, 0, pixelW, pixelH);
  else if (scene) ctx.drawImage(scene, 0, 0, pixelW, pixelH, 0, 0, pixelW, pixelH);
  else if (late) ctx.drawImage(late, 0, 0, pixelW, pixelH);
  else ctx.drawImage(frame, x * sourceW, y * sourceH, w * sourceW, h * sourceH, 0, 0, pixelW, pixelH);
  if (config.lut) {
    const graded = drawWithGl(canvas, pixelW, pixelH, { lut: config.lut });
    if (graded) ctx.drawImage(graded, 0, 0, pixelW, pixelH, 0, 0, pixelW, pixelH);
  }
  const blend = config.blend ?? neutralBlend();
  const maskKey =
    pixelW + '/' + pixelH + '/' + EDGES.map((edge) => config.feather[edge]).join('/') + '/' + blend.gamma + '/' + blend.curve;
  if (target.maskKey !== maskKey) {
    target.maskKey = maskKey;
    target.mask = featherMask(pixelW, pixelH, config.feather, blend);
  }
  if (target.mask) ctx.drawImage(target.mask, 0, 0);
  if (blend.lift) {
    ctx.globalCompositeOperation = 'lighter';
    for (const { x: lx, y: ly, w: lw, h: lh, level } of blackLift(config.feather, blend)) {
      const v = Math.round(level * 255);
      ctx.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      const x0 = Math.round(lx * pixelW),
        y0 = Math.round(ly * pixelH);
      ctx.fillRect(x0, y0, Math.round((lx + lw) * pixelW) - x0, Math.round((ly + lh) * pixelH) - y0);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  finishMapping(target, config, pixelW, pixelH);
}

// A calibration pattern fills the window as it is: no crop, warp, mask or colour.
function paintRaw(target, source, width, height, dpr) {
  const { canvas, ctx } = target;
  const pw = Math.max(1, Math.round(width * dpr)),
    ph = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  target.geometry = '';
  target.toneKey = '';
  canvas.style.transform = 'none';
  canvas.style.filter = '';
  ctx.drawImage(source, 0, 0, pw, ph);
}

// The receiver applies the same source crop, color ramps and perspective used by local windows.
// A destination canvas fills its output element and transforms from the top left corner.
export function createMappedOutput(canvas) {
  const target = surface(canvas);
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    transformOrigin: '0 0',
  });
  return {
    render(frame, config, { width, height, dpr = 1, grid = false, blackout = false, beat, pictureOf }) {
      paint(target, frame, config, width, height, dpr, blackout, grid, true, { beat, pictureOf });
      presentHdr(canvas);
    },
    dispose() {
      dropHdr(canvas);
      releaseSurface(target);
      target.mask = null;
      target.maskKey = '';
      target.geometry = '';
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

function markup() {
  const options = LAYOUTS.map(
    ([key, name]) => '<option value="' + key + '">' + name + '</option>',
  ).join('');
  const corners = CORNERS.map(
    (name, i) =>
      '<button type="button" data-pin="' +
      i +
      '" aria-label="Move ' +
      name.toLowerCase() +
      ' corner" title="' +
      name +
      ' · drag or use arrow keys"></button>',
  ).join('');
  const crops = ['Left', 'Top', 'Width', 'Height']
    .map(
      (name, i) =>
        '<label>' +
        name +
        ' %<input type="number" data-crop="' +
        i +
        '" step="0.1" min="0" max="100"></label>',
    )
    .join('');
  const edges = EDGES.map(
    (edge) =>
      '<label class="mp-fader"><span>' +
      edge +
      '</span><input type="range" aria-label="' +
      edge +
      ' edge blend" data-edge="' +
      edge +
      '" min="0" max="50" step="0.1"><output data-reading="' +
      edge +
      '"></output></label>',
  ).join('');
  return `<div class="mp-layout">
    <div class="mp-panel mp-rig"><div><h3>Installation layout</h3><p>Choose how the master canvas spans your displays.</p></div>
    <div class="mp-layout-fields"><label>Arrangement<select data-role="layout">${options}<option value="custom">Custom wall</option></select></label>
    <div class="mp-custom-fields" data-role="custom-fields" hidden>
    <label>Columns<input type="number" data-role="custom-columns" min="1" max="16" step="1"></label>
    <label>Rows<input type="number" data-role="custom-rows" min="1" max="16" step="1"></label>
    <label>Outputs<select data-role="custom-count"></select></label></div>
    <label>Tile overlap %<input data-role="overlap" type="number" min="0" max="40" step="0.1"></label>
    <button type="button" data-act="layout">Apply layout</button></div>
    <details class="mp-frames" data-role="frames"><summary>Room for the frames between screens</summary>
    <p>For a wall of screens. The picture goes on behind the frames, so lines stay straight across them. Leave the gaps at 0 for projectors.</p>
    <div class="mp-custom-fields"><label>Picture width, mm<input type="number" data-frame="width" min="10" max="20000" step="any" value="1209.6"></label>
    <label>Picture height, mm<input type="number" data-frame="height" min="10" max="20000" step="any" value="680.4"></label>
    <label>Gap across, mm<input type="number" data-frame="across" min="0" max="2000" step="any" value="0"></label>
    <label>Gap down, mm<input type="number" data-frame="down" min="0" max="2000" step="any" value="0"></label></div>
    <p data-role="frames-note" aria-live="polite"></p></details>
    <div class="mp-custom-plan" data-role="custom-plan" hidden><div class="mp-custom-tiles" data-role="custom-tiles" aria-hidden="true"></div>
    <p data-role="custom-hint" aria-live="polite"></p></div></div>
    <section class="mp-panel mp-routing" aria-label="Output routing"><div class="mp-heading">
      <h3>Output routing</h3><span data-role="routing-master"></span></div>
      <div class="mp-routing-scroll" tabindex="0" aria-label="Configured output routes">
        <table aria-label="Configured output routes"><thead><tr><th scope="col">Output</th><th scope="col">Master crop</th>
        <th scope="col">Surface</th><th scope="col">Local window</th></tr></thead><tbody data-role="routing-rows"></tbody></table>
      </div>
    </section>
    <section class="mp-panel mp-bench"><div class="mp-toolbar">
      <label class="mp-output-label">Projector<select data-role="output"></select></label>
      <label class="mp-check"><input type="checkbox" data-role="grid">Calibration grid</label>
      <button type="button" class="mp-launch" data-act="open">Open output ↗</button>
      <button type="button" data-act="close" hidden>Close output</button></div>
      <div class="mp-gutter"><div class="mp-stage"><div class="mp-plane"><canvas aria-label="Mapped output preview"></canvas></div>${corners}</div></div>
      <div class="mp-caption"><span data-role="window-state"></span><span>Drag a corner to align the image.</span></div>
    </section>
    <div class="mp-settings"><section class="mp-panel"><div class="mp-heading"><h3>Source region</h3></div>
      <p>Select the part of the master sent to this projector.</p><div class="mp-crops">${crops}</div></section>
      <section class="mp-panel"><div class="mp-heading"><h3>Edge blend</h3><span>% of output</span></div><div class="mp-faders">${edges}</div></section>
      <section class="mp-panel"><h3>Corner alignment</h3><div class="mp-pins"><label>Corner<select data-role="corner">${CORNERS.map((name, i) => '<option value="' + i + '">' + name + '</option>').join('')}</select></label>
      <label>X %<input data-axis="0" type="number" min="0" max="100" step="0.1"></label><label>Y %<input data-axis="1" type="number" min="0" max="100" step="0.1"></label></div>
      <button type="button" data-act="reset">Reset corners</button>
      <div class="mp-copy"><button type="button" data-act="copy-warp">Copy warp</button><button type="button" data-act="paste-warp">Paste warp</button>
      <button type="button" data-act="copy-look">Copy blend &amp; tone</button><button type="button" data-act="paste-look">Paste blend &amp; tone</button></div></section>
    </div></div>`;
}

// Used when the page has no browser database to keep reference photos in.
function memoryStore() {
  const kept = new Map();
  return { get: async (k) => kept.get(k), put: async (k, v) => void kept.set(k, v), delete: async (k) => void kept.delete(k) };
}
// The output's blend and masks as a greyscale picture (white shows), before the corner pins.
async function alphaPicture(config, width, height) {
  const canvas = document.createElement('canvas');
  const white = document.createElement('canvas');
  white.width = width;
  white.height = height;
  const ctx = white.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  const target = surface(canvas);
  const plain = { ...config, crop: [0, 0, 1, 1], tone: undefined, lut: undefined, rotate: 0, blend: config.blend && { ...config.blend, lift: 0 } };
  paint(target, white, plain, width, height, 1, false);
  releaseSurface(target);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export function createProjection({
  container,
  getFrame,
  onStatus = () => {},
  onChange = () => {},
  isBlackout = () => false,
  ownFrame = () => null,
  windowFeatures = () => 'popup,width=960,height=540',
  photoStore = memoryStore(),
  beat = () => (performance.now() / 1000) * 2,
  media = null,
  isFrozen = () => false,
}) {
  container.innerHTML = markup();
  const root = container.querySelector('.mp-layout');
  const role = (name) => root.querySelector('[data-role="' + name + '"]');
  const stage = root.querySelector('.mp-stage'),
    preview = surface(stage.querySelector('canvas'));
  const pins = [...root.querySelectorAll('[data-pin]')],
    axes = [...root.querySelectorAll('[data-axis]')];
  const cropInputs = [...root.querySelectorAll('[data-crop]')],
    edgeInputs = [...root.querySelectorAll('[data-edge]')];
  const reads = [...root.querySelectorAll('[data-reading]')];
  const openButton = root.querySelector('[data-act="open"]'),
    closeButton = root.querySelector('[data-act="close"]');
  const prefix = 'eidolarium_' + Math.random().toString(36).slice(2) + '_';
  const windows = new Map();
  // Output windows showing a calibration pattern instead of the show.
  const overrides = new Map();
  // Output showing the plain test grid, unwarped to its full light, while its
  // corners are marked on the real wall from a headset. Never saved.
  let raster = null;
  // Every output showing its marks while a photo of the screens is taken. Never saved.
  let marks = false;
  const rasterOutput = () => ({ ...extras(), crop: [0, 0, 1, 1], corners: fullQuad(), feather: { left: 0, right: 0, top: 0, bottom: 0 } });
  let conf = layoutConfig(),
    selectedCorner = 0,
    disposed = false;
  let lastPreview = 0,
    previewDirty = true;
  let masterWidth = 0,
    masterHeight = 0,
    routingMarkup = '';
  const routingRows = role('routing-rows'),
    routingMaster = role('routing-master');
  const output = () => conf.outputs[conf.selected];
  function syncRouting() {
    const masterLabel =
      masterWidth && masterHeight
        ? 'Master ' + masterWidth + ' × ' + masterHeight
        : 'Master size pending';
    if (routingMaster.textContent !== masterLabel) routingMaster.textContent = masterLabel;
    const rows = conf.outputs
      .map((out, index) => {
        const [x, y, width, height] = out.crop;
        const left = Math.round(x * masterWidth),
          top = Math.round(y * masterHeight);
        const dimensions =
          masterWidth && masterHeight
            ? Math.round((x + width) * masterWidth) -
              left +
              ' × ' +
              (Math.round((y + height) * masterHeight) - top) +
              ' px'
            : percent(width) + '% × ' + percent(height) + '%';
        const origin =
          masterWidth && masterHeight
            ? left + ', ' + top + ' px'
            : percent(x) + '%, ' + percent(y) + '%';
        const surface = meshActive(out) ? meshDimensions(out).join(' × ') + ' mesh' : 'Four corners';
        const masks = out.masks.length
          ? ' · ' + out.masks.length + (out.masks.length === 1 ? ' mask' : ' masks')
          : '';
        const local = windows.get(index),
          open = local && !local.win.closed;
        // Every field here is derived from validated numeric geometry or fixed operator labels.
        return (
          '<tr' +
          (index === conf.selected ? ' aria-current="true"' : '') +
          '><th scope="row">' +
          outputName(index) +
          (conf.layout === 'custom'
            ? '<small>Row ' +
              (Math.floor(index / conf.custom.columns) + 1) +
              ' · column ' +
              ((index % conf.custom.columns) + 1) +
              '</small>'
            : '') +
          '</th><td>' +
          dimensions +
          '<small>at ' +
          origin +
          '</small></td><td>' +
          surface +
          masks +
          '</td><td><span class="mp-route-state" data-open="' +
          Boolean(open) +
          '">' +
          (open ? 'Open' : 'Closed') +
          '</span></td></tr>'
        );
      })
      .join('');
    if (rows !== routingMarkup) {
      routingRows.innerHTML = rows;
      routingMarkup = rows;
    }
  }
  const serialize = () => clone(conf);
  const changed = () => {
    previewDirty = true;
    syncRouting();
    onChange(serialize());
  };
  const summary = () => ({
    total: conf.outputs.length,
    open: [...windows.values()].filter((p) => !p.win.closed).length,
    grid: conf.grid,
    closedNames: conf.outputs.flatMap((_, index) => windows.get(index)?.win.closed === false ? [] : [outputName(index)]),
    closedIndexes: conf.outputs.flatMap((_, index) => windows.get(index)?.win.closed === false ? [] : [index]),
  });

  const advanced = advancedEditor(root, stage, output, changed, onStatus, cornerMatrix);
  // Another screen's size, or a full HD picture when its window is closed.
  function windowSize(i = conf.selected) {
    const entry = windows.get(i);
    if (!entry || entry.win.closed || !entry.win.innerWidth) return { width: 1920, height: 1080 };
    const dpr = entry.win.devicePixelRatio || 1;
    return { width: Math.round(entry.win.innerWidth * dpr), height: Math.round(entry.win.innerHeight * dpr) };
  }
  const tools = mountOutputTools(root.querySelector('.mp-settings'), stage, {
    output,
    config: () => conf,
    replace(next) {
      const valid = validateProjection(next);
      conf = valid;
      syncForm();
      changed();
    },
    changed,
    onStatus,
    windowSize,
    alphaPicture,
    photoStore,
  });
  const surfaces = mountSurfaces(root, stage, {
    output,
    changed,
    onStatus,
    redraw: () => (previewDirty = true),
    active: () => advanced.tool() === 'surfaces',
    activate: () => advanced.setTool('surfaces'),
    cornerMatrix,

    hasWindow: () => windows.get(conf.selected)?.win.closed === false,
    show(canvas) {
      const i = conf.selected;
      overrides.clear();
      if (canvas) overrides.set(i, canvas);
      renderFrame();
    },
  });
  const ledHost = document.createElement('div');
  root.querySelector('.mp-routing').after(ledHost);
  const ledWall = mountLedWall(ledHost, {
    getWall: () => conf.wall,
    setWall(wall) {
      conf.wall = wall;
      changed();
    },
    outputs: () => ({ selected: conf.selected, count: conf.outputs.length }),
    windowSize,
    putStrips(first, lists) {
      const next = serialize();
      lists.forEach((surfaces, i) => {
        const o = next.outputs[first + i];
        Object.assign(o, { corners: fullQuad(), feather: { left: 0, right: 0, top: 0, bottom: 0 }, mesh: null, masks: [], surfaces });
        delete o.model;
        delete o.surfacesOver;
        delete o.surfaceGroups;
      });
      restore(next);
      changed();
    },
    show(canvas) {
      overrides.clear();
      if (canvas) overrides.set(conf.selected, canvas);
      renderFrame();
    },
    onStatus,
    save,
  });
  const modelPanel = mountModel(root, stage, {
    output,
    changed,
    onStatus,
    active: () => advanced.tool() === 'model',
    activate: () => advanced.setTool('model'),
    cornerMatrix,
    // A dome's projectors each show the whole picture and make their own slice.
    setRing(models) {
      const columns = Math.min(models.length, 4);
      const next = layoutConfig('custom', 0, { columns, rows: Math.ceil(models.length / columns), count: models.length });
      next.grid = conf.grid;
      next.outputs.forEach((out, i) => Object.assign(out, { crop: [0, 0, 1, 1], model: models[i] }));
      restore(next);
      changed();
    },
  });
  const sourceView = mountSourceView(root.querySelector('.mp-crops').parentElement, {
    config: () => conf,
    select(i) {
      conf.selected = i;
      selectedCorner = 0;
      syncForm();
      changed();
    },
    onCrop(crop) {
      if (!validCrop(crop)) return;
      output().crop = crop;
      cropInputs.forEach((field, i) => {
        field.value = percent(crop[i]);
      });
      changed();
    },
  });
  mountAutoCalibration(root.querySelector('.mp-advanced'), {
    selected: () => conf.selected,
    name: (i) => outputName(i),
    window: (i) => {
      const entry = windows.get(i);
      if (!entry || entry.win.closed) return null;
      return { width: entry.win.innerWidth, height: entry.win.innerHeight, dpr: entry.win.devicePixelRatio || 1 };
    },
    show(i, canvas) {
      if (canvas) overrides.set(i, canvas);
      else overrides.delete(i);
      renderFrame();
    },
    apply(i, { mesh, columns, rows }) {
      const o = conf.outputs[i];
      o.corners = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      o.mesh = mesh;
      o.meshSize = [columns, rows];
      delete o.meshBypassed;
      syncForm();
      changed();
    },
    onStatus,
  });
  const screenPhoto = mountScreenPhoto(root.querySelector('.mp-advanced'), {
    count: () => conf.outputs.length,
    picture: getFrame,
    show(on) {
      marks = on;
      renderFrame();
    },
    apply(parts) {
      const next = clone(conf);
      for (const { n, crop, view } of parts) {
        const o = next.outputs[n];
        for (const key of ['surfaces', 'surfaceGroups', 'surfacesOver', 'model', 'mesh', 'meshSize', 'meshBypassed']) delete o[key];
        Object.assign(o, { crop, corners: fullQuad(), feather: { left: 0, right: 0, top: 0, bottom: 0 }, rotate: 0 });
        if (view) o.surfaces = [cleanSurface({ name: 'Screen', corners: fullQuad(), fit: 'cover', view })];
      }
      next.grid = false;
      restore(next);
      changed();
    },
    onStatus,
  });
  function syncCorners() {
    advanced.draw();
    surfaces.draw();
    modelPanel.draw();
    const c = output().corners;
    pins.forEach((pin, i) => {
      pin.style.left = c[i][0] * 100 + '%';
      pin.style.top = c[i][1] * 100 + '%';
      pin.setAttribute('aria-pressed', String(i === selectedCorner));
    });
    role('corner').value = selectedCorner;
    axes.forEach((input, i) => {
      input.value = percent(c[selectedCorner][i]);
    });
  }
  function syncWindow() {
    const connected = windows.get(conf.selected) && !windows.get(conf.selected).win.closed;
    openButton.textContent = connected ? 'Focus output ↗' : 'Open output ↗';
    closeButton.hidden = !connected;
    role('window-state').textContent = connected
      ? outputName(conf.selected) + ' · Window open'
      : outputName(conf.selected) + ' · Preview only';
  }
  const columnsField = role('custom-columns'),
    rowsField = role('custom-rows'),
    countField = role('custom-count');
  const applyLayout = root.querySelector('[data-act="layout"]');
  function customInputs() {
    return {
      columns: columnsField.valueAsNumber,
      rows: rowsField.valueAsNumber,
      count: Number(countField.value),
    };
  }
  function showCustomPlan() {
    const { columns, rows, count } = customInputs();
    const tiles = role('custom-tiles');
    tiles.style.gridTemplateColumns = 'repeat(' + columns + ',minmax(0,1fr))';
    tiles.style.setProperty('--mp-grid-width', columns * 42 + 'px');
    tiles.replaceChildren(
      ...Array.from({ length: columns * rows }, (_, i) => {
        const tile = document.createElement('span');
        if (i < count) tile.textContent = String(i + 1);
        return tile;
      }),
    );
    const vacant = columns * rows - count;
    role('custom-hint').textContent =
      (count === 1 ? '1 output' : count + ' outputs') +
      ' · numbered left to right, then down.' +
      (vacant
        ? ' The last ' + (vacant === 1 ? 'cell has' : vacant + ' cells have') + ' no assigned output.'
        : '');
  }
  function refreshCustom(desired) {
    const custom = role('layout').value === 'custom';
    role('custom-fields').hidden = role('custom-plan').hidden = !custom;
    applyLayout.disabled = false;
    if (!custom) return;
    const { columns, rows, count } = customInputs();
    const min = (rows - 1) * columns + 1,
      max = Math.min(MAX_OUTPUTS, rows * columns);
    if (!validAxis(columns) || !validAxis(rows) || min > max) {
      applyLayout.disabled = true;
      countField.replaceChildren();
      role('custom-tiles').replaceChildren();
      role('custom-hint').textContent =
        min > MAX_OUTPUTS
          ? 'Reduce the columns or rows so every row has an output within the 16-output limit.'
          : 'Enter a whole number from 1 to 16 for each axis.';
      return;
    }
    const last = countField.options[countField.length - 1];
    const chosen = clamp(desired ?? (last && count !== Number(last.value) ? count : max), min, max);
    countField.replaceChildren(
      ...Array.from({ length: max - min + 1 }, (_, i) => new Option(String(min + i), String(min + i))),
    );
    countField.value = String(chosen);
    showCustomPlan();
  }
  const frameFields = [...root.querySelectorAll('[data-frame]')];
  const frameValues = () => Object.fromEntries(frameFields.map((f) => [f.dataset.frame, f.valueAsNumber]));
  function noteFrames() {
    const { width, height, across, down } = frameValues();
    let text = '';
    try {
      const { columns, rows } = layoutShape(role('layout').value, role('layout').value === 'custom' ? customInputs() : undefined);
      if (across || down) {
        const ratio = (columns * width + (columns - 1) * across) / (rows * height + (rows - 1) * down);
        text = 'The whole wall is ' + ratio.toFixed(3) + ' : 1. A program of that shape, such as ' + Math.round(1080 * ratio) + ' × 1080, keeps circles round. Tile overlap does not apply.';
      }
    } catch {
      /* The fields are half filled in. */
    }
    role('frames-note').textContent = text;
  }
  frameFields.forEach((f) => (f.oninput = noteFrames));
  function syncLayoutForm() {
    if (conf.frames) {
      for (const f of frameFields) f.value = conf.frames[f.dataset.frame];
      role('frames').open = true;
    } else for (const f of frameFields) if (['across', 'down'].includes(f.dataset.frame)) f.value = 0;
    role('layout').value = conf.layout;
    role('overlap').value = percent(conf.overlap);
    const shape = layoutShape(conf.layout, conf.custom);
    columnsField.value = shape.columns;
    rowsField.value = shape.rows;
    countField.replaceChildren(new Option(String(shape.count), String(shape.count)));
    refreshCustom(shape.count);
    noteFrames();
  }
  role('layout').onchange = () => refreshCustom();
  columnsField.oninput = rowsField.oninput = () => refreshCustom();
  countField.onchange = showCustomPlan;
  function syncForm() {
    role('output').replaceChildren(...conf.outputs.map((_, i) => new Option(outputName(i), i)));
    role('output').value = conf.selected;
    role('grid').checked = conf.grid;
    cropInputs.forEach((input, i) => {
      input.value = percent(output().crop[i]);
    });
    edgeInputs.forEach((input, i) => {
      const v = percent(output().feather[input.dataset.edge]);
      input.value = v;
      reads[i].textContent = v + '%';
    });
    advanced.sync();
    tools.sync();
    surfaces.sync();
    modelPanel.sync();
    stage.style.aspectRatio = '16 / 9';
    syncCorners();
    syncWindow();
    syncRouting();
    previewDirty = true;
  }
  function editCorner(i, x, y) {
    const next = output().corners.map((p) => [...p]);
    next[i] = [clamp(x, 0, 1), clamp(y, 0, 1)];
    if (!unitQuad(next)) return false;
    output().corners = next;
    selectedCorner = i;
    syncCorners();
    changed();
    return true;
  }
  // Corner nudge from the phone: whole steps of px output pixels.
  function nudgeCorner(dx, dy, px = 1, corner = null) {
    const o = output();
    if (!o?.corners) return 'There is no output to nudge.';
    const i = Number.isInteger(corner) ? corner : selectedCorner;
    if (!(i >= 0 && i < 4)) return 'There is no corner ' + (i + 1) + '.';
    let w = 1920,
      h = 1080;
    try {
      const win = windows.get(conf.selected)?.win;
      if (win && !win.closed && win.innerWidth) [w, h] = [win.innerWidth, win.innerHeight];
    } catch {
      /* another origin */
    }
    const [x, y] = o.corners[i];
    return editCorner(i, x + (dx * px) / w, y + (dy * px) / h) ? '' : 'That would fold the picture.';
  }
  // For the XR workspace and the phone remote: the draggable points of the chosen
  // output. Moves apply at once; commitPoints makes them one undo step.
  const mappingView = () => ({
    output: conf.selected,
    outputs: conf.outputs.length,
    name: outputName(conf.selected),
    grid: conf.grid,
    raster: raster !== null,
    targets: mappingTargets(output()),
  });
  function movePoint(target, index, point) {
    const next = movedPoint(output(), target, index, point, unitQuad);
    if (!next) return false;
    Object.assign(output(), next);
    if (next.corners) selectedCorner = index;
    syncCorners();
    previewDirty = true;
    return true;
  }
  function addTraced(points) {
    const next = tracedSurface(output(), points);
    if (!next) return false;
    Object.assign(output(), next);
    syncCorners();
    previewDirty = true;
    changed();
    return true;
  }
  function selectOutput(index) {
    if (!conf.outputs[index] || index === conf.selected) return;
    conf.selected = index;
    selectedCorner = 0;
    raster = null;
    syncForm();
    changed();
  }
  function setRaster(on) {
    raster = on ? conf.selected : null;
  }
  // What a network receiver should show now.
  function sending() {
    const map = serialize();
    if (marks) return { ...map, grid: true, outputs: map.outputs.map((_, i) => ({ ...rasterOutput(), pattern: 'screen:' + i })) };
    if (raster !== null && map.outputs[raster]) {
      map.outputs[raster] = rasterOutput();
      map.grid = true;
    }
    return map;
  }
  function closeExtra(count) {
    for (const [index, entry] of windows)
      if (index >= count) {
        entry.win.close();
        dropHdr(entry.target?.canvas);
        windows.delete(index);
      }
  }
  function restore(value) {
    const valid = validateProjection(value);
    closeExtra(valid.outputs.length);
    conf = valid;
    selectedCorner = 0;
    syncLayoutForm();
    syncForm();
    ledWall.sync();
    return serialize();
  }
  function openSelected() {
    return openOutput(conf.selected);
  }
  // Opens (or focuses) one output window. Browsers allow one pop-up per click.
  function openOutput(i) {
    if (!Number.isInteger(i) || i < 0 || i >= conf.outputs.length) return false;
    const existing = windows.get(i);
    if (existing && !existing.win.closed) {
      existing.win.focus();
      return true;
    }
    const url = new URL('output.html', import.meta.url);
    url.searchParams.set('output', String(i + 1));
    const win = window.open(url.href, prefix + i, windowFeatures());
    if (!win) {
      onStatus('Allow pop-ups for this studio, then open the output again.');
      return false;
    }
    windows.set(i, { win, target: null });
    syncWindow();
    changed();
    onStatus(outputName(i) + ' opened. Move it to the projector and double-click for fullscreen.');
    return true;
  }

  root.addEventListener('click', (event) => {
    const action = event.target.closest('[data-act]')?.dataset.act;
    if (action === 'open') openSelected();
    if (action === 'close') {
      const entry = windows.get(conf.selected);
      entry?.win.close();
      windows.delete(conf.selected);
      syncWindow();
      changed();
    }
    if (action === 'reset') {
      output().corners = fullQuad();
      syncCorners();
      changed();
    }
    // Copy and paste between outputs (clipboard.js): one slot per kind.
    if (action === 'copy-warp') {
      clipboard.copy('warp', pickWarp(output()));
      onStatus('Copied the warp of ' + outputName(conf.selected) + '.');
    }
    if (action === 'paste-warp') {
      const w = clipboard.get('warp');
      if (!validWarp(w)) return onStatus('Copy a warp first.');
      const o = output();
      const next = { ...o, corners: w.corners, mesh: w.mesh ?? null };
      if (w.meshSize) next.meshSize = w.meshSize;
      else delete next.meshSize;
      delete next.meshBypassed;
      try {
        Object.assign(o, normalizeExtras(next), { corners: w.corners.map((p) => [...p]) });
        if (!w.meshSize) delete o.meshSize;
      } catch (e) {
        return onStatus('That warp does not fit this output. ' + e.message);
      }
      syncForm();
      changed();
      onStatus('Pasted the warp onto ' + outputName(conf.selected) + '.');
    }
    if (action === 'copy-look') {
      const o = output();
      clipboard.copy('output-look', { tone: structuredClone(o.tone), feather: { ...o.feather } });
      onStatus('Copied the edge blend and tone of ' + outputName(conf.selected) + '.');
    }
    if (action === 'paste-look') {
      const look = clipboard.get('output-look');
      if (!look?.tone || !look?.feather) return onStatus('Copy a blend and tone first.');
      const o = output();
      try {
        const extras = normalizeExtras({ ...o, tone: look.tone });
        if (!EDGES.every((edge) => within(look.feather[edge], 0, 0.5))) throw new Error('Edge blend out of range.');
        o.tone = extras.tone;
        o.feather = Object.fromEntries(EDGES.map((edge) => [edge, look.feather[edge]]));
      } catch (e) {
        return onStatus('Could not paste. ' + e.message);
      }
      syncForm();
      changed();
      onStatus('Pasted the edge blend and tone onto ' + outputName(conf.selected) + '.');
    }
    if (action === 'layout') {
      const overlap = role('overlap');
      if (overlap.value === '' || !overlap.checkValidity()) {
        overlap.reportValidity();
        return;
      }
      const badFrame = frameFields.find((f) => f.value === '' || !f.checkValidity());
      if (badFrame) {
        role('frames').open = true;
        badFrame.reportValidity();
        return;
      }
      const id = role('layout').value;
      const next = layoutConfig(
        id,
        Number(overlap.value) / 100,
        id === 'custom' ? customInputs() : undefined,
        frameValues(),
      );
      if (conf.wall) next.wall = conf.wall;
      next.grid = conf.grid;
      next.selected = Math.min(conf.selected, next.outputs.length - 1);
      next.outputs.forEach((out, i) => {
        if (conf.outputs[i])
          Object.assign(out, normalizeExtras(conf.outputs[i]), { corners: conf.outputs[i].corners });
      });
      restore(next);
      changed();
      const name =
        conf.layout === 'custom'
          ? conf.custom.columns +
            ' × ' +
            conf.custom.rows +
            ' custom wall with ' +
            conf.custom.count +
            (conf.custom.count === 1 ? ' output' : ' outputs')
          : LAYOUTS.find((row) => row[0] === conf.layout)[1];
      onStatus('Applied ' + name + '.');
    }
  });
  role('output').addEventListener('change', (e) => {
    conf.selected = Number(e.target.value);
    selectedCorner = 0;
    syncForm();
    changed();
  });
  role('corner').addEventListener('change', (e) => {
    selectedCorner = Number(e.target.value);
    syncCorners();
  });
  function setGrid(enabled) {
    conf.grid = Boolean(enabled);
    role('grid').checked = conf.grid;
    changed();
  }
  role('grid').addEventListener('change', (e) => setGrid(e.target.checked));
  axes.forEach((input, axis) =>
    input.addEventListener('change', () => {
      const coords = [...output().corners[selectedCorner]];
      coords[axis] = input.valueAsNumber / 100;
      if (!within(coords[axis]) || !editCorner(selectedCorner, ...coords)) {
        syncCorners();
        onStatus('Choose coordinates that keep the output corners in clockwise order.');
      }
    }),
  );
  cropInputs.forEach((input, axis) =>
    input.addEventListener('change', () => {
      const next = [...output().crop];
      next[axis] = input.valueAsNumber / 100;
      // Keep origin edits useful on a full-size crop; shrink the extent as necessary.
      if (axis < 2 && within(next[axis], 0, 0.99))
        next[axis + 2] = Math.min(next[axis + 2], 1 - next[axis]);
      if (validCrop(next)) {
        output().crop = next;
        changed();
      } else
        onStatus('Keep the source region within the master canvas, with at least 1% width and height.');
      cropInputs.forEach((field, i) => {
        field.value = percent(output().crop[i]);
      });
    }),
  );
  edgeInputs.forEach((input, i) =>
    input.addEventListener('input', () => {
      output().feather[input.dataset.edge] = input.valueAsNumber / 100;
      reads[i].textContent = input.value + '%';
      changed();
    }),
  );
  pins.forEach((pin, i) => {
    pin.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pin.focus();
      selectedCorner = i;
      syncCorners();
      pin.setPointerCapture(e.pointerId);
    });
    pin.addEventListener('pointermove', (e) => {
      if (!pin.hasPointerCapture(e.pointerId)) return;
      const box = stage.getBoundingClientRect();
      const p = [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height];
      // Snap to the edges, centre lines and the other corners; Alt places freely.
      const [x, y] = e.altKey ? p : snapPoint(p, output().corners.filter((_, k) => k !== i));
      editCorner(i, x, y);
    });
    pin.addEventListener('keydown', (e) => {
      const offset = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
        e.key
      ];
      if (!offset) return;
      e.preventDefault();
      const [x, y] = output().corners[i],
        step = e.shiftKey ? 0.001 : 0.01;
      editCorner(i, x + offset[0] * step, y + offset[1] * step);
    });
  });

  function renderFrame() {
    if (disposed) return;
    const now = performance.now();
    const previewDue = (previewDirty || now - lastPreview > 65) && !!stage.offsetWidth;
    if (!previewDue && !windows.size) return;
    const master = getFrame();
    const w = master?.width || 0,
      h = master?.height || 0;
    if (w !== masterWidth || h !== masterHeight) {
      masterWidth = w;
      masterHeight = h;
      syncRouting();
    }
    if (!w || !h) return;
    const black = isBlackout();
    const frame = master;
    // An output with cues of its own has its whole picture ready.
    const pictureFor = (index) => {
      const own = ownFrame(index);
      return own ? [own, { ...conf.outputs[index], crop: FULL_CROP }] : [frame, conf.outputs[index]];
    };
    const scene = stageNow();
    media?.setFrozen(!!isFrozen());
    for (const [index, entry] of windows) {
      if (entry.win.closed) {
        windows.delete(index);
        syncWindow();
        changed();
        onStatus(outputName(index) + ' closed.');
        continue;
      }
      let canvas;
      try {
        canvas = entry.win.document.getElementById('mapped-frame');
      } catch {
        /* Window navigated away. */
      }
      if (!canvas) {
        // about:blank is normal during startup. A navigated window is no longer controllable.
        if (entry.target) {
          windows.delete(index);
          syncWindow();
          changed();
          onStatus(outputName(index) + ' disconnected.');
        }
        continue;
      }
      if (entry.target?.canvas !== canvas) entry.target = surface(canvas);
      entry.win.document.body.classList.toggle('mp-marks', marks);
      // Heartbeat for the output window's stall notice.
      entry.win.eidolariumFrameAt = Date.now();
      const w = entry.win.innerWidth,
        h = entry.win.innerHeight;
      if (overrides.has(index)) {
        dropHdr(canvas); // calibration patterns are read by a camera: shown as they are
        paintRaw(entry.target, overrides.get(index), w, h, entry.win.devicePixelRatio || 1);
        continue;
      }
      paint(
        entry.target,
        ...(marks ? [frame, { ...rasterOutput(), pattern: 'screen:' + index }] : raster === index ? [frame, rasterOutput()] : pictureFor(index)),
        w,
        h,
        entry.win.devicePixelRatio || 1,
        black && raster !== index && !marks,
        conf.grid || marks || raster === index,
        true,
        scene,
      );
      presentHdr(canvas);
      tools.markProjector(entry.win, index === conf.selected ? (surfaces.shapes() ?? advanced.shapes()) : null);
      if (index === conf.selected && w && h) stage.style.aspectRatio = w + ' / ' + h;
    }
    if (previewDue) {
      paint(
        preview,
        ...pictureFor(conf.selected),
        stage.clientWidth,
        stage.clientHeight,
        window.devicePixelRatio || 1,
        black,
        conf.grid,
        false,
        { ...scene, everything: surfaces.showAll() },
      );
      sourceView.draw(frame);
      previewDirty = false;
      lastPreview = now;
    }
  }
  const dispose = () => {
    disposed = true;
    screenPhoto.dispose();
    closeExtra(0);
    advanced.dispose();
    tools.dispose();
    surfaces.dispose();
    modelPanel.dispose();
    media?.dispose();
    releaseSurface(preview);
    root.remove();
    window.removeEventListener('pagehide', onPageHide);
  };
  function onPageHide(e) {
    if (!e.persisted) dispose();
  }
  window.addEventListener('pagehide', onPageHide);
  syncLayoutForm();
  syncForm();
  // What an output needs besides the picture: surface media, the beat and tracking.
  function stageNow() {
    return { beat: beat(), pictureOf: media ? (s) => media.pictureOf(s) : undefined, tracked: surfaces.tracked, viewer: surfaces.viewer };
  }
  return { renderFrame, stage: stageNow, serialize, restore, getSummary: summary, outputs: () => conf.outputs.map((o, i) => ({ name: outputName(i), crop: o.crop })), sourceRegion: (index = conf.selected) => conf.outputs[index]?.crop || null, openSelected, openOutput, setGrid, nudgeCorner, mappingView, movePoint, addTraced, commitPoints: changed, selectOutput, setRaster, sending, dispose };
}
