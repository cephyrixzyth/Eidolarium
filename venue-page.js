// The Plan page: a room in 3D with the show's projectors, screens, LED walls,
// trusses and lights, separate from the running show.
import { uiLocale } from './languages.js';
import { RESOLUTIONS } from './plan-model.js';
import { packModel, parseModel, UNITS } from './model3d.js';
import { evaluateNumber, wheelStep } from './number-math.js';
import { accountRequest, personalKey, signedInName } from './account-client.js';
import { writeZip } from './show-package.js';
import { createWebmMuxer } from './webm-mux.js';
import { pickVideoCodec } from './music-video.js';
import * as M from './venue-model.js';
import { bakeCopies, canRepeat, copiesOf, EFFECTORS, MAX_EFFECTORS, newEffector } from './venue-array.js';
import { buildList, legendOf, modeName, standardView } from './venue-scene.js';
import { createRoomView, orbitCamera, steerRoom, viewRay, viewPoint, drawLabels, packList } from './venue-view.js';
import { readDxf, readPdfPage, venueCsv, thingsFromCsv, writePdf, studyLines } from './venue-files.js';
import { drawnLetters } from './pdf-text.js';
import { automaticPages, layPage } from './venue-study.js';
import { mountStudyEditor } from './venue-study-ui.js';
import { CATALOGUE, readOwn, searchCatalogue, figuresOf } from './projector-catalogue.js';
import { asModel, lensFor, MODELS_READ } from './projector-models.js';
import { sealRoom, snapshotPage } from './venue-snapshot.js';

const OWN_KEY = 'eidolarium.plan-catalogue.v1';
const PLATE_PIXELS = 2048;
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const button = (text, onclick, props = {}) => el('button', { type: 'button', className: 'secondary', textContent: text, onclick, ...props });
const choose = (items, value, onchange, props = {}) => {
  const s = el('select', { onchange: () => onchange(s.value), ...props }, ...items.map(([v, t]) => new Option(t, v)));
  s.value = value;
  return s;
};
const field = (text, ...inputs) => el('label', { className: 'plan-field venue-field' }, el('span', { textContent: text }), ...inputs);
const tick = (text, checked, onchange, id = '') => {
  const input = el('input', { type: 'checkbox', checked, id, onchange: () => onchange(input.checked) });
  return el('label', { className: 'venue-tick' }, input, ' ' + text);
};
const show = (v, n = 3) => String(Math.round(v * 10 ** n) / 10 ** n);
// Two decimals, keeping a small figure readable.
const fig = (v, n = 1) => (Number.isFinite(v) ? show(v, Math.abs(v) < 10 ? 2 : n) : 'dark room');
const ADD = ['screen', 'projector', 'led', 'truss', 'light', 'mirror', 'person', 'camera', 'box', 'steps', 'cylinder', 'sphere', 'dome', 'note'];
const jpegBytes = (canvas) => new Promise((done) => canvas.toBlob(async (b) => done(new Uint8Array(await b.arrayBuffer())), 'image/jpeg', 0.88));

