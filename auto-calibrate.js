// Camera auto-calibration on the Projection page. Point a webcam (or a phone
// camera shared as a webcam) at the wall, open the selected output's window on
// the projector, and the studio projects Gray-code stripes, reads them back and
// builds the mesh warp. You then drag four corners on the camera picture to
// where the image should sit, and apply.
import { patternList, drawPattern, luminance, decode, projectorQuad, solveMesh } from './structured-light.js';
import { validMesh, MIN_MESH_NODES, MAX_MESH_NODES } from './projection-advanced.js';

const CAMERA_WIDTH = 640;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function mountAutoCalibration(host, { selected, name, window: windowOf, show, apply, onStatus = () => {}, media = globalThis.navigator?.mediaDevices }) {
  if (!host) return null;
  const box = document.createElement('details');
  box.className = 'mp-autocal';
  box.innerHTML = `<summary>Auto-calibrate with a camera</summary>
    <p class="mp-autocal-hint">Open this output's window on the projector, point a camera at the wall so it sees the whole projected area, and dim the room. The projector shows about 40 stripe patterns; keep the camera still.</p>
    <div class="mp-autocal-row"><label>Camera <select data-cal="camera"><option value="">Default camera</option></select></label>
    <label>Wait per pattern <input data-cal="delay" type="number" min="100" max="2000" step="50" value="400"> ms</label>
    <button type="button" data-cal="start">Start</button><button type="button" data-cal="stop" disabled>Stop</button></div>
    <p class="mp-autocal-status" data-cal="status" role="status"></p>
    <div class="mp-autocal-view" data-cal="view" hidden><canvas data-cal="picture" width="640" height="360" aria-label="What the camera saw; drag the four corners to where the picture should sit"></canvas></div>
    <div class="mp-autocal-row" data-cal="finish" hidden><label>Mesh nodes <select data-cal="nodes"></select></label>
    <button type="button" data-cal="reset-quad" class="secondary">Whole projected area</button>
    <button type="button" data-cal="apply">Apply warp</button></div>`;
  host.append(box);
  const get = (k) => box.querySelector('[data-cal="' + k + '"]');
  const status = (text) => {
    get('status').textContent = text;
  };
  for (let n = MIN_MESH_NODES; n <= Math.min(MAX_MESH_NODES, 12); n++) get('nodes').append(new Option(n + ' × ' + n, n));
  get('nodes').value = '7';

  let running = null,
    result = null; // { dec, width, height, still, quad, output }

  async function listCameras() {
    try {
      const devices = (await media.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const current = get('camera').value;
      get('camera').replaceChildren(
        new Option('Default camera', ''),
        ...devices.map((d, i) => new Option(d.label || 'Camera ' + (i + 1), d.deviceId)),
      );
      get('camera').value = current;
    } catch {}
  }
  box.addEventListener('toggle', () => box.open && listCameras());

  async function start() {
    const index = selected();
    const win = windowOf(index);
    if (!win?.width) return status('Open ' + name(index) + "'s window on the projector first (Open output).");
    if (!media?.getUserMedia) return status('This browser cannot use a camera here. Use the studio over https or on this computer.');
    let stream;
    try {
      stream = await media.getUserMedia({
        video: { deviceId: get('camera').value ? { exact: get('camera').value } : undefined, width: { ideal: 1280 } },
        audio: false,
      });
    } catch (e) {
      return status('The camera could not be opened: ' + (e.message || e.name) + '.');
    }
    listCameras();
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play().catch(() => {});
    for (let i = 0; i < 50 && !video.videoWidth; i++) await wait(50);
    const token = {};
    running = token;
    get('start').disabled = true;
    get('stop').disabled = false;
    get('view').hidden = get('finish').hidden = true;
    const scale = Math.min(1, CAMERA_WIDTH / (video.videoWidth || CAMERA_WIDTH));
    const cw = Math.max(16, Math.round((video.videoWidth || CAMERA_WIDTH) * scale)),
      ch = Math.max(16, Math.round((video.videoHeight || 360) * scale));
    const grab = document.createElement('canvas');
    grab.width = cw;
    grab.height = ch;
    const gctx = grab.getContext('2d', { willReadFrequently: true });
    const pattern = document.createElement('canvas');
    pattern.width = Math.max(1, Math.round(win.width * win.dpr));
    pattern.height = Math.max(1, Math.round(win.height * win.dpr));
    const pctx = pattern.getContext('2d');
    const list = patternList(),
      frames = [];
    const delay = Math.min(2000, Math.max(100, Number(get('delay').value) || 400));
    let still = null;
    try {
      for (let k = 0; k < list.length; k++) {
        if (running !== token) throw new Error('stopped');
        drawPattern(pctx, pattern.width, pattern.height, list[k]);
        show(index, pattern);
        status('Pattern ' + (k + 1) + ' of ' + list.length + '…');
        await wait(delay);
        gctx.drawImage(video, 0, 0, cw, ch);
        const image = gctx.getImageData(0, 0, cw, ch);
        if (k === 0) still = image;
        frames.push(luminance(image.data));
      }
    } catch (e) {
      if (e.message !== 'stopped') status('Calibration stopped: ' + e.message);
      else status('Calibration stopped.');
      return;
    } finally {
      show(index, null);
      stream.getTracks().forEach((t) => t.stop());
      if (running === token) running = null;
      get('start').disabled = false;
      get('stop').disabled = true;
    }
    status('Reading the patterns…');
    await wait(0);
    const dec = decode(frames);
    const quad = projectorQuad(dec, cw, ch);
    if (dec.coverage < 0.01 || !quad) {
      result = null;
      return status(
        "Could not see the projector's patterns. Point the camera at the projected area, dim the room, raise the wait per pattern and try again.",
      );
    }
    result = { dec, width: cw, height: ch, still, quad, defaultQuad: quad.map((p) => [...p]), output: index };
    status(
      'The camera saw the projector on ' +
        Math.round(dec.coverage * 100) +
        '% of its picture. Drag the four corners to where the image should sit, then Apply warp.',
    );
    get('view').hidden = get('finish').hidden = false;
    drawView();
  }

  // The camera picture with the projected area tinted and the four corners.
  const picture = get('picture');
  function drawView() {
    if (!result) return;
    const { width, height, still, dec, quad } = result;
    picture.width = width;
    picture.height = height;
    const ctx = picture.getContext('2d');
    if (still) ctx.putImageData(still, 0, 0);
    const tint = ctx.getImageData(0, 0, width, height);
    for (let i = 0; i < dec.x.length; i++)
      if (!Number.isNaN(dec.x[i])) {
        tint.data[i * 4 + 1] = Math.min(255, tint.data[i * 4 + 1] + 40);
      }
    ctx.putImageData(tint, 0, 0);
    ctx.strokeStyle = '#efbd7d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    quad.forEach(([u, v], k) => (k ? ctx.lineTo(u * width, v * height) : ctx.moveTo(u * width, v * height)));
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#efbd7d';
    for (const [u, v] of quad) ctx.fillRect(u * width - 5, v * height - 5, 10, 10);
  }
  let dragging = -1;
  const at = (e) => {
    const r = picture.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  picture.addEventListener('pointerdown', (e) => {
    if (!result) return;
    const [u, v] = at(e);
    let best = 0.08;
    dragging = -1;
    result.quad.forEach(([qu, qv], k) => {
      const d = Math.hypot(qu - u, qv - v);
      if (d < best) {
        best = d;
        dragging = k;
      }
    });
    if (dragging >= 0) picture.setPointerCapture(e.pointerId);
  });
  picture.addEventListener('pointermove', (e) => {
    if (dragging < 0 || !result) return;
    result.quad[dragging] = at(e);
    drawView();
  });
  picture.addEventListener('pointerup', () => (dragging = -1));

  get('start').onclick = start;
  get('stop').onclick = () => {
    running = null;
  };
  get('reset-quad').onclick = () => {
    if (!result) return;
    result.quad = result.defaultQuad.map((p) => [...p]);
    drawView();
  };
  get('apply').onclick = () => {
    if (!result) return;
    const n = Number(get('nodes').value);
    const { mesh, missing } = solveMesh(result.dec, result.width, result.height, result.quad, n, n);
    if (missing.length)
      return status(
        missing.length +
          ' mesh points fall where the camera did not see the projector. Move the corners inside the tinted area or use fewer nodes.',
      );
    if (!validMesh(mesh, n, n)) return status('That warp would fold over itself. Move the corners so they keep their order.');
    apply(result.output, { mesh, columns: n, rows: n });
    status('Warp applied to ' + name(result.output) + '. Fine-tune it with Mesh warp; Undo reverses it.');
    onStatus('Camera calibration applied to ' + name(result.output) + '.');
  };
  return {
    get busy() {
      return Boolean(running);
    },
  };
}
