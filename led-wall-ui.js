// The LED wall card on the Projection page: panels, cables, power and strips.
import { CUTS, DIRECTIONS, STARTS, cleanWall, cutWall, drawWall, planWall, wallCsv, wallGroups, wallLimits, wallSurfaces, wallTotals } from './led-wall.js';

const NUMBERS = [
  ['columns', 'Panels across'],
  ['rows', 'Panels down'],
  ['panelWidth', 'Panel width, pixels'],
  ['panelHeight', 'Panel height, pixels'],
];
const CABLE = [
  ['portPixels', 'Pixels a port carries'],
  ['portPanels', 'Most panels on a port (0: no limit)'],
];
const POWER = [
  ['watts', 'Most power of a panel, W'],
  ['typical', 'Typical power of a panel, W'],
  ['volts', 'Mains, V'],
  ['amps', 'Breaker, A'],
  ['load', 'Use of a breaker, %'],
  ['weight', 'Weight of a panel, kg'],
];
const number = (v, digits = 0) => v.toLocaleString('en-US', { maximumFractionDigits: digits });

/**
 * getWall() and setWall(wall) keep the plan with the show. outputs() gives
 * { selected, count }. windowSize(i) is an output's size in pixels.
 * putStrips(first, lists, wall) puts surfaces on outputs, show(canvas) shows a
 * picture on the selected output, or stops with null.
 */
