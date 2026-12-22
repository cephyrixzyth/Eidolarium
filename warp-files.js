// Warp and layout files for exchanging calibrations with media servers and
// calibration tools: Paul Bourke mesh (.data), MPCDI 2D media packages and a
// plain CSV of the output layout. Pure functions.
//
// Eidolarium's own mesh says where each point of a regular picture grid lands on
// the output. Bourke and MPCDI files can say the opposite (which picture point
// each output pixel shows), so both directions go through one grid lookup.
import { readZip, writeZip } from './show-package.js';
import { regularMesh, resampleMesh, validMesh, meshActive, meshDimensions } from './projection-advanced.js';
import { placedCorners, smoothMesh } from './output-depth.js';

const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// The 3x3 perspective matrix that sends the unit square to four corners.
export function squareToQuad(corners) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners;
  const dx1 = x1 - x2,
    dx2 = x3 - x2,
    dy1 = y1 - y2,
    dy2 = y3 - y2,
    dx = x0 - x1 + x2 - x3,
    dy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (!det) return identity;
  const g = (dx * dy2 - dx2 * dy) / det,
    h = (dx1 * dy - dx * dy1) / det;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
export function project(m, [x, y]) {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

// Looks up where `targets` in the `from` grid land in the `to` grid (both lists
// of columns x rows points), by the triangle each target falls in. A target
// outside every triangle gives null, unless it is within `slack` triangle sizes
// of one. Points with a NaN are treated as holes.
export function remapGrid({ columns, rows, from, to }, targets, slack = 0) {
  const N = 48;
  const bins = new Map();
  const ok = (i) => Number.isFinite(from[i][0]) && Number.isFinite(from[i][1]) && Number.isFinite(to[i][0]) && Number.isFinite(to[i][1]);
  const cell = (v) => Math.min(N - 1, Math.max(0, Math.floor(v * N)));
  const pad = slack ? 1 / N : 0;
  const add = (t) => {
    if (!t.every(ok)) return;
    const xs = t.map((i) => from[i][0]),
      ys = t.map((i) => from[i][1]);
    for (let y = cell(Math.min(...ys) - pad); y <= cell(Math.max(...ys) + pad); y++)
      for (let x = cell(Math.min(...xs) - pad); x <= cell(Math.max(...xs) + pad); x++) {
        const k = y * N + x;
        if (!bins.has(k)) bins.set(k, []);
        bins.get(k).push(t);
      }
  };
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < columns - 1; c++) {
      const i = r * columns + c;
      add([i, i + 1, i + columns + 1]);
      add([i, i + columns + 1, i + columns]);
    }
  return targets.map(([x, y]) => {
    let best = null,
      least = -1e-6 - slack;
    for (const [a, b, c] of bins.get(cell(y) * N + cell(x)) || []) {
      const [ax, ay] = from[a],
        [bx, by] = from[b],
        [cx, cy] = from[c];
      const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(det) < 1e-14) continue;
      const v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / det,
        w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / det,
        inside = Math.min(1 - v - w, v, w);
      if (inside > least) {
        least = inside;
        best = [0, 1].map((k) => to[a][k] * (1 - v - w) + to[b][k] * v + to[c][k] * w);
      }
      if (inside > 0.001) break;
    }
    return best;
  });
}

// The output's whole warp as one grid: mesh, smoothing, rotation and corner pins.
export function warpGrid(output, columns = 33, rows = 33) {
  let grid = { points: regularMesh(columns, rows), columns, rows };
  if (meshActive(output)) {
    const [c, r] = meshDimensions(output);
    if (output.smooth) grid = smoothMesh(output.mesh, c, r, Math.max(1, Math.floor(32 / Math.max(c - 1, r - 1))));
    else grid = { points: resampleMesh(output.mesh, [c, r], [columns, rows]), columns, rows };
  }
  const m = squareToQuad(placedCorners(output.corners, output.rotate));
  return { ...grid, points: grid.points.map((p) => project(m, p)) };
}

// ---- Paul Bourke mesh ----

export function writeBourke(output, aspect = 16 / 9) {
  const { points, columns, rows } = warpGrid(output);
  const lines = ['2', columns + ' ' + rows];
  // Rows from the bottom up, in OpenGL-style axes (y and v point up).
  for (let r = rows - 1; r >= 0; r--)
    for (let c = 0; c < columns; c++) {
      const [x, y] = points[r * columns + c];
      lines.push([(x * 2 - 1) * aspect, 1 - y * 2, c / (columns - 1), 1 - r / (rows - 1), 1].map((v) => +v.toFixed(6)).join(' '));
    }
  return lines.join('\n') + '\n';
}

