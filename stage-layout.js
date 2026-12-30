// Live stage layout: show, hide, drag, reorder, resize and collapse the panels, and keep
// named layouts ("Perform", "Compact" and your own). Saved on this computer.
// The Scene workshop and the Cue list use the same thing (page-layouts.js).

import { isFormat } from './legacy-names.js';
import { icon } from './icons.js';
import { helpButton } from './help-line.js';
import { announce } from './announce.js';
import { panelGrip, placeBeside } from './panel-drag.js';
import { bringBack, isPoppedOut, popOut } from './popout.js';

export const LAYOUT_KEY = 'eidolarium.layout.v1';
// [block id, label, selector of the top-level element on the Live stage]
export const BLOCKS = [
  ['monitor', 'Monitor and scene controls', '.workbench'],
  ['scene-params', 'Scene parameters', '#scene-params-host'],
  ['performance', 'Performance (macros, A/B, LFOs, strobe)', '#performance-host'],
  ['play', 'Play by hand', '#play-host'],
  ['clips', 'Clip layers', '#clip-grid-host'],
  ['looks', 'Effect looks', '#fx-looks-host'],
  ['surface', 'Control surface', '#surface-host'],
  ['notes', 'Notes', '#notes-host'],
  ['credits', 'Media credits', '#media-credits-host'],
  ['scopes', 'Video scopes', '#scopes-host'],
  ['multiview', 'Multiview', '#multiview-host'],
  ['time-left', 'Time left', '#time-left-host'],
  ['sent', 'Signals sent', '#sent-host'],
  ['triggers', 'Audio triggers', '#triggers-host'],
  ['now-playing', 'Now playing', '#now-playing-host'],
  ['sequencer', 'Step sequencer', '#seq-host'],
  ['moves', 'Control recorder', '#moves-host'],
  ['overlays', 'Overlays', '#overlays-host'],
  ['captions', 'Captions', '#captions-host'],
  ['karaoke', 'Karaoke', '#karaoke-host'],
  ['sounds', 'Sounds', '#sounds-host'],
  ['guests', 'Audience', '#guests-host'],
  ['paint', 'Touch painting', '#paint-host'],
  ['ai-pictures', 'AI pictures', '#ai-pictures-host'],
  ['ai-video', 'AI video', '#ai-video-host'],
  ['data', 'Live data', '#data-host'],
  ['scripts', 'Scripts', '#scripts-host'],
  ['text', 'Text and lyrics', '#text-overlay-host'],
  ['midi', 'MIDI controller', '#performance-midi'],
  ['preflight', 'Show preflight', 'details.capture-settings:has(#show-preflight-check)'],
  ['recording', 'Program recording', 'details.capture-settings:has(#record-program)'],
  ['library', 'Scene library', 'section.library'],
];
const IDS = BLOCKS.map(([id]) => id);
const idsOf = (spec) => spec.blocks.map(([id]) => id);

// How much of the page a panel takes, in sixths. The monitor always has the
// whole width, and on a narrow page every panel does.
export const FULL_WIDTH = 6;
export const WIDTHS = [[6, 'Full width'], [4, 'Two thirds'], [3, 'Half'], [2, 'One third']];
// Panels that need more room than a third of the page.
const MIN_WIDTH = { clips: 3, performance: 3, play: 3, library: 3, 'ai-video': 3 };
export const widthsFor = (id, spec = STAGE) => (spec.fullWidth.includes(id) ? WIDTHS.slice(0, 1) : WIDTHS.filter(([w]) => w >= (spec.minWidth[id] || 2)));
/** The next width of a panel, from full to its narrowest and round again. */
export function nextWidth(id, width = FULL_WIDTH, spec = STAGE) {
  const steps = widthsFor(id, spec).map(([w]) => w);
  return steps[(steps.indexOf(width) + 1) % steps.length];
}
// Blocks that can move into their own window (popout.js).
export const POP_OUT = ['scene-params', 'surface', 'performance', 'play', 'clips', 'looks', 'notes', 'scopes', 'multiview', 'time-left', 'sent', 'triggers', 'now-playing', 'sequencer', 'moves', 'overlays', 'karaoke', 'sounds', 'guests', 'paint', 'ai-pictures', 'ai-video', 'data', 'scripts', 'text'];

