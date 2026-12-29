import { normalizeDepth, smoothMesh } from './output-depth.js';
import { drawWithGl } from './output-gl.js';
import { cleanModel } from './model3d.js';
import { cleanGroups, cleanSurfaces } from './surfaces.js';
export const patterns = {
  grid: 'Registration grid',
  bars: 'Colour bars',
  gray: 'Grey ramp',
  checker: 'Checkerboard',
  white: 'White field',
};
// The marks of one screen while a photo is taken of all of them (screen-photo.js).
export const SCREEN_MARK = /^screen:([0-9]|[1-5][0-9]|6[0-3])$/;
export const MIN_MESH_NODES = 2;
export const MAX_MESH_NODES = 33;
const defaultSize = Object.freeze([3, 3]);
export const meshDimensions = (output) =>
  output.meshSize === undefined ? defaultSize : output.meshSize;
export const meshActive = (output) => !!output.mesh && !output.meshBypassed;
const validCount = (n) => Number.isInteger(n) && n >= MIN_MESH_NODES && n <= MAX_MESH_NODES;
const validSize = (size) =>
  Array.isArray(size) && size.length === 2 && validCount(size[0]) && validCount(size[1]);
const grids = new Map();

// Input coordinates, triangle diagonals and the exterior boundary are shared across
// every output with these dimensions. Only the destination points are editable.
function topology(columns, rows) {
  if (!validCount(columns) || !validCount(rows)) throw new Error('Invalid mesh dimensions.');
  return gridTopology(columns, rows);
}
function gridTopology(columns, rows) {
  const key = columns + 'x' + rows;
  if (grids.has(key)) return grids.get(key);
  const unit = [],
    faces = [],
    perimeter = [],
    lines = [];
  for (let row = 0; row < rows; row++) {
    const horizontal = [];
    for (let col = 0; col < columns; col++) {
      const i = row * columns + col;
      horizontal.push(i);
      unit.push([col / (columns - 1), row / (rows - 1)]);
      if (row < rows - 1 && col < columns - 1) {
        faces.push([i, i + 1, i + columns + 1], [i, i + columns + 1, i + columns]);
      }
    }
    lines.push(horizontal);
  }
  for (let col = 0; col < columns; col++)
    lines.push(Array.from({ length: rows }, (_, row) => row * columns + col));
  perimeter.push(
    ...lines[0],
    ...lines.at(-1).slice(1),
    ...lines[rows - 1].slice(0, -1).reverse(),
    ...lines[rows].slice(1, -1).reverse(),
  );
  const grid = { unit, faces, perimeter, lines };
  grids.set(key, grid);
  return grid;
}
export const regularMesh = (columns = 3, rows = 3) => topology(columns, rows).unit.map((p) => [...p]);
export const meshLines = (columns, rows) => topology(columns, rows).lines;
export const neutralColor = () => ({ brightness: 1, gamma: 1, red: 1, green: 1, blue: 1 });
export const extras = () => ({ mesh: null, masks: [], tone: neutralColor(), pattern: 'grid' });
const numeric = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const point = (p) => Array.isArray(p) && p.length === 2 && numeric(p[0], 0, 1) && numeric(p[1], 0, 1);
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const between = (a, b, c) =>
  Math.abs(orient(a, b, c)) < 1e-9 &&
  c[0] >= Math.min(a[0], b[0]) - 1e-9 &&
  c[0] <= Math.max(a[0], b[0]) + 1e-9 &&
  c[1] >= Math.min(a[1], b[1]) - 1e-9 &&
  c[1] <= Math.max(a[1], b[1]) + 1e-9;
function intersects(a, b, c, d) {
  return (
    between(a, b, c) ||
    between(a, b, d) ||
    between(c, d, a) ||
    between(c, d, b) ||
    (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0)
  );
}
export function validPolygon(vertices) {
  if (!Array.isArray(vertices) || vertices.length < 3 || vertices.length > 12 || !vertices.every(point))
    return false;
  return simpleBoundary(vertices);
}
function simpleBoundary(vertices) {
  const n = vertices.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % n];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.004) return false;
    area += a[0] * b[1] - b[0] * a[1];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (intersects(a, b, vertices[j], vertices[(j + 1) % n])) return false;
    }
  }
  return Math.abs(area) > 0.001;
}
export const faces = topology(3, 3).faces;

