// "Screens found by a photo" on the Projection page (screen-photo.js has the sums).
import { MOST_SCREENS, placeScreens, seenScreens, shareOut } from './screen-photo.js';

const LARGEST = 2200; // pixels looked at along the longer side
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const listed = (numbers) => numbers.map((n) => n + 1).join(', ').replace(/, (\d+)$/, ' and $1');

export function mountScreenPhoto(host, { count, picture, show, apply, onStatus = () => {}, media = globalThis.navigator?.mediaDevices }) {
  const box = document.createElement('details');
  box.className = 'mp-autocal mp-screens';
  box.innerHTML = `<summary>Find screens by a photo</summary>
    <p class="mp-autocal-hint">For a group of laptops, tablets, monitors or TVs, however they stand. Choose a layout with one output for each screen and open every output full screen, in windows or on receivers. Show the marks, take one photo of all screens and open it here: each screen gets its own part of the picture.</p>
    <div class="mp-autocal-row"><button type="button" data-find="marks" aria-pressed="false">Show the marks</button>
    <button type="button" data-find="photo">Open the photo…</button><button type="button" data-find="camera">Look with a camera</button>
    <input type="file" data-find="file" accept="image/*" hidden></div>
    <p class="mp-autocal-status" data-find="status" role="status"></p>
    <div class="mp-autocal-view" data-find="view" hidden><canvas width="640" height="360" aria-label="Where the screens lie on the picture"></canvas></div>
    <div class="mp-autocal-row" data-find="finish" hidden><button type="button" data-find="apply">Give each screen its part</button></div>`;
  host.append(box);
  const get = (k) => box.querySelector('[data-find="' + k + '"]'),
    canvas = box.querySelector('canvas'),
    status = (text) => (get('status').textContent = text);
  let marks = false,
    parts = null,
    looking = null;
  function setMarks(on) {
    marks = on;
    get('marks').setAttribute('aria-pressed', String(on));
    get('marks').textContent = on ? 'Hide the marks' : 'Show the marks';
    show(on);
  }
  const shape = () => {
    const p = picture(),
      w = p?.videoWidth || p?.width || 16,
      h = p?.videoHeight || p?.height || 9;
    return w / h;
  };
  function draw() {
    const g = canvas.getContext('2d'),
      p = picture();
    canvas.height = Math.round(canvas.width / shape());
    g.fillStyle = '#111';
    g.fillRect(0, 0, canvas.width, canvas.height);
    if (p?.width || p?.videoWidth) {
      g.globalAlpha = 0.6;
      g.drawImage(p, 0, 0, canvas.width, canvas.height);
      g.globalAlpha = 1;
    }
    g.lineWidth = 2;
    g.font = '600 18px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const part of parts) {
      const at = part.corners.map(([x, y]) => [x * canvas.width, y * canvas.height]);
      g.beginPath();
      at.forEach((c) => g.lineTo(...c));
      g.closePath();
      g.fillStyle = 'rgba(0,0,0,.35)';
      g.fill();
      g.strokeStyle = '#fff';
      g.stroke();
      g.fillStyle = '#fff';
      g.fillText(part.n + 1, (at[0][0] + at[2][0]) / 2, (at[0][1] + at[2][1]) / 2);
    }
  }
  // Reads one picture; true once every screen is in it.
  function read(source, width, height) {
    const scale = Math.min(1, LARGEST / Math.max(width, height)),
      c = document.createElement('canvas');
    [c.width, c.height] = [Math.round(width * scale), Math.round(height * scale)];
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, 0, c.width, c.height);
    const all = Math.min(count(), MOST_SCREENS),
      seen = seenScreens(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, all);
    if (parts && looking && seen.length < parts.length) return false;
    const missing = Array.from({ length: all }, (_, n) => n).filter((n) => !seen.some((s) => s.n === n));
    if (!seen.length) {
      parts = null;
      get('view').hidden = get('finish').hidden = true;
      status('No marks were found. Show the marks, make sure both squares of every screen are in the photo, and avoid reflections.');
      return false;
    }
    const { screens, error } = placeScreens(seen);
    parts = shareOut(screens, shape());
    get('view').hidden = get('finish').hidden = false;
    draw();
    status(
      (missing.length ? 'Found ' + (seen.length === 1 ? 'screen ' : 'screens ') + listed(seen.map((s) => s.n)) + '. Not found: ' + listed(missing) + '; ' + (missing.length === 1 ? 'it keeps its' : 'they keep their') + ' part.' : 'Found all ' + all + ' screens.') +
        (error > 0.12 ? ' They don’t seem to face the same way, so the sizes are a guess. A photo from further away helps.' : ''),
    );
    return !missing.length;
  }
  get('marks').onclick = () => setMarks(!marks);
  get('photo').onclick = () => get('file').click();
  get('file').onchange = async () => {
    const [file] = get('file').files;
    get('file').value = '';
    if (!file) return;
    stop();
    status('Looking for the marks…');
    try {
      const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
      await wait(0);
      read(image, image.width, image.height);
      image.close();
    } catch {
      status('The photo could not be opened.');
    }
  };
  function stop() {
    looking?.getTracks().forEach((t) => t.stop());
    looking = null;
    get('camera').textContent = 'Look with a camera';
  }
  get('camera').onclick = async () => {
    if (looking) return stop();
    if (!media?.getUserMedia) return status('This browser cannot use a camera here. Open a photo instead.');
    let stream;
    try {
      stream = await media.getUserMedia({ video: { width: { ideal: 1920 }, facingMode: 'environment' }, audio: false });
    } catch (e) {
      return status('The camera could not be opened: ' + (e.message || e.name) + '.');
    }
    looking = stream;
    parts = null;
    if (!marks) setMarks(true);
    get('camera').textContent = 'Stop looking';
    const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
    await video.play().catch(() => {});
    while (looking === stream) {
      if (video.videoWidth && read(video, video.videoWidth, video.videoHeight)) return stop();
      await wait(400);
    }
  };
  get('apply').onclick = () => {
    if (!parts) return;
    apply(parts.filter((p) => p.n < count()));
    stop();
    setMarks(false);
    status('Every screen that was found shows its own part now. Undo brings back the layout from before.');
    onStatus('The screens in the photo were given their parts of the picture.');
  };
  box.addEventListener('toggle', () => {
    if (box.open) return;
    stop();
    if (marks) setMarks(false);
  });
  return { dispose: stop };
}