export function mountVenue(host, { get, set, getPlan, program, getProjection, setProjection, liveLight = () => null, download, notify: announce, visible = () => !host.hidden }) {
  let room = null, lit = null, view = null, selected = '', tool = '', picks = [], drag = null, playing = 0, busy = false, started = false, queued = 0, dirtyLight = true, past = [], ahead = [], viewSource = '';
  const state = { target: [0, 1.5, 3], turn: [-32, -22, 0], far: 18, flat: false, walk: null, focal: 28 };
  const venue = () => get();
  // The page editor covers the page's own messages, so it repeats them.
  const notify = (text) => {
    announce(text);
    editor.say(text);
  };

  // ---- The page ----
  const canvas = el('canvas', { className: 'venue-view', id: 'venue-view', tabIndex: 0 });
  canvas.setAttribute('aria-label', 'The room. Drag to turn, right-drag to slide, scroll to come closer, W A S D to walk. Click an object to select it, then drag it.');
  const over = el('canvas', { className: 'venue-over' }), legend = el('div', { className: 'plan-legend venue-legend', id: 'venue-legend' }), hint = el('p', { className: 'plan-legend', id: 'venue-hint' });
  const list = el('div', { className: 'venue-list', id: 'venue-objects' }), inspector = el('div', { className: 'venue-inspector', id: 'venue-inspector' }), notes = el('ul', { className: 'plan-summary', id: 'venue-notes' }), tools = el('div', { className: 'venue-tools' });
  const undo = button('Undo', () => step(past, ahead), { id: 'venue-undo' }), redo = button('Redo', () => step(ahead, past), { id: 'venue-redo' });
  const adder = choose([['', 'Add…'], ...ADD.map((k) => [k, M.THINGS[k].label])], '', (k) => {
    adder.value = '';
    if (k) addThing(M.newThing(k, venue().objects));
  }, { id: 'venue-add' });
  adder.setAttribute('aria-label', 'Add an object');
  const modelFile = el('input', { type: 'file', accept: '.obj,.stl,.ply,.glb,.gltf', hidden: true, id: 'venue-model-file' });
  const modelUnits = choose(UNITS, '1', () => {});
  modelUnits.setAttribute('aria-label', 'Units of model files');
  const toolButtons = [['measure', 'Measure'], ['angle', 'Angle'], ['ink', 'Draw']].map(([id, text]) => button(text, () => setTool(tool === id ? '' : id), { id: 'venue-tool-' + id }));
  const mode = choose(M.MODES, 'picture', (v) => edit((r) => (r.view.mode = v), false), { id: 'venue-mode' });
  const live = el('input', { type: 'checkbox', checked: true, id: 'venue-live', onchange: draw }), names = el('input', { type: 'checkbox', checked: true, id: 'venue-names', onchange: draw }), beams = el('input', { type: 'checkbox', checked: true, id: 'venue-beams', onchange: redrawList });
  const modeOptions = el('div', { className: 'plan-row venue-mode-options' });
  const bar = el(
    'div', { className: 'venue-bar' }, adder, button('Model file…', () => modelFile.click()), modelUnits, modelFile, undo, redo, el('span', { className: 'venue-gap' }), ...toolButtons, el('span', { className: 'venue-gap' }),
    ...[['room', '3D'], ['top', 'Top'], ['front', 'Front'], ['side', 'Side']].map(([id, text]) => button(text, () => look(id), { id: 'venue-look-' + id })), button('Walk', walk, { id: 'venue-walk', title: 'Stand in the room at eye height. W A S D walk, Q and E go down and up, Shift is faster.' }),
  );
  host.append(
    el('div', { className: 'venue' }, bar, el('div', { className: 'venue-main' }, el('aside', { className: 'venue-side' }, el('h2', { textContent: 'In the room' }), list),
      el('div', { className: 'venue-stage' }, el('div', { className: 'venue-canvas' }, canvas, over), el('div', { className: 'plan-row' }, field('Show', mode), el('label', { className: 'venue-tick' }, live, ' Live picture'), el('label', { className: 'venue-tick' }, names, ' Names'), el('label', { className: 'venue-tick' }, beams, ' Beams')), modeOptions, legend, hint, notes),
      el('aside', { className: 'venue-side venue-right' }, inspector)), tools),
  );

  // ---- Changing the room ----
  function keep() {
    past.push(venue());
    if (past.length > 60) past.shift();
    ahead = [];
  }
  function edit(change, remember = true) {
    const next = { ...venue(), floor: { ...venue().floor }, view: { ...venue().view }, title: { ...venue().title }, study: { ...venue().study, pages: [...venue().study.pages] }, layers: structuredClone(venue().layers), objects: venue().objects.map((o) => ({ ...o })), flight: structuredClone(venue().flight), plate: venue().plate && { ...venue().plate } };
    if (change(next) === false) return;
    keepMeasures(next);
    if (remember) keep();
    try {
      set(M.validateVenue(next));
    } catch (e) {
      if (remember) past.pop();
      notify(e.message);
    }
    refresh();
  }
  // A measurement on something that is gone stays where it was.
  function keepMeasures(next) {
    if (!next.objects.some((o) => o.kind === 'measure')) return;
    const before = M.resolveVenue(venue(), { all: true }), there = new Set(before.objects.map((o) => o.id));
    for (const o of M.resolveVenue(next, { all: true }).objects) there.delete(o.id);
    for (const o of next.objects) if (o.kind === 'measure' && o.points.some((p) => there.has(p.on))) o.points = M.measureOf(before, o).points.map((at, i) => (there.has(o.points[i].on) ? { at } : o.points[i]));
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(venue());
    set(from.pop());
    refresh();
  }
  const thing = (id = selected) => venue().objects.find((o) => o.id === id);
  const change = (id, patch) => edit((r) => {
    const i = r.objects.findIndex((o) => o.id === id);
    if (i < 0) return false;
    r.objects[i] = { ...r.objects[i], ...(typeof patch === 'function' ? patch(r.objects[i]) : patch) };
  });
  function addThing(o, silent = false) {
    const all = venue().objects;
    if (all.length >= M.VENUE_LIMITS.objects) return notify('A plan holds up to ' + M.VENUE_LIMITS.objects + ' objects.');
    if (o.kind === 'projector' && all.filter((x) => x.kind === 'projector').length >= M.VENUE_LIMITS.projectors) return notify('A plan holds up to ' + M.VENUE_LIMITS.projectors + ' projectors.');
    if (!venue().layers.some((l) => l.id === o.layer)) o.layer = venue().layers[0].id;
    const first = !all.length;
    selected = o.id;
    edit((r) => void r.objects.push(o));
    if (first && !silent) look('room');
  }
  function remove(id = selected) {
    if (!thing(id)) return;
    edit((r) => {
      r.objects = r.objects.filter((o) => o.id !== id);
      for (const o of r.objects) {
        if (o.mount?.to === id) {
          // It stays where the truss held it.
          const at = room.objects.find((x) => x.id === o.id);
          if (at) o.pos = at.pos;
          delete o.mount;
        }
        if (o.mirror === id) o.mirror = '';
      }
    });
    selected = '';
    refresh();
  }

  // ---- Fields ----
  function number({ text, unit = '', low, high, step: by = 0.1, scale = 1, get: read, set: write, id = '' }) {
    const input = el('input', { inputMode: 'decimal', value: show(read() * scale), id, title: 'Type a number or a sum such as 40+40, *2 or /2. Scroll to step; hold Shift for fine steps.' });
    const put = (v) => write(Math.min(high, Math.max(low, v)) / scale);
    input.onchange = () => {
      const v = evaluateNumber(input.value, read() * scale);
      if (v === null) {
        notify('Type a number or a sum such as 40+40.');
        input.value = show(read() * scale);
      } else put(v);
    };
    input.addEventListener('wheel', (e) => {
      if (document.activeElement !== input) return;
      e.preventDefault();
      const v = Math.min(high, Math.max(low, wheelStep(read() * scale, e.deltaY, by, e.shiftKey)));
      input.value = show(v);
      clearTimeout(input.later);
      input.later = setTimeout(() => put(v), 150);
    }, { passive: false });
    return field(text, input, el('small', { textContent: unit }));
  }
  const heading = (text) => el('h3', { textContent: text });

  function drawInspector() {
    // Keep the cursor in its field across a redraw.
    const active = inspector.contains(document.activeElement) ? document.activeElement.id : '';
    const o = thing();
    inspector.replaceChildren(...(o ? thingFields(o) : roomFields()));
    if (active) inspector.querySelector('#' + CSS.escape(active))?.focus();
  }
  function roomFields() {
    const r = venue(), n = (text, unit, low, high, by, read, write, id) => number({ text, unit, low, high, step: by, get: read, set: (v) => edit((x) => void write(x, v)), id });
    return [
      el('h2', { textContent: 'The room' }),
      n('Floor width', 'm', 1, 1000, 1, () => venue().floor.w, (x, v) => (x.floor.w = v), 'venue-floor-w'),
      n('Floor depth', 'm', 1, 1000, 1, () => venue().floor.d, (x, v) => (x.floor.d = v), 'venue-floor-d'),
      n('Room light', 'lux', 0, 100000, 5, () => venue().ambient, (x, v) => (x.ambient = v), 'venue-ambient'),
      n('Exposure', '×', 0.001, 1000, 0.1, () => venue().exposure, (x, v) => (x.exposure = v), 'venue-exposure'),
      number({ text: 'Haze', unit: '%', low: 0, high: 100, step: 5, scale: 100, get: () => venue().haze, set: (v) => edit((x) => void (x.haze = v)), id: 'venue-haze' }),
      tick('Light on the floor', r.floor.light, (v) => edit((x) => void (x.floor.light = v)), 'venue-floor-light'),
      tick('Shadows', r.view.shadows, (v) => edit((x) => void (x.view.shadows = v)), 'venue-shadows'),
      heading('Layers'),
      ...r.layers.map((l) => {
        const input = el('input', { value: l.name, maxLength: 40, onchange: () => edit((x) => void (x.layers.find((y) => y.id === l.id).name = input.value.trim() || 'Layer')) });
        input.setAttribute('aria-label', 'Layer name');
        const seen = el('input', { type: 'checkbox', checked: !l.hidden, title: 'Show this layer', onchange: () => edit((x) => {
          const y = x.layers.find((z) => z.id === l.id);
          if (seen.checked) delete y.hidden;
          else y.hidden = true;
        }) });
        seen.setAttribute('aria-label', 'Show ' + l.name);
        return el('div', { className: 'plan-row venue-layer' }, seen, input, ...(r.layers.length > 1 ? [button('Remove', () => edit((x) => {
          x.layers = x.layers.filter((y) => y.id !== l.id);
          for (const o of x.objects) if (o.layer === l.id) o.layer = x.layers[0].id;
        }), { title: 'Its objects move to the first layer' })] : []));
      }),
      button('Add a layer', () => edit((x) => {
        if (x.layers.length >= M.VENUE_LIMITS.layers) return notify('A plan holds up to ' + M.VENUE_LIMITS.layers + ' layers.'), false;
        x.layers.push({ id: 'l' + Date.now().toString(36), name: 'Layer ' + (x.layers.length + 1) });
      }), { id: 'venue-add-layer' }),
      el('p', { className: 'plan-legend', textContent: 'Select an object in the room or in the list to change it.' }),
    ];
  }
  // Live copies: a list of effectors, each working on what the one before made.
  let copiesOpen = false;
  function copyFields(o) {
    const { id } = o, list = o.array || [], held = thing(o.mount?.to)?.kind === 'truss', ways = Object.entries(EFFECTORS).filter(([, e]) => !e.mounted || held);
    const put = (next) => change(id, { array: next.length ? next : undefined });
    const adder = choose([['', list.length ? 'And then…' : 'Repeat it…'], ...ways.map(([way, e]) => [way, e.label])], '', (way) => way && put([...list, newEffector(way)]), { id: 'venue-effector-add', disabled: list.length >= MAX_EFFECTORS });
    adder.setAttribute('aria-label', 'Add a way to repeat it');
    return el('details', { open: copiesOpen || list.length > 0, ontoggle: (e) => (copiesOpen = e.target.open) }, el('summary', { textContent: list.length ? 'Several of it: ' + copiesOf(list) + ' in all' : 'Several of it' }),
      ...list.flatMap((e, i) => [
        el('div', { className: 'plan-row' }, el('b', { textContent: EFFECTORS[e.way].label }), button('Remove', () => put(list.filter((_, k) => k !== i)), { ariaLabel: 'Remove: ' + EFFECTORS[e.way].label })),
        ...EFFECTORS[e.way].fields.map(([key, text, unit, low, high, by, , scale = 1]) => number({ text, unit, low, high, step: by, scale, id: 'venue-effector-' + i + '-' + key, get: () => thing(id).array[i][key], set: (v) => put(thing(id).array.map((x, k) => (k === i ? { ...x, [key]: key === 'count' ? Math.round(v) : v } : x))) })),
      ]),
      el('div', { className: 'plan-row' }, adder, ...(list.length ? [button('Make them separate', () => edit((r) => void (r.objects = bakeCopies(r.objects, M.resolveVenue(r, { all: true }), id))), { id: 'venue-bake', title: 'Each copy becomes an object of its own and stops following this one' })] : [])),
      el('p', { className: 'plan-legend', textContent: list.length ? 'The copies follow this one: its lens, size and place. Click a copy to come back here.' : 'The copies follow this one until you make them separate.' }),
      button('Give its settings to all of this kind', () => edit((r) => {
        const from = r.objects.find((x) => x.id === id);
        for (const x of r.objects) if (x.kind === from.kind && x.id !== id && !x.locked) Object.assign(x, M.sharedSettings(from));
      }), { id: 'venue-share-settings', title: 'Every ' + M.THINGS[o.kind].label.toLowerCase() + ' that is not locked gets its settings; names and places stay' }));
  }
  function thingFields(o) {
    const spec = M.THINGS[o.kind], out = [], name = el('input', { value: o.name, maxLength: 60, id: 'venue-name', onchange: () => change(o.id, { name: name.value.trim() || spec.label }) });
    const id = o.id, set1 = (key) => (v) => change(id, { [key]: v }), n = (def) => {
      const [key, text, unit, low, high, by, , scale = 1] = def, whole = ['cols', 'rows', 'pxW', 'pxH', 'stack', 'fixture'].includes(key);
      return number({ text, unit, low, high, step: by, scale, id: 'venue-' + key, get: () => thing(id)[key], set: (v) => change(id, { [key]: whole ? Math.round(v) : v, ...(o.kind === 'projector' && /^(throwM|shift(Up|Down|Left|Right)|offset)/.test(key) && { lens: 'custom' }) }) });
    };
    const def = (key) => spec.numbers.find(([k]) => k === key), group = (title, keys, open = false) => el('details', { open }, el('summary', { textContent: title }), ...keys.map((k) => (Array.isArray(def(k)) ? n(def(k)) : k)));
    out.push(el('h2', { textContent: spec.label }), field('Name', name), field('Layer', choose(venue().layers.map((l) => [l.id, l.name]), o.layer, (v) => change(id, { layer: v }))));
    const actions = el('div', { className: 'plan-row' }, button('Copy', () => addThing(M.copyThing(o, venue().objects)), { id: 'venue-copy' }), button('Mirror copy', () => addThing(M.mirrorCopy(o, venue().objects)), { id: 'venue-mirror-copy', title: 'A copy on the other side of the middle line' }), button('Remove', () => remove(), { id: 'venue-remove' }), tick('Lock', !!o.locked, (v) => change(id, { locked: v })));
    out.push(actions);
    if (canRepeat(o.kind)) out.push(copyFields(o));
    if (o.kind !== 'measure' && o.kind !== 'ink') {
      const held = o.mount && thing(o.mount.to);
      if (!held) ['Left or right', 'Height', 'Toward the audience'].forEach((text, k) => out.push(number({ text, unit: 'm', low: -5000, high: 5000, step: 0.1, id: 'venue-pos-' + 'xyz'[k], get: () => thing(id).pos[k], set: (v) => change(id, (x) => ({ pos: x.pos.map((p, i) => (i === k ? v : p)) })) })));
      if (!['note', 'person'].includes(o.kind)) ['Turn', 'Tilt', 'Roll'].forEach((text, k) => out.push(number({ text, unit: '°', low: -360, high: 360, step: 5, id: 'venue-turn-' + k, get: () => thing(id).turn[k], set: (v) => change(id, (x) => ({ turn: x.turn.map((p, i) => (i === k ? v : p)) })) })));
      if (M.MOUNTED.includes(o.kind)) {
        const trusses = venue().objects.filter((t) => t.kind === 'truss');
        if (trusses.length) {
          out.push(field('Hangs on', choose([['', 'Nothing'], ...trusses.map((t) => [t.id, t.name])], o.mount?.to || '', (v) => change(id, (x) => (v ? { mount: { to: v, along: x.mount?.along ?? 0.5, drop: x.mount?.drop ?? 0.3 } } : { mount: undefined, pos: room.objects.find((y) => y.id === id)?.pos || x.pos })), { id: 'venue-mount' })));
          if (held) {
            const m = (key, text, unit, low, high, by, scale) => number({ text, unit, low, high, step: by, scale, id: 'venue-mount-' + key, get: () => thing(id).mount[key], set: (v) => change(id, (x) => ({ mount: { ...x.mount, [key]: v } })) });
            out.push(m('along', 'Along the truss', '%', 0, 100, 1, 100), m('drop', 'Below the truss', 'm', -20, 50, 0.05, 1), tick('On the upper chord', o.mount.chord === 1, (v) => change(id, (x) => ({ mount: { to: x.mount.to, along: x.mount.along, drop: x.mount.drop, ...(v && { chord: 1 }) } }))));
          }
        }
      }
    }
    if (o.kind === 'projector') out.push(...projectorFields(o, group));
    else if (o.kind === 'led') out.push(sourceField(o), n(def('cols')), n(def('rows')), n(def('angle')), n(def('nits')), n(def('brightness')), group('Tile', ['tileW', 'tileH', 'pxW', 'pxH', 'weight', 'power']), ...catalogueFields(o), figures(ledRows(o)));
    else {
      if (o.kind === 'screen') out.push(sourceField(o));
      if (o.kind === 'truss') out.push(field('Shape', choose(M.TRUSSES, o.shape, set1('shape'), { id: 'venue-shape' })));
      if (o.kind === 'note') {
        const area = el('textarea', { value: o.text, maxLength: 240, rows: 3, onchange: () => change(id, { text: area.value }) });
        out.push(field('Text', area));
      }
      for (const d of spec.numbers || []) if (!(o.kind === 'truss' && d[0] === 'sweep' && o.shape !== 'arc')) out.push(n(d));
    }
    for (const [key, text] of spec.flags || []) out.push(tick(text, o[key], set1(key), 'venue-' + key));
    for (const [key, text] of spec.colours || []) {
      const input = el('input', { type: 'color', value: o[key], onchange: () => change(id, { [key]: input.value }) });
      out.push(field(text, input));
    }
    if (M.canReceive(o.kind)) out.push(tick('Count in the figures', o.target, set1('target'), 'venue-target'));
    if (o.kind === 'measure') out.push(figures([[o.points.length === 3 ? 'Angle' : 'Distance', M.measureOf(room, o).text]]));
    if (o.kind === 'light') {
      const zones = M.deadZones(room).find((z) => z.light.id === id)?.zones || [];
      if (zones.length) out.push(heading('Keep off the screens'), figures(zones.map((z) => [z.screen.name, 'pan ' + show(z.pan[0], 0) + '° to ' + show(z.pan[1], 0) + '°, tilt ' + show(z.tilt[0], 0) + '° to ' + show(z.tilt[1], 0) + '°', z.inside ? 'near' : 'ok'])));
    }
    if (o.kind === 'camera' || o.kind === 'person') out.push(button('Look from here', () => {
      const at = room.objects.find((x) => x.id === id) || o;
      Object.assign(state, { walk: o.kind === 'person' ? [at.pos[0], at.pos[1] + o.eye, at.pos[2]] : [...at.pos], turn: [...at.turn], flat: false, focal: o.kind === 'camera' ? o.focal : 28 });
      draw();
    }, { id: 'venue-look-from' }));
    if (o.kind === 'camera') out.push(button('Put the camera where I look', () => {
      const c = orbitCamera(state);
      change(id, { pos: [...c.pos], turn: [...c.turn] });
    }));
    const each = lit?.each.find((s) => s.thing.id === id);
    if (each && lit.lenses.length) out.push(heading('Light on it'), figures(surfaceRows(each)));
    return out;
  }
  const figures = (rows) => el('ul', { className: 'plan-summary' }, ...rows.map(([k, v, s]) => {
    const li = el('li', {}, el('b', { textContent: k }), ' ', el('span', { textContent: v }));
    if (s) li.dataset.state = s;
    return li;
  }));
  function sourceField(o) {
    const cameras = venue().objects.filter((c) => c.kind === 'camera');
    return field('Shows', choose([['program', 'The program'], ...cameras.map((c) => ['camera:' + c.id, 'What ' + c.name + ' sees'])], o.source, (v) => change(o.id, { source: v }), { id: 'venue-source' }));
  }
  const ledRows = (o) => {
    const f = M.ledSize(o);
    return [['Size', show(f.width, 2) + ' × ' + show(f.height, 2) + ' m'], ['Pixels', f.pxW + ' × ' + f.pxH + ', ' + show(f.pitch * 1000, 2) + ' mm pitch'], ...(o.angle ? [['Curve', 'radius ' + show(f.radius, 2) + ' m, ' + show(f.chord, 2) + ' m across, ' + show(f.depth, 2) + ' m deep']] : []), ['Brightness', show(f.nits, 0) + ' nits'], ['Weight and power', show(f.weight, 0) + ' kg, ' + show(f.power, 0) + ' W at most']];
  };
  const surfaceRows = (s) => [
    ['Covered', show(s.coverage * 100, 1) + '%', s.coverage > 0.995 ? 'ok' : 'near'], ['Overlap', show(s.overlap * 100, 1) + '%'], ['Light', show(s.minLux, 0) + ' to ' + show(s.maxLux, 0) + ' lux'],
    ['Contrast at its darkest', Number.isFinite(s.contrast) ? show(s.contrast, 1) + ':1' : 'dark room', s.contrast < 5 ? 'out' : s.contrast < 10 ? 'near' : 'ok'], ['Pixels', show(s.minDensity, 0) + ' per meter at the coarsest'], ['Stretch', 'up to ' + show(s.maxStretch, 2) + '×', s.maxStretch > 2 ? 'near' : 'ok'], ['Out of focus', show(s.soft * 100, 1) + '%', s.soft > 0.01 ? 'near' : 'ok'],
  ];
  function projectorFields(o, group) {
    const f = M.projectorFigures(o, room, lit), id = o.id, spec = M.THINGS.projector, plain = (key) => {
      const [k, text, unit, low, high, by, , scale = 1] = spec.numbers.find(([n]) => n === key);
      return number({ text, unit, low, high, step: by, scale, id: 'venue-' + k, get: () => thing(id)[k], set: (v) => change(id, { [k]: k === 'stack' ? Math.round(v) : v }) });
    };
    const aims = venue().objects.filter((s) => s.target || s.kind === 'mirror'), mirrors = venue().objects.filter((m) => m.kind === 'mirror');
    const size = o.pxW + 'x' + o.pxH;
    const aim = choose([['', 'Aim at…'], ...aims.map((s) => [s.id, s.name])], '', (v) => {
      const s = room.objects.find((x) => x.id === v), me = room.objects.find((x) => x.id === id);
      if (!s || !me) return;
      const mid = s.kind === 'mirror' ? s.pos : middle(s), next = M.aimProjector(me, mid, s.kind === 'screen' ? s.w : 0);
      change(id, { turn: next.turn, throw: next.throw });
    }, { id: 'venue-aim' });
    return [
      el('div', { className: 'plan-row' }, aim),
      field('Lens', choose(M.lensChoices(), o.lens, (v) => change(id, (x) => M.useLens(x, v)), { id: 'venue-lens' })),
      ...['throw', 'shiftV', 'shiftH'].map(plain),
      field('Pixels', choose([...RESOLUTIONS, ...(RESOLUTIONS.some(([r]) => r === size) ? [] : [[size, o.pxW + ' × ' + o.pxH]])], size, (v) => change(id, { pxW: +v.split('x')[0], pxH: +v.split('x')[1] }), { id: 'venue-resolution' })),
      ...['lumens', 'brightness', 'stack', 'focus'].map(plain),
      field('Fold mirror', choose([['', 'None'], ...mirrors.map((m) => [m.id, m.name])], o.mirror, (v) => change(id, { mirror: v }), { id: 'venue-fold' })),
      el('div', { className: 'plan-row' }, button('New fold mirror', () => foldMirror(id), { id: 'venue-new-mirror' }), ...(o.mirror ? [button('Fit the mirror', () => {
        const m = M.fitMirror(room.objects.find((x) => x.id === id), room);
        if (m) change(m.id, { pos: m.pos, w: m.w, h: m.h });
        else notify('The beam does not reach that mirror.');
      }, { id: 'venue-fit-mirror' })] : [])),
      group('Lens limits and offset', ['throwMin', 'throwMax', 'shiftUp', 'shiftDown', 'shiftLeft', 'shiftRight', 'offset']), group('Stack, body and optics', ['stackX', 'stackY', 'bodyW', 'bodyH', 'bodyD', 'fstop', 'chip', 'pxW', 'pxH', 'weight', 'power']),
      ...catalogueFields(o),
      figures([
        ['Zoom', { ok: 'in range', near: 'near the limit', out: 'out of range' }[f.status.throw], f.status.throw], ['Shift up or down', { ok: 'in range', near: 'near the limit', out: 'out of range' }[f.status.shiftV], f.status.shiftV], ['Shift sideways', { ok: 'in range', near: 'near the limit', out: 'out of range' }[f.status.shiftH], f.status.shiftH],
        ['Focus at', show(f.far, 2) + ' m'], ['Picture there', show(f.width, 2) + ' × ' + show(f.height, 2) + ' m'], ['Field', show(f.fovH, 1) + '° × ' + show(f.fovV, 1) + '°, ' + show(f.focal, 1) + ' mm lens'], ['Light', show(f.lumens, 0) + ' lm, ' + show(f.lux, 0) + ' lux'], ['Pixel', show(f.pixel * 1000, 2) + ' mm'],
        ...(o.stack > 1 ? [['Stack', f.units.every((u) => u.ok) ? 'every unit can reach the picture' : 'the outer units need more shift', f.units.every((u) => u.ok) ? 'ok' : 'out']] : []), ...(f.foot ? [['Mirror', f.foot.over ? 'the beam is larger than the mirror' : 'holds the whole beam', f.foot.over ? 'out' : 'ok']] : []),
      ]),
    ];
  }
  const middle = (o) => {
    const p = M.meshOf(o).points;
    return p.reduce((s, q) => s.map((v, k) => v + q[k] / p.length), [0, 0, 0]);
  };
  // A mirror in the beam, turned so that the light leaves at a right angle, upwards.
  function foldMirror(id) {
    const o = room.objects.find((x) => x.id === id), d = M.rayOf(M.lensOfThing({ ...o, mirror: '' }, room), 0.5, 0.5), far = Math.hypot(...d), way = d.map((v) => v / far), reach = Math.max(0.3, Math.min(1.2, o.throw * 0.6));
    const out = Math.abs(way[1]) > 0.7 ? [0, 0, -1] : [0, 1, 0], n = out.map((v, k) => v - way[k]), size = Math.hypot(...n), [x, y, z] = n.map((v) => v / size);
    const m = M.newThing('mirror', venue().objects, { layer: o.layer, pos: o.pos.map((v, k) => v + way[k] * reach), turn: [(Math.atan2(-x, z) * 180) / Math.PI, (-Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI, 0] });
    edit((r) => {
      r.objects.push(m);
      r.objects.find((v) => v.id === id).mirror = m.id;
      const now = M.resolveVenue(r), fitted = M.fitMirror(now.objects.find((v) => v.id === id), now);
      if (fitted) Object.assign(r.objects.find((v) => v.id === m.id), { pos: fitted.pos, w: fitted.w, h: fitted.h });
    });
  }
  function catalogueFields(o) {
    const own = () => {
      try {
        return readOwn(localStorage.getItem(personalKey(OWN_KEY)));
      } catch {
        return [];
      }
    };
    const box = el('details', { className: 'venue-catalogue' }, el('summary', { textContent: 'Catalog' })), words = el('input', { type: 'search', placeholder: 'Name or brand' }), results = el('div', { className: 'venue-results' });
    const least = choose([['0', 'Any light'], ['5000', '5 000 lm or more'], ['10000', '10 000 lm or more'], ['20000', '20 000 lm or more']], '0', fill), pixels = choose([['0', 'Any pixels'], ['1920', 'Full HD or more'], ['2560', 'WQXGA or more'], ['3840', '4K']], '0', fill), light = choose([['', 'Any source'], ...['Laser', 'Lamp', 'LED'].map((v) => [v, v])], '', fill);
    for (const [s, t] of [[words, 'Search the catalog'], [least, 'Least light'], [pixels, 'Least pixels'], [light, 'Light source']]) s.setAttribute('aria-label', t);
    words.oninput = fill;
    function fill() {
      const mine = own(), rows = searchCatalogue([...mine, ...CATALOGUE], { kind: o.kind, words: words.value, lumens: +least.value, pixels: +pixels.value, light: light.value });
      results.replaceChildren(...rows.slice(0, 60).map((r) => r.lenses ? modelRow(r) : el('div', { className: 'plan-row' }, button(r.brand + ' · ' + r.name, () => change(o.id, (x) => {
        const { lens, ...rest } = r.figures, next = { ...x, ...rest };
        return lens ? M.useLens(next, lens) : { ...next, ...(o.kind === 'projector' && { lens: 'custom' }) };
      })), ...(mine.includes(r) ? [button('Forget', () => store(mine.filter((m) => m !== r)))] : []))), ...(rows.length ? [] : ['Nothing fits.']));
    }
    // A real projector: its lens, where the figures come from and what is missing.
    function modelRow(r) {
      const ratio = ([a, b]) => (a === b ? show(a) : show(a) + '–' + show(b)) + ':1', lens = choose(r.lenses.map((l, i) => [String(i), ratio(l)]), String(lensFor(r, o.throw)), () => {});
      lens.setAttribute('aria-label', 'Lens for ' + r.name);
      const told = 'Light: ' + (/^(ANSI|ISO)$/.test(r.measured) ? r.measured + ' lumens.' : r.measured + ' it was measured.') + (r.missing.length ? ' Not given: ' + r.missing.join('; ') + '.' : '');
      return el('div', { className: 'plan-row venue-model-row' }, button(r.brand + ' · ' + r.name, () => {
        change(o.id, (x) => asModel(x, r, +lens.value));
        if (r.missing.length) notify(r.brand + ' ' + r.name + '. Not given by the maker: ' + r.missing.join('; ') + '.');
      }, { title: told }), lens, el('a', { href: r.source, target: '_blank', rel: 'noreferrer', textContent: 'Source', title: 'Read on ' + MODELS_READ }));
    }
    const store = (rows) => {
      try {
        localStorage.setItem(personalKey(OWN_KEY), JSON.stringify(rows));
      } catch {
        notify('This browser could not keep the catalog.');
      }
      fill();
    };
    const brand = el('input', { placeholder: 'Brand', maxLength: 60 }), model = el('input', { placeholder: 'Model', maxLength: 60 }), source = choose(['Laser', 'Lamp', 'LED'].map((v) => [v, v]), o.kind === 'led' ? 'LED' : 'Laser', () => {});
    brand.setAttribute('aria-label', 'Brand');
    model.setAttribute('aria-label', 'Model');
    source.setAttribute('aria-label', 'Light source');
    box.append(el('div', { className: 'plan-row' }, words, ...(o.kind === 'projector' ? [least, pixels, light] : [])), results, el('p', { className: 'plan-legend', textContent: 'The “Typical” rows stand for a class of equipment. Named projectors carry the figures their makers publish, with a link to them; the shift is the most any of its lenses allows. For another one, type the figures of its data sheet above and keep them here.' }), el('div', { className: 'plan-row' }, brand, model, source, button('Keep these figures', () => {
      if (!model.value.trim()) return notify('Type the model name first.');
      store([...own().filter((r) => r.name !== model.value.trim() || r.brand !== brand.value.trim()), { kind: o.kind, name: model.value.trim(), brand: brand.value.trim() || 'Own', light: source.value, figures: figuresOf(thing(o.id)) }]);
      model.value = '';
    }, { id: 'venue-keep-figures' })));
    fill();
    return [box];
  }

  // ---- Lists beside and below ----
  function drawLists() {
    const r = venue(), hidden = new Set(r.layers.filter((l) => l.hidden).map((l) => l.id));
    list.replaceChildren(
      button('The room', () => pickThing(''), { className: 'venue-item' + (selected ? '' : ' active') }),
      ...r.objects.map((o) => {
        const b = button(o.name, () => pickThing(o.id), { className: 'venue-item' + (o.id === selected ? ' active' : '') });
        b.dataset.id = o.id;
        if (o.array || o.name !== M.THINGS[o.kind].label) b.append(el('small', { textContent: (o.array ? copiesOf(o.array) + ' × ' : '') + M.THINGS[o.kind].label }));
        if (hidden.has(o.layer)) b.classList.add('off');
        if (o.id === selected) b.setAttribute('aria-current', 'true');
        return b;
      }),
      ...(r.objects.length ? [] : [el('p', { className: 'plan-legend', textContent: 'Nothing here yet. Add a screen and a projector, read a rider below, or start from Plan the rig.' })]),
    );
    undo.disabled = !past.length;
    redo.disabled = !ahead.length;
    mode.value = r.view.mode;
    drawModeOptions();
    const loads = M.loadFigures(room), found = M.venueNotes(room, lit);
    notes.replaceChildren(
      ...(lit.each.length && lit.lenses.length ? figures(surfaceRows(lit.total)).children : []),
      ...(loads.weight || loads.power ? figures([['Weight', show(loads.weight, 0) + ' kg' + [...loads.trusses].map(([id, w]) => ', ' + show(w, 0) + ' kg on ' + (room.objects.find((t) => t.id === id)?.name || 'a truss')).join('')], ['Power', show(loads.power / 1000, 1) + ' kW at most']]).children : []),
      ...found.map((n) => {
        const li = el('li', { className: 'plan-note' }, button(n.text, () => pickThing(n.id), { className: 'venue-note' }));
        li.dataset.state = n.level;
        return li;
      }),
    );
    const l = legendOf(room, lit);
    legend.replaceChildren(...(l.ramp ? [fig(l.low) + ' ', el('i', { className: 'venue-ramp' }), ' ' + fig(l.high) + ' ' + l.unit] : l.rows.map(([colour, text]) => {
      const dot = el('i');
      dot.style.background = colour;
      return el('span', {}, dot, text);
    })));
    if (l.ramp) legend.querySelector('.venue-ramp').style.background = 'linear-gradient(90deg,' + l.ramp.join() + ')';
  }
  function drawModeOptions() {
    if (modeOptions.contains(document.activeElement)) return;
    const v = venue().view, out = [];
    if (M.RAMP_MODES.includes(v.mode)) {
      const limit = (key, text) => {
        const input = el('input', { inputMode: 'decimal', value: v[key] ?? '', placeholder: 'auto', id: 'venue-' + key, onchange: () => {
          const n = input.value.trim() === '' ? null : evaluateNumber(input.value, v[key] || 0);
          edit((r) => void (r.view[key] = n === null ? null : Math.max(0, n)), false);
        } });
        return field(text, input);
      };
      out.push(limit('low', 'From'), limit('high', 'To'), tick('Log scale', v.log, (on) => edit((r) => void (r.view.log = on), false), 'venue-log'));
    }
    out.push(tick('Blends count once', v.blend, (on) => edit((r) => void (r.view.blend = on), false), 'venue-blend'));
    if (v.mode === 'acuity') out.push(field('Seen by', choose([['', 'The first person'], ...venue().objects.filter((o) => ['person', 'camera'].includes(o.kind)).map((o) => [o.id, o.name])], v.who, (id) => edit((r) => void (r.view.who = id), false), { id: 'venue-who' })));
    modeOptions.replaceChildren(...out);
  }
  // A live copy leads to the object it follows.
  const sourceOf = (id) => room?.objects.find((o) => o.id === id)?.of || id;
  function pickThing(id) {
    selected = sourceOf(id);
    drawLists();
    drawInspector();
    redrawList();
  }

  // ---- Light and drawing ----
  const sources = () => ['program', ...new Set(room.objects.filter((o) => o.source?.startsWith('camera:')).map((o) => o.source))].slice(0, 4);
  const listFor = (r, l, extra = {}) => buildList(r, l, { selected, beams: beams.checked, live: liveLight, sources: sources(), ...extra });
  function relight(detail = 1) {
    room = M.resolveVenue(venue());
    lit = M.lightRoom(room, { detail });
    dirtyLight = false;
  }
  function redrawList() {
    if (!view || !room) return;
    view.setList(listFor(room, lit));
    draw();
  }
  function refresh() {
    if (!started) return;
    if (!visible()) return void (dirtyLight = true);
    relight();
    if (selected && !thing()) selected = '';
    drawLists();
    drawInspector();
    drawTools();
    redrawList();
    editor.redraw();
    view?.setPlate(venue().plate?.src || null).then(draw, () => notify('The floor plan picture could not be drawn.'));
  }
  function draw() {
    if (!view || queued) return;
    queued = requestAnimationFrame((now) => {
      queued = 0;
      if (!visible() || busy) return;
      paint(now);
      if (playing || (live.checked && venue().view.mode === 'picture') || room.objects.some((o) => o.kind === 'light' && o.fixture)) draw();
    });
  }
  let lastPicture = 0;
  function feedScreens(now) {
    if (now - lastPicture < 32) return;
    lastPicture = now;
    if (live.checked || !lastPicture) view.setPicture(0, program);
    sources().forEach((s, i) => {
      const c = i && room.objects.find((o) => 'camera:' + o.id === s);
      if (c) view.drawInto(i, { pos: c.pos, turn: c.turn, zoom: c.focal / 20.25 });
    });
    if (room.objects.some((o) => o.kind === 'light' && o.fixture)) view.setList(listFor(room, lit));
  }
  function paint(now) {
    const k = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(canvas.clientWidth * k)), h = Math.max(1, Math.round(canvas.clientHeight * k));
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height, over.width, over.height] = [w, h, w, h];
    if (playing) {
      const at = M.flightAt(venue().flight, (now - playing) / 1000);
      if (!at || (!venue().flight.loop && now - playing > M.flightSeconds(venue().flight) * 1000)) stopFlight();
      else Object.assign(state, { walk: at.pos, turn: at.turn, focal: at.focal, flat: false });
    }
    feedScreens(now);
    const camera = orbitCamera(state), ctx = over.getContext('2d');
    view.draw(camera);
    ctx.clearRect(0, 0, w, h);
    if (names.checked) drawLabels(ctx, camera, view.list.labels, w, h, k);
    if (picks.length) {
      ctx.fillStyle = '#ffd166';
      for (const p of picks) {
        const q = viewPoint(camera, p.world, w, h);
        if (q) ctx.fillRect(q[0] - 4 * k, q[1] - 4 * k, 8 * k, 8 * k);
      }
    }
  }
  function look(name) {
    Object.assign(state, { walk: null, focal: 28 }, standardView(room, name));
    draw();
  }
  function walk() {
    const p = room.objects.find((o) => o.kind === 'person');
    Object.assign(state, { walk: p ? [p.pos[0], p.pos[1] + p.eye, p.pos[2]] : [0, 1.65, Math.min(8, venue().floor.d / 2)], turn: p ? [...p.turn] : [0, 0, 0], flat: false, focal: 28 });
    canvas.focus();
    say('W A S D walk, Q and E go down and up, Shift is faster. Choose 3D to look from outside again.');
    draw();
  }
  const say = (text) => (hint.textContent = text);

  // ---- Hands in the room ----
  const rayAt = (e) => {
    const r = canvas.getBoundingClientRect();
    return viewRay(orbitCamera(state), e.clientX - r.left, e.clientY - r.top, r.width, r.height);
  };
  const onLevel = ({ from, dir }, y) => {
    const t = (y - from[1]) / dir[1];
    return t > 0 && Number.isFinite(t) ? from.map((v, k) => v + dir[k] * t) : null;
  };
  // A spot for measuring: the nearest corner, else the surface or the floor.
  function spotAt(e) {
    const ray = rayAt(e), hit = M.pickThing(room, ray.from, ray.dir), floor = onLevel(ray, 0), at = hit?.at || floor;
    if (!at) return null;
    const far = Math.hypot(...at.map((v, k) => v - ray.from[k])), snap = M.snapCorner(room, at, Math.min(1.5, Math.max(0.15, state.flat ? state.far * 0.02 : far * 0.025)));
    return snap ? { world: snap.world, point: { on: snap.on, at: snap.at } } : { world: at, point: { at } };
  }
  function setTool(name) {
    tool = name;
    picks = [];
    for (const b of toolButtons) b.setAttribute('aria-pressed', b.id === 'venue-tool-' + tool);
    say({ '': '', measure: 'Click two spots. They stick to corners and move with them.', angle: 'Click three spots; the angle is at the second.', ink: 'Draw on the floor. Turn the room with the right mouse button.', scale: 'Click two spots of the floor plan whose distance you know.' }[tool] ?? '');
    draw();
  }
  function grab(e) {
    if (busy) return true;
    if (tool === 'measure' || tool === 'angle') {
      const s = spotAt(e);
      if (s) picks.push(s);
      if (picks.length === (tool === 'angle' ? 3 : 2)) {
        const o = M.newThing('measure', venue().objects, { points: picks.map((p) => p.point) });
        setTool('');
        addThing(o);
      }
      draw();
      return true;
    }
    if (tool === 'scale') {
      const at = onLevel(rayAt(e), 0);
      if (at) picks.push({ world: at });
      if (picks.length === 2) askScale();
      draw();
      return true;
    }
    if (tool === 'ink') {
      const at = onLevel(rayAt(e), 0);
      if (!at) return true;
      const line = [at[0], at[2]].map((v) => Math.round(v * 100) / 100);
      follow(e, (m) => {
        const p = onLevel(rayAt(m), 0);
        if (p && Math.hypot(p[0] - line.at(-2), p[2] - line.at(-1)) > 0.05 && line.length < 1200) line.push(Math.round(p[0] * 100) / 100, Math.round(p[2] * 100) / 100);
      }, () => {
        if (line.length < 4) return;
        const o = thing()?.kind === 'ink' ? thing() : null;
        if (o && o.lines.flat().length + line.length > M.VENUE_LIMITS.ink) return notify('That drawing is full. Start a new one.');
        if (o) change(o.id, { lines: [...o.lines, line] });
        else addThing(M.newThing('ink', venue().objects, { lines: [line] }), true);
      });
      return true;
    }
    const ray = rayAt(e), hit = M.pickThing(room, ray.from, ray.dir);
    if (!hit) return false;
    if (sourceOf(hit.id) !== selected) {
      pickThing(hit.id);
      return false;
    }
    const o = thing();
    if (hit.id !== selected) say('This is a copy. Drag ' + o.name + ' itself, or make the copies separate first.');
    if (!o || hit.id !== selected || o.locked || o.mount || o.kind === 'measure' || o.kind === 'ink') return false;
    // Move it level with the floor; with Shift, up and down.
    const start = [...o.pos], from = onLevel(ray, hit.at[1]), y0 = e.clientY, scale = Math.hypot(...hit.at.map((v, k) => v - ray.from[k])) / canvas.clientHeight / 1.2;
    const front = state.flat && Math.abs(state.turn[1]) < 45, planeHit = (r) => {
      // In the front and side views the object moves in the picture's plane.
      const side = Math.abs(state.turn[0]) > 45, k = side ? 0 : 2, t = (hit.at[k] - r.from[k]) / r.dir[k];
      return r.from.map((v, i) => v + r.dir[i] * t);
    }, zero = front ? planeHit(ray) : from;
    let before = null;
    drag = { id: o.id };
    follow(e, (m) => {
      const r = rayAt(m), round = (v) => Math.round(v * 20) / 20;
      let pos = null;
      if (front) pos = planeHit(r).map((v, k) => start[k] + v - zero[k]);
      else if (m.shiftKey) pos = [start[0], start[1] + (y0 - m.clientY) * scale, start[2]];
      else {
        const at = onLevel(r, hit.at[1]);
        if (at && zero) pos = [start[0] + at[0] - zero[0], start[1], start[2] + at[2] - zero[2]];
      }
      if (!pos || !pos.every((v) => Math.abs(v) < 5000)) return;
      before ||= venue();
      const next = { ...venue(), objects: venue().objects.map((x) => (x.id === o.id ? { ...x, pos: pos.map((v, k) => (Math.abs(v - start[k]) < 1e-6 ? start[k] : round(v))) } : x)) };
      set(next);
      relight(0.25);
      redrawList();
    }, () => {
      drag = null;
      if (!before) return;
      past.push(before);
      ahead = [];
      refresh();
    });
    return true;
  }
  function follow(e, move, end) {
    canvas.setPointerCapture(e.pointerId);
    const stop = () => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', stop);
      canvas.removeEventListener('pointercancel', stop);
      end();
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
  }
  canvas.addEventListener('keydown', (e) => {
    const moves = { ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 0, -1], ArrowDown: [0, 0, 1], PageUp: [0, 1, 0], PageDown: [0, -1, 0] }[e.key], o = thing();
    if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) (e.key.toLowerCase() === 'y' || e.shiftKey ? redo : undo).click();
    else if (e.key === 'Escape') setTool('');
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (!o || o.locked) return;
      remove();
    } else if (moves && o && !o.locked && !o.mount) change(o.id, { pos: o.pos.map((v, k) => v + moves[k] * (e.shiftKey ? 0.01 : 0.1)) });
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  modelFile.onchange = async () => {
    const file = modelFile.files[0];
    modelFile.value = '';
    if (!file) return;
    try {
      if (file.size > 64e6) throw new Error('Model files can be up to 64 MB.');
      const raw = parseModel(file.name, new Uint8Array(await file.arrayBuffer()));
      if (!raw.faces.length) throw new Error('That file has points but no surfaces.');
      addThing(M.newThing('model', venue().objects, { name: file.name.replace(/\.\w+$/, '').slice(0, 60) || 'Model', file: packModel(raw, { name: file.name, scale: +modelUnits.value }) }));
    } catch (e) {
      notify(e.message);
    }
  };

  // ---- Floor plan, rider, flythrough, study, sharing ----
  const plateFile = el('input', { type: 'file', accept: 'image/*,.pdf,.dxf', hidden: true, id: 'venue-plate-file' }), csvFile = el('input', { type: 'file', accept: '.csv,text/csv', hidden: true, id: 'venue-csv-file' });
  const pageNumber = el('input', { type: 'number', min: 1, max: 999, value: 1 }), plateBox = el('div'), scaleBox = el('div', { className: 'plan-row' });
  pageNumber.setAttribute('aria-label', 'Page of a PDF');
  const rider = el('textarea', { rows: 6, id: 'venue-rider', placeholder: 'Stage 10 x 6 m\nScreen 8 x 4.5 m\n2x 12k WUXGA projectors at 9 m\n12 m truss at 5 m\n8 moving heads' });
  rider.setAttribute('aria-label', 'Rider');
  const flightBox = el('div', { id: 'venue-flight' }), studyBox = el('div'), shareBox = el('div'), work = el('p', { className: 'plan-legend', id: 'venue-work', role: 'status' });
  const password = el('input', { type: 'password', autocomplete: 'new-password', maxLength: 200, id: 'venue-password', placeholder: 'None' });
  const videoSize = choose([['1280', '1280 × 720'], ['1920', '1920 × 1080'], ['3840', '3840 × 2160']], '1280', () => {}), videoRate = choose([['25', '25 fps'], ['30', '30 fps'], ['50', '50 fps'], ['60', '60 fps']], '30', () => {});
  videoSize.setAttribute('aria-label', 'Video size');
  videoRate.setAttribute('aria-label', 'Frames per second');
  let stop = false;
  const cancel = button('Cancel', () => (stop = true), { hidden: true, id: 'venue-cancel' });
  const section = (title, text, id, ...kids) => {
    const d = el('details', { id }, el('summary', {}, el('h2', { textContent: title }), el('span', { textContent: text })), ...kids);
    return d;
  };
  tools.append(
    work, cancel,
    section('Floor plan', 'A picture, PDF or DXF under the room, to scale', 'venue-plate', plateBox, scaleBox, plateFile),
    section('Start from a rider or the flat sum', 'Turn a list of equipment into a room', 'venue-start', rider, el('div', { className: 'plan-row' }, button('Build from this text', fromText, { id: 'venue-from-text' }), button('Start from Plan the rig', () => replaceRoom(M.venueFromPlan(getPlan())), { id: 'venue-from-plan', title: 'The screen, projectors and audience of the flat sum on the Projection page' }), button('Empty the room', () => replaceRoom(M.defaultVenue()), { id: 'venue-clear' }))),
    section('Flythrough', 'Save places to look from, play them, make a video', 'venue-fly', flightBox, el('div', { className: 'plan-row' }, videoSize, videoRate, button('Make a video', () => run('Video', makeVideo), { id: 'venue-video' }))),
    section('Lists and study', 'Equipment lists, pictures of every view and a PDF', 'venue-study', studyBox, csvFile),
    section('To the show and to a client', 'Set up the outputs, or hand out a read-only page', 'venue-share', shareBox),
  );
  function replaceRoom(next) {
    keep();
    set(M.validateVenue({ ...next, title: venue().title, study: venue().study }));
    selected = '';
    refresh();
    look('room');
  }
  function fromText() {
    const { venue: next, read, missed } = M.venueFromText(rider.value);
    if (!read.length) return notify('No equipment was recognized. Write one item on each line, such as “Screen 8 x 4.5 m”.');
    replaceRoom(next);
    notify('Placed ' + read.length + (read.length === 1 ? ' line' : ' lines') + ' of the rider. Check the sizes and places.' + (missed.length ? ' Not understood: ' + missed.slice(0, 4).join('; ') + (missed.length > 4 ? '…' : '') : ''));
  }
  function drawTools() {
    if (tools.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'checkbox') return;
    drawPlate();
    drawFlight();
    drawStudy();
    drawShare();
  }
  function drawPlate() {
    const p = venue().plate, n = (key, text, unit, low, high, by, scale) => number({ text, unit, low, high, step: by, scale, id: 'venue-plate-' + key, get: () => venue().plate?.[key] ?? 0, set: (v) => edit((r) => void (r.plate[key] = v)) });
    plateBox.replaceChildren(
      el('div', { className: 'plan-row' }, button(p ? 'Choose another…' : 'Choose a picture, PDF or DXF…', () => plateFile.click(), { id: 'venue-plate-choose' }), field('Page of a PDF', pageNumber), ...(p ? [button('Remove', () => edit((r) => void (r.plate = null)))] : [])),
      ...(p ? [el('p', { className: 'plan-legend', textContent: p.name }), n('w', 'Width', 'm', 0.1, 5000, 0.5), n('x', 'Left or right', 'm', -5000, 5000, 0.1), n('z', 'Toward the audience', 'm', -5000, 5000, 0.1), n('turn', 'Turn', '°', -360, 360, 5), n('opacity', 'Strength', '%', 0, 100, 5, 100), button('Set the scale from two spots', () => {
        look('top');
        setTool('scale');
      }, { id: 'venue-plate-scale' })] : []),
    );
  }
  function askScale() {
    const [a, b] = picks.map((p) => p.world), far = Math.hypot(a[0] - b[0], a[2] - b[2]), input = el('input', { inputMode: 'decimal', id: 'venue-scale-metres' });
    const apply = () => {
      const v = evaluateNumber(input.value, far);
      if (!(v > 0) || !(far > 0)) return notify('Type the distance in meters.');
      scaleBox.replaceChildren();
      setTool('');
      // The first spot stays where it is.
      edit((r) => {
        const k = v / far;
        Object.assign(r.plate, { w: r.plate.w * k, x: a[0] + (r.plate.x - a[0]) * k, z: a[2] + (r.plate.z - a[2]) * k });
      });
      look('top');
    };
    input.onkeydown = (e) => e.key === 'Enter' && apply();
    scaleBox.replaceChildren(field('Those spots are', input, el('small', { textContent: 'm apart' })), button('Set the scale', apply, { id: 'venue-scale-set' }));
    scaleBox.closest('details').open = true;
    input.focus();
  }
  plateFile.onchange = async () => {
    const file = plateFile.files[0];
    plateFile.value = '';
    if (!file) return;
    try {
      const { image, w } = await readPlate(file, Math.max(1, Math.round(+pageNumber.value) || 1));
      let src = image.toDataURL('image/png');
      for (let q = 0.9; src.length > M.VENUE_LIMITS.plate && q > 0.2; q -= 0.2) src = image.toDataURL('image/jpeg', q);
      if (src.length > M.VENUE_LIMITS.plate) throw new Error('That floor plan is too detailed to keep with the show. Crop it first.');
      const known = w > 0;
      edit((r) => {
        r.plate = { name: file.name.slice(0, 80), src, w: known ? Math.min(5000, Math.max(0.1, w)) : 20, aspect: image.width / image.height, x: 0, z: 0, turn: 0, opacity: 0.8 };
        r.floor.w = Math.min(1000, Math.max(r.floor.w, Math.ceil(r.plate.w)));
        r.floor.d = Math.min(1000, Math.max(r.floor.d, Math.ceil(r.plate.w / r.plate.aspect)));
      });
      look('top');
      notify(known && /\.dxf$/i.test(file.name) ? 'The drawing says it is ' + show(w, 2) + ' m wide.' : 'Now set its scale from two spots whose distance you know.');
    } catch (e) {
      notify(e.message);
    }
  };
  async function readPlate(file, page) {
    if (file.size > 64e6) throw new Error('Floor plans can be up to 64 MB.');
    const canvasOf = (aspect) => {
      const [w, h] = aspect > 1 ? [PLATE_PIXELS, Math.max(1, Math.round(PLATE_PIXELS / aspect))] : [Math.max(1, Math.round(PLATE_PIXELS * aspect)), PLATE_PIXELS], c = el('canvas', { width: w, height: h }), ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      return [c, ctx];
    };
    if (/\.dxf$/i.test(file.name)) {
      const d = readDxf(await file.text()), [x0, y0, x1, y1] = d.box, pad = Math.max(x1 - x0, y1 - y0) * 0.01, [w, h] = [x1 - x0 + 2 * pad, y1 - y0 + 2 * pad], [c, ctx] = canvasOf(w / h), k = c.width / w;
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (const l of d.lines) for (let i = 0; i < l.length; i += 2) ctx[i ? 'lineTo' : 'moveTo']((l[i] - x0 + pad) * k, c.height - (l[i + 1] - y0 + pad) * k);
      ctx.stroke();
      return { image: c, w: d.unit ? w * d.unit : 0 };
    }
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      const p = await readPdfPage(new Uint8Array(await file.arrayBuffer()), page), [c, ctx] = canvasOf(p.width / p.height), k = c.width / p.width;
      const pictures = await Promise.all(p.pictures.map(async (q) => ({ ...q, image: await createImageBitmap(new Blob([q.jpeg], { type: 'image/jpeg' })).catch(() => null) })));
      const put = (n) => {
        for (const q of pictures) if (q.image && q.before === n) {
          const [a, b, m, d, e, f] = q.at;
          ctx.save();
          // A PDF picture fills the unit square with its first row at the top.
          ctx.setTransform(a * k, b * k, -m * k, -d * k, (e + m) * k, (f + d) * k);
          ctx.drawImage(q.image, 0, 0, 1, 1);
          ctx.restore();
        }
      };
      p.shapes.forEach((s, i) => {
        put(i);
        ctx.beginPath();
        for (const [op, ...v] of s.path || []) {
          const n = v.map((x) => x * k);
          if (op === 'M') ctx.moveTo(...n);
          else if (op === 'L') ctx.lineTo(...n);
          else if (op === 'C') ctx.bezierCurveTo(...n);
          else ctx.closePath();
        }
        const grey = (v) => 'rgb(' + Array(3).fill(Math.round(Math.min(1, Math.max(0, v)) * 255)).join() + ')';
        if (s.path && s.fill !== null) {
          ctx.fillStyle = grey(s.fill);
          ctx.fill();
        }
        if (s.text) {
          const [a, b, c, d, e, f] = s.at;
          ctx.save();
          ctx.setTransform(a * k, b * k, -c * k, -d * k, e * k, f * k);
          ctx.font = '100px sans-serif';
          // As wide as in the document, whatever letters this computer has.
          const own = ctx.measureText(s.text).width / 100;
          ctx.scale((s.width && own ? s.width / own : 1) / 100, 1 / 100);
          ctx.fillStyle = grey(s.fill);
          ctx.fillText(s.text, 0, 0);
          ctx.restore();
          return;
        }
        if (s.stroke !== null) {
          ctx.strokeStyle = grey(s.stroke);
          ctx.lineWidth = Math.max(0.8, s.line * k);
          ctx.stroke();
        }
      });
      put(p.shapes.length);
      return { image: c, w: 0 };
    }
    const image = await createImageBitmap(file).catch(() => null);
    if (!image) throw new Error('That file is not a picture, PDF or DXF this browser can read.');
    const [c, ctx] = canvasOf(image.width / image.height);
    ctx.drawImage(image, 0, 0, c.width, c.height);
    return { image: c, w: 0 };
  }

  function drawFlight() {
    const f = venue().flight;
    flightBox.replaceChildren(
      ...f.marks.map((m, i) => {
        const name = el('input', { value: m.name, maxLength: 40, onchange: () => edit((r) => void (r.flight.marks[i].name = name.value)) }), seconds = el('input', { inputMode: 'decimal', value: m.seconds, size: 4, onchange: () => {
          const v = evaluateNumber(seconds.value, m.seconds);
          edit((r) => void (r.flight.marks[i].seconds = Math.min(120, Math.max(0.1, v ?? m.seconds))));
        } });
        name.setAttribute('aria-label', 'Name of place ' + (i + 1));
        return el('div', { className: 'plan-row venue-mark' }, name, el('label', {}, i || f.loop ? 'reached in ' : 'start ', seconds, ' s'), button('Go there', () => {
          Object.assign(state, { walk: [...m.pos], turn: [...m.turn], focal: m.focal, flat: false });
          draw();
        }), button('Up', () => edit((r) => void r.flight.marks.splice(i - 1, 0, ...r.flight.marks.splice(i, 1))), { disabled: !i }), button('Remove', () => edit((r) => void r.flight.marks.splice(i, 1))));
      }),
      el('div', { className: 'plan-row' }, button('Save this place', () => edit((r) => {
        if (r.flight.marks.length >= M.VENUE_LIMITS.marks) return notify('A flythrough holds up to ' + M.VENUE_LIMITS.marks + ' places.'), false;
        const c = orbitCamera({ ...state, flat: false });
        r.flight.marks.push({ name: 'Place ' + (r.flight.marks.length + 1), pos: [...c.pos], turn: [...c.turn], focal: state.focal, seconds: 4 });
      }), { id: 'venue-mark' }), button(playing ? 'Stop' : 'Play', () => (playing ? stopFlight() : playFlight()), { id: 'venue-fly-play', disabled: f.marks.length < 2 }), tick('Loop', f.loop, (v) => edit((r) => void (r.flight.loop = v)), 'venue-fly-loop'), el('span', { className: 'plan-legend', textContent: f.marks.length > 1 ? show(M.flightSeconds(f), 1) + ' seconds' : 'Save two or more places.' })),
    );
  }
  function playFlight() {
    playing = performance.now();
    drawFlight();
    draw();
  }
  function stopFlight() {
    playing = 0;
    drawFlight();
  }
  // Long jobs: one at a time, with progress and Cancel.
  async function run(name, job) {
    if (busy) return notify('Wait for the running export, or cancel it.');
    busy = true;
    stop = false;
    cancel.hidden = false;
    try {
      await job((text) => (work.textContent = name + ': ' + text), () => {
        if (stop) throw new Error('Canceled.');
      });
      work.textContent = name + ': done.';
    } catch (e) {
      work.textContent = name + ': ' + e.message;
      if (!stop) notify(name + ': ' + e.message);
    }
    busy = false;
    cancel.hidden = true;
    redrawList();
    editor.redraw();
  }
  const breathe = () => new Promise((r) => setTimeout(r));
  // One picture of the room from a camera, in a given way of looking.
  const flat = el('canvas');
  function still(camera, way, w, h, { labels = true } = {}) {
    const r = { ...room, view: { ...room.view, mode: way } }, l = r.view.mode === 'acuity' && camera.who !== undefined ? M.lightRoom({ ...r, view: { ...r.view, who: camera.who } }) : lit;
    [canvas.width, canvas.height, flat.width, flat.height] = [w, h, w, h];
    view.setPicture(0, program);
    view.setList(listFor(r, l, { selected: '', beams: camera.beams ?? beams.checked }));
    view.draw(camera);
    const ctx = flat.getContext('2d');
    ctx.drawImage(canvas, 0, 0);
    if (labels) drawLabels(ctx, camera, view.list.labels, w, h, w / 1000);
    return flat;
  }
  // The names in the last still, from 0 to 1 across and down it.
  const labelsIn = (camera, w, h) => view.list.labels.flatMap((l) => {
    const p = viewPoint(camera, l.at, w, h);
    return p && p[0] >= 0 && p[1] >= 0 && p[0] <= w && p[1] <= h ? [{ x: p[0] / w, y: p[1] / h, text: l.text, colour: l.colour }] : [];
  });
  const cameraFor = (o) => {
    if (o.kind === 'projector') {
      const l = M.lensOfThing(o, room);
      return { pos: l.pos, frame: [l.right, l.up, l.axis.map((v) => -v)], zoom: l.ratio * l.aspect, shift: [l.sx, l.sy], beams: false };
    }
    if (o.kind === 'camera') return { pos: o.pos, turn: o.turn, zoom: o.focal / 20.25, beams: false, who: o.id };
    return { pos: [o.pos[0], o.pos[1] + o.eye, o.pos[2]], turn: o.turn, zoom: 18 / 20.25, near: 0.35, beams: false, who: o.id };
  };
  const shape = (o) => (o.kind === 'person' ? 16 / 9 : o.pxW / o.pxH);
  async function makeVideo(tell, check) {
    const f = venue().flight, seconds = M.flightSeconds(f);
    if (f.marks.length < 2 || !seconds) throw new Error('Save two or more places first.');
    if (typeof VideoEncoder === 'undefined') throw new Error('This browser cannot make video files. Use Chrome or Edge.');
    const w = +videoSize.value, h = (w * 9) / 16, fps = +videoRate.value, count = Math.max(1, Math.round(seconds * fps)), { config, id } = await pickVideoCodec(w, h, fps, Math.round(w * h * fps * 0.12)), muxer = createWebmMuxer({ video: { codec: id, width: w, height: h } });
    let failure = null;
    const encoder = new VideoEncoder({ output: (chunk) => {
      const b = new Uint8Array(chunk.byteLength);
      chunk.copyTo(b);
      muxer.addVideo(b, chunk.timestamp, chunk.type === 'key');
    }, error: (e) => (failure = e) });
    encoder.configure(config);
    try {
      [canvas.width, canvas.height, flat.width, flat.height] = [w, h, w, h];
      view.setList(listFor(room, lit, { selected: '' }));
      for (let i = 0; i < count; i++) {
        check();
        if (failure) throw failure;
        const at = M.flightAt(f, i / fps), camera = { pos: at.pos, turn: at.turn, zoom: at.focal / 20.25, near: 0.35 };
        lastPicture = -1e9;
        feedScreens(performance.now());
        view.draw(camera);
        const ctx = flat.getContext('2d');
        ctx.drawImage(canvas, 0, 0);
        if (names.checked) drawLabels(ctx, camera, view.list.labels, w, h, w / 1000);
        const frame = new VideoFrame(flat, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 4 && !failure) await breathe();
        tell('frame ' + (i + 1) + ' of ' + count);
        if (i % 3 === 0) await breathe();
      }
      await encoder.flush();
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }
    download(muxer.finish((count / fps) * 1000), fileName('flythrough.webm'));
  }
  const fileName = (end) => (venue().title.project || 'plan').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) + ' ' + end;

  let orderOpen = false;
  function drawStudy() {
    const r = venue(), t = (key, text) => {
      const input = el('input', { value: r.title[key], maxLength: 80, id: 'venue-title-' + key, onchange: () => edit((x) => void (x.title[key] = input.value.trim())) });
      return field(text, input);
    }, way = (key, text) => field(text, choose(M.MODES, r.study[key], (v) => edit((x) => void (x.study[key] = v)), { id: 'venue-study-' + key }));
    const nameOf = (id) => M.STUDY_PAGES.find(([p]) => p === id)[1], move = (i, by) => edit((x) => {
      const p = x.study.pages;
      [p[i], p[i + by]] = [p[i + by], p[i]];
    });
    const order = r.study.pages.length < 2 ? '' : el('details', { open: orderOpen, ontoggle: (e) => (orderOpen = e.target.open) }, el('summary', { textContent: 'Order of the pages' }), el('ol', { className: 'venue-page-order' }, ...r.study.pages.map((id, i, all) => el('li', {}, nameOf(id) + ' ', button('↑', () => move(i, -1), { disabled: !i, ariaLabel: 'Move ' + nameOf(id) + ' up' }), button('↓', () => move(i, 1), { disabled: i === all.length - 1, ariaLabel: 'Move ' + nameOf(id) + ' down' })))));
    const head = el('input', { value: r.study.heading, maxLength: 80, id: 'venue-study-heading', onchange: () => edit((x) => void (x.study.heading = head.value.trim() || 'Notes')) }), words = el('textarea', { rows: 6, maxLength: 6000, value: r.study.notes, id: 'venue-study-notes', placeholder: 'Load-in times, contacts, what the client decided…', onchange: () => edit((x) => void (x.study.notes = words.value)) });
    const ownText = r.study.pages.includes('notes') ? el('div', {}, field('Heading of your text', head), field('Your text', words)) : '';
    studyBox.replaceChildren(
      el('div', { className: 'plan-row' }, button('Projector list (CSV)', () => list1('projector', 'projectors.csv'), { id: 'venue-csv-projectors' }), button('LED list (CSV)', () => list1('led', 'led-walls.csv'), { id: 'venue-csv-led' }), button('Add from a list (CSV)…', () => csvFile.click()), button('Pictures of every view (ZIP)', () => run('Pictures', makePictures), { id: 'venue-pictures' })),
      heading('Title block'), el('div', { className: 'venue-columns' }, t('project', 'Project'), t('client', 'Client'), t('author', 'Drawn by'), t('revision', 'Revision'), t('date', 'Date')),
      heading('Study'), ...(r.study.custom ? [el('p', { className: 'plan-legend', textContent: 'The study has ' + r.study.custom.length + (r.study.custom.length === 1 ? ' page' : ' pages') + ' laid out by you. Pictures and figures follow the plan.' })] : [el('div', { className: 'venue-columns' }, ...M.STUDY_PAGES.map(([id, text]) => tick(text, r.study.pages.includes(id), (on) => edit((x) => void (x.study.pages = on ? [...x.study.pages, id] : x.study.pages.filter((p) => p !== id)))))), order, ownText, el('div', { className: 'venue-columns' }, way('mode', 'Main pictures show'), way('detail', 'Projector pages also show'), way('person', 'People see'))]),
      el('div', { className: 'plan-row' }, button('Edit the pages…', () => editor.open(), { id: 'venue-study-edit' }), button('Make the study (PDF)', () => run('Study', makeStudy), { id: 'venue-pdf' })),
    );
  }
  function list1(kind, name) {
    if (!room.objects.some((o) => o.kind === kind)) return notify('There is no ' + M.THINGS[kind].label.toLowerCase() + ' in this plan.');
    download(new Blob([venueCsv(room, lit, kind)], { type: 'text/csv' }), fileName(name));
  }
  csvFile.onchange = async () => {
    const file = csvFile.files[0];
    csvFile.value = '';
    if (!file) return;
    try {
      const more = thingsFromCsv(await file.text(), venue().objects);
      for (const o of more) o.layer = venue().layers[0].id;
      const next = M.validateVenue({ ...venue(), objects: [...venue().objects, ...more] });
      keep();
      set(next);
      refresh();
      notify('Added ' + more.length + ' from the list.');
    } catch (e) {
      notify(e.message);
    }
  };
  const viewpoints = () => room.objects.filter((o) => ['projector', 'camera', 'person'].includes(o.kind));
  const fourViews = [['room', 'From the audience'], ['top', 'Top'], ['front', 'Front'], ['side', 'Side']];
  async function makePictures(tell, check) {
    const out = [], way = venue().view.mode, png = (c) => new Promise((r) => c.toBlob(r, 'image/png')), jobs = [...fourViews.map(([id, name]) => [name, orbitCamera({ ...standardView(room, id), walk: null, focal: 28 }), 16 / 9]), ...viewpoints().map((o) => [o.name, cameraFor(o), shape(o)])];
    for (const [i, [name, camera, aspect]] of jobs.entries()) {
      check();
      tell(i + 1 + ' of ' + jobs.length);
      out.push({ name: String(i + 1).padStart(2, '0') + ' ' + name.replace(/[^\p{L}\p{N} _-]+/gu, '') + '.png', data: await png(still(camera, way, 1920, Math.round(1920 / aspect))) });
      await breathe();
    }
    download(await writeZip(out), fileName('views.zip'));
  }
  // ---- The study ----
  const letters = drawnLetters(), byName = (id) => room.objects.find((o) => o.id === id);
  const cameraOf = (name) => (name[0] === '$' ? orbitCamera({ ...standardView(room, name.slice(1)), walk: null, focal: 28 }) : cameraFor(byName(name))), aspectOf = (name) => (name[0] === '$' ? 16 / 9 : shape(byName(name)));
  const rowsOf = (name) => {
    const t = venue().title;
    if (name === '$title') return [['Client', t.client], ['Drawn by', t.author], ['Revision', t.revision], ['Date', t.date]].filter(([, v]) => v);
    if (name === '$light') return lit.lenses.length ? surfaceRows(lit.total).map(([k, v]) => [k, v]) : [['Light', 'no projector is on']];
    if (name === '$notes') return M.venueNotes(room, lit).slice(0, 8).map((n) => ['', '• ' + n.text]);
    return studyLines(byName(name), room, lit).map(([k, v]) => [k, String(v)]);
  };
  const studyFacts = () => ({ title: venue().title, objects: room.objects, rowsOf, aspectOf, letters });
  const studySeen = () => ({ objects: room.objects, lit: lit.lenses.length > 0, modeName, letters });
  const editor = mountStudyEditor({
    study: () => venue().study,
    facts: studyFacts,
    seen: studySeen,
    modes: M.MODES,
    kinds: M.STUDY_PAGES,
    // The room itself stays as it is, so its light is not worked out again.
    edit(change) {
      const next = { ...venue(), study: structuredClone(venue().study) };
      if (change(next.study) === false) return;
      try {
        const clean = M.validateVenue(next);
        keep();
        set(clean);
      } catch (e) {
        notify(e.message);
      }
      [undo.disabled, redo.disabled] = [!past.length, !ahead.length];
      drawStudy();
      editor.redraw();
    },
    step: (back) => (back ? step(past, ahead) : step(ahead, past)),
    steps: () => [past.length > 0, ahead.length > 0],
    stamp() {
      const { study: _study, title: _title, flight: _flight, ...rest } = venue();
      return JSON.stringify(rest);
    },
    picture(name, way, names) {
      if (busy || !view) return '';
      const camera = cameraOf(name), w = 720, url = still(camera, way, w, Math.round(w / aspectOf(name)), { labels: names }).toDataURL('image/jpeg', 0.82);
      redrawList();
      return url;
    },
    make: () => run('Study', async (tell, check) => {
      await makeStudy((text) => {
        tell(text);
        editor.say('Making the study: ' + text);
      }, check);
      editor.say('The study is made.');
    }),
    closed: () => drawStudy(),
    notify,
  }, { el, button, choose, field, tick, number });
  async function makeStudy(tell, check) {
    const r = venue(), foot = [r.title.project, r.title.client, r.title.revision && 'Revision ' + r.title.revision, r.title.date, r.title.author].filter(Boolean).join('  |  '), laid = r.study.custom || automaticPages(r.study, studySeen()), pages = [], w = 1600;
    if (!laid.length) throw new Error(r.study.custom ? 'The study has no pages. Add one in the page editor.' : r.study.pages.length ? 'None of the chosen pages has anything to show.' : 'Choose at least one page.');
    for (const [i, one] of laid.entries()) {
      const page = layPage(one, studyFacts(), i + 1, laid.length), pictures = [];
      for (const p of page.pictures) {
        check();
        const at = { x: p.x, y: p.y, width: p.width, caption: p.caption };
        if (p.kind === 'image') pictures.push({ ...at, ...(await onWhite(p.src)) });
        else {
          const camera = cameraOf(p.view), h = Math.round(w / aspectOf(p.view)), jpeg = await jpegBytes(still(camera, p.mode, w, h, { labels: false }));
          pictures.push({ ...at, jpeg, w, h, labels: p.names ? labelsIn(camera, w, h) : [] });
        }
        await breathe();
      }
      pages.push({ ...page, pictures, foot });
      tell('page ' + (i + 1) + ' of ' + laid.length);
    }
    download(new Blob([writePdf(pages, { title: r.title.project || 'Projection study', author: r.title.author, letters })], { type: 'application/pdf' }), fileName('study.pdf'));
  }
  // An image of the user's own, on the paper's white.
  async function onWhite(src) {
    const image = new Image();
    image.src = src;
    await image.decode();
    const c = el('canvas', { width: image.naturalWidth, height: image.naturalHeight }), ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(image, 0, 0);
    return { jpeg: await jpegBytes(c), w: c.width, h: c.height };
  }

  function drawShare() {
    const screens = venue().objects.filter((o) => o.kind === 'screen' && !o.curve);
    shareBox.replaceChildren(
      heading('Projection outputs'), el('p', { className: 'plan-legend', textContent: 'Gives each projector its own output: the part of the screen it covers, its corners and its edge blends. It replaces the outputs on the Projection page; Undo there brings them back. Straighten the last centimeters on site.' }),
      el('div', { className: 'plan-row' }, ...(screens.length ? screens.map((s) => button('Set up the outputs for ' + s.name, () => toProjection(s.id), { className: 'secondary venue-to-projection' })) : ['Add a flat screen first.'])),
      heading('Read-only page for a client'), el('p', { className: 'plan-legend', textContent: 'One web page file with the layers that show now. The client can turn the room and walk through it but change nothing. Send it as a file or put it on your own site; a password encrypts it.' }),
      el('div', { className: 'plan-row' }, field('Password', password), button('Make the page', () => run('Client page', makeSnapshot), { id: 'venue-snapshot' })),
      heading('Links for a client'), el('p', { className: 'plan-legend', textContent: signedInName() ? 'The same read-only page, kept on this server. Whoever has the link can look without signing in, until the link ends or you switch it off. The password above goes for links too.' : 'On a server where people sign in, a client can open the same page from a link. Here, send the page as a file.' }),
      ...(signedInName() ? [linkBox] : []),
    );
  }
  function toProjection(id) {
    const s = room.objects.find((o) => o.id === id), found = s && M.outputsFor(room, s);
    if (!found?.length) return notify('No projector reaches that screen.');
    const conf = getProjection(), n = found.length, one = conf.outputs[0];
    const plain = { ...one, mesh: null };
    delete plain.meshSize;
    try {
      setProjection({ ...conf, layout: 'custom', custom: { columns: n, rows: 1, count: n }, selected: 0, outputs: found.map((f, i) => ({ ...structuredClone(conf.outputs[i] ? { ...conf.outputs[i], mesh: null } : plain), crop: f.crop, corners: f.corners, feather: f.feather })) });
      notify('Set up ' + n + (n === 1 ? ' output' : ' outputs') + ' on the Projection page.' + (found.some((f) => f.flip) ? ' Switch a projector with a fold mirror to rear projection, so its picture is not reversed.' : ''));
    } catch (e) {
      notify('The outputs could not be set up. ' + e.message);
    }
  }
  // ---- Links that open the plan from this server ----
  const linkBox = el('div', { id: 'venue-links' }), linkFor = el('input', { maxLength: 80, id: 'venue-link-name', placeholder: 'Who it is for' }), linkDays = choose([['7', 'a week'], ['30', 'a month'], ['90', 'three months'], ['0', 'until switched off']], '30', () => {}, { id: 'venue-link-days' });
  const linkList = el('div'), localOnly = /^(localhost|127\.|\[::1\])/.test(location.host), addressOf = (key) => new URL('plan-view.html#' + key, location.href).href;
  linkBox.append(
    el('div', { className: 'plan-row' }, field('Name', linkFor), field('Open for', linkDays), button('Make a link', () => publish(), { id: 'venue-link-make' })),
    ...(localOnly ? [el('p', { className: 'plan-legend', textContent: 'You opened the studio with an address that only works on this computer. Open it by the address your client can reach before you make a link.' })] : []), linkList,
  );
  document.getElementById('venue-share').addEventListener('toggle', (e) => e.target.open && listLinks());
  function publish(old = null) {
    // A locked link stays locked: a forgotten password must not open it to everybody.
    if (old?.locked && !password.value) return notify('This link has a password. Type the one to use in Password first.');
    run('Link', async (tell) => {
      const plan = await sealedPlan(tell);
      tell('sending the plan');
      const { key } = await accountRequest('plans/publish', { plan, ...(old ? { id: old.id } : { name: linkFor.value.trim() || venue().title.client || venue().title.project || 'Plan', days: +linkDays.value }) });
      if (!old) linkFor.value = '';
      await listLinks();
      if (old) notify('“' + old.name + '” shows the plan as it is now.');
      else await copyLink(key);
    });
  }
  async function copyLink(key) {
    try {
      await navigator.clipboard.writeText(addressOf(key));
      notify('The link is copied.');
    } catch {
      notify('The browser did not allow copying. Select the link in the list.');
    }
  }
  async function listLinks() {
    if (!signedInName()) return;
    const day = (t) => new Date(t * 1000).toLocaleDateString(uiLocale());
    try {
      const { links } = await accountRequest('plans');
      linkList.replaceChildren(...links.map((l) => {
        const address = el('input', { readOnly: true, value: addressOf(l.key), onfocus: () => address.select() });
        address.setAttribute('aria-label', 'Link for ' + l.name);
        const facts = [l.over ? 'ended ' + day(l.expires) : l.expires ? 'open until ' + day(l.expires) : 'open until switched off', 'plan of ' + day(l.updated), l.locked && 'with a password', l.views ? 'opened ' + l.views + (l.views === 1 ? ' time' : ' times') + ', last on ' + day(l.seen) : 'not opened yet'].filter(Boolean).join(', ');
        return el('div', { className: 'plan-row venue-link' }, el('strong', { textContent: l.name }), address, button('Copy', () => copyLink(l.key)), button('Send the plan as it is now', () => publish(l)), button('Switch off', async () => {
          try {
            await accountRequest('plans/remove', { id: l.id });
          } catch (e) {
            notify(e.message);
          }
          listLinks();
        }), el('small', { textContent: facts }));
      }));
    } catch (e) {
      linkList.replaceChildren(el('p', { className: 'plan-legend', textContent: e.message }));
    }
  }
  async function makeSnapshot(tell) {
    const sealed = await sealedPlan(tell);
    viewSource ||= await (await fetch(new URL('venue-view.js', import.meta.url))).text();
    download(new Blob([snapshotPage(sealed, viewSource, venue().title.project || 'Plan')], { type: 'text/html' }), fileName('for client.html'));
  }
  async function sealedPlan(tell) {
    tell('drawing the room');
    await breathe();
    const r = M.resolveVenue(venue()), l = M.lightRoom(r, { detail: 0.4 }), ways = ['picture', ...(l.lenses.length ? ['projection', 'lux', 'density'] : []), ...(l.viewer && l.lenses.length ? ['acuity'] : [])];
    const small = el('canvas', { width: 640, height: Math.max(1, Math.round((640 * program.height) / program.width)) });
    small.getContext('2d').drawImage(program, 0, 0, small.width, small.height);
    const person = viewpoints().find((o) => o.kind === 'person');
    return sealRoom({
      title: r.title,
      start: { walk: null, focal: 28, ...standardView(r, 'room') },
      eye: person ? [person.pos[0], person.pos[1] + person.eye, person.pos[2]] : [0, 1.65, 6],
      picture: small.toDataURL('image/jpeg', 0.8),
      plate: r.plate?.src || null,
      modes: ways.map((way) => {
        const v = { ...r, view: { ...r.view, mode: way } };
        return { id: way, name: modeName(way), legend: legendOf(v, l), list: packList(buildList(v, l, { sources: ['program'] })) };
      }),
    }, password.value);
  }

  // ---- Coming and going ----
  function visit() {
    if (!started) {
      started = true;
      try {
        view = createRoomView(canvas);
        steerRoom(canvas, state, draw, { grab });
        canvas.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          view = null;
        });
        canvas.addEventListener('webglcontextrestored', () => {
          view = createRoomView(canvas);
          refresh();
        });
        new ResizeObserver(draw).observe(canvas);
      } catch (e) {
        view = null;
        say(e.message);
      }
      refresh();
      look('room');
    } else if (dirtyLight) refresh();
    draw();
  }
  return {
    visit,
    // Another show was opened: its own history starts here.
    reload() {
      past = [];
      ahead = [];
      selected = '';
      picks = [];
      playing = 0;
      dirtyLight = true;
      refresh();
      if (started && visible()) look('room');
    },
    fromPlan: () => replaceRoom(M.venueFromPlan(getPlan())),
    get dragging() {
      return Boolean(drag);
    },
  };
}