// Mask shapes. A polygon is drawn as its vertices; an ellipse fills the
// four-corner frame its vertices make (so it follows a keystoned wall); a
// curve runs smoothly through the vertices, for round or freehand outlines.
export const MASK_SHAPES = [
  ['polygon', 'Polygon'],
  ['ellipse', 'Circle or ellipse'],
  ['rounded', 'Rounded rectangle'],
  ['curve', 'Smooth curve'],
];
export const MAX_MASK_FEATHER = 0.25;
// The outline actually drawn, as a list of unit points.
export const MAX_MASK_RADIUS = 0.5;
// Shapes drawn inside the four-corner frame a (top left), b, c, d (bottom left).
const framed = (shape) => shape === 'ellipse' || shape === 'rounded';
export const isFramedShape = framed;
function inFrame([a, b, c, d], u, v) {
  return [0, 1].map((k) => (1 - v) * ((1 - u) * a[k] + u * b[k]) + v * ((1 - u) * d[k] + u * c[k]));
}
export function maskOutline(points, shape = 'polygon', samples = 64, radius = 0.15) {
  if (shape === 'rounded' && points.length === 4) {
    const r = Math.min(MAX_MASK_RADIUS, Math.max(0, radius)),
      per = Math.max(2, Math.round(samples / 4)),
      out = [];
    // Corner centres in the unit frame, walking clockwise from the top left.
    for (const [cu, cv, start] of [
      [r, r, Math.PI],
      [1 - r, r, 1.5 * Math.PI],
      [1 - r, 1 - r, 0],
      [r, 1 - r, 0.5 * Math.PI],
    ])
      for (let i = 0; i <= per; i++) {
        const t = start + (i / per) * (Math.PI / 2);
        out.push(inFrame(points, cu + r * Math.cos(t), cv + r * Math.sin(t)));
      }
    return out;
  }
  if (shape === 'ellipse' && points.length === 4) {
    const [a, b, c, d] = points;
    return Array.from({ length: samples }, (_, i) => {
      const t = (i / samples) * Math.PI * 2;
      const u = 0.5 + 0.5 * Math.cos(t),
        v = 0.5 + 0.5 * Math.sin(t);
      // Bilinear position inside the frame a (top left), b, c, d (bottom left).
      return [0, 1].map((k) => (1 - v) * ((1 - u) * a[k] + u * b[k]) + v * ((1 - u) * d[k] + u * c[k]));
    });
  }
  if (shape === 'curve') {
    const n = points.length,
      per = Math.max(4, Math.round(samples / n)),
      out = [];
    for (let i = 0; i < n; i++) {
      const p0 = points[(i - 1 + n) % n],
        p1 = points[i],
        p2 = points[(i + 1) % n],
        p3 = points[(i + 2) % n];
      for (let s = 0; s < per; s++) {
        const t = s / per,
          t2 = t * t,
          t3 = t2 * t;
        out.push(
          [0, 1].map(
            (k) =>
              0.5 *
              (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3),
          ),
        );
      }
    }
    return out;
  }
  return points.map((p) => [...p]);
}
export function validMesh(mesh, columns = 3, rows = 3) {
  if (
    !validCount(columns) ||
    !validCount(rows) ||
    !Array.isArray(mesh) ||
    mesh.length !== columns * rows ||
    !Array.from(mesh).every(point)
  )
    return false;
  const { faces, perimeter } = topology(columns, rows);
  const minOrientation = 0.004 / ((columns - 1) * (rows - 1));
  return (
    faces.every(([a, b, c]) => orient(mesh[a], mesh[b], mesh[c]) > minOrientation) &&
    simpleBoundary(perimeter.map((i) => mesh[i]))
  );
}