export function mountLedWall(host, { getWall, setWall, outputs, windowSize, putStrips, show, onStatus, save }) {
  const field = ([key, label]) => {
    const [low, high, , whole] = wallLimits(key);
    return `<label>${label}<input type="number" data-wall="${key}" min="${low}" max="${high}" step="${whole ? 1 : 'any'}"></label>`;
  };
  const choice = (key, label, options) => `<label>${label}<select data-wall="${key}">${options.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
  const box = document.createElement('details');
  box.className = 'mp-panel led-wall';
  box.innerHTML = `<summary>LED wall: cables, power and strips</summary>
    <p>Plan which panel hangs on which port, see how much power the wall takes, and cut the picture into the strips the LED processor expects.</p>
    <div class="led-wall-fields">${NUMBERS.map(field).join('')}</div>
    <h4>Cable, seen from the front</h4>
    <div class="led-wall-fields">${choice('start', 'Starts at', STARTS)}${choice('along', 'Runs', DIRECTIONS)}${CABLE.map(field).join('')}</div>
    <label class="mp-check"><input type="checkbox" data-wall="snake">Turns back at the end of each line</label>
    <label class="mp-check"><input type="checkbox" data-wall="whole">A port or breaker takes whole lines where it can</label>
    <h4>Power</h4>
    <div class="led-wall-fields">${POWER.map(field).join('')}</div>
    <div class="led-wall-view" tabindex="0" aria-label="Wiring of the LED wall"><canvas width="16" height="9"></canvas></div>
    <p data-wall-total aria-live="polite"></p>
    <div class="mp-copy"><button type="button" data-wall-act="show" aria-pressed="false">Show the wiring on the selected output</button>
    <button type="button" data-wall-act="picture">Save the wiring picture</button><button type="button" data-wall-act="list">Save the panel list (CSV)</button></div>
    <details><summary>Ports and breakers</summary><div class="led-wall-lists" data-wall-lists></div></details>
    <h4>Strips</h4>
    <div class="led-wall-fields">${choice('cut', 'Cut the wall into', CUTS)}
    <label>Processor picture, width<input type="number" data-wall-size="width" min="64" max="16384" step="1"></label>
    <label>Height<input type="number" data-wall-size="height" min="64" max="16384" step="1"></label></div>
    <p data-wall-strips aria-live="polite"></p>
    <button type="button" data-wall-act="strips">Put the strips on the selected output</button>`;
  host.append(box);
  const $ = (q) => box.querySelector(q),
    fields = [...box.querySelectorAll('[data-wall]')],
    sizes = [...box.querySelectorAll('[data-wall-size]')],
    view = $('.led-wall-view canvas'),
    showing = $('[data-wall-act="show"]');
  let wall = null,
    panels = [],
    shown = false,
    mine = ''; // the plan as this card saved it last

  const pictureSize = () => sizes.map((f) => Math.round(f.valueAsNumber));
  const full = () => {
    const canvas = document.createElement('canvas');
    canvas.width = wall.columns * wall.panelWidth;
    canvas.height = wall.rows * wall.panelHeight;
    if (canvas.width > 16384 || canvas.height > 16384) throw new Error('The wall is wider or higher than 16,384 pixels, the most a picture can have here.');
    drawWall(canvas.getContext('2d'), wall, panels);
    return canvas;
  };
  // The wiring as the processor gets it: cut into the same strips as the show.
  const cutPicture = () => {
    const [w, h] = pictureSize(),
      from = full(),
      canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }),
      ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    for (const p of cutWall(wall, w, h, panels)) if (!p.picture) ctx.drawImage(from, ...p.from, ...p.to, p.from[2], p.from[3]);
    return canvas;
  };
  function table(title, rows, last) {
    const t = document.createElement('table'),
      cell = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
    const head = document.createElement('tr');
    head.append(...[title, 'Panels', 'First', 'Last', last].map((x) => cell('th', x)));
    t.append(head);
    for (const cells of rows) {
      const tr = document.createElement('tr');
      tr.append(...cells.map((x) => cell('td', x)));
      t.append(tr);
    }
    return t;
  }
  const spot = (p) => 'column ' + (p.column + 1) + ', row ' + (p.row + 1);
  function draw() {
    const t = wallTotals(wall, panels);
    const scale = Math.min(1, 1100 / t.width, 700 / t.height);
    view.width = Math.max(1, Math.round(t.width * scale));
    view.height = Math.max(1, Math.round(t.height * scale));
    const ctx = view.getContext('2d');
    ctx.scale(scale, scale);
    drawWall(ctx, wall, panels);
    $('[data-wall-total]').textContent =
      number(t.panels) + ' panels, ' + number(t.width) + ' × ' + number(t.height) + ' pixels on ' + t.ports + (t.ports === 1 ? ' port. ' : ' ports. ') +
      (t.watts ? 'At full white up to ' + number(t.watts / 1000, 1) + ' kW and ' + number(t.amps, 1) + ' A, typically ' + number(t.typical / 1000, 1) + ' kW, on ' + t.circuits + (t.circuits === 1 ? ' breaker. ' : ' breakers. ') : '') +
      (t.weight ? 'It weighs about ' + number(t.weight) + ' kg. ' : '') +
      (t.tooBig ? 'One panel has more pixels than a port carries. ' : '') +
      (t.tooHungry ? 'One panel takes more than the breaker gives. ' : '');
    const lists = [table('Port', wallGroups(wall, panels, 'port').map((g) => [g.number, g.panels, spot(g.first), spot(g.last), number(g.pixels) + ' (' + Math.round((100 * g.pixels) / wall.portPixels) + '%)']), 'Pixels')];
    const power = wallGroups(wall, panels, 'circuit');
    if (power.length) lists.push(table('Breaker', power.map((g) => [g.number, g.panels, spot(g.first), spot(g.last), number(g.watts) + ' W, ' + number(g.watts / wall.volts, 1) + ' A']), 'Power'));
    $('[data-wall-lists]').replaceChildren(...lists);
    try {
      const pieces = cutWall(wall, ...pictureSize(), panels),
        pictures = pieces.at(-1).picture + 1;
      $('[data-wall-strips]').textContent =
        (pieces.length === 1 ? 'The wall fits without cutting. ' : pieces.length + ' strips' + (pictures > 1 ? ' on ' + pictures + ' outputs, the selected one and those after it. ' : '. ')) +
        'Set the program to ' + t.width + ' × ' + t.height + ' so that every pixel meets a lamp.';
    } catch (e) {
      $('[data-wall-strips]').textContent = e.message;
    }
    if (shown) show(cutPicture());
  }
  function read() {
    const bad = [...fields, ...sizes].find((f) => f.type === 'number' && (f.value === '' || !f.checkValidity()));
    if (bad) return bad.reportValidity();
    try {
      wall = cleanWall(Object.fromEntries(fields.map((f) => [f.dataset.wall, f.type === 'checkbox' ? f.checked : f.type === 'number' ? f.valueAsNumber : f.value])));
      panels = planWall(wall);
      mine = JSON.stringify(wall);
      draw();
      setWall(wall);
    } catch (e) {
      onStatus(e.message);
    }
  }
  function sync() {
    const next = getWall();
    if (next && JSON.stringify(next) === mine) return;
    wall = cleanWall(next);
    mine = JSON.stringify(wall);
    panels = planWall(wall);
    for (const f of fields) f[f.type === 'checkbox' ? 'checked' : 'value'] = wall[f.dataset.wall];
    if (next) box.open = true;
    if (box.open) draw();
  }
  function stop() {
    if (!shown) return;
    shown = false;
    showing.setAttribute('aria-pressed', 'false');
    show(null);
  }
  const size = windowSize(outputs().selected);
  sizes[0].value = size.width;
  sizes[1].value = size.height;
  box.addEventListener('change', (e) => {
    if (e.target.matches('[data-wall],[data-wall-size]')) read();
  });
  box.addEventListener('toggle', () => (box.open ? draw() : stop()));
  box.addEventListener('click', async (e) => {
    const act = e.target.dataset?.wallAct;
    if (!act) return;
    try {
      if (act === 'show') {
        if (shown) return stop();
        show(cutPicture());
        shown = true;
        showing.setAttribute('aria-pressed', 'true');
        onStatus('The wiring is on the selected output, if its window is open. Press the button again to go back to the show.');
      }
      if (act === 'picture') full().toBlob((blob) => blob && save(blob, 'LED wall wiring.png'), 'image/png');
      if (act === 'list') save(new Blob([wallCsv(wall, panels)], { type: 'text/csv' }), 'LED wall panels.csv');
      if (act === 'strips') {
        const [w, h] = pictureSize(),
          pieces = cutWall(wall, w, h, panels),
          lists = [];
        for (const p of pieces) (lists[p.picture] ||= []).push(p);
        const { selected, count } = outputs();
        if (selected + lists.length > count) throw new Error('The strips need ' + lists.length + ' outputs from the selected one on. Choose a layout with more outputs first.');
        if (lists.some((l) => l.length > 64)) throw new Error('An output holds up to 64 strips. Cut the wall into as few strips as possible.');
        stop();
        putStrips(selected, lists.map((l) => wallSurfaces(wall, l, w, h)));
        onStatus(pieces.length + (pieces.length === 1 ? ' strip is' : ' strips are') + ' on the output now, under Surfaces. Open the output full screen at ' + w + ' × ' + h + '.');
      }
    } catch (error) {
      onStatus(error.message);
    }
  });
  sync();
  return { sync, stop };
}
