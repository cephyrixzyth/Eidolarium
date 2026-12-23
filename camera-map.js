// Map from a camera or photo: the output shows four dots, the picture is lined
// up with them, and shapes in the picture become surfaces in the right place.
// The same lining-up lets surfaces follow markers and people.
import { cameraStatus, enableCamera, keepCamera } from './media-camera.js';
import { project } from './output-depth.js';
import { findDots, findShapes, MARKER_IDS, markerSvg, orderCorners, wand } from './shape-finder.js';
import { cameraMatrix, DOTS } from './surface-tracking.js';
import { newSurface } from './surfaces.js';
import { askModel, modelReady } from './ai-shader.js';
import { photoMessages, readSurfaces } from './photo-map.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LONG = 960; // working size of a picture

export function drawDots(canvas, lit = true) {
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1280, 720);
  if (!lit) return canvas;
  ctx.fillStyle = '#fff';
  DOTS.forEach(([x, y], i) => {
    ctx.beginPath();
    ctx.arc(x * 1280, y * 720, 22, 0, 2 * Math.PI);
    ctx.fill();
    // Numbered towards the middle, for lining a photo up by hand.
    ctx.font = 'bold 40px system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.35;
    ctx.fillText(String(i + 1), x * 1280 + (x < 0.5 ? 60 : -60), y * 720 + (y < 0.5 ? 60 : -60));
    ctx.globalAlpha = 1;
  });
  return canvas;
}

