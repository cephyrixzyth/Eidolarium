// A painted mask for one output: a greyscale picture where black hides and
// white shows. It is kept in the show as a small PNG, and can be brought in
// from or sent out to a paint program.
import { MAX_MASK_PICTURE } from './output-depth.js';
import { maskPicture } from './projection-advanced.js';

const W = 640,
  H = 360;
export function createMaskPainter(box, { output, changed, onStatus }) {
  box.innerHTML = `<label>Brush<select data-paint="mode"><option value="hide">Hide</option><option value="show">Show again</option></select></label>
    <label>Size %<input data-paint="size" type="range" min="1" max="50" value="10"></label>
    <label>Soft edge %<input data-paint="soft" type="range" min="0" max="100" value="50"></label>
    <label class="mp-check" title="Cut the mask before the mesh warp, so it bends with the picture"><input type="checkbox" data-paint="follow">Follows the warp</label>
    <button type="button" data-paint="load">Load PNG…</button><button type="button" data-paint="save">Save PNG</button>
    <button type="button" data-paint="invert">Invert</button><button type="button" data-paint="clear">Clear</button>
    <input type="file" data-paint="file" accept="image/*" hidden>`;
  const get = (k) => box.querySelector('[data-paint="' + k + '"]');
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let loaded = null, // the picture the canvas holds
    painting = false;
  function blank() {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
  }
  blank();
  function sync() {
    const o = output();
    get('follow').checked = !!o.maskFollows;
    get('follow').disabled = get('save').disabled = get('invert').disabled = get('clear').disabled = !o.maskPicture;
    if (painting || o.maskPicture === loaded) return;
    loaded = o.maskPicture;
    blank();
    if (!loaded) return;
    const url = loaded;
    const image = new Image();
    image.onload = () => {
      if (loaded === url && !painting) ctx.drawImage(image, 0, 0, W, H);
    };
    image.src = url;
  }
  function commit() {
    const url = canvas.toDataURL('image/png');
    if (url.length > MAX_MASK_PICTURE) {
      onStatus('That mask is too detailed to keep in the show. Use larger, simpler areas.');
      loaded = null;
      sync();
      return;
    }
    loaded = url;
    // Decode first so the output never shows a frame without the mask.
    const o = output();
    const use = () => {
      o.maskPicture = url;
      sync();
      changed();
    };
    if (maskPicture(url, use)) use();
  }
  const size = () => Number(get('size').value) / 100;
  function stroke(a, b) {
    painting = true;
    const r = (size() * W) / 2,
      soft = Number(get('soft').value) / 100,
      shade = get('mode').value === 'hide' ? '0,0,0' : '255,255,255';
    const dx = (b[0] - a[0]) * W,
      dy = (b[1] - a[1]) * H,
      steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, r / 4)));
    for (let i = 0; i <= steps; i++) {
      const x = a[0] * W + (dx * i) / steps,
        y = a[1] * H + (dy * i) / steps;
      const g = ctx.createRadialGradient(x, y, r * (1 - soft), x, y, r);
      g.addColorStop(0, 'rgba(' + shade + ',1)');
      g.addColorStop(1, 'rgba(' + shade + ',0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    onPaint();
  }
  let onPaint = () => {};
  get('follow').onchange = (e) => {
    if (e.target.checked) output().maskFollows = true;
    else delete output().maskFollows;
    changed();
  };
  get('clear').onclick = () => {
    delete output().maskPicture;
    delete output().maskFollows;
    sync();
    changed();
  };
  get('invert').onclick = () => {
    ctx.globalCompositeOperation = 'difference';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    commit();
  };
  get('save').onclick = () => {
    const a = document.createElement('a');
    a.href = output().maskPicture;
    a.download = 'mask.png';
    a.click();
  };
  get('load').onclick = () => get('file').click();
  get('file').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      blank();
      ctx.filter = 'grayscale(1)';
      ctx.drawImage(image, 0, 0, W, H);
      ctx.filter = 'none';
      commit();
    } catch {
      ctx.filter = 'none';
      onStatus('That picture could not be opened as a mask.');
    }
  };
  return {
    sync,
    size,
    stroke,
    finish() {
      painting = false;
      commit();
    },
    // Tints the painted area on the editor while a stroke is under way.
    preview(target, place, w, h) {
      onPaint = () => {
        if (!painting) return;
        target.clearRect(0, 0, w, h);
        const data = ctx.getImageData(0, 0, W, H).data;
        target.fillStyle = 'rgba(224,96,80,.55)';
        for (let y = 4; y < H; y += 8)
          for (let x = 4; x < W; x += 8)
            if (data[(y * W + x) * 4] < 128) {
              const [sx, sy] = place([x / W, y / H]);
              target.fillRect(sx * w - 1.5, sy * h - 1.5, 3, 3);
            }
      };
    },
  };
}
