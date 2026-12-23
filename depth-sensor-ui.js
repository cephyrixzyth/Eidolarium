// Settings › Depth sensors: which are there, how far they look, and the empty room.
import { depthSettings, forgetRoom, knowsRoom, listDepthSensors, LOOKS, openDepthStream, setDepthSettings, startLearning } from './depth-sensor.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const button = (textContent, onclick) => el('button', { type: 'button', className: 'secondary', textContent, onclick });
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);

export function mountDepthSensors(host, { bridge, notify }) {
  let stream = null,
    starting = false;
  const status = el('p', { className: 'cx-status', id: 'depth-status' });
  status.setAttribute('role', 'status');
  const makers = el('ul', { className: 'cx-note', id: 'depth-makers' });
  const sensor = el('select', { id: 'depth-sensor', ariaLabel: 'Depth sensor' });
  const video = el('video', { muted: true, playsInline: true, className: 'cx-map', id: 'depth-view', hidden: true });
  const look = button('Show its picture', async () => {
    if (stream) return stop();
    if (starting) return;
    starting = true;
    look.disabled = true;
    try {
      stream = await openDepthStream(sensor.value);
      video.srcObject = stream;
      await video.play();
    } catch (e) {
      notify('Depth sensor: ' + e.message);
      stop();
    }
    starting = false;
    look.disabled = false;
    sync();
  });
  const learn = button('Learn the empty room', async () => {
    learn.disabled = true;
    learn.textContent = 'Learning, stay out of the picture…';
    const done = await Promise.race([startLearning(sensor.value).then(() => true), new Promise((r) => setTimeout(r, 15000, false))]);
    notify(done ? 'The empty room is learned. Only what comes in front of it shows.' : 'The sensor sent too few pictures to learn the room.');
    learn.textContent = 'Learn the empty room';
    sync();
  });
  const forget = button('Forget the room', () => {
    forgetRoom(sensor.value);
    sync();
  });
  function stop() {
    for (const t of stream?.getTracks() || []) t.stop();
    stream = null;
    video.srcObject = null;
    sync();
  }
  function sync() {
    video.hidden = !stream;
    look.textContent = stream ? 'Hide its picture' : 'Show its picture';
    learn.disabled = !stream;
    learn.title = stream ? '' : 'Show the picture first';
    forget.hidden = !sensor.value || !knowsRoom(sensor.value);
    tools.hidden = !sensor.value;
  }
  async function find() {
    if (!bridge.available) return void (status.textContent = 'Depth sensors need the launcher. Start Eidolarium with launch.py.');
    refresh.disabled = true;
    const info = await listDepthSensors();
    refresh.disabled = false;
    const before = sensor.value;
    sensor.replaceChildren(...info.sources.map((s) => new Option(s.name.replace(/^Depth: /, ''), s.choice)));
    if (info.sources.some((s) => s.choice === before)) sensor.value = before;
    else if (before) stop();
    status.textContent = info.sources.length ? 'Found ' + info.sources.length + (info.sources.length === 1 ? ' sensor.' : ' sensors.') : 'No depth sensor was found.';
    if (info.error) status.textContent += ' ' + info.error;
    makers.replaceChildren(...info.makers.map((m) => el('li', { textContent: m.name + ': ' + (m.ready ? 'its software is installed.' : m.error) })));
    sync();
  }
  const refresh = button('Look for sensors', find);
  const number = (key, min, max, step) => {
    const n = el('input', { type: 'number', id: 'depth-' + key, min, max, step, value: depthSettings()[key] });
    n.onchange = () => {
      if (n.value && n.checkValidity()) setDepthSettings({ [key]: n.valueAsNumber });
      for (const k of ['near', 'far']) document.getElementById('depth-' + k).value = depthSettings()[k];
      n.value = depthSettings()[key];
    };
    return n;
  };
  const kind = el('select', { id: 'depth-look' });
  for (const [v, l] of LOOKS) kind.append(new Option(l, v));
  kind.value = depthSettings().look;
  kind.onchange = () => setDepthSettings({ look: kind.value });
  const smooth = el('input', { type: 'range', id: 'depth-smooth', min: 0, max: 0.9, step: 0.05, value: depthSettings().smooth });
  smooth.oninput = () => setDepthSettings({ smooth: smooth.valueAsNumber });
  const mirror = el('input', { type: 'checkbox', id: 'depth-mirror', checked: depthSettings().mirror });
  mirror.onchange = () => setDepthSettings({ mirror: mirror.checked });
  const tools = el('div', { className: 'cx-toolbar' }, field('Sensor', sensor), look, learn, forget);
  sensor.onchange = stop;
  host.append(
    status, el('div', { className: 'cx-toolbar' }, refresh), tools, video,
    el('div', { className: 'cx-fixture-grid' },
      field('Picture', kind), field('From, metres', number('near', 0.1, 19.9, 0.1)), field('To, metres', number('far', 0.2, 20, 0.1)),
      field('In front of the room by, metres', number('margin', 0.02, 1, 0.01)), field('Smooth over time', smooth), field('Like a mirror', mirror)),
    makers);
  // Asked for once the panel is seen, because it loads the makers' software.
  const seen = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting) && bridge.available) {
      seen.disconnect();
      find();
    }
  });
  seen.observe(host);
  sync();
}
