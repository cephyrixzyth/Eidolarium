// The Output options panel on the Projection page: rotation, blend curve, black
// level, frame rate cap and delay, LUT, guides, a reference photo to draw
// against, the outline shown on the projector, and warp and layout files.
import { MAX_DELAY_FRAMES, MAX_FPS_CAP, ROTATIONS, neutralBlend, normalizeDepth, parseCube } from './output-depth.js';
import { readBourke, readLayoutCsv, readMpcdi, writeBourke, writeLayoutCsv, writeMpcdi } from './warp-files.js';

const PHOTO_WIDTH = 1600;
const GUIDES = [
  ['', 'None'],
  ['thirds', 'Thirds'],
  ['centre', 'Centre cross'],
  ['safe', 'Safe areas (90 % and 80 %)'],
  ['grid', 'Ruler grid (10 %)'],
];

export function drawGuides(ctx, w, h, kind) {
  ctx.clearRect(0, 0, w, h);
  if (!kind) return;
  ctx.strokeStyle = 'rgba(120,220,255,.8)';
  ctx.lineWidth = 1;
  const line = (x0, y0, x1, y1) => {
    ctx.beginPath();
    ctx.moveTo(x0 * w, y0 * h);
    ctx.lineTo(x1 * w, y1 * h);
    ctx.stroke();
  };
  const cross = (v) => {
    line(v, 0, v, 1);
    line(0, v, 1, v);
  };
  if (kind === 'thirds') [1 / 3, 2 / 3].forEach(cross);
  if (kind === 'centre') cross(0.5);
  if (kind === 'safe') for (const m of [0.05, 0.1]) ctx.strokeRect(m * w, m * h, (1 - 2 * m) * w, (1 - 2 * m) * h);
  if (kind === 'grid') {
    ctx.fillStyle = 'rgba(120,220,255,.9)';
    ctx.font = '10px system-ui,sans-serif';
    for (let i = 1; i < 10; i++) {
      ctx.globalAlpha = i === 5 ? 1 : 0.5;
      cross(i / 10);
      ctx.fillText(i * 10 + '', (i / 10) * w + 2, 10);
      ctx.fillText(i * 10 + '', 2, (i / 10) * h - 2);
    }
    ctx.globalAlpha = 1;
  }
}

export function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

