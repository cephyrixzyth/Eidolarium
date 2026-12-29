// "Stop motion and time-lapse": in the Clip layers panel, and beside the camera of a media
// layer. Both show the same pictures.
import { cameraStatus, enableCamera, keepCamera } from './media-camera.js';
import { imageSequenceSupported } from './image-sequence.js';
import { PACES, createTakeStore, createTakes, lapsePlan, spell, takesToClip } from './stop-motion.js';

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

const panels = new Set();
let takes = null,
  video = null,
  letGo = null;
// The camera stays on while a panel is open or a time-lapse runs.
function hold() {
  if (letGo) return;
  video ||= Object.assign(document.createElement('video'), { muted: true, playsInline: true });
  letGo = keepCamera((stream) => {
    if (video.srcObject !== stream) video.srcObject = stream;
    if (stream) video.play().catch(() => {});
    for (const p of panels) p.show();
  });
}
function release() {
  if (!letGo || takes?.lapse || [...panels].some((p) => p.open())) return;
  letGo();
  letGo = null;
  video.srcObject = null;
}
const live = () => (video?.srcObject && video.readyState >= 2 && video.videoWidth ? video : null);
async function grab() {
  const v = live();
  if (!v) return null;
  const k = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
  const c = el('canvas', { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.93));
}
function all() {
  takes ||= createTakes({
    store: createTakeStore(),
    grab,
    onChange: () => {
      for (const p of panels) p.show();
      release();
    },
  });
  return takes;
}