// A title-bar button that moves `el` into its own window and back.
export function popOutButton(el, title, notify = () => {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'icon-button popout-toggle';
  b.innerHTML = icon('external');
  const label = () => (isPoppedOut(el) ? 'Bring ' + title + ' back' : 'Open ' + title + ' in its own window');
  b.title = b.ariaLabel = label();
  b.onclick = () => {
    try {
      if (isPoppedOut(el)) bringBack(el);
      else popOut(el, { title, onChange: () => (b.title = b.ariaLabel = label()) });
    } catch (e) {
      notify(e.message);
    }
  };
  return b;
}
export const PRESET_LAYOUTS = {
  Perform: { order: IDS, hidden: [], collapsed: [] },
  Compact: {
    order: ['monitor', 'scene-params', 'clips', 'performance', 'play', 'library', 'looks', 'surface', 'notes', 'credits', 'scopes', 'multiview', 'time-left', 'sent', 'triggers', 'now-playing', 'sequencer', 'moves', 'overlays', 'karaoke', 'sounds', 'guests', 'paint', 'ai-pictures', 'ai-video', 'data', 'scripts', 'text', 'midi', 'preflight', 'recording'],
    hidden: ['surface', 'notes', 'scopes', 'multiview', 'time-left', 'sent', 'triggers', 'now-playing', 'sequencer', 'moves', 'overlays', 'karaoke', 'sounds', 'guests', 'paint', 'ai-pictures', 'ai-video', 'data', 'scripts', 'text', 'midi', 'preflight', 'recording'],
    collapsed: ['performance', 'play'],
  },
  'Two columns': {
    order: IDS,
    hidden: [],
    collapsed: [],
    widths: Object.fromEntries(IDS.filter((id) => !['monitor', 'scene-params', 'performance', 'play', 'clips', 'library'].includes(id)).map((id) => [id, 3])),
  },
  'Clips first': {
    order: ['monitor', 'clips', 'scene-params', 'library', 'performance', 'play', 'looks', 'surface', 'notes', 'credits', 'scopes', 'multiview', 'time-left', 'sent', 'triggers', 'now-playing', 'sequencer', 'moves', 'overlays', 'karaoke', 'sounds', 'guests', 'paint', 'ai-pictures', 'ai-video', 'data', 'scripts', 'text', 'midi', 'preflight', 'recording'],
    hidden: [],
    collapsed: [],
  },
};

// What a page with movable panels has. `always` can't be hidden, `fullWidth`
// always has the whole width, `keepFolds` remembers which <details> are open.
export const STAGE = {
  page: 'stage',
  key: LAYOUT_KEY,
  ids: '',
  blocks: BLOCKS,
  presets: PRESET_LAYOUTS,
  always: ['monitor'],
  fullWidth: ['monitor'],
  minWidth: MIN_WIDTH,
  popOut: POP_OUT,
  splitter: true,
  keepFolds: true,
};

// Any stored layout is cleaned: unknown ids dropped, missing ones appended, so a
// new panel in a later version still shows up.
export function cleanLayout(layout, spec = STAGE) {
  const ids = idsOf(spec);
  const known = new Set(ids);
  const order = [...new Set((Array.isArray(layout?.order) ? layout.order : []).filter((id) => known.has(id)))];
  for (const id of ids) if (!order.includes(id)) order.push(id);
  const pick = (list) => [...new Set((Array.isArray(list) ? list : []).filter((id) => known.has(id)))];
  const hidden = pick(layout?.hidden).filter((id) => !spec.always.includes(id));
  const out = { order, hidden, collapsed: pick(layout?.collapsed) };
  const w = spec.splitter && cleanInspectorWidth(layout?.inspector);
  if (w) out.inspector = w;
  const widths = {};
  for (const id of ids) {
    const width = layout?.widths?.[id];
    if (width !== FULL_WIDTH && widthsFor(id, spec).some(([x]) => x === width)) widths[id] = width;
  }
  if (Object.keys(widths).length) out.widths = widths;
  return out;
}

// The scene-controls column beside the monitor, set by dragging the splitter.
export const INSPECTOR_MIN = 200;
export const INSPECTOR_MAX = 560;
export function cleanInspectorWidth(w) {
  return Number.isFinite(w) ? Math.round(Math.min(INSPECTOR_MAX, Math.max(INSPECTOR_MIN, w))) : null;
}

// Layouts as a file, to move them to another computer.
export const LAYOUT_FILE_FORMAT = 'eidolarium-layouts';
export function layoutsFile(saved, spec = STAGE) {
  return { format: LAYOUT_FILE_FORMAT, version: 1, page: spec.page, layouts: saved };
}
export function readLayoutsFile(data, spec = STAGE) {
  if (!data || !isFormat(data.format, LAYOUT_FILE_FORMAT) || !data.layouts || typeof data.layouts !== 'object')
    throw new Error('That file is not an Eidolarium layouts file.');
  // Files from before the other pages had layouts are all for the Live stage.
  if ((data.page || 'stage') !== spec.page) throw new Error('Those layouts are for another page of the studio.');
  const out = {};
  for (const [name, layout] of Object.entries(data.layouts)) {
    const n = String(name).trim().slice(0, 32);
    if (n && !spec.presets[n]) out[n] = cleanLayout(layout, spec);
  }
  if (!Object.keys(out).length) throw new Error('That file has no layouts to add.');
  return out;
}
export function moveBlock(layout, id, delta) {
  const order = [...layout.order],
    i = order.indexOf(id),
    j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return layout;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
}
export function readLayouts(storage, spec = STAGE) {
  let data = null;
  try {
    data = JSON.parse(storage.getItem(spec.key) || 'null');
  } catch {}
  const saved = {};
  for (const [name, layout] of Object.entries(data?.saved || {}))
    if (typeof name === 'string' && name.length <= 32 && !spec.presets[name]) saved[name] = cleanLayout(layout, spec);
  return { current: cleanLayout(data?.current || Object.values(spec.presets)[0], spec), saved };
}

// A panel's title bar, on any of the pages.
const BARS = ':is(.panel-title, .ws-inspect-head, .ct-head, .cue-list-head)';

/** `placeBar` puts the Layout button on the page; `after` is the element the panels follow. */
export function mountStageLayout({ page, spec = STAGE, storage = localStorage, notify = () => {}, placeBar = (bar) => page.prepend(bar), after = null }) {
  let { current, saved } = readLayouts(storage, spec);
  const BLOCKS = spec.blocks, PRESET_LAYOUTS = spec.presets;
  const nameOf = (id) => BLOCKS.find(([b]) => b === id)[1];
  const find = (id) => page.querySelector(BLOCKS.find(([b]) => b === id)[2]);
  // Undo goes back to the layout before the last change, and again to undo that.
  let before = null, kept = current;
  const persist = () => {
    if (JSON.stringify(kept) !== JSON.stringify(current)) [before, kept] = [kept, current];
    const undo = menu.querySelector('#' + spec.ids + 'layout-undo');
    if (undo) undo.disabled = !before;
    try {
      storage.setItem(spec.key, JSON.stringify({ current, saved }));
    } catch {}
  };

  // Collapse buttons on panels that have a title bar.
  function collapsible(id) {
    const el = find(id);
    return el?.querySelectorAll(`:scope > .panel > ${BARS}, :scope > ${BARS}`);
  }
  function addCollapseButtons() {
    for (const [id] of BLOCKS) {
      const el = find(id);
      if (!el) continue;
      for (const bar of collapsible(id) || []) {
        if (bar.querySelector('.layout-collapse')) continue;
        const panel = bar.parentElement;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'icon-button layout-collapse';
        b.dataset.block = id;
        b.onclick = () => {
          const set = new Set(current.collapsed);
          if (set.has(id)) set.delete(id);
          else set.add(id);
          current = { ...current, collapsed: [...set] };
          apply();
          persist();
        };
        bar.append(helpButton(nameOf(id), bar), b);
        if (!spec.fullWidth.includes(id)) bar.append(widthButton(id));
        // The monitor and the scene controls move as one, by the grip on the monitor.
        if (panel === el || panel === el.querySelector('.panel')) bar.insertBefore(gripFor(id), bar.querySelector('.panel-help'));
        panel.dataset.layoutPanel = id;
        if (spec.popOut.includes(id)) bar.append(popOutButton(el, BLOCKS.find(([x]) => x === id)[1], notify));
      }
      const summary = el.tagName === 'DETAILS' && el.querySelector(':scope > summary');
      if (summary && !summary.querySelector('.panel-grip')) summary.append(gripFor(id));
      // A <details> block collapses by itself; keep its open state in the layout.
      if (spec.keepFolds && el.tagName === 'DETAILS' && !el.dataset.layoutWatched) {
        el.dataset.layoutWatched = 'true';
        el.addEventListener('toggle', () => {
          const set = new Set(current.collapsed);
          if (el.open) set.delete(id);
          else set.add(id);
          current = { ...current, collapsed: [...set] };
          persist();
        });
      }
    }
  }
  const onShow = () =>
    current.order
      .filter((id) => !current.hidden.includes(id))
      .map((id) => ({ id, el: find(id) }))
      .filter(({ el }) => el?.getClientRects().length);
  function gripFor(id) {
    return panelGrip({
      id,
      name: nameOf(id),
      page,
      panels: onShow,
      drop: (_, target, side) => {
        const order = placeBeside(current.order, id, target, side);
        if (order === current.order) return;
        current = { ...current, order };
        apply();
        persist();
        announce(nameOf(id) + ' moved ' + side + ' ' + nameOf(target));
      },
      // Past the panels that are hidden or empty, so every press is seen to do something.
      step: (_, delta) => {
        const shown = onShow().map((p) => p.id), i = shown.indexOf(id), target = shown[i + delta];
        if (i < 0 || !target) return announce(nameOf(id) + ' is already ' + (delta < 0 ? 'first' : 'last'));
        current = { ...current, order: placeBeside(current.order, id, target, delta < 0 ? 'before' : 'after') };
        apply();
        persist();
        find(id).scrollIntoView({ block: 'nearest' });
        announce(nameOf(id) + ' moved ' + (delta < 0 ? 'before ' : 'after ') + nameOf(target));
      },
    });
  }
  // The width button on a title bar steps through the widths.
  function widthButton(id) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-button layout-width';
    b.dataset.widthFor = id;
    b.innerHTML = icon('width');
    b.onclick = () => setPanelWidth(id, nextWidth(id, current.widths?.[id], spec));
    return b;
  }
  function setPanelWidth(id, width) {
    current = cleanLayout({ ...current, widths: { ...current.widths, [id]: width } }, spec);
    apply();
    persist();
    announce(nameOf(id) + ': ' + WIDTHS.find(([w]) => w === width)[1].toLowerCase());
  }
  // A splitter between the monitor and the scene controls.
  const splitter = document.createElement('div');
  splitter.className = 'workbench-splitter';
  if (spec.splitter) splitter.id = 'workbench-splitter';
  splitter.tabIndex = 0;
  splitter.setAttribute('role', 'separator');
  splitter.setAttribute('aria-orientation', 'vertical');
  splitter.setAttribute('aria-label', 'Scene controls width');
  splitter.setAttribute('aria-valuemin', String(INSPECTOR_MIN));
  splitter.setAttribute('aria-valuemax', String(INSPECTOR_MAX));
  splitter.title = 'Drag to resize the scene controls. Double-click to reset.';
  const bench = () => find('monitor');
  function setWidth(w, save = true) {
    const width = cleanInspectorWidth(w);
    current = { ...current };
    if (width) current.inspector = width;
    else delete current.inspector;
    placeSplitter();
    if (save) {
      persist();
      renderPick();
    }
  }
  function placeSplitter() {
    if (!spec.splitter) return;
    const wb = bench();
    if (!wb) return;
    if (splitter.parentElement !== wb) wb.append(splitter);
    if (current.inspector) wb.style.setProperty('--inspector-width', current.inspector + 'px');
    else wb.style.removeProperty('--inspector-width');
    const side = wb.children[1];
    const shown = side && getComputedStyle(wb).gridTemplateColumns.split(' ').length > 1;
    splitter.hidden = !shown;
    if (!shown) return;
    const now = Math.round(side.getBoundingClientRect().width);
    splitter.setAttribute('aria-valuenow', String(now));
    splitter.style.left = side.offsetLeft - 11 + 'px';
  }
  splitter.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    splitter.setPointerCapture?.(e.pointerId);
    const wb = bench();
    const right = wb.getBoundingClientRect().right;
    const zoom = Number(document.documentElement.dataset.uiScale) || 1;
    const moveTo = (ev) => setWidth((right - ev.clientX) / zoom - 0, false);
    const up = () => {
      splitter.removeEventListener('pointermove', moveTo);
      splitter.removeEventListener('pointerup', up);
      splitter.removeEventListener('pointercancel', up);
      persist();
      renderPick();
    };
    splitter.addEventListener('pointermove', moveTo);
    splitter.addEventListener('pointerup', up);
    splitter.addEventListener('pointercancel', up);
  });
  splitter.addEventListener('dblclick', () => setWidth(null));
  splitter.addEventListener('keydown', (e) => {
    const now = Number(splitter.getAttribute('aria-valuenow')) || 280;
    const step = e.shiftKey ? 40 : 10;
    if (e.key === 'ArrowLeft') setWidth(now + step);
    else if (e.key === 'ArrowRight') setWidth(now - step);
    else if (e.key === 'Home') setWidth(INSPECTOR_MAX);
    else if (e.key === 'End') setWidth(INSPECTOR_MIN);
    else if (e.key === 'Enter' || e.key === 'Delete') setWidth(null);
    else return;
    e.preventDefault();
  });
  window.addEventListener('resize', () => placeSplitter());
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => placeSplitter()).observe(page);

  function apply() {
    addCollapseButtons();
    placeSplitter();
    // Reorder in place: append each block after the layout bar, in order.
    let anchor = after;
    for (const id of current.order) {
      const el = find(id);
      if (!el) continue;
      // One that is in place is left alone: moving it would drop the focus and the scroll position.
      if (!anchor) {
        if (page.firstElementChild !== el) page.prepend(el);
      } else if (anchor.nextElementSibling !== el) anchor.after(el);
      anchor = el;
      el.classList.toggle('layout-hidden', current.hidden.includes(id));
      const width = current.widths?.[id] || FULL_WIDTH;
      if (width === FULL_WIDTH) delete el.dataset.width;
      else el.dataset.width = width;
      const widthOf = el.querySelector('.layout-width');
      if (widthOf) widthOf.title = widthOf.ariaLabel = 'Width of ' + nameOf(id) + ': ' + WIDTHS.find(([w]) => w === width)[1].toLowerCase();
      const collapsed = current.collapsed.includes(id);
      if (spec.keepFolds && el.tagName === 'DETAILS') {
        if (collapsed && el.open) el.open = false;
      }
      for (const panel of el.matches('[data-layout-panel]') ? [el] : el.querySelectorAll('[data-layout-panel]')) {
        panel.classList.toggle('layout-collapsed', collapsed);
        const b = panel.querySelector('.layout-collapse');
        if (b) {
          b.innerHTML = icon(collapsed ? 'right' : 'down');
          b.title = b.ariaLabel = (collapsed ? 'Expand ' : 'Collapse ') + BLOCKS.find(([x]) => x === id)[1];
          b.setAttribute('aria-expanded', String(!collapsed));
        }
      }
    }
    page.classList.toggle('panel-grid', !!current.widths);
    renderMenu();
  }

  // The Layout bar and its menu.
  const bar = document.createElement('div');
  bar.className = 'stage-layout-bar';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'secondary';
  toggle.id = spec.ids + 'layout-toggle';
  toggle.textContent = 'Layout';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', spec.ids + 'layout-menu');
  const pick = document.createElement('select');
  pick.id = spec.ids + 'layout-pick';
  pick.setAttribute('aria-label', 'Saved layout');
  const menu = document.createElement('div');
  menu.className = 'layout-menu';
  menu.id = spec.ids + 'layout-menu';
  menu.hidden = true;
  bar.append(toggle, pick, menu);
  placeBar(bar);
  if (!after && bar.parentElement === page) after = bar;
  toggle.onclick = () => {
    menu.hidden = !menu.hidden;
    toggle.setAttribute('aria-expanded', String(!menu.hidden));
    renderMenu();
  };
  pick.onchange = () => use(pick.value);
  function use(name) {
    const layout = PRESET_LAYOUTS[name] || saved[name];
    if (!layout) return;
    current = cleanLayout(layout, spec);
    apply();
    persist();
    notify('Layout: ' + name + '.');
  }
  function renderPick() {
    const names = [...Object.keys(PRESET_LAYOUTS), ...Object.keys(saved)];
    const same = names.find((n) => JSON.stringify(cleanLayout(PRESET_LAYOUTS[n] || saved[n], spec)) === JSON.stringify(current));
    pick.replaceChildren(
      ...(same ? [] : [new Option('Custom', '')]),
      ...names.map((n) => new Option(n + (saved[n] ? ' (yours)' : ''), n)),
    );
    pick.value = same || '';
  }
  function renderMenu() {
    renderPick();
    // The list exists only while the menu is open, so its panel names never
    // duplicate the panels' own titles on the page.
    if (menu.hidden) return menu.replaceChildren();
    const rows = current.order.map((id, i) => {
      const [, label] = BLOCKS.find(([x]) => x === id);
      const row = document.createElement('div');
      row.className = 'layout-row';
      const show = document.createElement('input');
      show.type = 'checkbox';
      show.id = spec.ids + 'layout-show-' + id;
      show.checked = !current.hidden.includes(id);
      show.disabled = spec.always.includes(id);
      show.dataset.noHistory = 'true';
      show.onchange = () => {
        const set = new Set(current.hidden);
        if (show.checked) set.delete(id);
        else set.add(id);
        current = { ...current, hidden: [...set] };
        apply();
        persist();
      };
      const name = document.createElement('label');
      name.htmlFor = show.id;
      name.textContent = label;
      const up = arrow('↑', 'Move ' + label + ' up', i === 0, () => move(id, -1));
      const down = arrow('↓', 'Move ' + label + ' down', i === current.order.length - 1, () => move(id, 1));
      const width = document.createElement('select');
      width.className = 'layout-width-pick';
      width.id = spec.ids + 'layout-width-' + id;
      width.dataset.noHistory = 'true';
      width.setAttribute('aria-label', 'Width of ' + label);
      width.append(...widthsFor(id, spec).map(([w, text]) => new Option(text, w)));
      width.value = String(current.widths?.[id] || FULL_WIDTH);
      width.disabled = spec.fullWidth.includes(id);
      width.onchange = () => {
        setPanelWidth(id, Number(width.value));
        menu.querySelector('#' + spec.ids + 'layout-width-' + id)?.focus();
      };
      row.append(show, name, width, up, down);
      return row;
    });
    const save = document.createElement('div');
    save.className = 'layout-row layout-save';
    const nameInput = document.createElement('input');
    nameInput.id = spec.ids + 'layout-name';
    nameInput.maxLength = 32;
    nameInput.placeholder = 'Layout name';
    nameInput.setAttribute('aria-label', 'Name for this layout');
    const saveBtn = arrow('Save', 'Save this layout under the name', false, () => {
      const n = nameInput.value.trim();
      if (!n) return notify('Type a name for the layout.');
      if (PRESET_LAYOUTS[n]) return notify('“' + n + '” is a built-in layout; choose another name.');
      saved = { ...saved, [n]: current };
      persist();
      renderMenu();
      notify('Layout “' + n + '” saved.');
    });
    saveBtn.className = 'secondary';
    const del = arrow('Delete', 'Delete the selected saved layout', !saved[pick.value], () => {
      const n = pick.value;
      const { [n]: _gone, ...rest } = saved;
      saved = rest;
      persist();
      renderMenu();
      notify('Layout “' + n + '” deleted.');
    });
    del.className = 'secondary';
    save.append(nameInput, saveBtn, del);
    const files = document.createElement('div');
    files.className = 'layout-row layout-files';
    const exportBtn = arrow('Export', 'Save your layouts as a file', !Object.keys(saved).length, () => {
      const blob = new Blob([JSON.stringify(layoutsFile(saved, spec), null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'eidolarium-' + (spec.page === 'stage' ? '' : spec.page + '-') + 'layouts.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    exportBtn.className = 'secondary';
    exportBtn.id = spec.ids + 'layout-export';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.id = spec.ids + 'layout-import-file';
    file.onchange = async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      try {
        const added = readLayoutsFile(JSON.parse(await f.text()), spec);
        saved = { ...saved, ...added };
        persist();
        renderMenu();
        notify('Added ' + Object.keys(added).length + ' layout' + (Object.keys(added).length === 1 ? '' : 's') + ': ' + Object.keys(added).join(', ') + '.');
      } catch (e) {
        notify(e instanceof SyntaxError ? 'That file is not an Eidolarium layouts file.' : e.message);
      }
    };
    const importBtn = arrow('Import…', 'Add layouts from a file', false, () => file.click());
    importBtn.className = 'secondary';
    importBtn.id = spec.ids + 'layout-import';
    const undoBtn = arrow('Undo', 'Undo the last layout change', !before, () => {
      current = before;
      apply();
      persist();
      menu.querySelector('#' + spec.ids + 'layout-undo')?.focus();
      announce('Layout change undone');
    });
    undoBtn.className = 'secondary';
    undoBtn.id = spec.ids + 'layout-undo';
    files.append(undoBtn, exportBtn, importBtn, file);
    menu.replaceChildren(...rows, save, files);
  }
  function arrow(text, label, disabled, run) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-button';
    b.textContent = text;
    b.title = b.ariaLabel = label;
    b.disabled = disabled;
    b.onclick = run;
    return b;
  }
  function move(id, delta) {
    current = moveBlock(current, id, delta);
    apply();
    persist();
    menu.querySelector('#' + spec.ids + 'layout-show-' + id)?.focus();
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      menu.hidden = true;
      menu.replaceChildren();
      toggle.setAttribute('aria-expanded', 'false');
      toggle.focus();
    }
  });
  // Panels mounted later (performance, clips, looks) get their buttons then.
  new MutationObserver(() => {
    if (BLOCKS.some(([id]) => find(id) && !find(id).dataset.layoutSeen)) {
      for (const [id] of BLOCKS) if (find(id)) find(id).dataset.layoutSeen = 'true';
      apply();
    }
  }).observe(page, { childList: true, subtree: true });
  apply();
  return {
    get layout() {
      return current;
    },
    apply,
    page: spec.page,
    names: () => [...Object.keys(PRESET_LAYOUTS), ...Object.keys(saved)],
    use,
    /** Brings back the panel that `el` is in, if it is hidden or folded. */
    reveal(el) {
      const id = current.order.find((x) => find(x)?.contains(el));
      if (!id || !(current.hidden.includes(id) || current.collapsed.includes(id))) return;
      current = { ...current, hidden: current.hidden.filter((x) => x !== id), collapsed: current.collapsed.filter((x) => x !== id) };
      apply();
      persist();
    },
  };
}
