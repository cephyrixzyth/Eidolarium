// Other devices on the network: switchers, screens, relays. Each has its address and a
// few named commands, sent as typed text by a button here or by a cue. The launcher
// does the sending (projectors.py).
export const DEVICES_KEY = 'eidolarium.devices.v1';
const MAX_COMMANDS = 24;
const line = (x, max) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, max);

export function sanitizeDevices(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 32).flatMap((d, i) =>
    d && typeof d === 'object'
      ? [{
          name: line(d.name, 40).replace(/:/g, '') || 'Device ' + (i + 1),
          host: String(d.host || '').trim().slice(0, 120),
          port: Number.isInteger(d.port) && d.port > 0 && d.port < 65536 ? d.port : 23,
          transport: d.transport === 'udp' ? 'udp' : 'tcp',
          commands: (Array.isArray(d.commands) ? d.commands : []).slice(0, MAX_COMMANDS).flatMap((c, k) =>
            c && typeof c === 'object' ? [{ name: line(c.name, 40) || 'Command ' + (k + 1), text: String(c.text || '').slice(0, 500) }] : []),
        }]
      : [],
  );
}
export function savedDevices(storage = globalThis.localStorage) {
  try {
    return sanitizeDevices(JSON.parse(storage.getItem(DEVICES_KEY) || '[]'));
  } catch {
    return [];
  }
}
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Sends typed text; resolves to { ok, message }. */
export async function sendDevice(bridge, device, text) {
  if (!bridge?.available) return { ok: false, message: 'The launcher is not running, so devices cannot be reached.' };
  if (!device.host) return { ok: false, message: 'Enter the address of ' + device.name + ' first.' };
  try {
    const { host, port, transport } = device;
    return await (await bridge.post('/api/device', JSON.stringify({ host, port, transport, text }))).json();
  } catch {
    return { ok: false, message: 'Could not reach the launcher.' };
  }
}
/** A cue's "device <name>: <command>": one of its named commands, or the text itself. */
export function runDevice(bridge, name, command, devices = savedDevices()) {
  const device = devices.find((d) => same(d.name, name));
  if (!device) return Promise.resolve({ ok: false, message: 'There is no device called ' + name + '. Add it in Settings, Other devices.' });
  return sendDevice(bridge, device, device.commands.find((c) => same(c.name, command))?.text || command);
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const button = (textContent, className = 'secondary') => el('button', { type: 'button', className, textContent });

export function mountDevices(host, { bridge, notify }) {
  let devices = savedDevices();
  const add = button('Add device');
  add.id = 'device-add';
  const list = el('div', { className: 'cx-list' });
  host.append(el('div', { className: 'cx-toolbar' }, add), list);
  const change = (next, draw = true) => {
    devices = sanitizeDevices(next);
    try {
      localStorage.setItem(DEVICES_KEY, JSON.stringify(devices));
    } catch {
      notify('Local storage is full, so the devices were not saved.');
    }
    if (draw) render();
  };
  const patch = (i, values, draw) => change(devices.map((d, k) => (k === i ? { ...d, ...values } : d)), draw);
  add.onclick = () => change([...devices, { commands: [{ name: 'On', text: '' }] }]);
  function render() {
    list.replaceChildren(
      ...(devices.length ? [] : [el('p', { className: 'cx-note', textContent: 'Add a device and the commands from its manual. End a command with \\r or \\r\\n if the manual asks for one; other bytes are written \\x02.' })]),
      ...devices.map((device, i) => {
        const out = el('output', { className: 'cx-out' });
        const input = (key, label, props = {}) => {
          const n = el('input', { type: 'text', value: device[key], placeholder: label, ariaLabel: label, spellcheck: false, ...props });
          n.onchange = () => patch(i, { [key]: n.type === 'number' ? n.valueAsNumber : n.value }, false);
          return n;
        };
        const kind = el('select', { ariaLabel: 'Connection' }, new Option('TCP', 'tcp'), new Option('UDP', 'udp'));
        kind.value = device.transport;
        kind.onchange = () => patch(i, { transport: kind.value }, false);
        const remove = button('Remove', 'text-button');
        remove.onclick = () => change(devices.filter((_, k) => k !== i));
        const more = button('Add a command', 'text-button');
        more.disabled = device.commands.length >= MAX_COMMANDS;
        more.onclick = () => patch(i, { commands: [...devices[i].commands, {}] });
        const rows = device.commands.map((c, k) => {
          const edit = (key, label) => {
            const n = el('input', { type: 'text', value: c[key], placeholder: label, ariaLabel: device.name + ' command ' + (k + 1) + ' ' + label.toLowerCase(), spellcheck: false });
            n.onchange = () => patch(i, { commands: devices[i].commands.map((x, m) => (m === k ? { ...x, [key]: n.value } : x)) }, false);
            return n;
          };
          const send = button('Send'), gone = button('Remove', 'text-button');
          send.setAttribute('aria-label', 'Send ' + c.name + ' to ' + device.name);
          send.onclick = async () => {
            const r = await sendDevice(bridge, devices[i], devices[i].commands[k].text);
            out.textContent = r.message;
            out.dataset.tone = r.ok ? 'ok' : 'warn';
          };
          gone.setAttribute('aria-label', 'Remove ' + c.name);
          gone.onclick = () => patch(i, { commands: devices[i].commands.filter((_, m) => m !== k) });
          return el('div', { className: 'cx-projector-actions' }, edit('name', 'Name'), edit('text', 'Text to send'), send, gone);
        });
        return el('div', { className: 'cx-projector' },
          el('div', { className: 'cx-projector-fields' }, input('name', 'Name'), input('host', 'IP address'), input('port', 'Port', { type: 'number', min: 1, max: 65535 }), kind),
          ...rows, el('div', { className: 'cx-projector-actions' }, more, remove), out);
      }),
    );
  }
  render();
}