const spread = (list) => {
  let low = Infinity,
    high = -Infinity;
  for (const v of list)
    if (Number.isFinite(v)) {
      if (v < low) low = v;
      if (v > high) high = v;
    }
  return [low, high];
};
// Files disagree on which way v points. A picture is never mirrored on purpose
// here, so when the warp mirrors, v is turned round. This also holds for
// pictures rotated on their output.
function upright(columns, rows, screen, picture) {
  let sum = 0;
  const area = (p, a, b, c) => (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[c][0] - p[a][0]) * (p[b][1] - p[a][1]);
  for (let r = 0; r < rows - 1; r++)
    for (let c = 0; c < columns - 1; c++) {
      const i = r * columns + c;
      const v = Math.sign(area(screen, i, i + 1, i + columns)) * area(picture, i, i + 1, i + columns);
      if (Number.isFinite(v)) sum += v;
    }
  return sum < 0 ? picture.map(([u, v]) => [u, 1 - v]) : picture;
}

// Turns "output position / picture position" samples into a mesh with corner pins
// at the output's own corners. Reports the nodes whose picture never appears.
export function meshFromSamples({ columns, rows, screen, picture }, meshColumns = 17, meshRows = 17) {
  const pic = upright(columns, rows, screen, picture);
  const nodes = regularMesh(meshColumns, meshRows);
  const found = remapGrid({ columns, rows, from: pic, to: screen }, nodes, 1.5);
  const hits = found.filter(Boolean).length;
  if (hits < nodes.length * 0.5) throw new Error('That warp shows less than half of the picture. It cannot be turned into a mesh.');
  // Fill holes from their nearest found neighbours, stepping outwards.
  const mesh = found.map((p) => (p ? p.map((v) => Math.min(1, Math.max(0, v))) : null));
  for (let pass = 0; mesh.some((p) => !p) && pass < 64; pass++) {
    const next = mesh.map((p) => p);
    mesh.forEach((p, i) => {
      if (p) return;
      const c = i % meshColumns,
        r = Math.floor(i / meshColumns);
      const near = [];
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const at = (k) => (c + dc * k >= 0 && c + dc * k < meshColumns && r + dr * k >= 0 && r + dr * k < meshRows ? mesh[(r + dr * k) * meshColumns + c + dc * k] : null);
        const a = at(1),
          b = at(2);
        if (a && b) near.push([2 * a[0] - b[0], 2 * a[1] - b[1]]);
      }
      if (near.length) next[i] = [0, 1].map((k) => Math.min(1, Math.max(0, near.reduce((s, q) => s + q[k], 0) / near.length)));
    });
    next.forEach((p, i) => (mesh[i] = p));
  }
  if (!mesh.every(Boolean) || !validMesh(mesh, meshColumns, meshRows))
    throw new Error('That warp folds over itself or leaves the output, so it cannot be used as a mesh.');
  return { mesh, meshSize: [meshColumns, meshRows], missing: nodes.length - hits };
}

// `aspect` is the output's width over its height, which the file does not say.
export function readBourke(text, aspect = 16 / 9) {
  const n = String(text).trim().split(/\s+/).map(Number);
  const [type, columns, rows] = n;
  if (type === 1) throw new Error('That is a polar mesh. Only rectangular meshes (type 2) can be opened.');
  if (type !== 2 || !Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2 || columns * rows > 1e6)
    throw new Error('That is not a rectangular warp mesh file.');
  if (n.length < 3 + columns * rows * 5 || !n.slice(0, 3 + columns * rows * 5).every(Number.isFinite)) throw new Error('That mesh file is cut short or damaged.');
  const xy = [],
    uv = [];
  for (let i = 0; i < columns * rows; i++) {
    const [x, y, u, v, light] = n.slice(3 + i * 5, 8 + i * 5);
    xy.push([x, y]);
    uv.push(light < 0 ? [NaN, NaN] : [u, v]);
  }
  // x runs over -aspect..aspect, or -1..1 in some files.
  const reach = Math.max(...spread(xy.map((p) => p[0])).map(Math.abs));
  const across = aspect > 1 && reach <= 1.001 ? 1 : Math.max(aspect, reach);
  const screen = xy.map(([x, y]) => [(x / across + 1) / 2, (1 - y) / 2]);
  return meshFromSamples({ columns, rows, screen, picture: uv });
}

// ---- MPCDI (2D media profile) ----

