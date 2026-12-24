// The Laser panel: what the laser draws, where it may shine, and arming it. The picture
// of the points is always live; light leaves the projector only while it is armed.
import { DEVICES, LASER_KEY, SHAPES, SOURCES, buildFrame, encodePoints, framePaths, hexColor, readIlda, sanitizeLaser, shapePaths, testPaths, tracedPaths, writeIlda } from './laser-frame.js';
import { createHelios } from './laser-usb.js';
import { brightness, textShapes, traceField } from './outline-canvas.js';

const FPS = 25,
  TRACE = 144,
  RECORD_SECONDS = 10;
const read = () => {
  try {
    return sanitizeLaser(JSON.parse(localStorage.getItem(LASER_KEY) || 'null'));
  } catch {
    return sanitizeLaser(null);
  }
};
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const button = (textContent, onclick, className = 'secondary') => el('button', { type: 'button', className, textContent, onclick });
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);

export function mountLaser(host, { bridge, program, getLevel = () => 0, getDimmer = () => 1, isDark = () => false, notify, announce = () => {}, download, usb }) {
  let s = read(),
    armed = null, // { device, token } while light may leave the projector
    arming = false,
    sending = false,
    seen = 0, // when the studio was last in front
    last = -1e9,
    frames = null, // of an ILDA file
    fileName = '',
    recording = null,
    drag = null,
    shown = { points: [], dropped: 0 };
  const work = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const helios = createHelios({ usb, onStop: (error) => ended(error) });

  // -- Arming ----------------------------------------------------------------
  const state = el('p', { className: 'cx-status', id: 'laser-state' });
  state.setAttribute('role', 'status');
  const armButton = button('Arm the laser…', ask, 'secondary');
  armButton.id = 'laser-arm';
  const stopButton = button('Stop the laser', () => stop(), 'laser-stop');
  // Over every page while the laser is armed, so the stop is never a search away.
  const banner = el('div', { id: 'laser-banner', className: 'laser-banner', hidden: true }, el('strong', { textContent: 'Laser armed' }), button('Stop the laser', () => stop(), 'laser-stop'));
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Laser');
  document.body.append(banner);

  const understood = el('input', { type: 'checkbox', id: 'laser-understood' });
  const go = button('Arm', () => (dialog.close(), arm()), 'laser-stop');
  go.id = 'laser-confirm';
  const what = el('p');
  const dialog = el('dialog', { id: 'laser-dialog', className: 'laser-dialog' },
    el('h2', { textContent: 'Arm the laser?' }), what,
    el('p', { textContent: 'Laser light can blind in less time than a blink, also as a reflection. This studio does not measure the light and cannot make it safe to look at. Keep the beam away from people, animals, mirrors, cameras and aircraft, have the projector’s own emergency stop within reach, and follow the rules that apply where you are.' }),
    el('label', {}, understood, ' I can see the whole beam path, and nobody can get into it.'),
    el('div', { className: 'cx-toolbar' }, go, button('Cancel', () => dialog.close())));
  understood.onchange = () => (go.disabled = !understood.checked);
  document.body.append(dialog);
  function ask() {
    if (s.device !== 'helios' && !bridge.available) return notify('A network laser DAC needs the launcher. Start Eidolarium with launch.py.');
    if (s.device !== 'helios' && !s.host) return notify('Enter the laser DAC’s IP address first, or find it on the network.');
    understood.checked = false;
    go.disabled = true;
    what.textContent = DEVICES.find(([k]) => k === s.device)[1] + (s.device === 'helios' ? '' : ' at ' + s.host) + ', at ' + Math.round(s.level * 100) + '% light.';
    dialog.showModal();
  }
  async function arm() {
    if (arming || armed) return;
    arming = true;
    sync();
    const { device, host: address, pps, level } = s;
    try {
      if (device === 'helios') {
        await helios.arm({ pps });
        // Stopped while the DAC was still being reached.
        if (!arming) return void helios.stop();
        armed = { device, pps };
      } else {
        const r = await bridge.armLaser({ device, host: address, pps, level });
        if (!r.ok) throw new Error(r.error);
        // Stopped while the DAC was still being reached.
        if (!arming) return void bridge.stopLaser();
        armed = { device, token: r.token, pps, level };
      }
      announce('Laser armed.');
    } catch (e) {
      if (e.name !== 'NotFoundError' && e.name !== 'AbortError') notify('Laser: ' + e.message);
    }
    arming = false;
    sync();
  }
  function ended(error = '') {
    if (!armed && !arming) return;
    armed = null;
    arming = false;
    if (error) notify('Laser: ' + error);
    announce('Laser stopped.');
    sync(error);
  }
  function stop() {
    bridge.stopLaser?.();
    helios.stop();
    ended();
  }
  function sync(error = '') {
    armButton.hidden = !!armed;
    armButton.disabled = arming;
    stopButton.hidden = !armed && !arming;
    banner.hidden = !armed && !arming;
    state.dataset.tone = armed ? 'warn' : '';
    state.textContent = armed ? 'Armed. The laser shows what is drawn below.' : arming ? 'Connecting…' : 'Not armed. No light leaves the projector.' + (error ? ' ' + error : '');
  }

  // -- Settings ----------------------------------------------------------------
  const change = (patch) => {
    const before = s;
    s = sanitizeLaser({ ...s, ...patch });
    try {
      localStorage.setItem(LASER_KEY, JSON.stringify(s));
    } catch {
      notify('Local storage is full, so the laser settings were not saved.');
    }
    // The launcher holds the device, speed and highest level it was armed with.
    if ((armed || arming) && (before.device !== s.device || before.host !== s.host || before.pps !== s.pps)) {
      stop();
      notify('The laser was stopped because its connection or speed changed. Arm it again when you are ready.');
    }
    if (armed && armed.level !== undefined && s.level > armed.level) notify('Light above the level it was armed with takes effect after you arm it again.');
    show();
  };
  const select = (options, key) => {
    const n = el('select', { id: 'laser-' + key });
    for (const [v, l] of options) n.append(new Option(l, v));
    n.value = s[key];
    n.onchange = () => change({ [key]: typeof s[key] === 'number' ? Number(n.value) : n.value });
    return n;
  };
  const range = (key, min, max, step) => {
    const n = el('input', { type: 'range', id: 'laser-' + key, min, max, step, value: s[key] });
    n.oninput = () => change({ [key]: n.valueAsNumber });
    return n;
  };
  const check = (key) => {
    const n = el('input', { type: 'checkbox', id: 'laser-' + key, checked: s[key] });
    n.onchange = () => change({ [key]: n.checked });
    return n;
  };
  const only = [];
  const when = (source, node) => (only.push([[].concat(source), node]), node);
  const address = el('input', { type: 'text', id: 'laser-host', value: s.host, placeholder: 'IP address', spellcheck: false });
  address.onchange = () => {
    change({ host: address.value });
    address.value = s.host;
  };
  const found = el('div', { className: 'cx-toolbar', id: 'laser-found' });
  const finder = button('Find on the network', async () => {
    if (!bridge.available) return notify('Finding a laser DAC needs the launcher. Start Eidolarium with launch.py.');
    finder.disabled = true;
    try {
      const { found: list } = await (await bridge.post('/api/laser-find', '{}')).json();
      found.replaceChildren(...(list.length ? list.map((d) => button(d.name + ' · ' + d.host, () => {
        change({ device: d.device, host: d.host });
        device.value = s.device;
        address.value = s.host;
      })) : [el('span', { className: 'cx-note', textContent: 'No laser DAC answered.' })]));
    } catch {
      notify('Could not reach the launcher.');
    }
    finder.disabled = false;
  });
  const device = select(DEVICES, 'device');
  const text = el('input', { type: 'text', id: 'laser-text', value: s.text, maxLength: 60 });
  text.oninput = () => change({ text: text.value });
  const color = el('input', { type: 'color', id: 'laser-color', value: s.color });
  color.oninput = () => change({ color: color.value });
  const file = el('input', { type: 'file', accept: '.ild,.ilda', id: 'laser-file' });
  file.onchange = async () => {
    const picked = file.files[0];
    file.value = '';
    if (!picked) return;
    try {
      if (picked.size > 64 << 20) throw new Error('Choose an ILDA file of at most 64 MB.');
      frames = readIlda(await picked.arrayBuffer());
      fileName = picked.name + ', ' + frames.length + (frames.length === 1 ? ' frame' : ' frames') + '. Open it again after a reload.';
      change({});
    } catch (e) {
      notify(e.message);
    }
  };
  const fileNote = el('span', { className: 'cx-note' });
  const record = button('Save as an ILDA file', () => {
    recording = [];
    record.disabled = true;
    record.textContent = 'Recording ' + RECORD_SECONDS + ' seconds…';
  });
  record.id = 'laser-record';

  // -- The picture of the output, with its corners and dark zones ---------------
  const view = el('canvas', { width: 480, height: 480, className: 'laser-view', id: 'laser-view' });
  view.setAttribute('aria-label', 'What the laser draws. Drag the corners to fit it, or a dark zone to move it.');
  const place = (e) => {
    const r = view.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  view.onpointerdown = (e) => {
    const [x, y] = place(e);
    const corner = s.corners.findIndex((c) => Math.hypot(c[0] - x, c[1] - y) < 0.05);
    const mask = s.masks.findIndex(([mx, my, w, h]) => x >= mx && x <= mx + w && y >= my && y <= my + h);
    if (corner < 0 && mask < 0) return;
    view.setPointerCapture(e.pointerId);
    const m = s.masks[mask];
    drag = corner >= 0 ? { corner } : { mask, dx: x - m[0], dy: y - m[1], sizing: x > m[0] + m[2] - 0.04 && y > m[1] + m[3] - 0.04 };
  };
  view.onpointermove = (e) => {
    if (!drag) return;
    const [x, y] = place(e);
    if (drag.corner !== undefined) return change({ corners: s.corners.map((c, i) => (i === drag.corner ? [x, y] : c)) });
    change({ masks: s.masks.map((m, i) => (i !== drag.mask ? m : drag.sizing ? [m[0], m[1], Math.max(0.03, x - m[0]), Math.max(0.03, y - m[1])] : [x - drag.dx, y - drag.dy, m[2], m[3]])) });
  };
  view.onpointerup = view.onpointercancel = () => (drag = null);
  const masks = el('div', { id: 'laser-masks' });
  const numbers = (label, values, set) => {
    const row = el('div', { className: 'cx-toolbar' }, el('span', { className: 'cx-note', textContent: label }));
    values.forEach(([name, value], k) => {
      const n = el('input', { type: 'number', min: 0, max: 100, step: 1, value: Math.round(value * 100), ariaLabel: label + ' ' + name + ' in percent' });
      n.onchange = () => n.value !== '' && n.checkValidity() && set(k, n.valueAsNumber / 100);
      row.append(n);
    });
    return row;
  };
  function drawZones() {
    if (drag) return;
    masks.replaceChildren(
      ...s.corners.map((c, i) => numbers(['Top left', 'Top right', 'Bottom right', 'Bottom left'][i], [['across', c[0]], ['down', c[1]]], (k, v) => change({ corners: s.corners.map((q, n) => (n === i ? q.map((o, m) => (m === k ? v : o)) : q)) }))),
      ...s.masks.map((m, i) => {
        const row = numbers('Dark zone ' + (i + 1), [['left', m[0]], ['top', m[1]], ['width', m[2]], ['height', m[3]]], (k, v) => change({ masks: s.masks.map((q, n) => (n === i ? q.map((o, j) => (j === k ? v : o)) : q)) }));
        row.append(button('Remove', () => change({ masks: s.masks.filter((_, n) => n !== i) }), 'text-button'));
        return row;
      }));
  }
  function paint() {
    const g = view.getContext('2d'),
      n = view.width;
    g.fillStyle = '#050605';
    g.fillRect(0, 0, n, n);
    for (const [x, y, w, h] of s.masks) {
      g.fillStyle = 'rgba(190, 70, 60, 0.28)';
      g.fillRect(x * n, y * n, w * n, h * n);
      g.strokeStyle = '#d98078';
      g.strokeRect(x * n, y * n, w * n, h * n);
    }
    const at = (p) => [((p.x + 1) / 2) * n, ((1 - p.y) / 2) * n];
    g.lineWidth = 2;
    g.lineCap = 'round';
    const full = Math.max(s.level * getDimmer(), 0.01);
    shown.points.forEach((p, i) => {
      if (!i || !(p.r || p.g || p.b)) return;
      g.strokeStyle = 'rgb(' + [p.r, p.g, p.b].map((c) => Math.round((255 * c) / full)).join(',') + ')';
      g.beginPath();
      g.moveTo(...at(shown.points[i - 1]));
      g.lineTo(...at(p));
      g.stroke();
    });
    g.strokeStyle = '#8f988c';
    g.lineWidth = 1;
    g.beginPath();
    s.corners.forEach(([x, y]) => g.lineTo(x * n, y * n));
    g.closePath();
    g.stroke();
    g.fillStyle = '#e8ba7c';
    for (const [x, y] of s.corners) g.fillRect(x * n - 5, y * n - 5, 10, 10);
  }

  const info = el('p', { className: 'cx-note', id: 'laser-info' });
  const grid = (...kids) => el('div', { className: 'cx-fixture-grid' }, ...kids);
  host.append(
    state,
    el('div', { className: 'cx-toolbar' }, armButton, stopButton),
    grid(field('Laser DAC', device), when('', field('Address', address))),
    when('', el('div', { className: 'cx-toolbar' }, finder)), found,
    el('div', { className: 'laser-layout' }, view, el('div', {},
      grid(
        field('Draws', select(SOURCES, 'source')),
        when('text', field('Text', text)),
        when('shape', field('Shape', select(SHAPES, 'shape'))),
        when('file', field('ILDA file', file)),
        when('picture', field('Outlines', select([[1, '1 level'], [2, '2 levels'], [3, '3 levels'], [4, '4 levels']], 'levels'))),
        when('picture', field('Brightness of the outline', range('threshold', 0.1, 0.9, 0.01))),
        when('picture', field('The picture’s own colours', check('ownColor'))),
        when(['picture', 'text', 'shape'], field('Colour', color)),
        when(['text', 'shape'], field('Size', range('size', 0.1, 1, 0.01))),
        when(['shape'], field('Turns a second', range('spin', -2, 2, 0.05))),
        when(['text', 'shape'], field('Grows with the music', range('pulse', 0, 1, 0.01))),
        field('Light level', range('level', 0, 1, 0.01)),
      ),
      fileNote, info,
      el('details', { className: 'cx-extra', id: 'laser-setup' }, el('summary', { textContent: 'Projector set-up' }),
        el('p', { className: 'cx-note', textContent: 'Do not set more points a second than the projector’s mirrors are made for: too many can break them. With the test pattern, change the colour delay until every line has one colour to its ends.' }),
        grid(
          field('Points a second', (() => {
            const n = el('input', { type: 'number', id: 'laser-pps', min: 5000, max: 45000, step: 1000, value: s.pps });
            n.onchange = () => {
              if (n.checkValidity() && n.value) change({ pps: n.valueAsNumber });
              n.value = s.pps;
            };
            return n;
          })()),
          field('Colour delay in points', range('colorDelay', -20, 20, 1)),
          field('Mirror left and right', check('flipX')),
          field('Mirror top and bottom', check('flipY')))),
      el('details', { className: 'cx-extra', id: 'laser-zones' }, el('summary', { textContent: 'Corners and dark zones' }),
        el('p', { className: 'cx-note', textContent: 'Drag the corners on the picture to fit a surface. The light stays off inside a dark zone; drag its lower right corner to resize it. In percent of the laser’s full reach:' }),
        masks,
        el('div', { className: 'cx-toolbar' },
          button('Add a dark zone', () => change({ masks: [...s.masks, [0.4, 0.75, 0.2, 0.2]] })),
          button('Corners to the full reach', () => change({ corners: null })),
          button('Corners in the picture’s shape', () => {
            const top = Math.max(0, (1 - program.height / program.width) / 2),
              left = Math.max(0, (1 - program.width / program.height) / 2);
            change({ corners: [[left, top], [1 - left, top], [1 - left, 1 - top], [left, 1 - top]] });
          }))),
      record)));

  function show() {
    for (const [sources, node] of only) node.hidden = sources[0] === '' ? s.device === 'helios' : !sources.includes(s.source);
    fileNote.hidden = s.source !== 'file';
    fileNote.textContent = fileName || 'No file is open.';
    found.hidden = s.device === 'helios';
    drawZones();
  }

  // -- Frames ---------------------------------------------------------------------
  function paths(t) {
    // The shape of the corner area, so that a circle in it is round.
    const side = (a, b) => Math.hypot(s.corners[a][0] - s.corners[b][0], s.corners[a][1] - s.corners[b][1]),
      aspect = Math.max(0.05, side(0, 1) + side(3, 2)) / Math.max(0.05, side(0, 3) + side(1, 2)),
      tint = hexColor(s.color),
      size = Math.min(1, s.size * (1 + s.pulse * (getLevel() - 0.3)));
    if (s.source === 'test') return testPaths();
    if (s.source === 'shape') return shapePaths(s.shape, { t, size: size * Math.min(1, aspect), spin: s.spin, color: tint, aspect });
    if (s.source === 'file') return frames ? framePaths(frames[Math.floor(t * FPS) % frames.length]) : [];
    if (s.source === 'text') {
      const shapes = textShapes(s.text, 'system-ui, sans-serif'),
        reach = (k) => shapes.reduce((n, q) => q.points.reduce((m, p) => Math.max(m, Math.abs(p[k]) * 2), n), 0.01),
        scale = size * Math.min(aspect / reach(0), 1 / reach(1));
      return shapes.map((q) => ({ closed: true, color: tint, points: q.points.map(([x, y]) => [0.5 + (x * scale) / aspect, 0.5 + y * scale]) }));
    }
    if (!program?.width) return [];
    const h = Math.max(2, Math.round((TRACE * program.height) / program.width));
    const loops = traceField(brightness(program, TRACE, h, work), TRACE, h, s.levels, 0.4, s.threshold);
    return tracedPaths(loops, TRACE, h, s.ownColor ? work.getImageData(0, 0, TRACE, h).data : null, s.ownColor ? null : tint);
  }
  async function send(points) {
    if (armed.device === 'helios') return helios.frame(points);
    if (sending) return;
    sending = true;
    const mine = armed;
    try {
      const r = await (await bridge.post('/api/laser-frame', encodePoints(points), 'application/octet-stream', { 'X-Eidolarium-Laser': mine.token })).json();
      if (armed === mine && !r.armed) ended(r.error);
    } catch {
      if (armed === mine) ended('The launcher stopped answering. It shuts the light off by itself.');
    } finally {
      sending = false;
    }
  }
  sync();
  show();
  return {
    frame(now) {
      if (now - last < 1000 / FPS - 2) return;
      last = now;
      const visible = host.isConnected && host.offsetParent !== null;
      if (!armed && !visible && !recording) return;
      shown = isDark() ? { points: [], dropped: 0 } : buildFrame(paths(now / 1000), { ...s, level: s.level * getDimmer() });
      // A studio in the background sends nothing: the laser goes dark, and is then disarmed.
      if (!document.hidden) seen = now;
      else if (armed && now - seen > 3000) {
        ended('The studio was in the background, so the laser was disarmed.');
        stop();
      }
      if (armed && !document.hidden) send(shown.points);
      if (recording) {
        recording.push(shown.points);
        if (recording.length >= RECORD_SECONDS * FPS) {
          if (recording.some((f) => f.length)) download(new Blob([writeIlda(recording)], { type: 'application/octet-stream' }), 'eidolarium laser.ild');
          else notify('There was nothing to draw, so no ILDA file was saved.');
          recording = null;
          record.disabled = false;
          record.textContent = 'Save as an ILDA file';
        }
      }
      if (!visible) return;
      paint();
      const lit = shown.points.some((p) => p.r || p.g || p.b);
      const words = isDark() ? 'Dark, because of the blackout.' : !lit ? 'Nothing to draw, or it is too small to be drawn safely.' : shown.points.length + ' points, ' + Math.round(s.pps / shown.points.length) + ' drawings a second.' + (shown.dropped ? ' ' + shown.dropped + ' short lines are left out to keep it steady.' : '');
      if (info.textContent !== words) info.textContent = words;
    },
    stop,
    get armed() {
      return !!armed;
    },
    reload() {
      stop();
      s = read();
      show();
    },
    dispose() {
      stop();
      banner.remove();
      dialog.remove();
    },
  };
}
