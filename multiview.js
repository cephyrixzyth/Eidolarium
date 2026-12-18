// Multiview: a grid of small live monitors (program, deck B, each clip layer)
// at a low frame rate of its own, so one glance shows every source. Off until
// shown, and paused while the panel is collapsed, hidden or scrolled away.
// Choose monitors turns it into configurable monitors: add, duplicate or remove
// tiles, pick each tile's source, and a black or checkered background (the
// checker shows where a clip layer is see-through). Kept per computer.

export const MULTIVIEW_RATES = [
  ['5', '5 fps'],
  ['10', '10 fps'],
  ['15', '15 fps'],
];

export const MONITORS_KEY = 'prism-stage.monitors.v1';
export const MONITOR_BACKGROUNDS = [
  ['black', 'Black background'],
  ['checker', 'Checkered background'],
];
export const MAX_MONITORS = 12;

// A saved monitor layout, cleaned: { custom, tiles: [source id], bg }.
export function cleanMonitors(raw) {
  const tiles = Array.isArray(raw?.tiles) ? raw.tiles.filter((t) => typeof t === 'string' && t.length < 64).slice(0, MAX_MONITORS) : [];
  return {
    custom: raw?.custom === true,
    tiles,
    bg: MONITOR_BACKGROUNDS.some(([v]) => v === raw?.bg) ? raw.bg : 'black',
  };
}

// The tiles to draw: every source, or the chosen ones in order (a source can
// appear twice). A chosen source that no longer exists shows as missing.
export function pickMonitors(config, list) {
  if (!config?.custom) return list.map((src) => ({ ...src, key: src.id }));
  const byId = new Map(list.map((src) => [src.id, src]));
  return config.tiles.map((id, i) => ({ ...(byId.get(id) || { id, label: 'Missing source', image: null }), key: id + '#' + i, index: i }));
}

