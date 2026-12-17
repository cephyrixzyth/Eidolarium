// Live stage layout: show, hide, reorder and collapse the panels, and keep
// named layouts ("Perform", "Compact" and your own). Saved on this computer.

export const LAYOUT_KEY = 'prism-stage.layout.v1';
// [block id, label, selector of the top-level element on the Live stage]
export const BLOCKS = [
  ['monitor', 'Monitor and scene controls', '.workbench'],
  ['performance', 'Performance (macros, A/B, LFOs, strobe)', '#performance-host'],
  ['clips', 'Clip layers', '#clip-grid-host'],
  ['looks', 'Effect looks', '#fx-looks-host'],
  ['notes', 'Notes', '#notes-host'],
  ['text', 'Text and lyrics', '#text-overlay-host'],
  ['midi', 'MIDI controller', '#performance-midi'],
  ['preflight', 'Show preflight', 'details.capture-settings:has(#show-preflight-check)'],
  ['recording', 'Program recording', 'details.capture-settings:has(#record-program)'],
  ['library', 'Scene library', 'section.library'],
];
const IDS = BLOCKS.map(([id]) => id);
export const PRESET_LAYOUTS = {
  Perform: { order: IDS, hidden: [], collapsed: [] },
  Compact: {
    order: ['monitor', 'clips', 'performance', 'library', 'looks', 'notes', 'text', 'midi', 'preflight', 'recording'],
    hidden: ['notes', 'text', 'midi', 'preflight', 'recording'],
    collapsed: ['performance'],
  },
  'Clips first': {
    order: ['monitor', 'clips', 'library', 'performance', 'looks', 'notes', 'text', 'midi', 'preflight', 'recording'],
    hidden: [],
    collapsed: [],
  },
};

// Any stored layout is cleaned: unknown ids dropped, missing ones appended, so a
// new panel in a later version still shows up.
export function cleanLayout(layout) {
  const known = new Set(IDS);
  const order = [...new Set((Array.isArray(layout?.order) ? layout.order : []).filter((id) => known.has(id)))];
  for (const id of IDS) if (!order.includes(id)) order.push(id);
  const pick = (list) => [...new Set((Array.isArray(list) ? list : []).filter((id) => known.has(id)))];
  const hidden = pick(layout?.hidden).filter((id) => id !== 'monitor');
  return { order, hidden, collapsed: pick(layout?.collapsed) };
}
export function moveBlock(layout, id, delta) {
  const order = [...layout.order],
    i = order.indexOf(id),
    j = i + delta;
  if (i < 0 || j < 0 || j >= order.length) return layout;
  [order[i], order[j]] = [order[j], order[i]];
  return { ...layout, order };
}
export function readLayouts(storage) {
  let data = null;
  try {
    data = JSON.parse(storage.getItem(LAYOUT_KEY) || 'null');
  } catch {}
  const saved = {};
  for (const [name, layout] of Object.entries(data?.saved || {}))
    if (typeof name === 'string' && name.length <= 32 && !PRESET_LAYOUTS[name]) saved[name] = cleanLayout(layout);
  return { current: cleanLayout(data?.current || PRESET_LAYOUTS.Perform), saved };
}

export function mountStageLayout({ page, storage = localStorage, notify = () => {} }) {
  let { current, saved } = readLayouts(storage);
  const find = (id) => page.querySelector(BLOCKS.find(([b]) => b === id)[2]);
  const persist = () => {
    try {
      storage.setItem(LAYOUT_KEY, JSON.stringify({ current, saved }));
    } catch {}
  };

  // Collapse buttons on panels that have a title bar.
  function collapsible(id) {
    const el = find(id);
    return el?.querySelectorAll(':scope > .panel > .panel-title, :scope.panel > .panel-title, :scope > section.panel > .panel-title');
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
        bar.append(b);
        panel.dataset.layoutPanel = id;
      }
      // A <details> block collapses by itself; keep its open state in the layout.
      if (el.tagName === 'DETAILS' && !el.dataset.layoutWatched) {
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
  function apply() {
    addCollapseButtons();
    // Reorder in place: append each block after the layout bar, in order.
    let anchor = bar;
    for (const id of current.order) {
      const el = find(id);
      if (!el) continue;
      anchor.after(el);
      anchor = el;
      el.classList.toggle('layout-hidden', current.hidden.includes(id));
      const collapsed = current.collapsed.includes(id);
      if (el.tagName === 'DETAILS') {
        if (collapsed && el.open) el.open = false;
      }
      for (const panel of el.matches('[data-layout-panel]') ? [el] : el.querySelectorAll('[data-layout-panel]')) {
        panel.classList.toggle('layout-collapsed', collapsed);
        const b = panel.querySelector('.layout-collapse');
        if (b) {
          b.textContent = collapsed ? '▸' : '▾';
          b.title = b.ariaLabel = (collapsed ? 'Expand ' : 'Collapse ') + BLOCKS.find(([x]) => x === id)[1];
          b.setAttribute('aria-expanded', String(!collapsed));
        }
      }
    }
    renderMenu();
  }

  // The Layout bar and its menu.
  const bar = document.createElement('div');
  bar.className = 'stage-layout-bar';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'secondary';
  toggle.id = 'layout-toggle';
  toggle.textContent = 'Layout';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'layout-menu');
  const pick = document.createElement('select');
  pick.id = 'layout-pick';
  pick.setAttribute('aria-label', 'Saved layout');
  const menu = document.createElement('div');
  menu.className = 'layout-menu';
  menu.id = 'layout-menu';
  menu.hidden = true;
  bar.append(toggle, pick, menu);
  page.prepend(bar);
  toggle.onclick = () => {
    menu.hidden = !menu.hidden;
    toggle.setAttribute('aria-expanded', String(!menu.hidden));
    renderMenu();
  };
  pick.onchange = () => {
    const name = pick.value;
    const layout = PRESET_LAYOUTS[name] || saved[name];
    if (!layout) return;
    current = cleanLayout(layout);
    apply();
    persist();
    notify('Layout: ' + name + '.');
  };
  function renderPick() {
    const names = [...Object.keys(PRESET_LAYOUTS), ...Object.keys(saved)];
    const same = names.find((n) => JSON.stringify(cleanLayout(PRESET_LAYOUTS[n] || saved[n])) === JSON.stringify(current));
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
      show.id = 'layout-show-' + id;
      show.checked = !current.hidden.includes(id);
      show.disabled = id === 'monitor';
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
      row.append(show, name, up, down);
      return row;
    });
    const save = document.createElement('div');
    save.className = 'layout-row layout-save';
    const nameInput = document.createElement('input');
    nameInput.id = 'layout-name';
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
    menu.replaceChildren(...rows, save);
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
    menu.querySelector('#layout-show-' + id)?.focus();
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
  };
}