// A PFM picture: for each output pixel, the picture position it shows.
export function writePfm(width, height, sample) {
  const head = new TextEncoder().encode('PF\n' + width + ' ' + height + '\n-1.0\n');
  const out = new Uint8Array(head.length + width * height * 12);
  out.set(head);
  const view = new DataView(out.buffer, head.length);
  for (let i = 0; i < width * height; i++) {
    const p = sample(i % width, Math.floor(i / width));
    view.setFloat32(i * 12, p ? p[0] : NaN, true);
    view.setFloat32(i * 12 + 4, p ? p[1] : NaN, true);
    view.setFloat32(i * 12 + 8, p ? 0 : NaN, true);
  }
  return out;
}
export function readPfm(bytes) {
  let at = 0;
  const token = () => {
    while (bytes[at] <= 32) at++;
    let s = '';
    while (bytes[at] > 32) s += String.fromCharCode(bytes[at++]);
    return s;
  };
  if (token() !== 'PF') throw new Error('The warp in that package is not a colour PFM file.');
  const width = Number(token()),
    height = Number(token()),
    little = Number(token()) < 0;
  at++;
  if (!(width > 1) || !(height > 1) || bytes.length - at < width * height * 12) throw new Error('The warp in that package is damaged.');
  const view = new DataView(bytes.buffer, bytes.byteOffset + at);
  return { width, height, at: (x, y) => [0, 4].map((k) => view.getFloat32((y * width + x) * 12 + k, little)) };
}

const attribute = (tag, name) => tag.match(new RegExp('\\b' + name + '\\s*=\\s*"([^"]*)"'))?.[1];
const tags = (xml, name) => [...xml.matchAll(new RegExp('<(?:\\w+:)?' + name + '\\b[^>]*>', 'g'))].map((m) => m[0]);

