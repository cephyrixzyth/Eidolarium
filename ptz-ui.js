// PTZ cameras: a pad to steer them, stored positions, and cues that recall one.
// The launcher speaks VISCA to the camera (ptz.py).
export const CAMERAS_KEY = 'eidolarium.ptz-cameras.v1';
const SHOWN_PRESETS = 8;

export function sanitizeCameras(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 16).flatMap((c, i) =>
    c && typeof c === 'object'
      ? [{
          name: String(c.name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Camera ' + (i + 1),
          host: String(c.host || '').trim().slice(0, 120),
          transport: c.transport === 'tcp' ? 'tcp' : 'udp',
          ...(Number.isInteger(c.port) && c.port > 0 && c.port < 65536 && { port: c.port }),
        }]
      : [],
  );
}
export function savedCameras(storage = globalThis.localStorage) {
  try {
    return sanitizeCameras(JSON.parse(storage.getItem(CAMERAS_KEY) || '[]'));
  } catch {
    return [];
  }
}

/** Sends one command; resolves to { ok, message }. */
export async function sendPtz(bridge, camera, command, data = {}) {
  if (!bridge?.available) return { ok: false, message: 'The launcher is not running, so cameras cannot be reached.' };
  if (!camera?.host) return { ok: false, message: 'Enter the address of ' + (camera?.name || 'the camera') + ' first.' };
  try {
    const { host, transport, port } = camera;
    return await (await bridge.post('/api/ptz', JSON.stringify({ host, transport, port, command, ...data }))).json();
  } catch {
    return { ok: false, message: 'Could not reach the launcher.' };
  }
}
/** A cue's "camera <name> <preset>". */
export function recallByName(bridge, name, preset) {
  const camera = savedCameras().find((c) => c.name.toLowerCase() === name.toLowerCase());
  return camera ? sendPtz(bridge, camera, 'recall', { preset }) : Promise.resolve({ ok: false, message: 'There is no camera called ' + name + '. Add it in Settings, PTZ cameras.' });
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

export function mountPtz(host, { bridge, notify }) {
  let cameras = savedCameras();
  const add = el('button', { type: 'button', className: 'secondary', id: 'ptz-add', textContent: 'Add camera' });
  const list = el('div', { className: 'cx-list' });
  host.append(el('div', { className: 'cx-toolbar' }, add), list);
  const save = () => {
    try {
      localStorage.setItem(CAMERAS_KEY, JSON.stringify(cameras));
    } catch {
      notify('Local storage is full, so the cameras were not saved.');
    }
  };
  add.onclick = () => {
    cameras = sanitizeCameras([...cameras, {}]);
    save();
    render();
  };
  function render() {
    list.replaceChildren(
      ...(cameras.length ? [] : [el('p', { className: 'cx-note', textContent: 'Add a camera that is steered over the network with VISCA (Sony, PTZOptics, BirdDog, AVer and others). A cue recalls a stored position when you type camera, its name and the number under the cue’s Send, for example: camera Stage left 3' })]),
      ...cameras.map((camera, i) => {
        const out = el('output', { className: 'cx-out' });
        const send = async (command, data, quiet) => {
          const r = await sendPtz(bridge, cameras[i], command, data);
          if (!r.ok || !quiet) out.textContent = r.message;
          out.dataset.tone = r.ok ? 'ok' : 'warn';
        };
        const edit = (key, input) => {
          input.onchange = () => {
            cameras = sanitizeCameras(cameras.map((c, k) => (k === i ? { ...c, [key]: input.type === 'number' ? input.valueAsNumber : input.value } : c)));
            save();
          };
          return input;
        };
        const kind = el('select', { ariaLabel: 'Connection' });
        kind.append(new Option('VISCA over IP (UDP)', 'udp'), new Option('VISCA over TCP', 'tcp'));
        kind.value = camera.transport;
        const fields = el('div', { className: 'cx-projector-fields' },
          edit('name', el('input', { type: 'text', value: camera.name, maxLength: 40, ariaLabel: 'Name' })),
          edit('host', el('input', { type: 'text', value: camera.host, placeholder: 'IP address', ariaLabel: 'IP address', spellcheck: false })),
          edit('transport', kind),
          edit('port', el('input', { type: 'number', min: 1, max: 65535, value: camera.port || '', placeholder: 'Port', ariaLabel: 'Port (blank: the usual one)' })));
        const speed = el('input', { type: 'range', min: 0.05, max: 1, step: 0.05, value: 0.4, ariaLabel: 'Speed of ' + camera.name });
        // Moves while held, by pointer or by key, and always stops afterwards.
        const hold = (label, name, start, stop) => {
          const b = el('button', { type: 'button', className: 'secondary', textContent: label });
          b.setAttribute('aria-label', camera.name + ' ' + name);
          let on = false;
          const go = () => !on && ((on = true), start());
          const end = () => on && ((on = false), stop());
          b.onpointerdown = (e) => {
            if (e.button) return;
            b.setPointerCapture?.(e.pointerId);
            go();
          };
          b.onpointerup = b.onpointercancel = b.onlostpointercapture = b.onblur = end;
          b.onkeydown = (e) => ['Enter', ' '].includes(e.key) && (e.preventDefault(), go());
          b.onkeyup = end;
          return b;
        };
        const drive = (label, name, pan, tilt) => hold(label, name, () => send('move', { pan: pan * speed.valueAsNumber, tilt: tilt * speed.valueAsNumber }, true), () => send('move', { pan: 0, tilt: 0 }, true));
        const zoom = (label, name, way) => hold(label, name, () => send('zoom', { speed: way * speed.valueAsNumber }, true), () => send('zoom', { speed: 0 }, true));
        const press = (label, command) => {
          const b = el('button', { type: 'button', className: 'secondary', textContent: label });
          b.onclick = () => send(command);
          return b;
        };
        const store = el('input', { type: 'checkbox' });
        const presets = Array.from({ length: SHOWN_PRESETS }, (_, k) => {
          const b = el('button', { type: 'button', className: 'secondary', textContent: String(k + 1) });
          b.setAttribute('aria-label', camera.name + ' position ' + (k + 1));
          b.onclick = () => {
            send(store.checked ? 'store' : 'recall', { preset: k + 1 });
            store.checked = false;
          };
          return b;
        });
        const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Remove' });
        remove.onclick = () => {
          cameras = cameras.filter((_, k) => k !== i);
          save();
          render();
        };
        return el('div', { className: 'cx-projector' }, fields,
          el('div', { className: 'cx-projector-actions' }, drive('←', 'left', -1, 0), drive('→', 'right', 1, 0), drive('↑', 'up', 0, 1), drive('↓', 'down', 0, -1), zoom('Zoom in', 'zoom in', 1), zoom('Zoom out', 'zoom out', -1), el('label', { className: 'cx-note' }, 'Speed ', speed), press('Home', 'home'), press('Autofocus', 'autofocus'), press('On', 'powerOn'), press('Standby', 'powerOff'), remove),
          el('div', { className: 'cx-projector-actions' }, el('span', { className: 'cx-note', textContent: 'Positions' }), ...presets, el('label', { className: 'cx-note' }, store, ' Store the next one I press')),
          out);
      }),
    );
  }
  render();
}