export function resampleMesh(mesh, from, to) {
  if (!validSize(from) || !validSize(to) || !validMesh(mesh, ...from))
    throw new Error('Invalid projector mesh or dimensions.');
  const [columns, rows] = from;
  const next = topology(...to).unit.map(([u, v]) => {
    const x = u * (columns - 1),
      y = v * (rows - 1);
    const col = Math.min(Math.floor(x), columns - 2),
      row = Math.min(Math.floor(y), rows - 2);
    const dx = x - col,
      dy = y - row;
    const i = row * columns + col;
    const a = mesh[i],
      c = mesh[i + columns + 1];
    const b = dx >= dy ? mesh[i + 1] : mesh[i + columns];
    const wa = 1 - Math.max(dx, dy),
      wb = Math.abs(dx - dy),
      wc = Math.min(dx, dy);
    return [0, 1].map((axis) => Math.max(0, Math.min(1, a[axis] * wa + b[axis] * wb + c[axis] * wc)));
  });
  if (!validMesh(next, ...to))
    throw new Error('This size would fold the calibrated surface. Choose another mesh size.');
  return next;
}
// Like the other extras, nothing is stored until an output has surfaces.
export function normalizeSurfaces(o) {
  const model = o.model ? { model: cleanModel(o.model) } : {};
  if (!o.surfaces?.length) return model;
  const groups = cleanGroups(o.surfaceGroups);
  return {
    ...model,
    surfaces: cleanSurfaces(o.surfaces),
    ...(Object.keys(groups).length ? { surfaceGroups: groups } : {}),
    ...(o.surfacesOver ? { surfacesOver: true } : {}),
  };
}
export function normalizeExtras(o) {
  const mesh = o.mesh === undefined ? null : o.mesh,
    masks = o.masks === undefined ? [] : o.masks,
    tone = o.tone === undefined ? neutralColor() : o.tone,
    pattern = o.pattern === undefined ? 'grid' : o.pattern;
  const size = meshDimensions(o);
  if (
    !validSize(size) ||
    (o.meshBypassed !== undefined && (typeof o.meshBypassed !== 'boolean' || mesh === null)) ||
    (mesh !== null && !validMesh(mesh, ...size)) ||
    !Array.isArray(masks) ||
    masks.length > 4 ||
    masks.some(
      (m) =>
        !['include', 'exclude'].includes(m?.type) ||
        !validPolygon(m.points) ||
        (m.shape !== undefined && !MASK_SHAPES.some(([s]) => s === m.shape)) ||
        (framed(m.shape) && m.points.length !== 4) ||
        (m.radius !== undefined && (m.shape !== 'rounded' || !numeric(m.radius, 0, MAX_MASK_RADIUS))) ||
        (m.feather !== undefined && !numeric(m.feather, 0, MAX_MASK_FEATHER)) ||
        (m.follow !== undefined && typeof m.follow !== 'boolean'),
    ) ||
    !tone ||
    !numeric(tone.brightness, 0, 2) ||
    !numeric(tone.gamma, 0.25, 4) ||
    !['red', 'green', 'blue'].every((k) => numeric(tone[k], 0, 2)) ||
    typeof pattern !== 'string' ||
    !(Object.hasOwn(patterns, pattern) || SCREEN_MARK.test(pattern))
  )
    throw new Error('Invalid projector mesh, polygon, tone or test pattern.');
  return {
    mesh: mesh?.map((p) => [...p]) ?? null,
    ...(o.meshSize === undefined ? {} : { meshSize: [...size] }),
    ...(o.meshBypassed ? { meshBypassed: true } : {}),
    masks: masks.map((m) => ({
      type: m.type,
      points: m.points.map((p) => [...p]),
      ...(m.shape && m.shape !== 'polygon' ? { shape: m.shape } : {}),
      ...(m.feather ? { feather: m.feather } : {}),
      ...(m.shape === 'rounded' && m.radius !== undefined ? { radius: m.radius } : {}),
      ...(m.follow ? { follow: true } : {}),
    })),
    tone: Object.fromEntries(Object.keys(neutralColor()).map((k) => [k, tone[k]])),
    pattern,
    ...normalizeDepth(o),
    ...normalizeSurfaces(o),
  };
}

