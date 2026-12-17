// Video scopes for the program: luma waveform, vectorscope and RGB histogram,
// read from a small copy of the program a few times a second. Off until you
// turn them on, and paused while the panel is off screen or collapsed.

export const SCOPE_W = 160;
export const SCOPE_H = 90;

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// RGB and luma histograms, 256 bins each, from RGBA pixel data.
export function histogram(data) {
  const r = new Uint32Array(256),
    g = new Uint32Array(256),
    b = new Uint32Array(256),
    l = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    r[data[i]]++;
    g[data[i + 1]]++;
    b[data[i + 2]]++;
    l[Math.round(luma(data[i], data[i + 1], data[i + 2]))]++;
  }
  return { r, g, b, l };
}

// Waveform: for each column, how many pixels sit at each luma level (64 rows).
export function waveform(data, width, height, levels = 64) {
  const out = new Uint16Array(width * levels);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const v = Math.min(levels - 1, Math.floor((luma(data[i], data[i + 1], data[i + 2]) / 256) * levels));
      out[(levels - 1 - v) * width + x]++;
    }
  return out;
}

// Vectorscope: Cb/Cr chroma of each pixel (BT.709), as -0.5 to 0.5 pairs.
export function chroma(r, g, b) {
  const y = luma(r, g, b) / 255;
  return [(b / 255 - y) / 1.8556, (r / 255 - y) / 1.5748];
}

// Clipped share: pixels with any channel at 0 or 255.
export function clipping(data) {
  let low = 0,
    high = 0;
  const n = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const mx = Math.max(data[i], data[i + 1], data[i + 2]);
    const mn = Math.min(data[i], data[i + 1], data[i + 2]);
    if (mx >= 255) high++;
    if (mn <= 0 && mx <= 0) low++;
  }
  return { black: n ? low / n : 0, white: n ? high / n : 0 };
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function mountScopes(host, { source }) {
  const panel = el('section', 'panel scopes-panel');
  panel.id = 'scopes-panel';
  const title = el('div', 'panel-title');
  const h = el('h2', null, 'Video scopes');
  const toggleLabel = el('label', 'scopes-toggle');
  const toggle = el('input');
  toggle.type = 'checkbox';
  toggle.id = 'scopes-on';
  toggleLabel.append(toggle, ' Show');
  title.append(h, toggleLabel);
  const body = el('div', 'scopes-body');
  body.hidden = true;
  const make = (id, label) => {
    const fig = el('figure', 'scope');
    const c = el('canvas');
    c.id = id;
    c.width = 256;
    c.height = 128;
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', label);
    fig.append(c, el('figcaption', null, label));
    body.append(fig);
    return c;
  };
  const wave = make('scope-waveform', 'Waveform (luma)');
  const vector = make('scope-vectorscope', 'Vectorscope');
  const hist = make('scope-histogram', 'Histogram (RGB)');
  vector.width = 128;
  const readout = el('p', 'scopes-readout');
  readout.id = 'scopes-readout';
  readout.setAttribute('aria-live', 'off');
  body.append(readout);
  panel.append(title, body);
  host.append(panel);

  const sample = el('canvas');
  sample.width = SCOPE_W;
  sample.height = SCOPE_H;
  const sctx = sample.getContext('2d', { willReadFrequently: true });
  const tmp = el('canvas');
  tmp.width = SCOPE_W;
  tmp.height = 64;
  let visible = true,
    timer = 0;
  if (typeof IntersectionObserver === 'function')
    new IntersectionObserver((e) => (visible = e.some((x) => x.isIntersecting))).observe(panel);

  function draw() {
    if (!toggle.checked || !visible || panel.closest('.layout-collapsed, .layout-hidden')) return;
    const src = source();
    if (!src?.width) return;
    sctx.drawImage(src, 0, 0, SCOPE_W, SCOPE_H);
    const { data } = sctx.getImageData(0, 0, SCOPE_W, SCOPE_H);
    // Waveform
    const levels = 64;
    const w = waveform(data, SCOPE_W, SCOPE_H, levels);
    const wctx = wave.getContext('2d');
    const img = wctx.createImageData(SCOPE_W, levels);
    for (let i = 0; i < w.length; i++) {
      const v = Math.min(255, w[i] * 40);
      img.data.set([v * 0.5, v, v * 0.6, v ? 255 : 0], i * 4);
    }
    wctx.fillStyle = '#000';
    wctx.fillRect(0, 0, wave.width, wave.height);
    tmp.getContext('2d').putImageData(img, 0, 0);
    wctx.imageSmoothingEnabled = false;
    wctx.drawImage(tmp, 0, 0, wave.width, wave.height);
    // Vectorscope
    const vctx = vector.getContext('2d');
    vctx.fillStyle = '#000';
    vctx.fillRect(0, 0, vector.width, vector.height);
    vctx.strokeStyle = '#444';
    vctx.beginPath();
    vctx.arc(64, 64, 60, 0, Math.PI * 2);
    vctx.stroke();
    for (let i = 0; i < data.length; i += 16) {
      const [cb, cr] = chroma(data[i], data[i + 1], data[i + 2]);
      vctx.fillStyle = 'rgba(' + data[i] + ',' + data[i + 1] + ',' + data[i + 2] + ',0.6)';
      vctx.fillRect(64 + cb * 120, 64 - cr * 120, 1.5, 1.5);
    }
    // Histogram
    const hs = histogram(data);
    const hctx = hist.getContext('2d');
    hctx.fillStyle = '#000';
    hctx.fillRect(0, 0, hist.width, hist.height);
    const peak = Math.max(1, ...hs.r, ...hs.g, ...hs.b);
    hctx.globalCompositeOperation = 'lighter';
    for (const [bins, colour] of [
      [hs.r, '#c33'],
      [hs.g, '#3c3'],
      [hs.b, '#36d'],
    ]) {
      hctx.fillStyle = colour;
      for (let i = 0; i < 256; i++) {
        const bh = (bins[i] / peak) * hist.height;
        hctx.fillRect(i, hist.height - bh, 1, bh);
      }
    }
    hctx.globalCompositeOperation = 'source-over';
    const clip = clipping(data);
    readout.textContent = 'Crushed black ' + Math.round(clip.black * 100) + '% · Clipped highlights ' + Math.round(clip.white * 100) + '%';
  }
  toggle.onchange = () => {
    body.hidden = !toggle.checked;
    clearInterval(timer);
    if (toggle.checked) {
      draw();
      timer = setInterval(draw, 125);
    }
  };
  return { draw };
}
