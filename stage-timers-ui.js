// The Stage timers panel on the Cue list page.
import { pairingUrl, qrSvg } from './connections-ui.js';
import { MAX_TIMERS, TIMER_ENDS, TIMER_MODES, lengthText, newTimer, readLength, validateTimers } from './stage-timers.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

/** remote() gives { address, pin } of the phone and tablet remote, or null while it is off. */
export function mountStageTimers({ host, get, change, timers, remote, notify }) {
  const box = el('details', { id: 'stage-timers', className: 'flow-section' }),
    note = el('p', { className: 'cue-note' }),
    list = el('div', { id: 'timer-list', className: 'timer-list' }),
    add = el('button', { id: 'timer-add', type: 'button', className: 'secondary', textContent: 'Add a timer' }),
    code = el('div', { className: 'cx-qr', hidden: true }),
    show = el('button', { id: 'timer-qr', type: 'button', className: 'secondary', textContent: 'Show QR code', ariaExpanded: 'false' });
  box.append(el('summary', { textContent: 'Stage timers' }), note, list, el('div', { className: 'cue-settings' }, add, show), code);
  host.append(box);
  box.ontoggle = () => render();
  add.onclick = () => {
    change([...get(), newTimer(get().length + 1)]);
    render();
  };
  show.onclick = () => {
    code.hidden = !code.hidden;
    render();
  };
  const patch = (id, values, draw = true) => {
    change(validateTimers(get().map((t) => (t.id === id ? { ...t, ...values } : t))));
    if (draw) render();
  };
  let shown = [];

  function row(t, i, all) {
    const face = el('output', { className: 'timer-face', ariaLabel: t.name }),
      bar = el('i');
    const button = (text, title, run, cls = 'secondary') => el('button', { type: 'button', className: cls, textContent: text, title, onclick: () => (run(), tick()) });
    const pick = (key, label, options) => {
      const s = el('select', { ariaLabel: t.name + ': ' + label }, ...options.map(([v, name]) => new Option(name, v)));
      s.value = t[key];
      s.onchange = () => patch(t.id, { [key]: s.value });
      return s;
    };
    const length = (key, label, read = readLength) => {
      const n = el('input', { type: 'text', value: lengthText(t[key]), size: 7, title: 'Minutes, or minutes and seconds such as 5:00' });
      n.onchange = () => {
        const s = read(n.value);
        if (s === null) {
          n.value = lengthText(t[key]);
          return notify('Type a length such as 5 or 5:00, up to 24 hours.');
        }
        patch(t.id, { [key]: s });
      };
      return el('label', {}, label + ' ', n);
    };
    const name = el('input', { type: 'text', className: 'timer-name', value: t.name, maxLength: 40, ariaLabel: 'Name of timer ' + (i + 1) });
    name.onchange = () => patch(t.id, { name: name.value });
    const until = el('input', { type: 'time', value: t.until });
    until.onchange = () => until.value && patch(t.id, { until: until.value });
    const stage = el('input', { type: 'checkbox', checked: t.stage });
    stage.onchange = () => patch(t.id, { stage: stage.checked });
    const run = button('Start', 'Start or pause this timer', () => timers.order(t.id, 'run'), 'primary');
    const settings = [name, pick('mode', 'kind', TIMER_MODES)];
    if (t.mode === 'down') settings.push(length('seconds', 'Length'));
    if (t.mode === 'until') settings.push(el('label', {}, 'Ends at ', until));
    if (t.mode !== 'up')
      settings.push(
        length('warn', 'Yellow for the last', (text) => (/^0+(:0+)?$/.test(text.trim()) ? 0 : readLength(text))),
        el('label', {}, 'At zero ', pick('end', 'at zero', i === all.length - 1 ? TIMER_ENDS.filter(([v]) => v !== 'next' || t.end === 'next') : TIMER_ENDS)),
      );
    settings.push(el('label', {}, stage, ' On the stage display'));
    const node = el('div', { className: 'timer-row' },
      el('div', { className: 'timer-top' }, face, run, button('Reset', 'Back to the start, standing still', () => timers.order(t.id, 'reset')),
        button('−1 min', 'Take a minute away', () => timers.order(t.id, 'add', -60)), button('+1 min', 'Give a minute more', () => timers.order(t.id, 'add', 60)),
        button('Remove', 'Remove this timer', () => {
          change(get().filter((x) => x.id !== t.id));
          timers.forget();
          render();
        }, 'text-button')),
      el('div', { className: 'timer-bar', ariaHidden: 'true', hidden: t.mode === 'up' }, bar),
      el('div', { className: 'cue-settings' }, ...settings));
    node.dataset.timer = t.id;
    shown.push({ t, face, bar, run, node });
    return node;
  }
  function tick() {
    if (!box.open) return;
    for (const { t, face, bar, run, node } of shown) {
      const r = timers.read(t);
      if (face.textContent !== r.text) face.textContent = r.text;
      node.dataset.tone = r.tone;
      bar.style.width = r.part === null ? '0' : r.part * 100 + '%';
      const label = r.running ? (t.mode === 'until' ? 'Stop' : 'Pause') : r.started && !r.done ? 'Go on' : 'Start';
      if (run.textContent !== label) run.textContent = label;
    }
  }
  function render() {
    if (!box.open) return;
    const all = get();
    shown = [];
    list.replaceChildren(...all.map(row));
    add.disabled = all.length >= MAX_TIMERS;
    const at = remote();
    show.hidden = !at || !all.length;
    if (!at) code.hidden = true;
    show.textContent = code.hidden ? 'Show QR code' : 'Hide QR code';
    show.setAttribute('aria-expanded', String(!code.hidden));
    note.replaceChildren(
      'Clocks for speakers and crew. ',
      ...(at ? ['See them on ', el('a', { href: at.address + 'stage.html#timers', target: '_blank', rel: 'noopener', textContent: at.address + 'stage.html' }), ', under Timers.'] : ['Turn on Phone and tablet remote in Settings to see them on another screen.']),
    );
    if (at && !code.hidden)
      qrSvg(pairingUrl(at.address + 'stage.html', at.pin) + (at.pin ? '&' : '#') + 'timers').then((svg) => {
        code.innerHTML = svg;
        code.title = 'Scan with a phone to see the timers there' + (at.pin ? '. The code carries the PIN of the remote.' : '.');
      });
    tick();
  }
  render();
  return { render, tick };
}