let nextFilter = 0;
function applyTone(target, tone) {
  const { canvas } = target;
  if (!tone || Object.values(tone).every((v) => v === 1)) {
    if (target.toneKey) {
      canvas.style.filter = '';
      target.toneKey = '';
    }
    return;
  }
  const key = [tone.brightness, tone.gamma, tone.red, tone.green, tone.blue].join('/');
  if (key === target.toneKey) return;
  target.toneKey = key;
  if (!target.toneSvg) {
    const doc = canvas.ownerDocument,
      ns = 'http://www.w3.org/2000/svg',
      create = (tag) => doc.createElementNS(ns, tag);
    const svg = create('svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
    const filter = create('filter');
    filter.id = 'eidolarium-calibration-tone-' + ++nextFilter;
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const transfer = create('feComponentTransfer');
    target.toneFns = ['R', 'G', 'B'].map((c) => {
      const func = create('feFunc' + c);
      func.setAttribute('type', 'gamma');
      transfer.append(func);
      return func;
    });
    filter.append(transfer);
    svg.append(filter);
    doc.body.append(svg);
    target.toneSvg = svg;
    target.toneFilter = filter;
  }
  target.toneFns.forEach((fn, i) => {
    fn.setAttribute('amplitude', tone.brightness * tone[['red', 'green', 'blue'][i]]);
    fn.setAttribute('exponent', 1 / tone.gamma);
  });
  canvas.style.filter = 'url("#' + target.toneFilter.id + '")';
}
export function releaseSurface(target) {
  target.toneSvg?.remove();
  if (target.meshInput) target.meshInput.width = 1;
}

/* Solve a 2-D affine map per triangular cell. The full-projector perspective transform
   still acts on the result. The tiny clip overlap avoids hairline gaps on shared edges. */
function warpTriangles(target, mesh, columns, rows, w, h) {
  const prior = target.meshPlan;
  if (
    prior &&
    prior.width === w &&
    prior.height === h &&
    prior.columns === columns &&
    prior.rows === rows &&
    mesh.every(([x, y], i) => x === prior.points[i][0] && y === prior.points[i][1])
  )
    return prior.triangles;
  const { unit, faces } = gridTopology(columns, rows);
  const triangles = [];
  target.meshPlan = { width: w, height: h, columns, rows, points: mesh.map((p) => [...p]), triangles };
  if (mesh.every(([x, y], i) => Math.abs(x - unit[i][0]) < 1e-10 && Math.abs(y - unit[i][1]) < 1e-10))
    return triangles;
  for (const indices of faces) {
    const [[s0, t0], [s1, t1], [s2, t2]] = indices.map((i) => unit[i]);
    const [[x0, y0], [x1, y1], [x2, y2]] = indices.map((i) => [mesh[i][0] * w, mesh[i][1] * h]);
    const det = (s1 - s0) * (t2 - t0) - (s2 - s0) * (t1 - t0);
    const ax = ((x1 - x0) * (t2 - t0) - (x2 - x0) * (t1 - t0)) / det;
    const bx = ((x2 - x0) * (s1 - s0) - (x1 - x0) * (s2 - s0)) / det;
    const ay = ((y1 - y0) * (t2 - t0) - (y2 - y0) * (t1 - t0)) / det;
    const by = ((y2 - y0) * (s1 - s0) - (y1 - y0) * (s2 - s0)) / det;
    const mx = (x0 + x1 + x2) / 3,
      my = (y0 + y1 + y2) / 3;
    const clip = new Path2D();
    [
      [x0, y0],
      [x1, y1],
      [x2, y2],
    ].forEach(([x, y], i) => {
      const dx = x - mx,
        dy = y - my,
        scale = 0.72 / (Math.hypot(dx, dy) || 1);
      if (i) clip.lineTo(x + dx * scale, y + dy * scale);
      else clip.moveTo(x + dx * scale, y + dy * scale);
    });
    clip.closePath();
    triangles.push({
      clip,
      transform: [ax / w, ay / w, bx / h, by / h, x0 - ax * s0 - bx * t0, y0 - ay * s0 - by * t0],
    });
  }
  return triangles;
}
function meshWarp(ctx, input, triangles, w, h) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  for (const { clip, transform } of triangles) {
    ctx.save();
    ctx.clip(clip);
    ctx.transform(...transform);
    ctx.drawImage(input, 0, 0, w, h);
    ctx.restore();
  }
}
function polygon(ctx, verts, w, h) {
  ctx.beginPath();
  verts.forEach(([x, y], i) => {
    if (i) ctx.lineTo(x * w, y * h);
    else ctx.moveTo(x * w, y * h);
  });
  ctx.closePath();
  ctx.fill();
}
function maskImage(target, masks, w, h, slot = 'stencil') {
  const key = w + '/' + h + '/' + JSON.stringify(masks);
  if (target[slot + 'Key'] === key) return target[slot];
  const c = target[slot] ?? target.canvas.ownerDocument.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = 'black';
  // Feather softens a mask's edge by a share of the output width.
  const shapeOf = (m) => {
    ctx.filter = m.feather ? 'blur(' + (m.feather * w * 0.5).toFixed(1) + 'px)' : 'none';
    polygon(ctx, maskOutline(m.points, m.shape, 64, m.radius), w, h);
    ctx.filter = 'none';
  };
  const include = masks.filter((m) => m.type === 'include');
  if (include.length) {
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-out';
    for (const m of include) shapeOf(m);
    ctx.globalCompositeOperation = 'source-over';
  }
  for (const m of masks) if (m.type === 'exclude') shapeOf(m);
  target[slot + 'Key'] = key;
  target[slot] = c;
  return c;
}
// Mask pictures are data URLs: decoded once, then turned into a black layer
// whose opacity is the darkness of the picture.
const pictures = new Map();
export function maskPicture(url, onReady) {
  const known = pictures.get(url);
  if (known) {
    if (!known.canvas && onReady) known.waiting.push(onReady);
    return known.canvas;
  }
  const entry = { canvas: null, waiting: onReady ? [onReady] : [] };
  pictures.set(url, entry);
  if (pictures.size > 24) pictures.delete(pictures.keys().next().value);
  const image = new Image();
  image.onload = () => {
    const c = document.createElement('canvas');
    c.width = image.naturalWidth;
    c.height = image.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < data.data.length; i += 4) {
      data.data[i + 3] = 255 - Math.round((data.data[i] * 77 + data.data[i + 1] * 150 + data.data[i + 2] * 29) / 256);
      data.data[i] = data.data[i + 1] = data.data[i + 2] = 0;
    }
    ctx.putImageData(data, 0, 0);
    entry.canvas = c;
    for (const fn of entry.waiting.splice(0)) fn();
  };
  image.src = url;
  return null;
}
// The mesh as drawn: the nodes themselves, or a finer grid through them.
function drawnMesh(target, config) {
  const [columns, rows] = meshDimensions(config);
  if (!config.smooth) return { points: config.mesh, columns, rows };
  const last = target.smoothed;
  if (last && last.columns === columns && last.rows === rows && last.from.length === config.mesh.length && config.mesh.every((p, i) => p[0] === last.from[i][0] && p[1] === last.from[i][1]))
    return last.grid;
  const steps = Math.max(2, Math.min(8, Math.floor(64 / Math.max(columns - 1, rows - 1))));
  const grid = smoothMesh(config.mesh, columns, rows, steps);
  target.smoothed = { columns, rows, from: config.mesh.map((p) => [...p]), grid };
  return grid;
}
// Past this many cells the 2D canvas clip per triangle costs too much.
const FLAT_CELLS = 36;
// The input layer: masks that follow the warp are cut before it bends.
function cutLayers(target, config, w, h, follow) {
  const { ctx } = target;
  const masks = config.masks?.filter((m) => !!m.follow === follow);
  if (masks?.length) ctx.drawImage(maskImage(target, masks, w, h, follow ? 'innerStencil' : 'stencil'), 0, 0);
  if (config.maskPicture && !!config.maskFollows === follow) {
    const picture = maskPicture(config.maskPicture);
    if (picture) ctx.drawImage(picture, 0, 0, w, h);
  }
}
export function finishMapping(target, config, w, h) {
  const { canvas, ctx } = target;
  applyTone(target, config.tone);
  cutLayers(target, config, w, h, true);
  if (meshActive(config)) {
    const mesh = drawnMesh(target, config);
    const cells = (mesh.columns - 1) * (mesh.rows - 1);
    const drawn = cells > FLAT_CELLS ? drawWithGl(canvas, w, h, { owner: target, mesh }) : null;
    if (drawn) ctx.drawImage(drawn, 0, 0, w, h, 0, 0, w, h);
    else {
      // Without WebGL a smooth or dense mesh is drawn from its own nodes.
      const plan = cells > FLAT_CELLS ? { points: config.mesh, columns: meshDimensions(config)[0], rows: meshDimensions(config)[1] } : mesh;
      const triangles = warpTriangles(target, plan.points, plan.columns, plan.rows, w, h);
      if (triangles.length) {
        const c = target.meshInput ?? (target.meshInput = canvas.ownerDocument.createElement('canvas'));
        if (c.width !== w || c.height !== h) {
          c.width = w;
          c.height = h;
        }
        c.getContext('2d', { alpha: false }).drawImage(canvas, 0, 0);
        meshWarp(ctx, c, triangles, w, h);
      }
    }
  }
  cutLayers(target, config, w, h, false);
}
export function fillPattern(canvas, kind) {
  const ctx = canvas.getContext('2d'),
    w = canvas.width,
    h = canvas.height;
  if (kind === 'gray') {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'black');
    g.addColorStop(1, 'white');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  } else if (kind === 'bars') {
    const colors = ['#fff', '#ff0', '#0ff', '#0f0', '#f0f', '#f00', '#00f', '#000'];
    colors.forEach((c, i) => {
      ctx.fillStyle = c;
      ctx.fillRect(Math.floor((i * w) / 8), 0, Math.ceil(w / 8) + 1, h);
    });
  } else if (kind === 'checker') {
    const step = Math.max(1, Math.round(h / 9));
    for (let y = 0; y < h; y += step)
      for (let x = 0; x < w; x += step) {
        ctx.fillStyle = (x / step + y / step) % 2 === 0 ? '#ddd' : '#222';
        ctx.fillRect(x, y, step, step);
      }
  } else {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  return canvas;
}

