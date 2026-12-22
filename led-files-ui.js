// LED positions from a camera, pixel maps, and GIF files for LED matrices.
import { captureMap, pixelMapCsv, readPixelMap, toPicture } from './led-map.js';
import { createGif } from './gif.js';
import { MAX_STRIP, pixelPlaces, pixelSize } from './dmx.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const button = (label, id) => el('button', { type: 'button', className: 'secondary', id, textContent: label });
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** `getStrip()` is the selected strip or null, `place(patch)` changes it, `light(colours or null)` shows
 *  test colours on it, and `canSend()` says why it cannot be lit, or ''. */
export function mountLedFiles(host, { getStrip, place, light, canSend, program, download, notify }) {
  const box = el('details', { className: 'cx-extra', id: 'led-files' }, el('summary', { textContent: 'LED positions and matrix files' }));
  const strip = () => {
    const s = getStrip();
    if (!s) notify('Choose an LED strip in the list first.');
    return s;
  };

  // Camera
  const fit = el('select');
  fit.append(new Option('Whole picture, keep the shape', 'shape'), new Option('Whole picture, stretched', 'fill'), new Option('The camera’s view is the picture', 'view'));
  const mirror = el('input', { type: 'checkbox' });
  const level = el('input', { type: 'number', min: 5, max: 100, value: 60 });
  const settle = el('input', { type: 'number', min: 100, max: 2000, step: 50, value: 300 });
  const go = button('Find LEDs with a camera', 'led-map-start');
  const view = el('canvas', { className: 'cx-monitor', hidden: true, id: 'led-map-view' });
  const status = el('p', { className: 'cx-note', id: 'led-map-status', textContent: 'Fix a camera so it sees every LED, darken the room, and choose the strip in the list. The LEDs blink for a few seconds while the camera watches.' });
  status.setAttribute('role', 'status');
  let running = false,
    stop = false;
  go.onclick = async () => {
    if (running) return (stop = true);
    const s = strip();
    if (!s) return;
    const why = canSend();
    if (why) return notify(why);
    if (!navigator.mediaDevices?.getUserMedia) return notify('This browser cannot use a camera here. Open the studio over https or on this computer.');
    running = true;
    stop = false;
    go.textContent = 'Stop';
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const video = el('video', { muted: true, playsInline: true, srcObject: stream });
      await video.play();
      await sleep(500);
      const width = Math.min(960, video.videoWidth),
        height = Math.round((width * video.videoHeight) / video.videoWidth);
      Object.assign(view, { width, height, hidden: false });
      const g = view.getContext('2d', { willReadFrequently: true });
      const got = await captureMap({
        count: s.count,
        level: (level.valueAsNumber || 60) * 2.55,
        settle: Math.max(100, settle.valueAsNumber || 300),
        show: light,
        cancelled: () => stop || getStrip() !== s,
        onStep: (k, n) => (status.textContent = 'Step ' + (k + 1) + ' of ' + n + '…'),
        grab: () => {
          g.drawImage(video, 0, 0, width, height);
          return g.getImageData(0, 0, width, height);
        },
      });
      if (!got) {
        status.textContent = 'Stopped. Nothing was changed.';
        return;
      }
      const seen = got.found.filter(Boolean).length;
      g.fillStyle = '#e2b07c';
      for (const p of got.found) if (p) g.fillRect(p[0] - 2, p[1] - 2, 4, 4);
      const points = seen >= Math.max(2, s.count / 2) && toPicture(got.found, got.width, got.height, { fit: fit.value, mirror: mirror.checked, aspect: program.width / program.height });
      if (!points) {
        status.textContent = 'Only ' + seen + ' of ' + s.count + ' LEDs were found, so nothing was changed. Darken the room, lower the brightness if the LEDs glare, or give the camera longer for each step.';
        return;
      }
      place({ layout: 'points', points });
      status.textContent = 'Found ' + seen + ' of ' + s.count + ' LEDs.' + (seen < s.count ? ' The others were placed between their neighbours.' : '');
    } catch (e) {
      status.textContent = e?.name === 'NotAllowedError' ? 'The camera was not allowed. Allow it in the browser’s site settings.' : 'The LEDs could not be found: ' + (e?.message || e);
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
      running = false;
      go.textContent = 'Find LEDs with a camera';
    }
  };

  // Pixel maps
  const file = el('input', { type: 'file', accept: '.csv,.txt,.tsv', hidden: true, id: 'pixel-map-file' });
  const read = button('Load pixel map (CSV)', 'pixel-map-load');
  read.onclick = () => strip() && file.click();
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    const s = f && strip();
    if (!s) return;
    try {
      const points = readPixelMap(await f.text());
      if (points.length > MAX_STRIP) throw new Error('This map has ' + points.length + ' pixels. A strip holds ' + MAX_STRIP + ': split it over several strips.');
      place({ layout: 'points', points, count: points.length });
      status.textContent = 'The strip now has ' + points.length + ' pixels at the places in the file.';
    } catch (e) {
      notify(e.message);
    }
  };
  const write = button('Save pixel map (CSV)', 'pixel-map-save');
  write.onclick = () => {
    const s = strip();
    if (s) download(new Blob([pixelMapCsv(s, pixelPlaces(s, program.width / program.height), pixelSize(s))], { type: 'text/csv' }), s.name + ' pixel map.csv');
  };

  // GIF
  const w = el('input', { type: 'number', min: 4, max: 256, value: 32 }),
    h = el('input', { type: 'number', min: 4, max: 256, value: 32 }),
    seconds = el('input', { type: 'number', min: 1, max: 20, value: 5 });
  const gif = button('Record GIF', 'gif-record');
  gif.onclick = async () => {
    if (![w, h, seconds].every((i) => i.reportValidity())) return;
    gif.disabled = true;
    try {
      const width = w.valueAsNumber,
        height = h.valueAsNumber,
        delay = 6,
        frames = Math.round((seconds.valueAsNumber * 100) / delay);
      const c = el('canvas', { width, height });
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      const out = createGif(width, height);
      const start = performance.now();
      for (let k = 0; k < frames; k++) {
        await sleep(Math.max(0, start + k * delay * 10 - performance.now()));
        // Covers the matrix, cutting off what does not fit its shape.
        const scale = Math.max(width / program.width, height / program.height);
        g.drawImage(program, (width - program.width * scale) / 2, (height - program.height * scale) / 2, program.width * scale, program.height * scale);
        out.frame(g.getImageData(0, 0, width, height).data, delay);
        gif.textContent = 'Recording ' + Math.round((100 * (k + 1)) / frames) + '%';
      }
      download(out.blob(), 'eidolarium ' + width + 'x' + height + '.gif');
    } catch (e) {
      notify('The GIF could not be made: ' + e.message);
    }
    gif.disabled = false;
    gif.textContent = 'Record GIF';
  };
  box.append(
    el('div', { className: 'cx-toolbar' }, field('Fit', fit), field('LED brightness %', level), field('Time per step, ms', settle), field('Mirror', mirror), go),
    status,
    view,
    el('div', { className: 'cx-toolbar' }, read, write, file),
    el('p', { className: 'cx-note', textContent: 'A GIF of the picture for WLED’s 2D matrices and other panels that play files.' }),
    el('div', { className: 'cx-toolbar' }, field('Width', w), field('Height', h), field('Seconds', seconds), gif),
  );
  host.append(box);
  return {
    get running() {
      return running;
    },
  };
}