export function mountCameraMap(parent, { output, show, hasWindow, addSurfaces, setDots, onStatus }) {
  const box = document.createElement('details');
  box.className = 'mp-camera-map';
  box.innerHTML = `<summary>Map from a camera or photo</summary>
    <p>Open this output on the projector. It shows four dots; line the picture up with them, then click things in the picture to turn them into surfaces.</p>
    <div class="mp-options-row"><button type="button" data-cm="dots" aria-pressed="false">Show the dots</button><button type="button" data-cm="camera">Take a camera picture</button><button type="button" data-cm="photo">Load a photo…</button>
    <button type="button" data-cm="markers">Print markers…</button><input type="file" accept="image/*" data-cm="file" hidden></div>
    <p data-cm="status" role="status"></p>
    <div data-cm="work" hidden><canvas data-cm="view" aria-label="The picture. Drag the four numbered corners onto the projected dots, then click things to pick them."></canvas>
    <div class="mp-options-row"><button type="button" data-cm="lined">Dots are lined up</button><label>Pick by colour, tolerance<input type="range" data-cm="tolerance" min="2" max="60" value="12"></label>
    <label>Find<select data-cm="mode"><option value="bright">Bright areas</option><option value="dark">Dark areas</option><option value="edges">Areas inside outlines</option></select></label><button type="button" data-cm="find">Find shapes</button>
    <label>Only these<input type="text" data-cm="wish" maxlength="300" placeholder="windows and the door"></label><button type="button" data-cm="ask" title="Sends this picture to the language model in Settings › AI assistants">Ask the AI model</button>
    <button type="button" data-cm="clear">Clear picks</button><button type="button" data-cm="make">Make surfaces</button></div></div>`;
  parent.append(box);
  const get = (k) => box.querySelector('[data-cm="' + k + '"]');
  const view = get('view'),
    ctx = view.getContext('2d');
  const dotsCanvas = document.createElement('canvas');
  let picture = null, // { canvas, data, w, h }
    quad = DOTS.map((p) => [...p]),
    lined = false,
    picks = [],
    drag = -1,
    stream = null,
    release = null;
  const say = (text) => (get('status').textContent = text);
  const dots = (on) => {
    get('dots').setAttribute('aria-pressed', String(on));
    get('dots').textContent = on ? 'Hide the dots' : 'Show the dots';
    show(on ? drawDots(dotsCanvas) : null);
  };
  get('dots').onclick = () => {
    const on = get('dots').getAttribute('aria-pressed') !== 'true';
    if (on && !hasWindow()) return say('Open this output’s window on the projector first.');
    dots(on);
  };
  function take(source, w, h) {
    const k = Math.min(1, LONG / Math.max(w, h)),
      c = document.createElement('canvas');
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(source, 0, 0, c.width, c.height);
    return { canvas: c, data: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
  }
  function open(p) {
    picture = p;
    picks = [];
    get('work').hidden = false;
    view.width = p.w;
    view.height = p.h;
    draw();
  }
  function draw() {
    if (!picture) return;
    ctx.drawImage(picture.canvas, 0, 0);
    const line = (points, colour, fill) => {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x * picture.w, y * picture.h) : ctx.moveTo(x * picture.w, y * picture.h)));
      ctx.closePath();
      ctx.strokeStyle = colour;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
    };
    for (const p of picks) line(p.points, p.on ? '#ffcf8f' : 'rgba(255,255,255,.5)', p.on ? 'rgba(255,190,110,.35)' : '');
    line(quad, lined ? '#7ed87e' : '#78dcff');
    ctx.font = 'bold 15px system-ui,sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    quad.forEach(([x, y], i) => {
      ctx.beginPath();
      ctx.arc(x * picture.w, y * picture.h, 11, 0, 2 * Math.PI);
      ctx.fillStyle = lined ? '#7ed87e' : '#78dcff';
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.fillText(String(i + 1), x * picture.w, y * picture.h);
    });
  }
  function finishLining() {
    setDots(quad.map((p) => [...p]));
    lined = true;
    dots(false);
    draw();
    say('Lined up. Click things in the picture, or find shapes, then make surfaces from them.');
  }
  get('lined').onclick = () => {
    const before = output().cameraDots;
    output().cameraDots = quad;
    const good = !!cameraMatrix(output());
    if (before) output().cameraDots = before;
    else delete output().cameraDots;
    if (!good) return say('Those four corners do not make a usable shape. Put 1 to 4 on the dots in order.');
    finishLining();
  };
  async function frame(video) {
    await new Promise((resolve) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(resolve) : setTimeout(resolve, 100)));
    return take(video, video.videoWidth, video.videoHeight);
  }
  get('camera').onclick = async () => {
    if (!hasWindow()) return say('Open this output’s window on the projector first.');
    get('camera').disabled = true;
    const video = document.createElement('video');
    video.muted = video.playsInline = true;
    try {
      release = keepCamera((s) => (stream = s));
      if (!cameraStatus().stream) await enableCamera();
      if (!stream) throw new Error('The camera is off.');
      video.srcObject = stream;
      await video.play();
      say('Looking for the dots. Keep the camera still.');
      show(drawDots(dotsCanvas, true));
      await wait(700);
      const lit = await frame(video);
      show(drawDots(dotsCanvas, false));
      await wait(700);
      const dark = await frame(video);
      const white = document.createElement('canvas');
      white.width = white.height = 8;
      const w = white.getContext('2d');
      w.fillStyle = '#fff';
      w.fillRect(0, 0, 8, 8);
      show(white);
      await wait(700);
      const bright = await frame(video);
      open(bright);
      const found = findDots(lit.data, dark.data, lit.w, lit.h);
      if (found) {
        quad = found;
        finishLining();
      } else {
        lined = false;
        dots(true);
        say('The four dots were not all seen. Drag 1 to 4 onto them, then choose Dots are lined up.');
        open(lit);
      }
    } catch (error) {
      say(error.message);
    } finally {
      video.srcObject = null;
      release?.();
      release = null;
      if (lined || !picture) show(null);
      get('camera').disabled = false;
    }
  };
  get('photo').onclick = () => get('file').click();
  get('file').onchange = async () => {
    const file = get('file').files[0];
    get('file').value = '';
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      lined = false;
      quad = DOTS.map((p) => [...p]);
      open(take(image, image.width, image.height));
      say('Drag 1 to 4 onto the projected dots in the photo, then choose Dots are lined up.');
    } catch {
      say('That photo could not be opened.');
    }
  };
  const at = (e) => {
    const r = view.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  view.onpointerdown = (e) => {
    if (!picture) return;
    e.preventDefault();
    const [x, y] = at(e),
      r = view.getBoundingClientRect();
    drag = quad.findIndex((q) => Math.hypot((q[0] - x) * r.width, (q[1] - y) * r.height) < 16);
    if (drag >= 0) return view.setPointerCapture(e.pointerId);
    if (!lined) return say('First drag 1 to 4 onto the projected dots, then choose Dots are lined up.');
    // Clicking a pick switches it; anywhere else picks by colour.
    const inside = (points) => {
      let hit = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) if (points[i][1] > y !== points[j][1] > y && x < ((points[j][0] - points[i][0]) * (y - points[i][1])) / (points[j][1] - points[i][1]) + points[i][0]) hit = !hit;
      return hit;
    };
    const old = picks.findLast((p) => inside(p.points));
    if (old) old.on = !old.on;
    else {
      const s = wand(picture.data, picture.w, picture.h, [x, y], Number(get('tolerance').value) / 100);
      if (!s) return say('Nothing clear there. Try a higher tolerance.');
      if (s.share > 0.7) return say('That took in almost the whole picture. Try a lower tolerance.');
      picks.push({ ...s, on: true });
    }
    draw();
  };
  view.onpointermove = (e) => {
    if (drag < 0) return;
    quad[drag] = at(e).map((v) => Math.min(1, Math.max(0, v)));
    lined = false;
    draw();
  };
  view.onpointerup = view.onpointercancel = () => (drag = -1);
  get('find').onclick = () => {
    picks = [...picks.filter((p) => p.on), ...findShapes(picture.data, picture.w, picture.h, { mode: get('mode').value }).map((s) => ({ ...s, on: true }))];
    draw();
    say(picks.length ? picks.length + ' shapes picked. Click one to leave it out.' : 'No separate shapes found. Try another kind, or click things yourself.');
  };
  get('ask').onclick = async () => {
    if (!modelReady()) return say('Choose a language model that can see pictures in Settings › AI assistants first. The launcher has to be running.');
    const asked = picture;
    get('ask').disabled = true;
    say('The model is looking at the picture…');
    try {
      const reply = await askModel(photoMessages(asked.canvas.toDataURL('image/jpeg', 0.8), get('wish').value));
      if (picture !== asked) return;
      if (!reply?.ok) throw new Error(reply?.error || 'The model server did not answer.');
      const found = readSurfaces(reply.text);
      picks = [...picks.filter((p) => p.on), ...found.map((s) => ({ ...s, on: true }))];
      draw();
      say(found.length ? found.length + ' suggested: ' + found.map((s) => s.name || 'no name').join(', ') + '. Click one to leave it out.' : 'The model found nothing to map.');
    } catch (error) {
      say(error.message);
    } finally {
      get('ask').disabled = false;
    }
  };
  get('clear').onclick = () => {
    picks = [];
    draw();
  };
  get('make').onclick = () => {
    const m = cameraMatrix(output());
    if (!lined || !m) return say('Line the picture up with the dots first.');
    const chosen = picks.filter((p) => p.on);
    const made = chosen.flatMap((p, i) => {
      const points = p.points.map((q) => project(m, q));
      // Things the projector cannot reach are left out.
      if (points.some(([x, y]) => x < -0.5 || y < -0.5 || x > 1.5 || y > 1.5 || !Number.isFinite(x + y))) return [];
      const s = newSurface('path', i);
      if (points.length === 4) return [{ ...s, shape: 'quad', path: undefined, corners: orderCorners(points), name: p.name || 'Found ' + (i + 1) }];
      return [{ ...s, path: points.map((q) => ({ p: q })), name: p.name || 'Found ' + (i + 1) }];
    });
    if (!made.length) return say(chosen.length ? 'Those shapes are outside the projected picture.' : 'Pick something first.');
    addSurfaces(made);
    picks = picks.filter((p) => !p.on);
    draw();
    say('Made ' + made.length + (made.length === 1 ? ' surface.' : ' surfaces.') + (made.length < chosen.length ? ' The rest were outside the projected picture.' : ''));
  };
  get('markers').onclick = () => {
    const win = window.open('', '_blank', 'width=900,height=1000');
    if (!win) return onStatus('Allow pop-ups for this studio to print markers.');
    win.document.title = 'Eidolarium markers';
    win.document.body.innerHTML =
      '<style>body{font:14px system-ui;margin:12mm}div{display:inline-block;margin:4mm;text-align:center;break-inside:avoid}svg{display:block;width:80mm;height:80mm}</style>' +
      MARKER_IDS.slice(0, 12).map((id) => '<div>' + markerSvg(id) + 'Marker ' + id + '</div>').join('');
  };
  return {
    sync() {
      const saved = output().cameraDots;
      lined = !!saved;
      if (saved) quad = saved.map((p) => [...p]);
      draw();
    },
    dispose() {
      release?.();
      box.remove();
    },
  };
}