// Curved surfaces without a full warp by hand: bend the mesh grid as an arc
// (a curved wall seen from the front), an arc sideways, or a bulge from the
// centre. amount is a fraction of the output (-0.5 to 0.5).
export const BENDS = [
  ['arc', 'Arc (top and bottom curve)'],
  ['arc-side', 'Arc sideways (sides curve)'],
  ['bulge', 'Bulge from the centre'],
];
export function bendMesh(mesh, columns, rows, mode, amount) {
  const a = Math.max(-0.5, Math.min(0.5, amount));
  const out = mesh.map(([x, y], i) => {
    const u = (i % columns) / (columns - 1),
      v = Math.floor(i / columns) / (rows - 1);
    const bowU = 1 - (2 * u - 1) ** 2,
      bowV = 1 - (2 * v - 1) ** 2;
    let p;
    if (mode === 'arc') p = [x, y - a * bowU];
    else if (mode === 'arc-side') p = [x - a * bowV, y];
    else {
      const d = 1 - ((2 * u - 1) ** 2 + (2 * v - 1) ** 2) / 2;
      p = [x + (x - 0.5) * a * 2 * d, y + (y - 0.5) * a * 2 * d];
    }
    return p.map((c) => Math.min(1, Math.max(0, c)));
  });
  if (!validMesh(out, columns, rows)) throw new Error('That bend would fold the mesh. Try a smaller amount or more nodes.');
  return out;
}

// Snap a dragged point to the edges, the centre lines and the other points
// when it comes within tol on an axis.
export function snapPoint(point, others = [], tol = 0.012) {
  return point.map((value, axis) => {
    let best = value,
      gap = tol;
    for (const c of [0, 0.5, 1, ...others.map((o) => o[axis])]) {
      const d = Math.abs(c - value);
      if (d < gap) {
        gap = d;
        best = c;
      }
    }
    return best;
  });
}