// Where a w×h source sits inside a W×H tile, letterboxed.
export function fitInside(w, h, W, H) {
  if (!w || !h) return [0, 0, W, H];
  const s = Math.min(W / w, H / h);
  const dw = w * s,
    dh = h * s;
  return [(W - dw) / 2, (H - dh) / 2, dw, dh];
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// sources() returns [{ id, label, image }] where image is a canvas or a video
// (or null when the source is idle).
export function mountMultiview(host, { sources, storage = globalThis.localStorage }) {
  let config = cleanMonitors(null);
  try {
    config = cleanMonitors(JSON.parse(storage?.getItem(MONITORS_KEY) || 'null'));
  } catch {
    /* unreadable: defaults */
  }
  const save = () => {
    try {
      storage?.setItem(MONITORS_KEY, JSON.stringify(config));
    } catch {
      /* private mode */
    }
  };
  const panel = el('section', 'panel multiview-panel');
  panel.id = 'multiview-panel';
  const title = el('div', 'panel-title');
  const tools = el('div', 'multiview-tools');
  const showLabel = el('label');
  const show = el('input');
  show.type = 'checkbox';
  show.id = 'multiview-on';
  showLabel.append(show, ' Show');
  const rate = el('select');
  rate.id = 'multiview-rate';
  rate.setAttribute('aria-label', 'Multiview frame rate');
  rate.append(...MULTIVIEW_RATES.map(([v, l]) => new Option(l, v)));
  rate.value = '10';
  const customLabel = el('label');
  const custom = el('input');
  custom.type = 'checkbox';
  custom.id = 'multiview-custom';
  custom.checked = config.custom;
  customLabel.append(custom, ' Choose monitors');
  const add = el('button', 'quiet', '+ Monitor');
  add.type = 'button';
  add.id = 'multiview-add';
  const bg = el('select');
  bg.id = 'multiview-bg';
  bg.setAttribute('aria-label', 'Monitor background');
  bg.append(...MONITOR_BACKGROUNDS.map(([v, l]) => new Option(l, v)));
  bg.value = config.bg;
  tools.append(showLabel, rate, customLabel, add, bg);
  title.append(el('h2', null, 'Multiview'), tools);
  const grid = el('div', 'multiview-grid');
  grid.id = 'multiview-grid';
  grid.hidden = true;
  panel.append(title, grid);
  host.append(panel);

  let visible = true,
    timer = 0;
  if (typeof IntersectionObserver === 'function')
    new IntersectionObserver((e) => (visible = e.some((x) => x.isIntersecting))).observe(panel);
  const tiles = new Map();
  let shownKeys = '';
  function tile(src, list) {
    let t = tiles.get(src.key);
    if (!t) {
      const fig = el('figure', 'multiview-tile');
      const c = el('canvas');
      c.width = 320;
      c.height = 180;
      c.setAttribute('role', 'img');
      const cap = el('figcaption');
      const label = el('span');
      cap.append(label);
      fig.append(c, cap);
      t = { fig, c, cap, label, picker: null };
      if (src.index !== undefined) {
        const k = src.index;
        const picker = el('select');
        picker.id = 'multiview-src-' + (k + 1);
        picker.setAttribute('aria-label', 'Monitor ' + (k + 1) + ' source');
        picker.onchange = () => {
          config.tiles[k] = picker.value;
          changed();
        };
        const dup = el('button', 'quiet', '⧉');
        dup.type = 'button';
        dup.id = 'multiview-dup-' + (k + 1);
        dup.title = 'Duplicate monitor ' + (k + 1);
        dup.setAttribute('aria-label', dup.title);
        dup.disabled = config.tiles.length >= MAX_MONITORS;
        dup.onclick = () => {
          if (config.tiles.length >= MAX_MONITORS) return;
          config.tiles.splice(k + 1, 0, config.tiles[k]);
          changed();
        };
        const del = el('button', 'quiet', '×');
        del.type = 'button';
        del.id = 'multiview-del-' + (k + 1);
        del.title = 'Remove monitor ' + (k + 1);
        del.setAttribute('aria-label', del.title);
        del.onclick = () => {
          config.tiles.splice(k, 1);
          changed();
        };
        cap.append(picker, dup, del);
        t.picker = picker;
      }
      tiles.set(src.key, t);
    }
    t.fig.dataset.source = src.id;
    if (t.picker) {
      const ids = list.map((x) => x.id).join('|');
      if (t.picker.dataset.ids !== ids) {
        t.picker.dataset.ids = ids;
        t.picker.replaceChildren(...list.map((x) => new Option(x.label.split(':')[0], x.id)));
        if (!list.some((x) => x.id === src.id)) t.picker.append(new Option('Missing source', src.id));
      }
      if (t.picker.value !== src.id && document.activeElement !== t.picker) t.picker.value = src.id;
    }
    if (t.label.textContent !== src.label) {
      t.label.textContent = src.label;
      t.c.setAttribute('aria-label', src.label);
    }
    return t;
  }
  function changed() {
    save();
    // Tiles are keyed by position: rebuild them after any layout change.
    tiles.clear();
    shownKeys = '';
    syncTools();
    draw(true);
  }
  function syncTools() {
    add.hidden = bg.hidden = !config.custom;
    grid.classList.toggle('checker', config.bg === 'checker');
  }
  function paint(t, src) {
    const ctx = t.c.getContext('2d');
    ctx.clearRect(0, 0, t.c.width, t.c.height);
    if (config.bg === 'black') {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, t.c.width, t.c.height);
    }
    const img = src.image;
    const w = img?.videoWidth || img?.width,
      h = img?.videoHeight || img?.height;
    t.fig.classList.toggle('idle', !w);
    if (w)
      try {
        ctx.drawImage(img, ...fitInside(w, h, t.c.width, t.c.height));
      } catch {
        /* a video between frames */
      }
  }
  function draw(force = false) {
    if (!show.checked || (!force && !visible) || panel.closest('.layout-collapsed, .layout-hidden')) return;
    const list = sources();
    const shown = pickMonitors(config, list);
    const keys = shown.map((s) => s.key).join('|');
    if (keys !== shownKeys) {
      for (const key of [...tiles.keys()]) if (!shown.some((s) => s.key === key)) tiles.delete(key);
    }
    const figs = shown.map((src) => {
      const t = tile(src, list);
      paint(t, src);
      return t.fig;
    });
    // Re-place tiles only when the set changes, so an open picker keeps focus.
    if (keys !== shownKeys) {
      shownKeys = keys;
      grid.replaceChildren(...figs);
    }
  }
  function restart() {
    clearInterval(timer);
    grid.hidden = !show.checked;
    if (show.checked) {
      draw();
      timer = setInterval(draw, 1000 / Number(rate.value));
    }
  }
  show.onchange = restart;
  rate.onchange = restart;
  custom.onchange = () => {
    config.custom = custom.checked;
    // Start a custom layout from what is shown now.
    if (config.custom && !config.tiles.length) config.tiles = sources().map((s) => s.id);
    changed();
  };
  add.onclick = () => {
    if (config.tiles.length >= MAX_MONITORS) return;
    config.tiles.push('program');
    changed();
  };
  bg.onchange = () => {
    config.bg = bg.value;
    changed();
  };
  syncTools();
  return { draw, config: () => cleanMonitors(config) };
}
