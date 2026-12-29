// The Audience panel on the Live stage: the vote, and what guests sent (guests.js).
import { MAX_BLOCKS, PHONE_COLOURS, PHONE_LOOKS } from './crowd-lights.js';
import { MAX_CHOICES, readDeed, shares, validateVote } from './guests.js';
import { DEED_HELP } from './stream-chat-ui.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);
const NAMES = { photo: 'Photo', message: 'Message', song: 'Song wish' };

export function mountGuests({ host, guests, getVote, change, getLights, changeLights, hitLights, lightsOpen, suggest, openSettings, info, enabled, notify = () => {} }) {
  const status = el('p', { className: 'notes-empty', id: 'guests-status' });
  status.setAttribute('role', 'status');
  const settings = el('button', { type: 'button', className: 'secondary', textContent: 'Settings', id: 'guests-settings', onclick: openSettings });
  const vote = el('div', { className: 'overlay-edit guest-vote' }),
    lamps = el('details', { className: 'guest-lamps', id: 'guests-lights' }),
    result = el('div', { className: 'guest-result', id: 'guests-result' }),
    waiting = el('div', { className: 'guest-items', id: 'guests-waiting' }),
    shown = el('div', { className: 'guest-items', id: 'guests-shown' });
  const start = el('button', { type: 'button', className: 'secondary', id: 'guests-start' });
  const clearVote = el('button', { type: 'button', className: 'text-button', textContent: 'Take the vote away', id: 'guests-forget' });
  const waitingTitle = el('h3'),
    shownTitle = el('h3');
  const clear = el('button', { type: 'button', className: 'text-button', textContent: 'Delete everything guests sent', id: 'guests-clear' });
  host.append(
    el('section', { className: 'panel seq-panel', id: 'guests-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Audience' }), el('div', { className: 'seq-tools' }, settings)),
      status, vote, el('div', { className: 'guest-part' }, el('div', { className: 'seq-tools' }, start, clearVote), result, waitingTitle, waiting, shownTitle, shown, clear), lamps),
  );
  const ask = (order) => guests.ask(order).catch((e) => notify(e.message));
  const set = (patch, redraw = false) => {
    change(validateVote({ ...getVote(), ...patch }));
    if (redraw) renderVote();
  };
  start.onclick = () => {
    if (guests.state?.poll?.open) return ask({ do: 'close' });
    begin();
  };
  clearVote.onclick = () => ask({ do: 'forget' });
  // A second press deletes: guests' photos cannot be brought back.
  let sure = 0;
  clear.onclick = () => {
    if (Date.now() - sure < 5000) {
      sure = 0;
      clear.textContent = 'Delete everything guests sent';
      return ask({ do: 'clear' });
    }
    sure = Date.now();
    clear.textContent = 'Press again to delete all of it for good';
    setTimeout(() => (clear.textContent = 'Delete everything guests sent'), 5000);
  };
  function begin() {
    const v = getVote(),
      choices = v.choices.filter((c) => c.label);
    if (choices.length < 2) return notify('A vote needs at least two choices.');
    return ask({ do: 'open', question: v.question, options: choices.map((c) => c.label), seconds: v.seconds || null, results: v.results });
  }

  function renderVote() {
    const v = getVote();
    const question = el('input', { type: 'text', value: v.question, maxLength: 120, placeholder: 'What comes next?', id: 'guests-question' });
    question.onchange = () => set({ question: question.value });
    const rows = v.choices.map((c, i) => {
      const patch = (p) => set({ choices: getVote().choices.map((x, k) => (k === i ? { ...x, ...p } : x)) });
      const label = el('input', { type: 'text', value: c.label, maxLength: 60, ariaLabel: 'Choice ' + (i + 1), placeholder: 'Choice ' + (i + 1) });
      label.onchange = () => patch({ label: label.value });
      const does = el('input', { type: 'text', value: c.does, maxLength: 140, ariaLabel: 'What choice ' + (i + 1) + ' does if it wins', placeholder: 'does nothing' });
      does.onchange = () => {
        does.setCustomValidity(does.value.trim() && !readDeed(does.value) ? DEED_HELP : '');
        if (does.reportValidity()) patch({ does: does.value });
      };
      const remove = el('button', { type: 'button', className: 'text-button', textContent: '×', ariaLabel: 'Remove choice ' + (i + 1) });
      remove.onclick = () => set({ choices: getVote().choices.filter((_, k) => k !== i) }, true);
      return el('div', { className: 'guest-choice' }, label, el('span', { textContent: 'does' }), does, remove);
    });
    const add = el('button', { type: 'button', className: 'secondary', textContent: 'Add a choice', id: 'guests-add', disabled: v.choices.length >= MAX_CHOICES });
    add.onclick = () => {
      set({ choices: [...getVote().choices, { label: '', does: '' }] }, true);
      vote.querySelectorAll('.guest-choice input')[getVote().choices.length * 2 - 2]?.focus();
    };
    const fill = (label, what) => {
      const b = el('button', { type: 'button', className: 'secondary', textContent: label });
      b.onclick = () => {
        const choices = suggest(what);
        if (choices.length < 2) return notify('There are not enough ' + (what === 'songs' ? 'songs' : 'cues') + ' for a vote.');
        set({ choices }, true);
      };
      return b;
    };
    const seconds = el('input', { type: 'number', min: 0, max: 3600, step: 5, value: v.seconds, id: 'guests-seconds' });
    seconds.onchange = () => seconds.checkValidity() && set({ seconds: seconds.valueAsNumber || 0 });
    const tick = (key, label) => {
      const i = el('input', { type: 'checkbox', checked: v[key], id: 'guests-' + key });
      i.onchange = () => set({ [key]: i.checked });
      return field(label, i);
    };
    vote.replaceChildren(
      field('Question', question), ...rows,
      el('div', { className: 'seq-tools' }, add, fill('Next four cues', 'cues'), fill('Songs', 'songs')),
      field('Ends after, s (0 for by hand)', seconds), tick('results', 'Show the count while it runs'), tick('act', 'Do what the winner says'), tick('repeat', 'Ask again after 10 s'),
    );
  }
  // The phones as lights (crowd-lights.js).
  const lampsNote = el('p', { className: 'notes-empty', id: 'guests-lit' }),
    lampsBody = el('div', { className: 'overlay-edit' });
  lamps.append(el('summary', { textContent: 'Phones as lights' }), lampsNote, lampsBody);
  function renderLights() {
    const d = getLights();
    const choice = (label, id, list, value, onPick) => {
      const s = el('select', { id }, ...list.map(([v, name]) => new Option(name, v)));
      s.value = value;
      s.onchange = () => onPick(s.value);
      return field(label, s);
    };
    const on = el('input', { type: 'checkbox', checked: d.on, id: 'guests-lights-on' });
    on.onchange = () => changeLights({ on: on.checked });
    const inks = d.colours.map((c, i) => {
      const input = el('input', { type: 'color', value: c, ariaLabel: 'Colour ' + (i + 1) });
      input.oninput = () => changeLights({ colours: getLights().colours.map((x, k) => (k === i ? input.value : x)) });
      return input;
    });
    const more = el('button', { type: 'button', className: 'secondary', textContent: 'Add a colour', hidden: d.colours.length >= 4 }),
      fewer = el('button', { type: 'button', className: 'text-button', textContent: 'Remove the last', hidden: d.colours.length < 2 });
    const resize = (colours) => {
      changeLights({ colours });
      renderLights();
    };
    more.onclick = () => resize([...getLights().colours, '#ffffff']);
    fewer.onclick = () => resize(getLights().colours.slice(0, -1));
    const blocks = el('input', { type: 'text', value: d.blocks.join(', '), maxLength: 400, placeholder: 'Left, Middle, Right', id: 'guests-lights-blocks' });
    blocks.onchange = () => {
      changeLights({ blocks: blocks.value.split(',') });
      blocks.value = getLights().blocks.join(', ');
    };
    const hit = el('button', { type: 'button', className: 'secondary', textContent: 'Flash once', id: 'guests-lights-hit' });
    hit.onclick = () => hitLights('#ffffff');
    lampsBody.replaceChildren(
      field('Light up the phones', on), choice('Look', 'guests-lights-look', PHONE_LOOKS, d.look, (look) => changeLights({ look })),
      choice('Colours', 'guests-lights-from', PHONE_COLOURS, d.from, (from) => {
        changeLights({ from });
        renderLights();
      }),
      el('div', { className: 'seq-tools', hidden: d.from !== 'own' }, ...inks, more, fewer),
      field('Blocks of the room, in order (up to ' + MAX_BLOCKS + ')', blocks), el('div', { className: 'seq-tools' }, hit),
    );
  }
  const drawn = new Map();
  function item(it) {
    const key = it.id + it.ok;
    if (drawn.has(key)) return drawn.get(key);
    const allow = el('button', { type: 'button', className: 'secondary', textContent: it.kind === 'song' ? 'Keep' : 'Show', hidden: it.ok });
    allow.onclick = () => ask({ do: 'allow', id: it.id });
    const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Delete' });
    remove.onclick = () => ask({ do: 'remove', id: it.id });
    for (const b of [allow, remove]) b.setAttribute('aria-label', b.textContent + ' ' + NAMES[it.kind].toLowerCase() + ' ' + (it.text || it.name || ''));
    const n = el('article', { className: 'guest-item' }, ...(it.kind === 'photo' ? [el('img', { src: '/api/guests/photo/' + it.id, alt: it.text || 'Photo from a guest', loading: 'lazy' })] : []),
      el('p', { textContent: it.text, dir: 'auto' }), el('p', { className: 'muted', textContent: [NAMES[it.kind], it.name].filter(Boolean).join(' from ') }), el('div', { className: 'seq-tools' }, allow, remove));
    drawn.set(key, n);
    return n;
  }
  function fillItems(box, items) {
    const next = items.map(item);
    if (next.length !== box.children.length || next.some((n, i) => box.children[i] !== n)) box.replaceChildren(...next);
  }
  function render() {
    const s = guests.state,
      on = enabled(),
      where = info();
    status.textContent = !on
      ? 'Guests can vote, send photos and messages, ask for songs and cheer from their phones. Turn the guest page on in Settings, or let the chat of your stream take part.'
      : where && !where.enabled ? 'The guest page is off. The chat of your stream takes part.'
      : where?.error || (where?.addresses?.length ? 'Guests open ' + where.addresses[0] + (s?.phones ? '. ' + s.phones + (s.phones === 1 ? ' phone has' : ' phones have') + ' it open.' : '. Add a QR code overlay to put it on the screen.') : 'The guest page needs the launcher.');
    lampsNote.textContent = !on || !lightsOpen() ? 'Turn on Guests may use their phone as a light in Settings.' : (s?.lit || 0) + (s?.lit === 1 ? ' phone lights up.' : ' phones light up.');
    const p = on ? s?.poll : null;
    start.disabled = !on;
    start.textContent = p?.open ? 'End the vote' : 'Start the vote';
    clearVote.hidden = !p;
    if (p) {
      const part = shares(p.counts);
      result.replaceChildren(...p.options.map((name, i) => el('div', {}, el('meter', { min: 0, max: 100, value: part[i], ariaLabel: name }), el('span', { textContent: name + ': ' + p.counts[i] + ' (' + part[i] + ' %)' }))));
    } else result.replaceChildren();
    const items = on ? s?.items || [] : [];
    const fresh = items.filter((it) => !it.ok),
      kept = items.filter((it) => it.ok).reverse();
    waitingTitle.textContent = 'Waiting for you (' + fresh.length + ')';
    shownTitle.textContent = 'Let through (' + kept.length + ')';
    waitingTitle.hidden = !fresh.length;
    shownTitle.hidden = !kept.length;
    clear.hidden = !items.length;
    fillItems(waiting, fresh);
    fillItems(shown, kept);
    for (const key of drawn.keys()) if (!items.some((it) => it.id + it.ok === key)) drawn.delete(key);
  }
  renderVote();
  renderLights();
  render();
  return { render, renderVote, renderLights, begin, panel: host.querySelector('#guests-panel') };
}