export function mountOutputTools(parent, stage, { output, config, replace, changed, onStatus, windowSize, alphaPicture, photoStore }) {
  const panel = document.createElement('section');
  panel.className = 'mp-panel mp-options';
  panel.dataset.advanced = 'true';
  panel.innerHTML = `<div class="mp-heading"><h3>Output options</h3></div>
    <div class="mp-options-row"><label>Rotate<select data-opt="rotate">${ROTATIONS.map((r) => `<option value="${r}">${r}°</option>`).join('')}</select></label>
    <label title="0 follows the display">Frame rate cap<input data-opt="fps" type="number" min="0" max="${MAX_FPS_CAP}" step="1"></label>
    <label title="Hold this output back to line it up with a slower one">Delay (frames)<input data-opt="delay" type="number" min="0" max="${MAX_DELAY_FRAMES}" step="1"></label></div>
    <h4>Blend</h4><div class="mp-options-row"><label>Gamma<input data-opt="gamma" type="number" min="1" max="4" step="0.05"></label>
    <label title="1 fades evenly; higher values fade faster in the middle of the overlap">Curve<input data-opt="curve" type="number" min="1" max="6" step="0.1"></label>
    <label title="Raises the black outside the overlaps to match the glow inside them">Black level %<input data-opt="lift" type="number" min="0" max="50" step="0.2"></label>
    <button type="button" data-opt="blend-all">Use on all outputs</button></div>
    <h4>Colour LUT</h4><div class="mp-options-row"><button type="button" data-opt="lut">Load .cube…</button>
    <label data-lut-row>Amount %<input data-opt="lut-amount" type="number" min="0" max="100" step="5"></label>
    <button type="button" data-opt="lut-clear" data-lut-row>Remove</button><span data-opt="lut-name"></span></div>
    <h4>While editing</h4><div class="mp-options-row"><label>Guides<select data-opt="guides">${GUIDES.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label>
    <label class="mp-check"><input type="checkbox" data-opt="on-projector">Show the outline on the projector</label></div>
    <div class="mp-options-row"><button type="button" data-opt="photo">Reference photo…</button>
    <label data-photo-row>Photo opacity<input data-opt="photo-opacity" type="range" min="0" max="100" value="50"></label>
    <button type="button" data-opt="photo-clear" data-photo-row>Remove photo</button></div>
    <h4>Warp and layout files</h4><div class="mp-options-row"><label>Save as<select data-opt="format"><option value="data">Warp mesh, this output (.data)</option><option value="mpcdi">MPCDI, all outputs (.mpcdi)</option><option value="alpha">Blend and masks, this output (.png)</option><option value="csv">Layout table, all outputs (.csv)</option></select></label>
    <button type="button" data-opt="save">Save</button><button type="button" data-opt="open">Open a file…</button></div>
    <input type="file" data-opt="file" hidden>`;
  parent.append(panel);
  const get = (k) => panel.querySelector('[data-opt="' + k + '"]');
  const photo = document.createElement('img');
  photo.className = 'mp-photo';
  photo.alt = '';
  photo.hidden = true;
  const guides = document.createElement('canvas');
  guides.className = 'mp-guides';
  guides.hidden = true;
  stage.querySelector('.mp-plane').after(photo, guides);

  // Applies one edit through the same checks a loaded show gets.
  function edit(patch, target = output()) {
    try {
      const clean = normalizeDepth({ ...target, ...patch });
      for (const k of ['rotate', 'fps', 'delay', 'smooth', 'blend', 'lut', 'maskPicture', 'maskFollows', 'cameraDots']) delete target[k];
      Object.assign(target, clean);
    } catch (error) {
      onStatus(error.message);
    }
    sync();
    changed();
  }
  const number = (k, low, high) => Math.min(high, Math.max(low, Number(get(k).value) || 0));
  get('rotate').onchange = () => edit({ rotate: Number(get('rotate').value) });
  get('fps').onchange = () => edit({ fps: number('fps', 0, MAX_FPS_CAP) });
  get('delay').onchange = () => edit({ delay: Math.round(number('delay', 0, MAX_DELAY_FRAMES)) });
  for (const k of ['gamma', 'curve', 'lift'])
    get(k).onchange = () => edit({ blend: { gamma: number('gamma', 1, 4), curve: number('curve', 1, 6), lift: number('lift', 0, 50) / 100 } });
  get('blend-all').onclick = () => {
    const { blend } = output();
    for (const o of config().outputs) {
      if (blend) o.blend = { ...blend };
      else delete o.blend;
    }
    changed();
    onStatus('Every output now uses this blend curve and black level.');
  };
  let wanted = '';
  const pick = (kind, accept) => {
    wanted = kind;
    get('file').accept = accept;
    get('file').click();
  };
  get('lut').onclick = () => pick('lut', '.cube');
  get('lut-clear').onclick = () => edit({ lut: undefined });
  get('lut-amount').onchange = () => edit({ lut: { ...output().lut, amount: number('lut-amount', 0, 100) / 100 } });
  get('guides').onchange = () => drawAids();
  get('photo').onclick = () => pick('photo', 'image/*');
  get('open').onclick = () => pick('warp', '.data,.txt,.mpcdi,.zip,.csv');
  get('photo-opacity').oninput = () => (photo.style.opacity = get('photo-opacity').value / 100);
  get('photo-clear').onclick = async () => {
    await photoStore.delete(photoKey()).catch(() => {});
    showPhoto('');
  };

  // The photo stays on this computer: it helps line things up, it is not part of the show.
  const photoKey = () => 'mapping-photo:' + config().selected;
  let photoFor = null;
  function showPhoto(url) {
    photo.hidden = !url;
    if (url) photo.src = url;
    else photo.removeAttribute('src');
    photo.style.opacity = get('photo-opacity').value / 100;
    for (const el of panel.querySelectorAll('[data-photo-row]')) el.hidden = !url;
  }
  async function loadPhoto() {
    const key = photoKey();
    if (photoFor === key) return;
    photoFor = key;
    const url = await photoStore.get(key).catch(() => null);
    if (photoFor === key) showPhoto(typeof url === 'string' ? url : '');
  }
  async function readPhoto(file) {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, PHOTO_WIDTH / image.width);
    const c = document.createElement('canvas');
    c.width = Math.round(image.width * scale);
    c.height = Math.round(image.height * scale);
    c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', 0.85);
    await photoStore.put(photoKey(), url).catch(() => onStatus('The photo is shown, but this browser could not keep it.'));
    showPhoto(url);
  }

  async function openWarp(file) {
    const { width, height } = windowSize();
    if (/\.csv$/i.test(file.name)) {
      const next = structuredClone(config());
      let used = 0;
      for (const row of readLayoutCsv(await file.text())) {
        const o = next.outputs[row.output - 1];
        if (!o) continue;
        used++;
        for (const k of ['crop', 'corners', 'feather', 'rotate']) if (row[k] !== undefined) o[k] = row[k];
      }
      replace(next);
      return 'Updated ' + used + (used === 1 ? ' output' : ' outputs') + ' from the table.';
    }
    const place = (o, warp) => {
      if (!warp.mesh) return;
      Object.assign(o, { mesh: warp.mesh, meshSize: warp.meshSize, corners: [[0, 0], [1, 0], [1, 1], [0, 1]] });
      delete o.meshBypassed;
      delete o.rotate;
    };
    const next = structuredClone(config());
    if (/\.(mpcdi|zip)$/i.test(file.name)) {
      const regions = await readMpcdi(file);
      const single = regions.length === 1;
      let used = 0;
      regions.forEach((region, i) => {
        const o = next.outputs[single ? next.selected : i];
        if (!o) return;
        used++;
        o.crop = region.crop;
        place(o, region);
      });
      replace(next);
      const left = regions.length - used;
      return 'Opened ' + used + (used === 1 ? ' output' : ' outputs') + ' from the package.' + (left ? ' ' + left + ' more did not fit this layout.' : '');
    }
    const warp = readBourke(await file.text(), width / height);
    place(next.outputs[next.selected], warp);
    replace(next);
    return 'Opened the warp mesh.' + (warp.missing ? ' ' + warp.missing + ' points outside the picture were estimated.' : '');
  }
  get('file').onchange = async () => {
    const file = get('file').files[0];
    get('file').value = '';
    if (!file) return;
    try {
      if (wanted === 'lut') {
        if (file.size > 40e6) throw new Error('That LUT file is too large.');
        edit({ lut: parseCube(await file.text(), file.name) });
      } else if (wanted === 'photo') await readPhoto(file);
      else onStatus(await openWarp(file));
    } catch (error) {
      onStatus(error.message);
    }
  };
  get('save').onclick = async () => {
    const all = config(),
      i = all.selected,
      name = 'output-' + String(i + 1).padStart(2, '0'),
      size = windowSize();
    try {
      const kind = get('format').value;
      if (kind === 'csv') save(new Blob([writeLayoutCsv(all)], { type: 'text/csv' }), 'eidolarium-layout.csv');
      else if (kind === 'data') save(new Blob([writeBourke(output(), size.width / size.height)], { type: 'text/plain' }), name + '.data');
      else if (kind === 'alpha') save(await alphaPicture(output(), size.width, size.height), name + '-blend.png');
      else {
        const list = [];
        for (let k = 0; k < all.outputs.length; k++) {
          const s = windowSize(k);
          list.push({ config: all.outputs[k], width: s.width, height: s.height, alpha: await alphaPicture(all.outputs[k], s.width, s.height) });
        }
        save(await writeMpcdi(list), 'eidolarium.mpcdi');
      }
    } catch (error) {
      onStatus(error.message);
    }
  };

  function drawAids() {
    const kind = get('guides').value;
    guides.hidden = !kind;
    if (!kind) return;
    guides.width = stage.clientWidth;
    guides.height = stage.clientHeight;
    drawGuides(guides.getContext('2d'), guides.width, guides.height, kind);
  }
  const observer = new ResizeObserver(drawAids);
  observer.observe(stage);

  function sync() {
    const o = output(),
      blend = o.blend ?? neutralBlend();
    get('rotate').value = o.rotate || 0;
    get('fps').value = o.fps || 0;
    get('delay').value = o.delay || 0;
    get('gamma').value = blend.gamma;
    get('curve').value = blend.curve;
    get('lift').value = Math.round(blend.lift * 1000) / 10;
    for (const el of panel.querySelectorAll('[data-lut-row]')) el.hidden = !o.lut;
    get('lut-name').textContent = o.lut ? o.lut.name : '';
    get('lut-amount').value = Math.round((o.lut?.amount ?? 1) * 100);
    loadPhoto();
  }
  sync();

  // Draws the shape being edited, and a crosshair through the active point, on
  // the output window itself so it can be lined up from beside the wall.
  function markProjector(win, shapes) {
    const doc = win.document;
    let c = doc.getElementById('edit-outline');
    if (!get('on-projector').checked || !shapes) {
      c?.remove();
      return;
    }
    if (!c) {
      c = doc.createElement('canvas');
      c.id = 'edit-outline';
      c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none';
      doc.body.append(c);
    }
    const w = win.innerWidth,
      h = win.innerHeight;
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#ffb347';
    ctx.lineWidth = 2;
    for (const line of shapes.lines) {
      ctx.beginPath();
      line.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
      ctx.stroke();
    }
    shapes.points.forEach(([x, y], i) => {
      ctx.fillStyle = i === shapes.active ? '#fff' : '#ffb347';
      ctx.fillRect(x * w - 4, y * h - 4, 8, 8);
    });
    const active = shapes.points[shapes.active];
    if (active) {
      ctx.strokeStyle = 'rgba(255,255,255,.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(active[0] * w, 0);
      ctx.lineTo(active[0] * w, h);
      ctx.moveTo(0, active[1] * h);
      ctx.lineTo(w, active[1] * h);
      ctx.stroke();
    }
  }
  return {
    sync,
    markProjector,
    dispose() {
      observer.disconnect();
      photo.remove();
      guides.remove();
      panel.remove();
    },
  };
}

