// The "3D model" panel on the Projection page: choose the object, line the
// projector up by matching its corners, choose how the picture lies on it, and
// set up a ring of dome projectors.
import { uiLocale } from './languages.js';
import { quarterTurn, placedCorners } from './output-depth.js';
import { defaultCamera, defaultEye, drawModel } from './model-gl.js';
import { MIRROR_DEFAULTS, mirrorDome } from './mirror-dome.js';
import { parseScan, scatter, SCAN_FILES, shrinkWrap } from './point-scan.js';
import { cleanModel, domeCoverage, domeRing, extent, geometryOf, KINDS, lookAt, LOOKS, MAPS, MAX_PAIRS, newModel, packModel, parseModel, pickPoints, seePoint, solveCamera, UNITS } from './model3d.js';

const options = (list) => list.map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
const number = (key, label, min, max, step, more = '') => `<label${more}>${label}<input type="number" data-md="${key}" min="${min}" max="${max}" step="${step}"></label>`;
const round = (v, n = 3) => Number(v.toFixed(n));

export function mountModel(root, stage, { output, changed, onStatus, active, activate, cornerMatrix, setRing }) {
  const section = document.createElement('section');
  section.className = 'mp-panel mp-surfaces mp-model';
  section.innerHTML = `<div class="mp-heading"><h3>3D model</h3><span data-md="state"></span></div>
    <p>Give this output the shape of the real object, match a few corners, and the picture lies on it correctly. While an object is set, this output’s surfaces are not shown.</p>
    <div class="mp-options-row"><label>Object<select data-md="kind"><option value="">None</option>${options(KINDS)}</select></label>
    <button type="button" data-md="load">Open a model file…</button><input type="file" data-md="file" accept=".glb,.gltf,.obj,.stl,.ply,${SCAN_FILES.map((k) => '.' + k).join()}" hidden>
    <label>File units<select data-md="units">${options(UNITS)}</select></label><label>Up in the file<select data-md="up"><option value="y">Y</option><option value="z">Z</option></select></label></div>
    <div data-md="edit" hidden>
      <div class="mp-options-row">${number('w', 'Width m', 0.001, 5000, 'any')}${number('h', 'Height m', 0.001, 5000, 'any')}${number('d', 'Depth m', 0.001, 5000, 'any')}
      <label>Picture<select data-md="map">${options(MAPS)}</select></label>${number('cover', 'Dome angle °', 90, 270, 1, ' data-for="dome"')}</div>
      <div class="mp-options-row" data-for="viewer">${number('ex', 'Viewer left or right m', -5000, 5000, 'any')}${number('ey', 'Eye height m', -5000, 5000, 'any')}${number('ez', 'Distance m', -5000, 5000, 'any')}
      <label title="Line the camera up with the viewer: 0 is off">Follow the head, width seen m<input type="number" data-md="head" min="0" max="100" step="any"></label></div>
      <div class="mp-options-row"><label>Look<select data-md="look">${options(LOOKS)}</select></label><label data-for="glow">Color<input type="color" data-md="colour"></label>${number('width', 'Edge width cm', 0.01, 10000, 'any', ' data-for="glow"')}
      ${number('beats', 'Beats per climb', 0.25, 64, 0.25, ' data-for="sweep"')}<label>Shading<input type="range" data-md="shade" min="0" max="1" step="0.01"></label></div>
      <h4>Line it up</h4>
      <p>Drag to turn the model, scroll to zoom. Click a corner on it, then drag the numbered point on the output preview to where that corner is on the real object. Four corners find the projector; six or more, spread over different depths, also find its lens shift.</p>
      <canvas data-md="view" tabindex="0" aria-label="The model. Click a corner to match it."></canvas>
      <ul class="mp-surface-list" data-md="pairs" aria-label="Matched corners"></ul>
      <div class="mp-options-row"><button type="button" data-md="remove">Remove this corner</button><button type="button" data-md="clear">Start again</button><span data-md="fit" role="status"></span></div>
    </div>
    <details data-md="wrap" hidden><summary>Shrink-wrap a sheet onto it</summary>
      <p>Lays a sheet over a laser scan or a complicated model, like cloth, and puts the picture on the sheet. What you lined up stays lined up.</p>
      <div class="mp-options-row"><label>The sheet comes<select data-md="wrap-way"><option value="front">From the front</option><option value="around">From all around</option></select></label>
      ${number('wrap-detail', 'Squares along the longer side', 8, 140, 1)}${number('wrap-holes', 'Close gaps up to (squares)', 0, 40, 1)}${number('wrap-smooth', 'Smoothing', 0, 10, 1)}</div>
      <div class="mp-options-row"><button type="button" data-md="wrap-make">Wrap it</button></div></details>
    <details data-md="dome"><summary>Ring of dome projectors</summary>
      <p>Sets one output per projector, spaced evenly round the dome, and blends them. Fine-tune each one by matching corners, or with its corner pins and warp.</p>
      <div class="mp-options-row">${number('ring-count', 'Projectors', 1, 16, 1)}${number('ring-diameter', 'Dome diameter m', 1, 200, 'any')}${number('ring-height', 'Dome height m', 0.5, 200, 'any')}${number('ring-size', 'Ring diameter m', 0, 200, 'any')}
      ${number('ring-low', 'Lens above the dome’s edge m', -50, 50, 'any')}${number('ring-throw', 'Throw ratio', 0.2, 10, 'any')}${number('ring-turn', 'First projector at °', 0, 359, 1)}${number('ring-overlap', 'Overlap °', 0, 90, 1)}
      <label>Each lights<select data-md="ring-across"><option value="1">The far side</option><option value="0">Its own side</option></select></label></div>
      <div class="mp-options-row"><button type="button" data-md="ring-make">Set up the ring</button><span data-md="ring-note" role="status"></span></div></details>
    <details data-md="mirror"><summary>Dome through a mirror ball</summary>
      <p>One projector shines on a mirror ball, or a quarter of one, at the edge of the dome. This output then shows the domemaster so that it is right on the dome. All sizes are in metres; heights are measured from the edge of the dome.</p>
      <div class="mp-options-row">${number('mir-dome', 'Dome diameter', 1, 60, 'any')}${number('mir-mirror', 'Mirror diameter', 0.1, 5, 'any')}${number('mir-at', 'Mirror stands at °, 0 is the front', 0, 359, 1)}${number('mir-away', 'Mirror to the middle of the dome', 0, 60, 'any')}${number('mir-height', 'Middle of the mirror, height', -10, 30, 'any')}
      ${number('mir-throwFrom', 'Lens to the middle of the mirror', 0.1, 60, 'any')}${number('mir-lens', 'Lens height', -10, 30, 'any')}${number('mir-throwRatio', 'Throw ratio', 0.2, 10, 'any')}</div>
      <div class="mp-options-row"><button type="button" data-md="mir-make">Set up the mirror</button><span data-md="mir-note" role="status"></span></div></details>`;
  root.append(section);
  const get = (k) => section.querySelector('[data-md="' + k + '"]');
  for (const [k, v] of Object.entries({ count: 6, diameter: 12, height: 6, size: 11, low: 0, throw: 0.5, turn: 0, overlap: 20 })) get('ring-' + k).value = v;
  for (const [k, v] of Object.entries({ detail: 80, holes: 6, smooth: 1 })) get('wrap-' + k).value = v;
  for (const [k, v] of Object.entries(MIRROR_DEFAULTS)) get('mir-' + k).value = v;
  const scans = new WeakMap(); // stored file -> all points of the scan, while this page is open
  const view = get('view'),
    vctx = view.getContext('2d');
  const overlay = document.createElement('div');
  overlay.className = 'mp-surface-overlay mp-model-overlay';
  overlay.hidden = true;
  stage.append(overlay);
  let orbit = null, // { pan, tilt, far, model }
    picks = [],
    pickedFrom = null,
    chosen = -1,
    drag = null,
    seen = null;

  const model = () => output().model;
  const aspect = () => {
    const a = (stage.clientWidth || 16) / (stage.clientHeight || 9);
    return quarterTurn(output().rotate) ? 1 / a : a;
  };
  // Models are replaced, never edited in place.
  function set(patch) {
    try {
      const next = cleanModel({ ...model(), ...patch });
      if (next.file && model()?.file && patch.file === undefined) next.file = model().file;
      output().model = next;
    } catch (error) {
      onStatus(error.message);
      return sync();
    }
    changed();
    sync();
  }
  function refit(pairs, quick = false) {
    const fit = pairs.length >= 4 ? solveCamera(pairs, aspect(), model().camera, quick) : null;
    set({ pairs, camera: fit ? fit.camera : pairs.length ? null : model().camera });
  }

  get('kind').onchange = () => {
    const kind = get('kind').value;
    chosen = -1;
    if (!kind) {
      delete output().model;
      changed();
      return sync();
    }
    if (kind === 'file') {
      get('kind').value = model()?.kind || '';
      return get('file').click();
    }
    set({ ...newModel(kind), file: undefined, slice: undefined });
    if (kind !== 'dome') activate();
  };
  get('load').onclick = () => get('file').click();
  get('file').onchange = async () => {
    const file = get('file').files[0];
    get('file').value = '';
    if (!file) return;
    const scan = SCAN_FILES.includes(file.name.toLowerCase().split('.').pop());
    if (file.size > (scan ? 1.5e9 : 80e6)) return onStatus(scan ? 'That scan is over 1.5 GB. Cut out the part you need first.' : 'That file is over 80 MB. Simplify the model first.');
    if (scan) {
      // Scanners measure with Z up.
      if (/\.(e57|las)$/i.test(file.name)) get('up').value = 'z';
      onStatus('Reading ' + file.name + '…');
      await new Promise((r) => setTimeout(r, 30));
    }
    const o = output();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer()),
        raw = scan ? parseScan(file.name, bytes) : parseModel(file.name, bytes),
        scale = Number(get('units').value),
        up = get('up').value;
      const packed = packModel(raw, { name: file.name, scale, up });
      let points = null;
      if (!raw.faces.length) {
        const all = raw.points.map((p) => (up === 'z' ? [p[0], p[2], -p[1]] : p).map((v) => v * scale)),
          low = extent(all).low;
        points = all.map((p) => p.map((v, k) => v - low[k] + packed.low[k]));
      }
      if (output() !== o) return;
      const reach = Math.hypot(...packed.size);
      chosen = -1;
      if (!raw.faces.length) get('wrap').open = true;
      set({ ...newModel('file'), file: packed, map: raw.uvs ? 'uv' : 'front', width: round(reach * 0.02, 4) || 0.0001, slice: undefined });
      // Under the file as the model keeps it, which is a copy of `packed`.
      if (points && model()?.file) scans.set(model().file, points);
      activate();
      const [w, h] = packed.size;
      onStatus('Opened ' + file.name + ': ' + round(w, 2) + ' × ' + round(h, 2) + ' m. A person is about 1.8 m tall; choose other units and open it again if that looks wrong.');
    } catch (error) {
      onStatus(error instanceof SyntaxError || error instanceof RangeError ? 'That model file is damaged.' : error.message);
    }
  };
  ['w', 'h', 'd'].forEach((k, axis) => {
    get(k).onchange = () => {
      const v = Number(get(k).value),
        m = model();
      if (!(v >= 0.001 && v <= 5000)) return sync();
      const old = m.kind === 'file' ? m.file.size : m.size;
      // A model file keeps its proportions; a simple shape stretches.
      const by = old.map((_, i) => (m.kind === 'file' || i === axis ? v / old[axis] : 1));
      const scaled = (p) => p.map((q, i) => q * by[i]);
      const patch = m.kind === 'file' ? { file: { ...m.file, low: scaled(m.file.low), size: scaled(m.file.size) } } : { size: scaled(m.size) };
      const pairs = m.pairs.map((p) => ({ m: scaled(p.m), o: p.o }));
      set({ ...patch, pairs });
      if (pairs.length) refit(pairs);
    };
  });
  for (const k of ['map', 'look', 'colour']) get(k).onchange = () => set({ [k]: get(k).value });
  for (const k of ['beats', 'shade', 'cover', 'head']) get(k).onchange = () => set({ [k]: Number(get(k).value) });
  get('width').onchange = () => set({ width: Number(get('width').value) / 100 });
  for (const k of ['ex', 'ey', 'ez']) get(k).onchange = () => set({ eye: ['ex', 'ey', 'ez'].map((n) => Number(get(n).value)) });
  get('remove').onclick = () => {
    if (chosen < 0) return;
    const pairs = model().pairs.filter((_, i) => i !== chosen);
    chosen = Math.min(chosen, pairs.length - 1);
    refit(pairs);
  };
  get('clear').onclick = () => {
    chosen = -1;
    set({ pairs: [], camera: null, slice: undefined });
  };

  // ---- The model's own view ----
  function look() {
    const m = model(),
      key = m.file || m.kind + m.size.join();
    if (orbit?.key !== key) {
      const { low, size } = extent(geometryOf(m).points);
      orbit = { key, pan: 25, tilt: 20, far: (Math.hypot(...size) || 1) * 1.9, mid: low.map((v, k) => v + size[k] / 2) };
    }
    const { pan, tilt, far, mid } = orbit,
      [p, t] = [(pan * Math.PI) / 180, (tilt * Math.PI) / 180];
    return lookAt([mid[0] + Math.sin(p) * Math.cos(t) * far, mid[1] + Math.sin(t) * far, mid[2] + Math.cos(p) * Math.cos(t) * far], mid, { zoom: 1.6 });
  }
  function drawView() {
    const m = model();
    if (!m || !view.clientWidth) return;
    const w = Math.round(view.clientWidth),
      h = Math.round(w * 0.5);
    if (view.width !== w || view.height !== h) {
      view.width = w;
      view.height = h;
    }
    const c = look(),
      image = drawModel({ model: m, camera: c, w, h, plain: true });
    vctx.fillStyle = '#000';
    vctx.fillRect(0, 0, w, h);
    if (image) vctx.drawImage(image, 0, 0, w, h, 0, 0, w, h);
    vctx.font = 'bold 12px system-ui,sans-serif';
    vctx.textAlign = 'center';
    vctx.textBaseline = 'middle';
    m.pairs.forEach((p, i) => {
      const [x, y, z] = seePoint(c, p.m, w / h);
      if (z <= 0) return;
      vctx.beginPath();
      vctx.arc(x * w, y * h, 9, 0, 2 * Math.PI);
      vctx.fillStyle = i === chosen ? '#ffcf8f' : '#78dcff';
      vctx.fill();
      vctx.fillStyle = '#000';
      vctx.fillText(String(i + 1), x * w, y * h);
    });
  }
  function pick(px, py) {
    const m = model(),
      g = geometryOf(m);
    if (pickedFrom !== g) {
      pickedFrom = g;
      picks = pickPoints(g);
    }
    const c = look(),
      w = view.clientWidth,
      h = view.clientHeight;
    let best = null;
    for (const p of picks) {
      const [x, y, z] = seePoint(c, p, w / h),
        far = Math.hypot(x * w - px, y * h - py);
      // Of two corners under the pointer, the nearer one is the visible one.
      if (z > 0 && far < 14 && (!best || far < best.far - 4 || (far < best.far + 4 && z < best.z))) best = { p, far, z };
    }
    if (!best) return onStatus('Click nearer to a corner of the model.');
    const old = m.pairs.findIndex((q) => Math.hypot(...q.m.map((v, k) => v - best.p[k])) < 1e-6);
    if (old >= 0) chosen = old;
    else {
      if (m.pairs.length >= MAX_PAIRS) return onStatus('That is enough corners.');
      const from = m.camera || defaultCamera(m, aspect()),
        [x, y, z] = seePoint(from, best.p, aspect());
      const at = z > 0 ? [x, y].map((v) => Math.min(0.97, Math.max(0.03, v))) : [0.5, 0.5];
      chosen = m.pairs.length;
      // It joins the match once it has been put in place.
      set({ pairs: [...m.pairs, { m: [...best.p], o: at }] });
    }
    activate();
    sync();
  }
  view.onpointerdown = (e) => {
    view.setPointerCapture(e.pointerId);
    drag = { kind: 'orbit', x: e.clientX, y: e.clientY, pan: orbit?.pan ?? 25, tilt: orbit?.tilt ?? 20, moved: false };
  };
  view.onpointermove = (e) => {
    if (drag?.kind !== 'orbit' || !orbit) return;
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    orbit.pan = drag.pan - dx * 0.4;
    orbit.tilt = Math.min(89, Math.max(-89, drag.tilt + dy * 0.4));
    drawView();
  };
  view.onpointerup = (e) => {
    const click = drag?.kind === 'orbit' && !drag.moved;
    drag = null;
    const r = view.getBoundingClientRect();
    if (click) pick(e.clientX - r.left, e.clientY - r.top);
  };
  view.addEventListener(
    'wheel',
    (e) => {
      if (!orbit || (document.activeElement !== view && !e.ctrlKey)) return; // the page scrolls until the view is in use
      e.preventDefault();
      orbit.far *= Math.exp(Math.sign(e.deltaY) * 0.1);
      drawView();
    },
    { passive: false },
  );
  view.onkeydown = (e) => {
    if (!orbit) return;
    const turn = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (turn) {
      orbit.pan += turn[0];
      orbit.tilt = Math.min(89, Math.max(-89, orbit.tilt + turn[1]));
    } else if (e.key === '+' || e.key === '-') orbit.far *= e.key === '+' ? 0.9 : 1.1;
    else return;
    e.preventDefault();
    drawView();
  };

  // ---- On the output preview ----
  const matrix = () => cornerMatrix(placedCorners(output().corners, output().rotate), 1, 1);
  function toStage([u, v], h = matrix()) {
    const z = h[3] * u + h[7] * v + 1;
    return [(h[0] * u + h[4] * v + h[12]) / z, (h[1] * u + h[5] * v + h[13]) / z];
  }
  function at(e) {
    const r = stage.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height,
      h = matrix();
    const [a, b, c, d] = [h[0] - x * h[3], h[4] - x * h[7], h[1] - y * h[3], h[5] - y * h[7]],
      det = a * d - b * c;
    return [(d * (x - h[12]) - b * (y - h[13])) / det, (a * (y - h[13]) - c * (x - h[12])) / det];
  }
  function draw() {
    overlay.hidden = !active() || !model();
    if (overlay.hidden) return;
    const { pairs } = model(),
      h = matrix();
    while (overlay.childElementCount > pairs.length) overlay.lastChild.remove();
    while (overlay.childElementCount < pairs.length) {
      const b = document.createElement('button');
      b.type = 'button';
      overlay.append(b);
    }
    [...overlay.children].forEach((b, i) => {
      const [x, y] = toStage(pairs[i].o, h);
      b.dataset.node = i;
      b.textContent = i + 1;
      b.style.left = x * 100 + '%';
      b.style.top = y * 100 + '%';
      b.setAttribute('aria-label', 'Corner ' + (i + 1) + ' on the output');
      b.setAttribute('aria-pressed', String(i === chosen));
    });
  }
  const movePair = (i, o) => model().pairs.map((p, k) => (k === i ? { m: p.m, o: o.map((v) => Math.min(3, Math.max(-2, v))) } : p));
  overlay.onpointerdown = (e) => {
    const b = e.target.closest('[data-node]');
    if (!b) return;
    e.preventDefault();
    b.focus({ preventScroll: true });
    overlay.setPointerCapture(e.pointerId);
    chosen = Number(b.dataset.node);
    drag = { kind: 'pair', i: chosen, moved: false };
    sync();
  };
  overlay.onpointermove = (e) => {
    if (drag?.kind !== 'pair') return;
    drag.moved = true;
    refit(movePair(drag.i, at(e)), !!model().camera);
  };
  overlay.onpointerup = overlay.onpointercancel = () => {
    if (drag?.kind === 'pair' && drag.moved) refit(model().pairs);
    drag = null;
  };
  overlay.onkeydown = (e) => {
    const b = e.target.closest('[data-node]'),
      dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!b) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      chosen = Number(b.dataset.node);
      return get('remove').click();
    }
    if (!dir) return;
    e.preventDefault();
    chosen = Number(b.dataset.node);
    const step = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) / 1920,
      [x, y] = model().pairs[chosen].o;
    refit(movePair(chosen, [x + dir[0] * step, y + dir[1] * step * aspect()]));
  };

  // ---- Dome ring ----
  const ringValues = () => {
    const v = (k) => Number(get('ring-' + k).value);
    const r = { count: v('count'), diameter: v('diameter'), height: v('height'), ring: v('size'), low: v('low'), throwRatio: v('throw'), turn: v('turn'), overlap: v('overlap'), across: get('ring-across').value === '1', aspect: 1.6 };
    return Number.isInteger(r.count) && r.count >= 1 && r.count <= 16 && r.diameter >= 1 && r.diameter <= 200 && r.height >= 0.5 && r.height <= 200 && r.ring >= 0 && r.ring <= 200 && r.throwRatio >= 0.2 && r.throwRatio <= 10 && r.overlap >= 0 && r.overlap <= 90 && Math.abs(r.low) <= 50 && r.turn >= 0 && r.turn < 360 ? r : null;
  };
  function ringNote() {
    const r = ringValues();
    get('ring-make').disabled = !r;
    get('ring-note').textContent = r ? 'Lights about ' + Math.round(domeCoverage(domeRing(r), r) * 100) + '% of the dome (for 16:10 projectors).' : 'Check the numbers.';
  }
  section.querySelectorAll('[data-md^="ring-"]').forEach((f) => {
    if (f.tagName !== 'BUTTON' && f.tagName !== 'SPAN') f.addEventListener('change', ringNote);
  });
  get('dome').addEventListener('toggle', ringNote);
  get('ring-make').onclick = () => {
    const r = ringValues();
    if (!r) return;
    const units = domeRing(r).map(({ camera, slice }) => cleanModel({ ...newModel('dome'), size: [r.diameter, r.height, r.diameter], camera, slice }));
    setRing(units);
    onStatus('Set up ' + units.length + (units.length === 1 ? ' dome projector.' : ' dome projectors.') + ' Undo brings the old layout back.');
  };

  // ---- Shrink wrap ----
  get('wrap-make').onclick = () => {
    const m = model(),
      v = (k) => Number(get('wrap-' + k).value);
    if (!m?.file) return;
    if (['detail', 'holes', 'smooth'].some((k) => !get('wrap-' + k).checkValidity())) return onStatus('Check the numbers of the sheet.');
    try {
      const g = geometryOf(m),
        points = scans.get(m.file) || (g.faces.length ? scatter(g) : g.points);
      const mesh = shrinkWrap(points, { way: get('wrap-way').value, detail: v('detail'), holes: v('holes'), smooth: v('smooth') });
      const file = packModel(mesh, { name: m.file.name.replace(/( \(sheet\))?$/, ' (sheet)'), still: true });
      set({ file, map: 'uv' });
      // The next try starts from the scan again, not from this sheet.
      if (model()?.file) scans.set(model().file, points);
      onStatus('The sheet has ' + mesh.faces.length.toLocaleString(uiLocale()) + ' triangles. Undo brings the scan back.');
    } catch (error) {
      onStatus(error.message);
    }
  };

  // ---- Dome through a mirror ball ----
  function mirrorSetup() {
    const fields = Object.keys(MIRROR_DEFAULTS);
    const made = fields.every((k) => get('mir-' + k).checkValidity() && get('mir-' + k).value !== '') ? mirrorDome({ ...Object.fromEntries(fields.map((k) => [k, Number(get('mir-' + k).value)])), aspect: aspect() }) : null;
    get('mir-make').disabled = !made;
    get('mir-note').textContent = made ? 'The mirror can light about ' + Math.round(made.lit * 100) + '% of the dome.' : 'Check the numbers: the lens has to be outside the mirror, and the mirror inside the dome.';
    return made;
  }
  for (const k of Object.keys(MIRROR_DEFAULTS)) get('mir-' + k).addEventListener('change', mirrorSetup);
  get('mirror').addEventListener('toggle', mirrorSetup);
  get('mir-make').onclick = () => {
    const made = mirrorSetup();
    if (!made) return;
    chosen = -1;
    set({ ...newModel('file'), file: packModel(made.mesh, { name: 'Mirror ball for a dome', still: true }), map: 'uv', camera: made.camera, slice: undefined });
    onStatus('The mirror is set up. Aim the projector at it, then fine-tune with the corner pins and the warp.');
  };

  function sync() {
    const m = model();
    if (seen !== output()) {
      seen = output();
      chosen = -1;
    }
    get('edit').hidden = !m;
    if (!m) get('wrap').hidden = true;
    get('kind').value = m?.kind || '';
    get('state').textContent = !m ? '' : m.file ? m.file.name : m.camera ? 'Lined up' : 'Not lined up yet';
    draw();
    if (!m) return;
    get('wrap').hidden = !m.file;
    const size = m.kind === 'file' ? m.file.size : m.size;
    ['w', 'h', 'd'].forEach((k, i) => (get(k).value = round(size[i], 4)));
    for (const k of ['map', 'look', 'colour', 'beats', 'shade']) get(k).value = m[k];
    get('cover').value = m.cover ?? 180;
    get('width').value = round(m.width * 100, 2);
    get('head').value = m.head ?? 0;
    (m.eye || defaultEye(m)).forEach((v, i) => (get(['ex', 'ey', 'ez'][i]).value = round(v, 2)));
    const glow = ['edges', 'wire', 'frost', 'sweep'].includes(m.look);
    const shown = { dome: m.map === 'dome', viewer: m.map === 'viewer', glow, sweep: m.look === 'sweep' };
    section.querySelectorAll('[data-for]').forEach((n) => (n.hidden = !shown[n.dataset.for]));
    const errors = m.camera ? m.pairs.map((p) => {
      const [x, y] = seePoint(m.camera, p.m, aspect());
      return Math.hypot((x - p.o[0]) * aspect(), y - p.o[1]) * 1080;
    }) : [];
    get('pairs').replaceChildren(
      ...m.pairs.map((_, i) => {
        const li = document.createElement('li'),
          b = document.createElement('button');
        b.type = 'button';
        b.textContent = i + 1 + (errors[i] !== undefined ? ' · ' + errors[i].toFixed(1) + ' px' : '');
        b.setAttribute('aria-pressed', String(i === chosen));
        b.onclick = () => {
          chosen = i;
          activate();
          sync();
        };
        li.append(b);
        return li;
      }),
    );
    get('remove').disabled = chosen < 0;
    const worst = errors.length ? errors.indexOf(Math.max(...errors)) : -1;
    get('fit').textContent =
      m.camera && !m.pairs.length
        ? 'Placed by the sizes of the dome.'
        : m.pairs.length < 4
          ? 'Match ' + (4 - m.pairs.length) + ' more.'
          : errors[worst] > 12
            ? 'Corner ' + (worst + 1) + ' is ' + errors[worst].toFixed(0) + ' pixels off. Check that it is the right corner, and the model’s size.'
            : 'Lined up to within ' + Math.max(0.1, errors[worst]).toFixed(1) + ' pixels.';
    drawView();
  }
  root.addEventListener('mapping-tool', () => {
    draw();
    drawView();
  });
  const observer = new ResizeObserver(() => {
    draw();
    drawView();
  });
  observer.observe(stage);
  observer.observe(section);
  sync();
  return {
    sync,
    draw,
    dispose() {
      observer.disconnect();
      overlay.remove();
      section.remove();
    },
  };
}
