// The Plan panel on the Projection page: screen, room light, audience and
// projectors, with a front view coloured by coverage, brightness, pixel density
// or audience acuity, and a top view of the throws.
import {
  LENSES,
  RESOLUTIONS,
  HEATMAPS,
  PLAN_LIMITS,
  defaultProjector,
  lensOf,
  planSummary,
  planCsv,
  distanceForWidth,
  acuityBand,
  CONTRAST_MIN,
  CONTRAST_IDEAL,
} from './plan-model.js';
import { evaluateNumber, wheelStep } from './number-math.js';

const COLORS = ['#59b0ff', '#ffb547', '#7ed87e', '#ff7a9c', '#b38cff', '#4fd6c8', '#f2e35b', '#ff8f4f'];
const STATUS = { ok: '#7ed87e', near: '#f2c94c', out: '#ff5a5a' };

// [key, label, unit, min, max, step, scale] — scale shows 0.25 as 25 %.
const SCREEN_FIELDS = [
  ['screen.width', 'Screen width', 'm', 0.1, PLAN_LIMITS.size, 0.1],
  ['screen.height', 'Screen height', 'm', 0.1, PLAN_LIMITS.size, 0.1],
  ['screen.bottom', 'Bottom edge above floor', 'm', 0, PLAN_LIMITS.size, 0.1],
  ['screen.gain', 'Screen gain', '×', 0.1, 5, 0.1],
  ['ambient', 'Room light on the screen', 'lux', 0, 100000, 5],
  ['observer.distance', 'Audience distance', 'm', 0.1, PLAN_LIMITS.size, 0.5],
  ['observer.eye', 'Eye height', 'm', 0, 20, 0.05],
];
const PROJECTOR_FIELDS = [
  ['throw', 'Throw ratio', ':1', 0.1, 20, 0.05],
  ['distance', 'Distance to screen', 'm', 0.05, PLAN_LIMITS.size, 0.1],
  ['x', 'Left/right of centre', 'm', -PLAN_LIMITS.size, PLAN_LIMITS.size, 0.1],
  ['height', 'Lens height', 'm', -PLAN_LIMITS.size, PLAN_LIMITS.size, 0.1],
  ['shiftV', 'Vertical shift', '%', -200, 200, 1, 100],
  ['shiftH', 'Horizontal shift', '%', -200, 200, 1, 100],
  ['lumens', 'Lumens per unit', 'lm', 1, PLAN_LIMITS.lumens, 500],
  ['stack', 'Units stacked', '×', 1, PLAN_LIMITS.stack, 1],
  ['brightness', 'Lamp brightness', '%', 1, 200, 5, 100],
];

const read = (obj, path) => path.split('.').reduce((o, k) => o[k], obj);
function write(obj, path, value) {
  const keys = path.split('.'),
    last = keys.pop();
  keys.reduce((o, k) => o[k], obj)[last] = value;
}
const fmt = (v, n = 2) => String(Math.round(v * 10 ** n) / 10 ** n);