// The master picture with every output's source region on it. Drag a region to
// move it, or its bottom right corner to resize it.
export function mountSourceView(parent, { config, onCrop, select }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'mp-source-view';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Source regions on the master picture. Use the number fields to edit them from the keyboard.');
  parent.append(canvas);
  const ctx = canvas.getContext('2d');
  let drag = null;
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  canvas.onpointerdown = (e) => {
    const [x, y] = at(e),
      { outputs, selected } = config();
    const near = (c) => Math.hypot((c[0] + c[2] - x) * canvas.width, (c[1] + c[3] - y) * canvas.height) < 12;
    const inside = (c) => x >= c[0] && x <= c[0] + c[2] && y >= c[1] && y <= c[1] + c[3];
    // The selected region wins where regions overlap.
    const order = [selected, ...outputs.keys()];
    const i = order.find((k) => near(outputs[k].crop)) ?? order.find((k) => inside(outputs[k].crop));
    if (i === undefined) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    if (i !== selected) select(i);
    const crop = [...outputs[i].crop];
    drag = { from: [x, y], crop, resize: near(crop) };
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    const [x, y] = at(e),
      dx = x - drag.from[0],
      dy = y - drag.from[1],
      [cx, cy, cw, ch] = drag.crop;
    const hold = (v, low, high) => Math.min(high, Math.max(low, v));
    const snap = (v) => (e.altKey ? v : [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75, 1].find((s) => Math.abs(s - v) < 0.012) ?? v);
    if (drag.resize) onCrop([cx, cy, hold(snap(cx + cw + dx) - cx, 0.01, 1 - cx), hold(snap(cy + ch + dy) - cy, 0.01, 1 - cy)]);
    else onCrop([hold(snap(cx + dx), 0, 1 - cw), hold(snap(cy + dy), 0, 1 - ch), cw, ch]);
  };
  canvas.onpointerup = canvas.onpointercancel = () => (drag = null);
  return {
    draw(master) {
      if (!canvas.offsetWidth || !master?.width) return;
      const w = Math.min(480, Math.round(canvas.offsetWidth)),
        h = Math.max(1, Math.round((w * master.height) / master.width));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(master, 0, 0, w, h);
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.fillRect(0, 0, w, h);
      const { outputs, selected } = config();
      ctx.font = '11px system-ui,sans-serif';
      outputs.forEach((o, i) => {
        const [x, y, cw, ch] = o.crop;
        ctx.strokeStyle = ctx.fillStyle = i === selected ? '#edba78' : 'rgba(220,230,215,.7)';
        ctx.lineWidth = i === selected ? 2 : 1;
        ctx.strokeRect(x * w + 1, y * h + 1, cw * w - 2, ch * h - 2);
        ctx.fillText(String(i + 1), x * w + 6, y * h + 14);
        if (i === selected) ctx.fillRect((x + cw) * w - 9, (y + ch) * h - 9, 8, 8);
      });
    },
  };
}
