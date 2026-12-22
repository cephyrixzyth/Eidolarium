// The Control surface panel on Live stage: play a page of widgets, or switch to
// Edit to add, move, size and connect them. Pages are saved with the show and
// also open on the phone remote.
import {
  BUTTON_MODES,
  GRID,
  MAX_BARS,
  MAX_PAGES,
  MAX_WIDGETS,
  WIDGETS,
  WIDGET_SIZE,
  cleanWidget,
  freePlace,
  readSurfaceFile,
  slotsOf,
  starterPage,
  surfaceFile,
  validateSurfaces,
} from './control-surface.js';
import { createSurfaceView } from './surface-view.js';

const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children.filter(Boolean));
  return n;
};

/**
 * getSurfaces()/change(next) read and save { pages }; send(command) runs one;
 * choices(kind) lists what a widget can move, kind 'value', 'button' or
 * 'color', as [group, [[address, label]]]; download(name, text) saves a file.
 */
export function mountControlSurface({ host, getSurfaces, change, send, choices, download, notify, confirmed = (q) => window.confirm(q) }) {
  let page = 0,
    chosen = -1,
    editing = false;
  const panel = el('section', { className: 'panel surface-panel', id: 'surface-panel' });
  // Widgets are drawn afresh when a page changes, so undo steps can't name them.
  panel.dataset.noHistory = 'true';
  const button = (id, textContent, title = '') => el('button', { type: 'button', className: 'secondary', id, textContent, title });
  const edit = button('surface-edit', 'Edit');
  edit.setAttribute('aria-pressed', 'false');
  const file = el('input', { type: 'file', id: 'surface-file', accept: '.json,.tosc,application/json', hidden: true, ariaLabel: 'Control surface or TouchOSC file' });
  const load = button('surface-import', 'Import…', 'A control surface saved here, or a TouchOSC .tosc layout');
  const save = button('surface-export', 'Export', 'Save every page as a file');
  const title = el('div', { className: 'panel-title' }, el('h2', { textContent: 'Control surface' }), el('div', { className: 'triggers-tools' }, edit, load, save, file));
  const tabs = el('div', { className: 'cs-tabs', role: 'group', ariaLabel: 'Surface pages' });
  const tools = el('div', { className: 'cs-tools', id: 'surface-tools', hidden: true });
  const stage = el('div', { className: 'cs-stage' });
  const empty = el('div', { className: 'cs-empty' });
  const form = el('div', { className: 'cs-inspector', id: 'surface-inspector', hidden: true });
  panel.append(title, tabs, tools, stage, empty, form);
  host.append(panel);
  const view = createSurfaceView({ host: stage, send });

  const pages = () => getSurfaces().pages;
  const current = () => pages()[page];
  // Changes a copy, then saves and redraws it.
  function update(mutate) {
    const next = structuredClone(getSurfaces());
    mutate(next.pages[page], next);
    change(validateSurfaces(next));
    render();
  }
  const setWidget = (patch) => update((p) => (p.widgets[chosen] = cleanWidget({ ...p.widgets[chosen], ...patch }, p)));

  // ── Adding and removing ──
  const type = el('select', { id: 'surface-type', ariaLabel: 'Widget to add' }, ...WIDGETS.map(([v, label]) => new Option(label, v)));
  const add = button('surface-add', 'Add');
  add.onclick = () => {
    if (current().widgets.length >= MAX_WIDGETS) return notify('A page holds up to ' + MAX_WIDGETS + ' widgets.');
    const [w, h] = WIDGET_SIZE[type.value];
    const to = type.value === 'multi' ? Array.from({ length: 8 }, (_, i) => 'macro:' + i) : [];
    const size = { w: Math.min(w, current().columns), h: Math.min(h, current().rows) };
    chosen = current().widgets.length;
    const label = type.value === 'label' ? 'Text' : '';
    update((p) => p.widgets.push(cleanWidget({ type: type.value, ...size, ...freePlace(p, size.w, size.h), label, to }, p)));
  };
  const name = el('input', { type: 'text', id: 'surface-name', maxLength: 40, ariaLabel: 'Page name' });
  name.onchange = () => update((p) => (p.name = name.value));
  const size = (key, label, max) => {
    const n = el('input', { type: 'number', id: 'surface-' + key, min: key === 'columns' ? 4 : 2, max, step: 1 });
    n.onchange = () => update((p) => (p[key] = n.valueAsNumber));
    return [n, el('label', {}, label, n)];
  };
  const [columns, columnsLabel] = size('columns', 'Columns', 64),
    [rows, rowsLabel] = size('rows', 'Rows', 64);
  const removePage = button('surface-remove-page', 'Remove page');
  removePage.onclick = () => {
    if (current().widgets.length && !confirmed('Remove the page “' + current().name + '” and its ' + current().widgets.length + ' widgets?')) return;
    update((_, all) => all.pages.splice(page, 1));
  };
  tools.append(type, add, el('label', {}, 'Page name', name), columnsLabel, rowsLabel, removePage);
  function addPage(next) {
    if (pages().length >= MAX_PAGES) return notify('A surface has up to ' + MAX_PAGES + ' pages.');
    const all = structuredClone(getSurfaces());
    all.pages.push(next);
    page = all.pages.length - 1;
    chosen = -1;
    change(validateSurfaces(all));
    render();
  }

  // ── Files ──
  load.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      if (f.size > 20e6) throw new Error('The file is too large.');
      let found,
        said = '';
      if (/\.(tosc|touchosc)$/i.test(f.name)) {
        const { importTosc, toscSummary } = await import('./tosc-import.js');
        const r = await importTosc(new Uint8Array(await f.arrayBuffer()));
        found = r.pages;
        said = ' ' + toscSummary(r);
      } else found = readSurfaceFile(await f.text());
      const room = MAX_PAGES - pages().length;
      if (room < 1) throw new Error('The surface already has ' + MAX_PAGES + ' pages. Remove one first.');
      const all = structuredClone(getSurfaces());
      page = all.pages.length;
      chosen = -1;
      all.pages.push(...found.slice(0, room));
      change(validateSurfaces(all));
      render();
      notify('Imported ' + f.name + '.' + said + (found.length > room ? ' ' + (found.length - room) + ' pages did not fit.' : ''));
    } catch (e) {
      notify('Control surface: ' + e.message);
    }
  };
  save.onclick = () => download('control-surface.json', surfaceFile(getSurfaces()));

  // ── Moving and sizing on the grid ──
  edit.onclick = () => {
    editing = !editing;
    chosen = -1;
    if (editing && !pages().length) addPage(starterPage());
    render();
  };
  const place = (w) => `${w.y + 1} / ${w.x + 1} / span ${w.h} / span ${w.w}`;
  view.grid.addEventListener('pointerdown', (e) => {
    if (!editing || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const node = e.target.closest('.cs-widget');
    if (!node) {
      choose(-1);
      return;
    }
    e.preventDefault();
    choose(Number(node.dataset.index));
    node.focus({ preventScroll: true });
    const p = current(),
      start = p.widgets[chosen],
      sizing = !!e.target.closest('.cs-size');
    const box = view.grid.getBoundingClientRect();
    let now = start;
    node.setPointerCapture(e.pointerId);
    const move = (m) => {
      const dx = Math.round(((m.clientX - e.clientX) / box.width) * p.columns),
        dy = Math.round(((m.clientY - e.clientY) / box.height) * p.rows);
      now = sizing
        ? { ...start, w: Math.min(p.columns - start.x, Math.max(1, start.w + dx)), h: Math.min(p.rows - start.y, Math.max(1, start.h + dy)) }
        : { ...start, x: Math.min(p.columns - start.w, Math.max(0, start.x + dx)), y: Math.min(p.rows - start.h, Math.max(0, start.y + dy)) };
      node.style.gridArea = place(now);
    };
    const end = (m) => {
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', end);
      node.removeEventListener('pointercancel', end);
      if (m.type === 'pointercancel') node.style.gridArea = place(start);
      else if (place(now) !== place(start)) setWidget(now);
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', end);
    node.addEventListener('pointercancel', end);
  });
  view.grid.addEventListener('focusin', (e) => {
    const node = editing && e.target.closest('.cs-widget');
    if (node) choose(Number(node.dataset.index));
  });
  view.grid.addEventListener('keydown', (e) => {
    if (!editing || chosen < 0) return;
    const w = current().widgets[chosen];
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) setWidget(e.shiftKey ? { w: w.w + d[0], h: w.h + d[1] } : { x: Math.max(0, w.x + d[0]), y: Math.max(0, w.y + d[1]) });
    else if (e.key === 'Delete' || e.key === 'Backspace') removeWidget();
    else return;
    e.preventDefault();
    e.stopPropagation();
    view.grid.children[chosen]?.focus({ preventScroll: true });
  });
  function removeWidget() {
    const at = chosen;
    chosen = -1;
    update((p) => p.widgets.splice(at, 1));
  }
  function choose(i) {
    if (i === chosen) return;
    chosen = i;
    mark();
    renderInspector();
  }
  function mark() {
    [...view.grid.children].forEach((n, i) => {
      n.classList.toggle('cs-chosen', editing && i === chosen);
      if (!editing) return;
      n.tabIndex = 0;
      n.setAttribute('role', 'group');
      const w = current().widgets[i];
      n.setAttribute('aria-label', WIDGETS.find(([t]) => t === w.type)[1] + (w.label ? ' ' + w.label : '') + ', column ' + (w.x + 1) + ', row ' + (w.y + 1));
      if (!n.querySelector('.cs-size')) n.append(el('span', { className: 'cs-size', ariaHidden: 'true' }));
    });
  }

  // ── What the chosen widget is and moves ──
  function addressPicker(w, slot, label, id) {
    const kind = w.type === 'wheel' ? 'color' : w.type === 'button' ? 'button' : 'value';
    const select = el('select', { id }, new Option('Nothing yet', ''));
    let known = !w.to[slot];
    for (const [group, list] of choices(kind)) {
      if (!list.length) continue;
      const g = el('optgroup', { label: group }, ...list.map(([address, text]) => new Option(text, address)));
      known ||= list.some(([address]) => address === w.to[slot]);
      select.append(g);
    }
    if (!known) select.append(new Option(w.to[slot] + ' (not in this show)', w.to[slot]));
    select.value = w.to[slot];
    select.onchange = () => {
      const patch = { to: w.to.map((a, i) => (i === slot ? select.value : a)) };
      // A widget without a name takes the name of what it moves.
      if (!w.label && w.to.length === 1 && select.value) patch.label = select.selectedOptions[0].text.replace(/^\d+\. /, '');
      setWidget(patch);
    };
    return el('label', {}, label, select);
  }
  function renderInspector() {
    const w = editing ? current()?.widgets[chosen] : null;
    form.hidden = !editing || !current();
    if (!w) return form.replaceChildren(el('p', { className: 'notes-empty', textContent: 'Choose a widget to connect it. Drag it to move it and drag its corner to size it, or use the arrow keys, with Shift to size.' }));
    const label = el('input', { type: 'text', id: 'surface-label', maxLength: 120, value: w.label });
    label.onchange = () => setWidget({ label: label.value });
    const fields = [el('label', { title: w.type === 'label' ? '{scene}, {cue}, {track}, {title}, {artist}, {bpm} and {show} show what is on now' : '' }, w.type === 'label' ? 'Text' : w.type === 'input' ? 'Hint' : 'Name', label)];
    if (w.type === 'multi') {
      const bars = el('input', { type: 'number', id: 'surface-bars', min: 1, max: MAX_BARS, step: 1, value: w.to.length });
      bars.onchange = () => {
        const n = Math.min(MAX_BARS, Math.max(1, bars.valueAsNumber || 1));
        setWidget({ to: Array.from({ length: n }, (_, i) => w.to[i] || '') });
      };
      fields.push(el('label', {}, 'Bars', bars));
    }
    for (let i = 0; i < slotsOf(w); i++)
      fields.push(addressPicker(w, i, w.type === 'xy' ? (i ? 'Up moves' : 'Across moves') : w.type === 'multi' ? 'Bar ' + (i + 1) : w.type === 'button' ? 'Does' : 'Moves', 'surface-to-' + i));
    if (w.type === 'button' && /^(set|macro|param):/.test(w.to[0])) {
      const mode = el('select', { id: 'surface-mode' }, ...BUTTON_MODES.map(([v, t]) => new Option(t, v)));
      mode.value = w.mode;
      mode.onchange = () => setWidget({ mode: mode.value });
      fields.push(el('label', {}, 'Button is', mode));
    }
    if (w.type === 'fader') {
      const across = el('input', { type: 'checkbox', id: 'surface-across', checked: !!w.across });
      across.onchange = () => setWidget({ across: across.checked });
      fields.push(el('label', { className: 'np-check' }, across, ' Sideways'));
    }
    if (!['input', 'wheel'].includes(w.type)) {
      const tint = el('input', { type: 'color', id: 'surface-color', value: w.color || '#e8ba7c' });
      tint.onchange = () => setWidget({ color: tint.value });
      fields.push(el('label', {}, 'Colour', tint));
    }
    const copy = button('surface-copy', 'Duplicate');
    copy.onclick = () => {
      if (current().widgets.length >= MAX_WIDGETS) return notify('A page holds up to ' + MAX_WIDGETS + ' widgets.');
      const next = { ...structuredClone(w), ...freePlace(current(), w.w, w.h) };
      chosen = current().widgets.length;
      update((p) => p.widgets.push(next));
    };
    const remove = button('surface-remove', 'Remove');
    remove.onclick = removeWidget;
    form.replaceChildren(...fields, copy, remove);
  }

  let drawn = '';
  function render() {
    const all = pages();
    page = Math.min(page, Math.max(0, all.length - 1));
    const p = current();
    if (chosen >= (p?.widgets.length || 0)) chosen = -1;
    edit.setAttribute('aria-pressed', String(editing));
    edit.textContent = editing ? 'Done' : 'Edit';
    save.disabled = !all.length;
    tools.hidden = !editing || !p;
    stage.hidden = !p;
    panel.classList.toggle('editing', editing);
    tabs.hidden = !p || (all.length < 2 && !editing);
    tabs.replaceChildren(
      ...all.map((x, i) => {
        const b = el('button', { type: 'button', className: 'secondary', textContent: x.name });
        b.setAttribute('aria-pressed', String(i === page));
        b.onclick = () => {
          page = i;
          chosen = -1;
          render();
        };
        return b;
      }),
    );
    if (editing) {
      const more = el('button', { type: 'button', className: 'secondary', id: 'surface-add-page', textContent: '+ Page' });
      more.onclick = () => addPage({ name: 'Page ' + (all.length + 1), ...GRID, widgets: [] });
      tabs.append(more);
    }
    empty.hidden = !!p;
    if (!p && !empty.children.length) {
      const start = button('surface-start', 'Start with a ready-made page');
      start.onclick = () => addPage(starterPage());
      empty.append(el('p', { className: 'notes-empty', textContent: 'Lay out your own faders, buttons, XY pads and colour wheels. They also open on the phone remote.' }), start);
    }
    if (p && editing) {
      if (document.activeElement !== name) name.value = p.name;
      columns.value = p.columns;
      rows.value = p.rows;
    }
    // The same page again keeps its nodes, so a finger on a fader stays there.
    const key = JSON.stringify([p, editing]);
    if (key !== drawn) {
      drawn = key;
      view.render(p);
      view.editing = editing;
    }
    mark();
    renderInspector();
  }
  render();
  return {
    render,
    // Live values, at most 10 times a second and only while the panel shows.
    paint: (() => {
      let last = 0;
      return (now, state) => {
        if (now - last < 100 || !current() || !panel.offsetParent || panel.closest('.layout-collapsed, .layout-hidden')) return;
        last = now;
        view.update(state());
      };
    })(),
  };
}