let count = 0;
/** use(file): takes the finished clip, and answers whether it did. */
export function mountStopMotion(host, { use, action = 'Make the clip', notify }) {
  const n = ++count;
  // The value comes last: a slider rounds it to the steps it has at that moment.
  const field = (type, id, value, props) => el('input', { type, id: `takes-${id}-${n}`, ...props, value });
  const box = el('details', { className: 'loop-maker takes' }, el('summary', {}, 'Stop motion and time-lapse')),
    view = el('canvas', { width: 320, height: 180, className: 'loop-view takes-view' }),
    camera = el('button', { type: 'button', className: 'secondary', textContent: 'Turn on the camera' }),
    shoot = el('button', { type: 'button', className: 'primary', textContent: 'Take a picture' }),
    undo = el('button', { type: 'button', className: 'secondary', textContent: 'Remove the last' }),
    play = el('button', { type: 'button', className: 'secondary', textContent: 'Play' }),
    ghost = field('range', 'ghost', 0.4, { min: 0, max: 0.9, step: 0.05 }),
    fps = field('number', 'fps', 12, { min: 1, max: 60, step: 1 }),
    every = field('number', 'every', 5, { min: PACES[0], max: PACES[1], step: 'any' }),
    many = field('number', 'many', 120, { min: 2, max: 3000, step: 1 }),
    back = field('checkbox', 'back', '', {}),
    lapse = el('button', { type: 'button', className: 'secondary', textContent: 'Start the time-lapse' }),
    plan = el('small', { className: 'takes-plan' }),
    make = el('button', { type: 'button', className: 'secondary', textContent: action }),
    clear = el('button', { type: 'button', className: 'secondary', textContent: 'Start again' }),
    strip = el('div', { className: 'takes-strip' }),
    state = el('p', { className: 'clip-hint takes-state', role: 'status' });
  view.setAttribute('role', 'img');
  view.setAttribute('aria-label', 'The live video with the last picture over it');
  const label = (text, input) => el('label', {}, text + ' ', input);
  box.append(
    el('p', { className: 'clip-hint', textContent: 'Take pictures from the live video one by one, moving things a little each time, or let the studio take one every few seconds or minutes. Then make a clip of them.' }),
    el(
      'div',
      { className: 'loop-row' },
      view,
      el(
        'div',
        { className: 'loop-fields' },
        camera, shoot, undo, play,
        label('Last picture shows through', ghost),
        label('Pictures per second', fps),
        el('fieldset', { className: 'loop-fields' }, el('legend', {}, 'Time-lapse'), label('A picture every (s)', every), label('Pictures', many), lapse, plan),
        label('And back again', back),
        make, clear,
      ),
    ),
    strip,
    state,
  );
  host.append(box);
  const ctx = view.getContext('2d');
  const thumbs = new Map(); // key → its element
  let last = null, // the newest picture, for showing through
    lastKey = null,
    playing = 0,
    shown = null,
    raf = 0,
    making = false;
  const rate = () => Math.min(60, Math.max(1, Math.round(fps.valueAsNumber) || 12));

  async function newest() {
    const key = takes.keys.at(-1) ?? null;
    if (key === lastKey) return;
    lastKey = key;
    const picture = key === null ? null : await createImageBitmap(await takes.get(key)).catch(() => null);
    if (key !== lastKey) return picture?.close();
    last?.close();
    last = picture;
  }
  // The strip holds the newest pictures; each can be taken out again.
  function fill() {
    const keys = takes.keys.slice(-24);
    for (const [key, item] of thumbs) if (!keys.includes(key)) URL.revokeObjectURL(item.url), item.remove(), thumbs.delete(key);
    for (const key of keys) {
      if (thumbs.has(key)) continue;
      const img = el('img', { alt: '' }),
        item = el('button', { type: 'button' }, img);
      item.onclick = () => takes.remove(key).catch((e) => notify(e.message));
      thumbs.set(key, item);
      takes.get(key).then((blob) => {
        if (thumbs.get(key) !== item || !blob) return;
        img.src = item.url = URL.createObjectURL(blob);
      });
    }
    const from = takes.keys.length - keys.length;
    keys.forEach((key, i) => {
      const item = thumbs.get(key);
      item.title = 'Remove picture ' + (from + i + 1);
      item.setAttribute('aria-label', item.title);
      if (strip.children[i] !== item) strip.insertBefore(item, strip.children[i] || null);
    });
  }
  function show() {
    if (!box.isConnected) return leave();
    if (!box.open) return;
    const { stream, requesting } = cameraStatus(),
      { length } = takes.keys,
      run = takes.lapse;
    camera.hidden = Boolean(stream);
    camera.disabled = requesting;
    shoot.disabled = !stream || Boolean(run);
    undo.disabled = clear.disabled = !length || making;
    play.disabled = length < 2;
    make.disabled = length < 2 || making || Boolean(run) || !imageSequenceSupported();
    lapse.disabled = !stream && !run;
    lapse.textContent = run ? 'Stop the time-lapse' : 'Start the time-lapse';
    every.disabled = many.disabled = Boolean(run);
    const p = lapsePlan({ every: every.valueAsNumber || 5, count: Math.round(many.valueAsNumber) || 2, fps: rate() });
    plan.textContent = `Takes ${spell(p.takes)}, plays for ${spell(p.plays)}.`;
    const words = [length === 1 ? '1 picture' : length + ' pictures'];
    if (length) words.push(spell(length / rate()) + ' of film');
    if (run) words.push(run.left + ' still to take');
    if (run?.missed) words.push(run.missed + ' missed because the live video was off');
    if (takes.problem) words.push(takes.problem);
    if (!imageSequenceSupported()) words.push('Making the clip needs Chrome or Edge');
    state.textContent = words.join(' · ') + '.';
    fill();
    newest().catch(() => {});
  }
  function fit(source, w, h) {
    const high = Math.round((view.width * h) / w);
    if (view.height !== high) view.height = high;
    ctx.drawImage(source, 0, 0, view.width, view.height);
  }
  function draw(now) {
    if (!box.isConnected) return leave();
    raf = requestAnimationFrame(draw);
    if (!view.offsetParent) return;
    if (playing) {
      const { keys } = takes,
        i = Math.floor(((now - playing) / 1000) * rate());
      if (i >= keys.length || !keys.length) return stopPlaying();
      const key = keys[i];
      if (shown === key) return;
      shown = key;
      takes.get(key).then((b) => createImageBitmap(b)).then((picture) => {
        if (playing && shown === key) fit(picture, picture.width, picture.height);
        picture.close();
      }).catch(() => {});
      return;
    }
    const v = live();
    ctx.globalAlpha = 1;
    if (v) fit(v, v.videoWidth, v.videoHeight);
    else if (last) fit(last, last.width, last.height);
    else ctx.clearRect(0, 0, view.width, view.height);
    if (v && last && Number(ghost.value)) {
      ctx.globalAlpha = Number(ghost.value);
      ctx.drawImage(last, 0, 0, view.width, view.height);
      ctx.globalAlpha = 1;
    }
  }
  function stopPlaying() {
    playing = 0;
    shown = null;
    play.textContent = 'Play';
  }
  function leave() {
    cancelAnimationFrame(raf);
    raf = 0;
    stopPlaying();
    panels.delete(panel);
    for (const item of thumbs.values()) URL.revokeObjectURL(item.url), item.remove();
    thumbs.clear();
    last?.close();
    last = lastKey = null;
    release();
  }
  const panel = { show, open: () => box.open && box.isConnected };
  box.addEventListener('toggle', () => {
    if (!box.open) return leave();
    all();
    panels.add(panel);
    hold();
    show();
    if (!raf) raf = requestAnimationFrame(draw);
  });
  camera.onclick = () => enableCamera().catch((e) => notify('The camera did not start. ' + e.message));
  shoot.onclick = async () => {
    stopPlaying();
    try {
      if (!(await takes.shoot())) notify('The live video has no picture yet. Try again in a moment.');
    } catch (e) {
      notify(e.message);
    }
  };
  undo.onclick = () => takes.remove(takes.keys.at(-1)).catch((e) => notify(e.message));
  play.onclick = () => {
    if (playing) return stopPlaying();
    playing = performance.now();
    play.textContent = 'Stop';
  };
  lapse.onclick = () => {
    if (takes.lapse) return takes.stop();
    stopPlaying();
    takes.start({ every: every.valueAsNumber || 5, count: Math.min(3000, Math.max(2, Math.round(many.valueAsNumber) || 2)) });
  };
  clear.onclick = () => {
    if (clear.dataset.sure) {
      delete clear.dataset.sure;
      clear.textContent = 'Start again';
      return takes.clear().catch((e) => notify(e.message));
    }
    clear.dataset.sure = '1';
    clear.textContent = 'Remove all pictures?';
    setTimeout(() => {
      delete clear.dataset.sure;
      clear.textContent = 'Start again';
    }, 4000);
  };
  for (const input of [fps, every, many]) input.oninput = show;
  make.onclick = async () => {
    making = true;
    show();
    try {
      const file = await takesToClip(takes, { fps: rate(), back: back.checked, progress: (p) => (make.textContent = 'Making ' + Math.round(p * 100) + '%') });
      await use(file);
    } catch (e) {
      notify('Could not make the clip. ' + e.message);
    } finally {
      making = false;
      make.textContent = action;
      show();
    }
  };
  return { dispose: leave };
}