// outputs: [{ config, width, height, alpha }] with alpha an optional PNG Blob of
// the output's blend and masks.
export async function writeMpcdi(outputs, { step = 8, date = new Date() } = {}) {
  const entries = [],
    buffers = [],
    files = [];
  outputs.forEach(({ config, width, height, alpha }, i) => {
    const id = 'output' + String(i + 1).padStart(2, '0');
    const [x, y, w, h] = config.crop;
    const cols = Math.max(2, Math.round(width / step)),
      rows = Math.max(2, Math.round(height / step));
    const grid = warpGrid(config);
    const targets = Array.from({ length: cols * rows }, (_, k) => [((k % cols) + 0.5) / cols, (Math.floor(k / cols) + 0.5) / rows]);
    const shown = remapGrid({ ...grid, from: grid.points, to: regularMesh(grid.columns, grid.rows) }, targets);
    entries.push({ name: id + '.pfm', data: new Blob([writePfm(cols, rows, (a, b) => shown[b * cols + a])]) });
    if (alpha) entries.push({ name: id + '_alpha.png', data: alpha });
    buffers.push(
      `    <buffer id="${id}" Xresolution="${width}" Yresolution="${height}">\n` +
        `      <region id="${id}" Xresolution="${width}" Yresolution="${height}" x="${+x.toFixed(8)}" y="${+y.toFixed(8)}" xsize="${+w.toFixed(8)}" ysize="${+h.toFixed(8)}"/>\n    </buffer>`,
    );
    files.push(
      `    <fileset region="${id}">\n      <geometryWarpFile><path>${id}.pfm</path><interpolation>linear</interpolation></geometryWarpFile>\n` +
        (alpha ? `      <alphaMap><path>${id}_alpha.png</path><componentDepth>1</componentDepth><bitDepth>8</bitDepth><gammaEmbedded>2.2</gammaEmbedded></alphaMap>\n` : '') +
        '    </fileset>',
    );
  });
  const stamp = date.toISOString().slice(0, 19).replace('T', ' ');
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<MPCDI profile="2d" geometry="1" color="0" date="${stamp}" version="2.0">\n` +
    `  <display>\n${buffers.join('\n')}\n  </display>\n  <files>\n${files.join('\n')}\n  </files>\n</MPCDI>\n`;
  return writeZip([{ name: 'mpcdi.xml', data: xml }, ...entries]);
}

// Returns [{ crop, mesh, meshSize, missing, alpha }] in the package's order.
export async function readMpcdi(file) {
  const entries = new Map((await readZip(file, { inflate: true })).map((e) => [e.name.toLowerCase(), e.blob]));
  const xmlBlob = entries.get('mpcdi.xml');
  if (!xmlBlob) throw new Error('That package has no mpcdi.xml.');
  const xml = (await xmlBlob.text()).replace(/<!--[\s\S]*?-->/g, '');
  const root = tags(xml, 'MPCDI')[0] || '';
  if ((attribute(root, 'profile') || '2d').toLowerCase() !== '2d')
    throw new Error('That package uses the ' + attribute(root, 'profile') + ' profile. Only the 2D media profile can be opened.');
  const out = [];
  for (const region of tags(xml, 'region')) {
    const id = attribute(region, 'id');
    const crop = ['x', 'y', 'xsize', 'ysize'].map((k, i) => Number(attribute(region, k) ?? (i < 2 ? 0 : 1)));
    if (!crop.every((v) => v >= 0 && v <= 1)) throw new Error('Region ' + id + ' has a source area outside the picture.');
    const set = xml.match(new RegExp('<(?:\\w+:)?fileset\\s[^>]*region\\s*=\\s*"' + id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[\\s\\S]*?</(?:\\w+:)?fileset>'))?.[0] || '';
    const path = (tag) => set.match(new RegExp('<(?:\\w+:)?' + tag + '[\\s\\S]*?<(?:\\w+:)?path>([^<]+)<'))?.[1].trim();
    const warp = path('geometryWarpFile');
    let mesh = {};
    if (warp) {
      const blob = entries.get(warp.toLowerCase());
      if (!blob) throw new Error('The package is missing ' + warp + '.');
      const pfm = readPfm(new Uint8Array(await blob.arrayBuffer()));
      // A few hundred samples a side are plenty for a 17 x 17 mesh.
      const columns = Math.min(pfm.width, 160),
        rows = Math.min(pfm.height, 160),
        screen = [],
        picture = [];
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < columns; c++) {
          const px = Math.round((c * (pfm.width - 1)) / (columns - 1)),
            py = Math.round((r * (pfm.height - 1)) / (rows - 1));
          screen.push([(px + 0.5) / pfm.width, (py + 0.5) / pfm.height]);
          picture.push(pfm.at(px, py));
        }
      mesh = meshFromSamples({ columns, rows, screen, picture });
    }
    out.push({ crop, ...mesh, alpha: entries.get(path('alphaMap')?.toLowerCase()) ?? null });
  }
  if (!out.length) throw new Error('That package has no regions.');
  return out;
}

// ---- Layout CSV ----

const CSV_COLUMNS = [
  'output', 'crop_x', 'crop_y', 'crop_width', 'crop_height',
  'tl_x', 'tl_y', 'tr_x', 'tr_y', 'br_x', 'br_y', 'bl_x', 'bl_y',
  'blend_left', 'blend_right', 'blend_top', 'blend_bottom', 'rotate',
];
export function writeLayoutCsv(config) {
  const round = (v) => +v.toFixed(6);
  const rows = config.outputs.map((o, i) =>
    [i + 1, ...o.crop.map(round), ...o.corners.flat().map(round), ...['left', 'right', 'top', 'bottom'].map((e) => round(o.feather[e])), o.rotate || 0].join(','),
  );
  return [CSV_COLUMNS.join(','), ...rows].join('\r\n') + '\r\n';
}
// Reads the same columns back (in any order; missing ones keep their value) as
// one patch per output number.
export function readLayoutCsv(text) {
  const lines = String(text).replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
  const split = (l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
  const head = split(lines[0] || '').map((h) => h.toLowerCase());
  if (!head.includes('output')) throw new Error('That CSV has no "output" column. Export a layout first to see the expected columns.');
  return lines.slice(1).map((line, n) => {
    const cells = split(line);
    const get = (name) => {
      const i = head.indexOf(name);
      if (i < 0 || cells[i] === '' || cells[i] === undefined) return undefined;
      const v = Number(cells[i]);
      if (!Number.isFinite(v)) throw new Error('Line ' + (n + 2) + ': ' + name + ' is not a number.');
      return v;
    };
    const group = (names) => {
      const v = names.map(get);
      if (v.every((x) => x === undefined)) return undefined;
      if (v.includes(undefined)) throw new Error('Line ' + (n + 2) + ': fill in all of ' + names.join(', ') + '.');
      return v;
    };
    const corners = group(CSV_COLUMNS.slice(5, 13)),
      feather = group(CSV_COLUMNS.slice(13, 17));
    return {
      output: get('output'),
      crop: group(CSV_COLUMNS.slice(1, 5)),
      corners: corners && [0, 2, 4, 6].map((i) => corners.slice(i, i + 2)),
      feather: feather && { left: feather[0], right: feather[1], top: feather[2], bottom: feather[3] },
      rotate: get('rotate'),
    };
  });
}
