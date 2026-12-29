import { movePoints, placedCorners, softWeight } from './output-depth.js';
import { createMaskPainter } from './mask-painter.js';
import { remapGrid } from './warp-files.js';
import {
  patterns,
  regularMesh,
  validMesh,
  validPolygon,
  neutralColor,
  meshActive,
  meshDimensions,
  meshLines,
  resampleMesh,
  MIN_MESH_NODES,
  MAX_MESH_NODES,
  MASK_SHAPES,
  maskOutline,
  isFramedShape,
  BENDS,
  bendMesh,
  snapPoint,
} from './projection-advanced.js';

const asPercent = (x) => Math.round(x * 1000) / 10;
function options(select, names) {
  select.replaceChildren(...names.map(([value, label]) => new Option(label, value)));
}
export function advancedEditor(root, stage, output, changed, onStatus, cornerMatrix) {
  const section = document.createElement('section');
  section.className = 'mp-panel mp-advanced';
  section.innerHTML = `<h3>Surface calibration</h3>
    <div class="mp-adv-options"><label>Edit on preview<select data-extra="tool"><option value="perspective">Perspective corners</option><option value="mesh">Mesh warp</option><option value="push">Warp brush</option><option value="mask">Masks</option><option value="paint">Paint a mask</option><option value="surfaces">Surfaces</option><option value="model">3D model</option></select></label>
    <label>Output test pattern<select data-extra="pattern"></select></label></div>
    <div class="mp-extra-sub" data-extra="mesh-tools"><label class="mp-check"><input type="checkbox" data-extra="use-mesh">Enable mesh</label>
    <label>Horizontal nodes<select data-extra="mesh-columns"></select></label><label>Vertical nodes<select data-extra="mesh-rows"></select></label>
    <button data-extra="resize-mesh" type="button">Resize mesh</button><button data-extra="reset-mesh" type="button">Reset mesh</button>
    <label>Bend<select data-extra="bend-mode"></select></label><label>Amount %<input data-extra="bend-amount" type="number" min="-50" max="50" step="1" value="10"></label><button data-extra="bend" type="button">Bend mesh</button>
    <label class="mp-check"><input type="checkbox" data-extra="smooth">Smooth curves</label>
    <label title="Points this close to the one you drag follow it, less the farther away they are">Soft radius %<input data-extra="soft" type="number" min="0" max="60" step="1" value="0"></label>
    <button data-extra="select-row" type="button" title="Select the whole row of the current point">Select row</button><button data-extra="select-column" type="button" title="Select the whole column of the current point">Select column</button></div>
    <div class="mp-extra-sub" data-extra="push-tools"><label>Brush size %<input data-extra="push-size" type="range" min="4" max="60" step="1" value="20"></label><label>Strength %<input data-extra="push-strength" type="range" min="5" max="100" step="5" value="70"></label></div>
    <div class="mp-extra-sub" data-extra="paint-tools"></div>
    <div class="mp-extra-sub" data-extra="mask-tools"><label>Mask<select data-extra="mask"></select></label><label>Mode<select data-extra="type"><option value="exclude">Exclude area</option><option value="include">Include area</option></select></label>
    <label>Shape<select data-extra="shape"></select></label><label>Soft edge %<input data-extra="feather" type="number" min="0" max="25" step="0.5"></label><label data-radius-row>Corner radius %<input data-extra="radius" type="number" min="0" max="50" step="1"></label>
    <label class="mp-check" title="Cut the mask before the mesh warp, so it bends with the picture"><input type="checkbox" data-extra="follow">Follows the warp</label>
    <button type="button" data-extra="new-mask">Add mask</button><button type="button" data-extra="delete-mask">Remove mask</button></div>
    <div class="mp-extra-sub" data-extra="point-tools"><label>Point<select data-extra="point"></select></label><label>X %<input data-extra="x" type="number" step=".1" min="0" max="100"></label><label>Y %<input data-extra="y" type="number" step=".1" min="0" max="100"></label>
    <button type="button" data-extra="insert">Insert point</button><button type="button" data-extra="remove">Remove point</button></div>
    <details><summary>Output colour</summary><div class="mp-tone"></div><button type="button" data-extra="reset-tone">Reset colour</button></details>`;
  root.append(section);
  const get = (k) => section.querySelector('[data-extra="' + k + '"]'),
    tool = get('tool');
  const overlay = document.createElement('div');
  overlay.className = 'mp-extra-overlay';
  stage.append(overlay);
  const lines = document.createElement('canvas');
  overlay.append(lines);
  const lineCtx = lines.getContext('2d');
  const handles = document.createElement('div');
  overlay.append(handles);
  options(get('pattern'), Object.entries(patterns));
  const counts = Array.from({ length: MAX_MESH_NODES - MIN_MESH_NODES + 1 }, (_, i) => {
    const n = i + MIN_MESH_NODES;
    return [n, String(n)];
  });
  const columnsInput = get('mesh-columns'),
    rowsInput = get('mesh-rows');
  options(columnsInput, counts);
  options(rowsInput, counts);
  const tone = section.querySelector('.mp-tone');
  for (const [key, title] of Object.entries({
    brightness: 'Brightness',
    gamma: 'Gamma',
    red: 'Red gain',
    green: 'Green gain',
    blue: 'Blue gain',
  })) {
    const label = document.createElement('label'),
      caption = document.createElement('span'),
      value = document.createElement('output'),
      range = document.createElement('input');
    range.type = 'range';
    range.min = key === 'gamma' ? 0.25 : 0;
    range.max = key === 'gamma' ? 4 : 2;
    range.step = 0.01;
    range.dataset.tone = key;
    range.setAttribute('aria-label', title);
    caption.textContent = title;
    label.append(caption, range, value);
    tone.append(label);
    range.oninput = () => {
      output().tone[key] = range.valueAsNumber;
      value.value = range.value;
      changed();
    };
  }
  let maskIndex = 0,
    pointIndex = 0,
    drag = null,
    chosen = new Set(),
    pushAt = null;
  const stamp = document.createElement('div');
  stamp.className = 'mp-brush';
  stamp.hidden = true;
  overlay.append(stamp);
  // A 4x close-up of the picture round the point being dragged.
  const loupe = document.createElement('canvas');
  loupe.className = 'mp-loupe';
  loupe.width = loupe.height = 144;
  loupe.hidden = true;
  stage.append(loupe);
  const painter = createMaskPainter(get('paint-tools'), { output, changed: () => (draw(), changed()), onStatus });
  const softRadius = () => Math.min(60, Math.max(0, Number(get('soft').value) || 0)) / 100;
  function points() {
    const o = output();
    if ((tool.value === 'mesh' || tool.value === 'push') && meshActive(o)) return o.mesh;
    if (tool.value === 'mask') return o.masks[maskIndex]?.points;
    return null;
  }
  const m = () => cornerMatrix(placedCorners(output().corners, output().rotate), 1, 1);
  function screen([u, v], h) {
    const z = h[3] * u + h[7] * v + 1;
    return [(h[0] * u + h[4] * v + h[12]) / z, (h[1] * u + h[5] * v + h[13]) / z];
  }
  function undo(x, y) {
    const h = m(),
      a = h[0] - x * h[3],
      b = h[4] - x * h[7],
      c = h[1] - y * h[3],
      d = h[5] - y * h[7];
    const x0 = x - h[12],
      y0 = y - h[13],
      det = a * d - b * c;
    return [(d * x0 - b * y0) / det, (a * y0 - c * x0) / det].map((v) => Math.min(1, Math.max(0, v)));
  }
  function draw() {
    const p = points() || [];
    overlay.hidden = ['perspective', 'surfaces', 'model'].includes(tool.value);
    stage.querySelectorAll('[data-pin]').forEach((pin) => {
      pin.hidden = tool.value !== 'perspective';
    });
    overlay.dataset.tool = tool.value;
    if (overlay.hidden) return;
    const rect = stage.getBoundingClientRect(),
      w = Math.max(1, Math.round(rect.width)),
      h = Math.max(1, Math.round(rect.height));
    if (lines.width !== w || lines.height !== h) {
      lines.width = w;
      lines.height = h;
    }
    const matrix = m(),
      s = p.map((point) => screen(point, matrix));
    lineCtx.clearRect(0, 0, w, h);
    lineCtx.strokeStyle = '#efbd7d';
    lineCtx.lineWidth = 1.35;
    lineCtx.setLineDash([5, 3]);
    const drawLine = (indices) => {
      lineCtx.beginPath();
      indices.forEach((i, n) => {
        if (n) lineCtx.lineTo(s[i][0] * w, s[i][1] * h);
        else lineCtx.moveTo(s[i][0] * w, s[i][1] * h);
      });
      lineCtx.stroke();
    };
    if (tool.value === 'paint') painter.preview(lineCtx, (point) => screen(point, matrix), w, h);
    if (s.length && (tool.value === 'mesh' || tool.value === 'push'))
      for (const line of meshLines(...meshDimensions(output()))) drawLine(line);
    else if (s.length && tool.value === 'mask' && output().masks?.[maskIndex]?.shape) {
      const mask = output().masks[maskIndex];
      const outline = maskOutline(p, mask.shape, 64, mask.radius).map((point) =>
        screen(point, matrix),
      );
      lineCtx.beginPath();
      outline.forEach(([x, y], n) => (n ? lineCtx.lineTo(x * w, y * h) : lineCtx.moveTo(x * w, y * h)));
      lineCtx.closePath();
      lineCtx.stroke();
    } else if (s.length) drawLine([...s.keys(), 0]);
    const shown = tool.value === 'push' ? [] : p;
    if (handles.childElementCount !== shown.length) {
      handles.replaceChildren(
        ...shown.map((_, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.dataset.vertex = i;
          b.setAttribute('aria-label', 'Move calibration point ' + (i + 1));
          return b;
        }),
      );
    }
    [...handles.children].forEach((b, i) => {
      b.style.left = s[i][0] * 100 + '%';
      b.style.top = s[i][1] * 100 + '%';
      b.setAttribute('aria-pressed', String(i === pointIndex || chosen.has(i)));
    });
    if (p[pointIndex]) {
      get('x').value = asPercent(p[pointIndex][0]);
      get('y').value = asPercent(p[pointIndex][1]);
      get('point').value = pointIndex;
    }
  }
  function sync() {
    const o = output();
    const [columns, rows] = meshDimensions(o);
    maskIndex = Math.min(Math.max(0, maskIndex), Math.max(0, o.masks.length - 1));
    const p = points() || [];
    pointIndex = Math.min(pointIndex, Math.max(0, p.length - 1));
    chosen = new Set([...chosen].filter((i) => i < p.length));
    get('smooth').checked = !!o.smooth;
    get('smooth').disabled = !meshActive(o);
    get('push-tools').hidden = tool.value !== 'push';
    get('paint-tools').hidden = tool.value !== 'paint';
    painter.sync();
    get('pattern').value = o.pattern;
    get('use-mesh').checked = meshActive(o);
    columnsInput.value = columns;
    rowsInput.value = rows;
    columnsInput.disabled = rowsInput.disabled = get('reset-mesh').disabled = !meshActive(o);
    syncResizeButton();
    get('mesh-tools').hidden = tool.value !== 'mesh';
    get('mask-tools').hidden = tool.value !== 'mask';
    get('point-tools').hidden = !['mesh', 'mask'].includes(tool.value) || !p.length;
    options(
      get('mask'),
      o.masks.length ? o.masks.map((m, i) => [i, 'Mask ' + (i + 1)]) : [['', 'No masks']],
    );
    get('mask').value = o.masks.length ? maskIndex : '';
    get('mask').disabled = !o.masks.length;
    get('follow').disabled = get('type').disabled = get('shape').disabled = get('feather').disabled = !o.masks.length;
    if (o.masks.length) {
      get('shape').value = o.masks[maskIndex].shape || 'polygon';
      get('follow').checked = !!o.masks[maskIndex].follow;
      get('feather').value = Math.round((o.masks[maskIndex].feather || 0) * 1000) / 10;
      get('radius').value = Math.round((o.masks[maskIndex].radius ?? 0.15) * 100);
    }
    get('radius').closest('label').hidden = o.masks[maskIndex]?.shape !== 'rounded';
    get('delete-mask').disabled = !o.masks.length;
    get('new-mask').disabled = o.masks.length >= 4;
    if (o.masks.length) get('type').value = o.masks[maskIndex].type;
    options(
      get('point'),
      p.map((_, i) => [
        i,
        tool.value === 'mesh'
          ? 'Row ' + (Math.floor(i / columns) + 1) + ' · column ' + ((i % columns) + 1)
          : 'Vertex ' + (i + 1),
      ]),
    );
    get('insert').hidden = get('remove').hidden = tool.value !== 'mask';
    get('insert').disabled = p.length >= 12 || isFramedShape(o.masks[maskIndex]?.shape);
    get('remove').disabled = p.length <= 3 || isFramedShape(o.masks[maskIndex]?.shape);
    tone.querySelectorAll('[data-tone]').forEach((input) => {
      input.value = o.tone[input.dataset.tone];
      input.nextElementSibling.value = input.value;
    });
    const caption = root.querySelector('.mp-caption > :last-child');
    caption.textContent =
      tool.value === 'mesh'
        ? meshActive(o)
          ? 'Drag a vertex. Shift-click selects several, Ctrl drags at a tenth of the speed, Alt ignores snapping.'
          : 'Enable the mesh to shape this output.'
        : tool.value === 'surfaces'
          ? 'Drag a surface or its corners. Shift adds to the selection, Alt ignores snapping.'
        : tool.value === 'model'
          ? 'Drag a numbered point to where that corner is on the real object.'
        : tool.value === 'push'
          ? 'Push the picture with the brush.'
        : tool.value === 'paint'
          ? 'Paint over the parts to hide.'
        : tool.value === 'mask'
          ? 'Drag a polygon vertex to change the mask.'
          : 'Drag a corner to align the image.';
    draw();
  }
  function move(i, p) {
    const pts = points();
    if (!pts || !p.every((x) => Number.isFinite(x) && x >= 0 && x <= 1)) return false;
    const next = movePoints(pts, i, [p[0] - pts[i][0], p[1] - pts[i][1]], { chosen, radius: tool.value === 'mesh' ? softRadius() : 0 });
    next[i] = p;
    if (tool.value === 'mesh') {
      if (!validMesh(next, ...meshDimensions(output()))) return false;
      output().mesh = next;
    } else {
      if (!validPolygon(next)) return false;
      output().masks[maskIndex].points = next;
    }
    pointIndex = i;
    draw();
    changed();
    return true;
  }
  tool.onchange = () => {
    root.dispatchEvent(new CustomEvent('mapping-tool', { detail: tool.value }));
    pointIndex = 0;
    chosen.clear();
    // The brush needs enough points to push: a fine, smooth version of the warp.
    if (tool.value === 'push') {
      const o = output(),
        size = meshDimensions(o);
      if (!meshActive(o) || size[0] < 17 || size[1] < 17) {
        const to = size.map((n) => Math.max(n, 17));
        try {
          o.mesh = meshActive(o) ? resampleMesh(o.mesh, size, to) : regularMesh(...to);
          o.meshSize = to;
          o.smooth = true;
          delete o.meshBypassed;
          changed();
        } catch (error) {
          onStatus(error.message);
        }
      }
    }
    sync();
  };
  get('pattern').onchange = (e) => {
    output().pattern = e.target.value;
    changed();
  };
  options(get('bend-mode'), BENDS);
  get('bend').onclick = () => {
    const o = output(),
      size = meshDimensions(o);
    try {
      o.mesh = bendMesh(o.mesh ?? regularMesh(...size), ...size, get('bend-mode').value, (Number(get('bend-amount').value) || 0) / 100);
    } catch (error) {
      onStatus(error.message);
      return;
    }
    delete o.meshBypassed;
    sync();
    changed();
  };
  get('use-mesh').onchange = (e) => {
    const o = output(),
      size = meshDimensions(o);
    if (e.target.checked) {
      o.mesh ??= regularMesh(...size);
      delete o.meshBypassed;
    } else o.meshBypassed = true;
    pointIndex = centerNode(size);
    sync();
    changed();
  };
  function centerNode([columns, rows]) {
    return Math.floor(rows / 2) * columns + Math.floor(columns / 2);
  }
  function syncResizeButton() {
    const o = output(),
      [columns, rows] = meshDimensions(o);
    get('resize-mesh').disabled =
      !meshActive(o) || (+columnsInput.value === columns && +rowsInput.value === rows);
  }
  columnsInput.onchange = rowsInput.onchange = syncResizeButton;
  get('resize-mesh').onclick = () => {
    const o = output(),
      from = meshDimensions(o),
      to = [+columnsInput.value, +rowsInput.value];
    try {
      o.mesh = resampleMesh(o.mesh, from, to);
    } catch (error) {
      onStatus(error.message);
      return;
    }
    o.meshSize = to;
    const x = (pointIndex % from[0]) / (from[0] - 1),
      y = Math.floor(pointIndex / from[0]) / (from[1] - 1);
    pointIndex = Math.round(y * (to[1] - 1)) * to[0] + Math.round(x * (to[0] - 1));
    sync();
    changed();
  };
  get('reset-mesh').onclick = () => {
    const o = output(),
      size = meshDimensions(o);
    o.mesh = regularMesh(...size);
    pointIndex = centerNode(size);
    sync();
    changed();
  };
  get('smooth').onchange = (e) => {
    if (e.target.checked) output().smooth = true;
    else delete output().smooth;
    changed();
  };
  for (const [name, same] of [
    ['select-row', (i, n) => Math.floor(i / n) === Math.floor(pointIndex / n)],
    ['select-column', (i, n) => i % n === pointIndex % n],
  ])
    get(name).onclick = () => {
      const [n] = meshDimensions(output());
      chosen = new Set((points() || []).map((_, i) => i).filter((i) => same(i, n)));
      draw();
    };
  get('follow').onchange = (e) => {
    const mask = output().masks[maskIndex];
    if (e.target.checked) mask.follow = true;
    else delete mask.follow;
    changed();
  };
  get('mask').onchange = (e) => {
    maskIndex = +e.target.value;
    pointIndex = 0;
    sync();
  };
  get('type').onchange = (e) => {
    output().masks[maskIndex].type = e.target.value;
    changed();
  };
  options(get('shape'), MASK_SHAPES);
  get('shape').onchange = (e) => {
    const m = output().masks[maskIndex];
    if (isFramedShape(e.target.value) && m.points.length !== 4) {
      // An ellipse or rounded rectangle sits in a four-corner frame: take the mask's bounding box.
      const xs = m.points.map((p) => p[0]),
        ys = m.points.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      m.points = [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ];
      pointIndex = 0;
    }
    if (e.target.value === 'polygon') delete m.shape;
    else m.shape = e.target.value;
    if (m.shape !== 'rounded') delete m.radius;
    sync();
    changed();
  };
  get('radius').onchange = (e) => {
    const m = output().masks[maskIndex];
    m.radius = Math.min(50, Math.max(0, Number(e.target.value) || 0)) / 100;
    sync();
    changed();
  };
  get('feather').onchange = (e) => {
    const m = output().masks[maskIndex],
      v = Math.min(25, Math.max(0, Number(e.target.value) || 0)) / 100;
    if (v) m.feather = v;
    else delete m.feather;
    sync();
    changed();
  };
  get('new-mask').onclick = () => {
    output().masks.push({
      type: 'exclude',
      points: [
        [0.28, 0.28],
        [0.72, 0.28],
        [0.72, 0.72],
        [0.28, 0.72],
      ],
    });
    maskIndex = output().masks.length - 1;
    pointIndex = 0;
    sync();
    changed();
  };
  get('delete-mask').onclick = () => {
    output().masks.splice(maskIndex, 1);
    pointIndex = 0;
    sync();
    changed();
  };
  get('insert').onclick = () => {
    const v = points(),
      a = v[pointIndex],
      b = v[(pointIndex + 1) % v.length];
    const next = [...v];
    next.splice(pointIndex + 1, 0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    if (validPolygon(next)) {
      output().masks[maskIndex].points = next;
      pointIndex++;
      sync();
      changed();
    }
  };
  get('remove').onclick = () => {
    const v = points().filter((_, i) => i !== pointIndex);
    if (validPolygon(v)) {
      output().masks[maskIndex].points = v;
      pointIndex = 0;
      sync();
      changed();
    } else onStatus('Removing this point would cross the polygon edges.');
  };
  get('point').onchange = (e) => {
    pointIndex = +e.target.value;
    draw();
  };
  get('x').onchange = get('y').onchange = (e) => {
    const next = [...points()[pointIndex]];
    next[e.target === get('x') ? 0 : 1] = e.target.valueAsNumber / 100;
    if (!move(pointIndex, next)) {
      draw();
      onStatus('Keep mesh cells and polygon edges from crossing.');
    }
  };
  get('reset-tone').onclick = () => {
    output().tone = neutralColor();
    sync();
    changed();
  };
  handles.onpointerdown = (e) => {
    const b = e.target.closest('[data-vertex]');
    if (!b) return;
    e.preventDefault();
    pointIndex = +b.dataset.vertex;
    b.focus();
    if (e.shiftKey) {
      if (chosen.has(pointIndex)) chosen.delete(pointIndex);
      else chosen.add(pointIndex);
      draw();
      return;
    }
    if (!chosen.has(pointIndex)) chosen.clear();
    drag = { i: pointIndex, id: e.pointerId, from: at(e), start: [...points()[pointIndex]] };
    handles.setPointerCapture(e.pointerId);
    draw();
  };
  handles.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    let p = at(e);
    // Ctrl moves at a tenth of the speed, from where the drag started.
    if (e.ctrlKey || e.metaKey) p = drag.start.map((v, k) => Math.min(1, Math.max(0, v + (p[k] - drag.from[k]) / 10)));
    // Snap to edges, centre lines and the other points; hold Alt to place freely.
    else if (!e.altKey) p = snapPoint(p, points().filter((_, i) => i !== drag.i && !chosen.has(i)));
    move(drag.i, p);
    showLoupe(points()[drag.i]);
  };
  handles.onpointerup = handles.onpointercancel = () => {
    drag = null;
    showLoupe(null);
  };
  // Pointer position on the output plane, before the corner pins.
  function at(e) {
    const rect = stage.getBoundingClientRect();
    return undo((e.clientX - rect.left) / rect.width, (e.clientY - rect.top) / rect.height);
  }
  function showLoupe(p) {
    loupe.hidden = !p;
    if (!p) return;
    const picture = stage.querySelector('.mp-plane canvas'),
      ctx = loupe.getContext('2d'),
      half = loupe.width / 8;
    const [x, y] = [p[0] * picture.width, p[1] * picture.height];
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, loupe.width, loupe.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(picture, x - half, y - half, half * 2, half * 2, 0, 0, loupe.width, loupe.height);
    ctx.strokeStyle = '#efbd7d';
    ctx.beginPath();
    ctx.moveTo(loupe.width / 2, 0);
    ctx.lineTo(loupe.width / 2, loupe.height);
    ctx.moveTo(0, loupe.height / 2);
    ctx.lineTo(loupe.width, loupe.height / 2);
    ctx.stroke();
    // Out of the way of the point itself.
    loupe.classList.toggle('mp-loupe-left', p[0] > 0.6 && p[1] < 0.5);
  }
  // Where a point on the plane sits in the picture before the mesh bends it.
  function beforeMesh(p) {
    const o = output();
    if (!meshActive(o)) return p;
    const [columns, rows] = meshDimensions(o);
    return remapGrid({ columns, rows, from: o.mesh, to: regularMesh(columns, rows) }, [p])[0];
  }
  overlay.onpointerdown = (e) => {
    if (e.target.closest('[data-vertex]') || !['push', 'paint'].includes(tool.value)) return;
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    pushAt = at(e);
    if (tool.value === 'paint') stroke(pushAt);
  };
  function stroke(p, from = p) {
    const inside = output().maskFollows;
    const a = inside ? beforeMesh(from) : from,
      b = inside ? beforeMesh(p) : p;
    if (a && b) painter.stroke(a, b);
  }
  function brushSize() {
    return Number(get('push-size').value) / 100;
  }
  overlay.onpointermove = (e) => {
    if (!['push', 'paint'].includes(tool.value)) return;
    const p = at(e),
      rect = stage.getBoundingClientRect(),
      size = (tool.value === 'push' ? brushSize() : painter.size()) * rect.width;
    stamp.hidden = false;
    stamp.style.cssText = `left:${e.clientX - rect.left}px;top:${e.clientY - rect.top}px;width:${size}px;height:${size}px`;
    if (!pushAt) return;
    if (tool.value === 'paint') stroke(p, pushAt);
    else {
      const o = output(),
        k = Number(get('push-strength').value) / 100,
        d = [p[0] - pushAt[0], p[1] - pushAt[1]],
        ratio = rect.height / rect.width;
      const next = (o.mesh || []).map(([x, y]) => {
        const w = k * softWeight(Math.hypot(x - pushAt[0], (y - pushAt[1]) * ratio), brushSize() / 2);
        return [x + d[0] * w, y + d[1] * w].map((v) => Math.min(1, Math.max(0, v)));
      });
      if (next.length && validMesh(next, ...meshDimensions(o))) {
        o.mesh = next;
        draw();
        changed();
      }
    }
    pushAt = p;
  };
  overlay.onpointerup = overlay.onpointercancel = () => {
    if (pushAt && tool.value === 'paint') painter.finish();
    pushAt = null;
  };
  overlay.onpointerleave = () => {
    stamp.hidden = true;
  };
  // The outline being edited, for drawing on the projector itself.
  function shapes() {
    const matrix = m(),
      place = (list) => list.map((p) => screen(p, matrix));
    const o = output(),
      p = points();
    if (tool.value === 'perspective' || !p) return { lines: [[...o.corners, o.corners[0]]], points: o.corners, active: -1 };
    const at = place(p);
    if (tool.value === 'mask') {
      const mask = o.masks[maskIndex];
      const line = place(maskOutline(p, mask.shape, 64, mask.radius));
      return { lines: [[...line, line[0]]], points: at, active: pointIndex };
    }
    return { lines: meshLines(...meshDimensions(o)).map((l) => l.map((i) => at[i])), points: tool.value === 'mesh' ? at : [], active: pointIndex };
  }
  handles.onkeydown = (e) => {
    const b = e.target.closest('[data-vertex]'),
      dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!b || !dir) return;
    e.preventDefault();
    const i = +b.dataset.vertex,
      step = e.shiftKey ? 0.001 : 0.01;
    move(
      i,
      points()[i].map((x, j) => Math.max(0, Math.min(1, x + step * dir[j]))),
    );
  };
  const observer = new ResizeObserver(draw);
  observer.observe(stage);
  return {
    sync,
    draw,
    shapes,
    tool: () => tool.value,
    setTool(name) {
      if (tool.value === name) return;
      tool.value = name;
      tool.onchange();
    },
    dispose: () => {
      loupe.remove();
      observer.disconnect();
      overlay.remove();
      section.remove();
    },
  };
}
