// Multiview: a grid of small live monitors (program, deck B, each clip layer)
// at a low frame rate of its own, so one glance shows every source. Off until
// shown, and paused while the panel is collapsed, hidden or scrolled away.

export const MULTIVIEW_RATES = [
  ['5', '5 fps'],
  ['10', '10 fps'],
  ['15', '15 fps'],
];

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
export function mountMultiview(host, { sources }) {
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
  tools.append(showLabel, rate);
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
  function tile(src) {
    let t = tiles.get(src.id);
    if (!t) {
      const fig = el('figure', 'multiview-tile');
      fig.dataset.source = src.id;
      const c = el('canvas');
      c.width = 320;
      c.height = 180;
      c.setAttribute('role', 'img');
      const cap = el('figcaption');
      fig.append(c, cap);
      t = { fig, c, cap };
      tiles.set(src.id, t);
    }
    if (t.cap.textContent !== src.label) {
      t.cap.textContent = src.label;
      t.c.setAttribute('aria-label', src.label);
    }
    return t;
  }
  function draw() {
    if (!show.checked || !visible || panel.closest('.layout-collapsed, .layout-hidden')) return;
    const list = sources();
    const ids = new Set(list.map((s) => s.id));
    for (const id of [...tiles.keys()]) if (!ids.has(id)) tiles.delete(id);
    grid.replaceChildren(
      ...list.map((src) => {
        const t = tile(src);
        const ctx = t.c.getContext('2d');
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, t.c.width, t.c.height);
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
        return t.fig;
      }),
    );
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
  return { draw };
}