export function mountPlan(container, { get, set, download, onStatus = () => {}, openRoom = null }) {
  const root = document.createElement('details');
  root.className = 'plan-panel';
  root.id = 'plan-panel';
  root.innerHTML = `<summary><h2>Plan the rig</h2><span>Lenses, brightness, pixel density and what the audience sees</span></summary>
    <div class="plan-grid">
      <fieldset class="plan-screen"><legend>Screen, room and audience</legend><div data-fields="screen"></div>
        <label>Colour the front view by <select id="plan-heatmap"></select></label></fieldset>
      <fieldset class="plan-projector"><legend>Projectors</legend>
        <div class="plan-row"><select id="plan-projector" aria-label="Projector"></select>
          <button type="button" class="secondary" id="plan-add">Add</button>
          <button type="button" class="secondary" id="plan-duplicate">Duplicate</button>
          <button type="button" class="secondary" id="plan-remove">Remove</button></div>
        <label>Name <input id="plan-name" maxlength="40"></label>
        <label>Lens <select id="plan-lens"></select></label>
        <label>Resolution <select id="plan-resolution"></select></label>
        <div data-fields="projector"></div>
        <div class="plan-row"><button type="button" class="secondary" id="plan-fit" title="Move the projector so its image is as wide as the screen, centred">Fill the screen width</button>
          <label>Row of <input id="plan-array-count" inputmode="numeric" value="2" size="2"></label>
          <label>overlap <input id="plan-array-overlap" inputmode="decimal" value="15" size="3"> %</label>
          <button type="button" class="secondary" id="plan-array" title="Replace the projectors with an edge-blended row that covers the screen width">Make blended row</button></div>
        <p class="plan-lens-status" id="plan-lens-status"></p>
      </fieldset>
      <div class="plan-views">
        <canvas id="plan-front" width="640" height="360" aria-label="Front view of the screen"></canvas>
        <div class="plan-legend" id="plan-legend"></div>
        <canvas id="plan-top" width="640" height="220" aria-label="Top view of the throws"></canvas>
        <ul class="plan-summary" id="plan-summary"></ul>
        <div class="plan-row"><button type="button" class="secondary" id="plan-csv">Export projector list (CSV)</button>
          <button type="button" class="secondary" id="plan-room" title="Copies this screen, its projectors and the audience to the Plan page. Undo there brings the old room back.">Open as a 3D room</button></div>
      </div>
    </div>`;
  container.append(root);
  const $ = (id) => root.querySelector('#plan-' + id);
  let selected = 0;
  const plan = () => get();
  const projector = () => plan().projectors[selected];

  function fillSelect(select, items) {
    select.replaceChildren(...items.map(([value, label]) => new Option(label, value)));
  }
  fillSelect($('heatmap'), HEATMAPS);
  fillSelect(
    $('lens'),
    LENSES.map((l) => [l.id, l.label]),
  );
  fillSelect($('resolution'), RESOLUTIONS);

  // A maths field: shows the value with its unit, takes sums on change and
  // steps with the wheel while focused.
  function mathField(def, target) {
    const [key, label, unit, min, max, step, scale = 1] = def;
    const wrap = document.createElement('label');
    wrap.className = 'plan-field';
    const input = document.createElement('input');
    input.inputMode = 'decimal';
    input.dataset.key = key;
    input.title = 'Type a number or a sum such as 40+40, *2 or /2. Scroll to step; hold Shift for fine steps.';
    const suffix = document.createElement('span');
    suffix.textContent = unit;
    wrap.append(label + ' ', input, suffix);
    const owner = () => (target === 'screen' ? plan() : projector());
    const commit = (value) => {
      const p = structuredClone(plan());
      const o = target === 'screen' ? p : p.projectors[selected];
      let v = Math.min(max, Math.max(min, value)) / scale;
      if (key === 'stack') v = Math.round(v);
      write(o, key, v);
      set(p);
    };
    input.onchange = () => {
      const now = read(owner(), key) * scale;
      const v = evaluateNumber(input.value, now);
      if (v === null) {
        onStatus('Type a number or a sum such as 40+40.');
        input.value = fmt(now);
        return;
      }
      commit(v);
    };
    input.addEventListener(
      'wheel',
      (e) => {
        if (document.activeElement !== input) return;
        e.preventDefault();
        commit(wheelStep(read(owner(), key) * scale, e.deltaY, step, e.shiftKey));
      },
      { passive: false },
    );
    input.sync = () => {
      input.value = fmt(read(owner(), key) * scale);
    };
    return wrap;
  }
  const screenFields = SCREEN_FIELDS.map((d) => mathField(d, 'screen'));
  const projectorFields = PROJECTOR_FIELDS.map((d) => mathField(d, 'projector'));
  root.querySelector('[data-fields="screen"]').append(...screenFields);
  root.querySelector('[data-fields="projector"]').append(...projectorFields);

  function edit(fn) {
    const p = structuredClone(plan());
    fn(p);
    set(p);
  }
  $('heatmap').onchange = (e) => edit((p) => (p.heatmap = e.target.value));
  $('projector').onchange = (e) => {
    selected = +e.target.value;
    render();
  };
  $('name').onchange = (e) => edit((p) => (p.projectors[selected].name = e.target.value.trim().slice(0, 40) || 'Projector'));
  $('lens').onchange = (e) =>
    edit((p) => {
      const pr = p.projectors[selected],
        lens = LENSES.find((l) => l.id === e.target.value);
      pr.lens = lens.id;
      pr.throw = Math.min(lens.max, Math.max(lens.min, pr.throw));
    });
  $('resolution').onchange = (e) => edit((p) => (p.projectors[selected].resolution = e.target.value));
  $('add').onclick = () => {
    if (plan().projectors.length >= PLAN_LIMITS.projectors) return onStatus('A plan holds up to 16 projectors.');
    edit((p) => p.projectors.push(defaultProjector(p.projectors.length)));
    selected = plan().projectors.length - 1;
    render();
  };
  $('duplicate').onclick = () => {
    if (!projector() || plan().projectors.length >= PLAN_LIMITS.projectors) return;
    edit((p) => {
      const copy = structuredClone(p.projectors[selected]);
      copy.name = (copy.name + ' copy').slice(0, 40);
      p.projectors.splice(selected + 1, 0, copy);
    });
    selected++;
    render();
  };
  $('remove').onclick = () => {
    if (!projector()) return;
    edit((p) => p.projectors.splice(selected, 1));
    selected = Math.max(0, selected - 1);
    render();
  };
  $('fit').onclick = () =>
    edit((p) => {
      const pr = p.projectors[selected];
      if (!pr) return;
      const lens = lensOf(pr),
        s = p.screen;
      pr.distance = distanceForWidth(pr, s.width);
      pr.x = 0;
      pr.shiftH = 0;
      // Centre the image on the screen: put the lens where the shift needs it.
      const [w, h] = pr.resolution.split('x').map(Number),
        imageH = s.width / (w / h),
        shiftV = lens.offset !== undefined ? lens.offset : pr.shiftV;
      pr.height = s.bottom + s.height / 2 - shiftV * imageH;
    });
  // Effector: a linear array with edge-blend overlap, each projector a copy of
  // the selected one, spread so the row covers the screen width.
  $('array').onclick = () => {
    const n = Math.round(evaluateNumber($('array-count').value) ?? 0),
      overlap = (evaluateNumber($('array-overlap').value) ?? 0) / 100;
    if (!(n >= 1 && n <= PLAN_LIMITS.projectors) || !(overlap >= 0 && overlap < 0.5) || !projector())
      return onStatus('Choose 1 to 16 projectors and an overlap under 50%.');
    edit((p) => {
      const base = p.projectors[selected],
        s = p.screen,
        width = s.width / (n - (n - 1) * overlap),
        [w, h] = base.resolution.split('x').map(Number),
        lens = lensOf(base),
        shiftV = lens.offset !== undefined ? lens.offset : base.shiftV;
      p.projectors = Array.from({ length: n }, (_, i) => ({
        ...structuredClone(base),
        name: 'Projector ' + (i + 1),
        distance: distanceForWidth(base, width),
        x: -s.width / 2 + width / 2 + i * width * (1 - overlap),
        shiftH: 0,
        height: s.bottom + s.height / 2 - shiftV * (width / (w / h)),
      }));
    });
    selected = 0;
    render();
  };
  $('csv').onclick = () => download(planCsv(plan()), 'projector-plan.csv', 'text/csv');

  $('room').hidden = !openRoom;
  $('room').onclick = () => openRoom();

  function render() {
    const p = plan();
    selected = Math.min(selected, Math.max(0, p.projectors.length - 1));
    $('heatmap').value = p.heatmap;
    fillSelect(
      $('projector'),
      p.projectors.map((pr, i) => [i, pr.name]),
    );
    $('projector').value = selected;
    const pr = projector();
    for (const id of ['name', 'lens', 'resolution', 'duplicate', 'remove', 'fit', 'array']) $(id).disabled = !pr;
    projectorFields.forEach((f) => (f.querySelector('input').disabled = !pr));
    screenFields.forEach((f) => f.querySelector('input').sync());
    if (pr) {
      $('name').value = pr.name;
      $('lens').value = pr.lens;
      $('resolution').value = pr.resolution;
      projectorFields.forEach((f) => f.querySelector('input').sync());
      const lens = lensOf(pr);
      const fixed = lens.min === lens.max;
      projectorFields[0].querySelector('input').disabled = fixed;
      projectorFields[4].querySelector('input').disabled = projectorFields[5].querySelector('input').disabled =
        lens.offset !== undefined;
    }
    const summary = planSummary(p);
    drawFront(summary, p);
    drawTop(summary, p);
    const img = pr ? summary.images[selected] : null;
    const status = $('lens-status');
    status.replaceChildren();
    if (img) {
      for (const [key, label] of [
        ['throw', 'Zoom'],
        ['shiftV', 'Vertical shift'],
        ['shiftH', 'Horizontal shift'],
      ]) {
        const tag = document.createElement('span');
        tag.dataset.state = img.status[key];
        tag.textContent = label + ': ' + { ok: 'in range', near: 'near limit', out: 'out of range' }[img.status[key]];
        status.append(tag);
      }
      status.append(
        ' Image ' +
          fmt(img.width) +
          ' × ' +
          fmt(img.height) +
          ' m, ' +
          fmt(img.fovH, 1) +
          '° wide (' +
          fmt(img.focal35, 0) +
          ' mm full-frame equivalent), ' +
          fmt(img.lux, 0) +
          ' lux.',
      );
    }
    const list = $('summary');
    const items = [
      ['Coverage', fmt(summary.coverage * 100, 1) + '%'],
      ['Overlap', fmt(summary.overlap * 100, 1) + '%'],
      ['Darkest covered spot', fmt(summary.minLux, 0) + ' lux, ' + fmt((summary.minLux * p.screen.gain) / Math.PI, 0) + ' nits'],
      [
        'Contrast against room light',
        Number.isFinite(summary.contrast) ? fmt(summary.contrast, 1) + ':1' : 'dark room',
        summary.contrast < CONTRAST_MIN ? 'out' : summary.contrast < CONTRAST_IDEAL ? 'near' : 'ok',
      ],
      ['Lowest pixel density', fmt(summary.minDensity, 0) + ' px per metre'],
      [
        'Largest pixel from the audience',
        fmt(summary.maxAcuity, 2) + ' arcmin',
        { fine: 'ok', ideal: 'ok', coarse: 'near' }[acuityBand(summary.maxAcuity)],
      ],
    ];
    list.replaceChildren(
      ...items.map(([k, v, state]) => {
        const li = document.createElement('li');
        if (state) li.dataset.state = state;
        li.innerHTML = '<b></b> <span></span>';
        li.firstChild.textContent = k;
        li.lastChild.textContent = v;
        return li;
      }),
      ...summary.notes.map((n) => {
        const li = document.createElement('li');
        li.className = 'plan-note';
        li.textContent = n;
        return li;
      }),
    );
  }

  // World-to-canvas transform that fits the screen and every image.
  function frame(canvas, bounds) {
    const pad = 16,
      w = canvas.width,
      h = canvas.height;
    const sx = (w - 2 * pad) / (bounds.right - bounds.left),
      sy = (h - 2 * pad) / (bounds.top - bounds.bottom),
      k = Math.min(sx, sy);
    const ox = pad + (w - 2 * pad - k * (bounds.right - bounds.left)) / 2,
      oy = pad + (h - 2 * pad - k * (bounds.top - bounds.bottom)) / 2;
    return {
      x: (x) => ox + (x - bounds.left) * k,
      y: (y) => h - oy - (y - bounds.bottom) * k,
      k,
    };
  }
  function drawFront(summary, p) {
    const canvas = $('front'),
      ctx = canvas.getContext('2d'),
      s = p.screen;
    const bounds = { left: -s.width / 2, right: s.width / 2, bottom: 0, top: s.bottom + s.height };
    for (const img of summary.images) {
      bounds.left = Math.min(bounds.left, img.rect.left);
      bounds.right = Math.max(bounds.right, img.rect.right);
      bounds.bottom = Math.min(bounds.bottom, img.rect.bottom);
      bounds.top = Math.max(bounds.top, img.rect.top);
    }
    const f = frame(canvas, bounds);
    ctx.fillStyle = '#101216';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Floor line.
    ctx.strokeStyle = '#3a3f48';
    ctx.beginPath();
    ctx.moveTo(0, f.y(0));
    ctx.lineTo(canvas.width, f.y(0));
    ctx.stroke();
    const cw = (s.width / summary.columns) * f.k,
      ch = (s.height / summary.rows) * f.k;
    const legend = $('legend');
    const maxLux = summary.maxLux || 1,
      maxDensity = Math.max(1e-9, ...summary.cells.filter((c) => c.count).map((c) => 1 / c.pixel));
    summary.cells.forEach((cell, i) => {
      const c = i % summary.columns,
        r = Math.floor(i / summary.columns);
      const x = f.x(-s.width / 2) + c * cw,
        y = f.y(s.bottom + s.height) + r * ch;
      ctx.fillStyle = cellColor(cell, p.heatmap, maxLux, maxDensity);
      ctx.fillRect(x, y, cw + 0.5, ch + 0.5);
    });
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(f.x(-s.width / 2), f.y(s.bottom + s.height), s.width * f.k, s.height * f.k);
    summary.images.forEach((img, i) => {
      ctx.strokeStyle = i === selected ? '#fff' : COLORS[i % COLORS.length];
      ctx.setLineDash(img.worst === 'ok' ? [] : [6, 4]);
      ctx.lineWidth = i === selected ? 2 : 1.2;
      ctx.strokeRect(f.x(img.rect.left), f.y(img.rect.top), img.width * f.k, img.height * f.k);
      // Lens position.
      const pr = p.projectors[i];
      ctx.setLineDash([]);
      ctx.fillStyle = STATUS[img.worst];
      ctx.beginPath();
      ctx.arc(f.x(pr.x), f.y(pr.height), 4, 0, Math.PI * 2);
      ctx.fill();
    });
    // Audience eye line.
    ctx.strokeStyle = '#8fd3ff';
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(0, f.y(p.observer.eye));
    ctx.lineTo(canvas.width, f.y(p.observer.eye));
    ctx.stroke();
    ctx.setLineDash([]);
    legend.textContent = {
      projection: 'Each colour is the brightest projector on that spot; grey is no image. Dots are lenses (amber near a lens limit, red beyond).',
      lux: 'Brighter is more lux (blend-aware: the brightest projector in an overlap). Peak ' + fmt(maxLux, 0) + ' lux.',
      density: 'Brighter is more pixels per metre.',
      acuity: 'From the audience: blue pixels are finer than the eye can see, green is right, red pixels are visible.',
      overlap: 'Orange is two projectors, red is three or more.',
    }[p.heatmap];
  }
  function cellColor(cell, mode, maxLux, maxDensity) {
    if (!cell.count) return '#2a2d33';
    if (mode === 'projection') return COLORS[cell.index % COLORS.length] + '99';
    if (mode === 'lux') return grey(cell.lux / maxLux);
    if (mode === 'density') return grey(1 / cell.pixel / maxDensity);
    if (mode === 'acuity') return { fine: '#3d6fd6', ideal: '#3aa858', coarse: '#d64545' }[acuityBand(cell.acuity)];
    return cell.count === 1 ? '#3a4a3a' : cell.count === 2 ? '#d68a2e' : '#d64545';
  }
  const grey = (t) => {
    const v = Math.round(40 + Math.max(0, Math.min(1, t)) * 215);
    return `rgb(${v},${v},${v})`;
  };
  function drawTop(summary, p) {
    const canvas = $('top'),
      ctx = canvas.getContext('2d'),
      s = p.screen;
    // x across the screen, y = distance into the room (screen at 0, top of canvas).
    const far = Math.max(p.observer.distance, ...p.projectors.map((pr) => pr.distance), 1) * 1.08;
    const bounds = { left: -s.width / 2, right: s.width / 2, bottom: -far, top: 0.3 };
    for (const img of summary.images) {
      bounds.left = Math.min(bounds.left, img.rect.left);
      bounds.right = Math.max(bounds.right, img.rect.right);
    }
    for (const pr of p.projectors) {
      bounds.left = Math.min(bounds.left, pr.x - 0.5);
      bounds.right = Math.max(bounds.right, pr.x + 0.5);
    }
    const f = frame(canvas, bounds);
    ctx.fillStyle = '#101216';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#e8e8e8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(f.x(-s.width / 2), f.y(0));
    ctx.lineTo(f.x(s.width / 2), f.y(0));
    ctx.stroke();
    ctx.lineWidth = 1;
    summary.images.forEach((img, i) => {
      const pr = p.projectors[i];
      ctx.fillStyle = COLORS[i % COLORS.length] + (i === selected ? '55' : '2a');
      ctx.strokeStyle = COLORS[i % COLORS.length];
      ctx.beginPath();
      ctx.moveTo(f.x(pr.x), f.y(-pr.distance));
      ctx.lineTo(f.x(img.rect.left), f.y(0));
      ctx.lineTo(f.x(img.rect.right), f.y(0));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = STATUS[img.worst];
      ctx.fillRect(f.x(pr.x) - 5, f.y(-pr.distance) - 4, 10, 8);
    });
    // Audience.
    ctx.fillStyle = '#8fd3ff';
    ctx.beginPath();
    ctx.arc(f.x(0), f.y(-p.observer.distance), 5, 0, Math.PI * 2);
    ctx.fill();
  }

  render();
  return { render };
}
