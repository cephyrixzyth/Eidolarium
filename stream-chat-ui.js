// "Stream chat" in the Audience panel on the Live stage: the rules and the latest
// messages (stream-chat.js, stream_chat.py).
import { CHAT_EVENTS, CHAT_PEOPLE, MAX_CHAT_RULES, aboutMessage, countsSomething, goodDeed, validateChatRules } from './stream-chat.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);
const SAYS = { connected: 'is being read', connecting: 'is being called', error: '', off: '' };

export const DEED_HELP = 'Write cue 3, song 2, column 4, clip 2 5 (layer and slot), scene and its name, mood 2 for 5 s, do and an action such as do Random scene, or text and what to show.';

export function mountStreamChat({ host, getRules, change, messages, status, enabled, openSettings, test }) {
  const box = el('details', { className: 'guest-lamps', id: 'stream-chat' }),
    note = el('p', { className: 'notes-empty', id: 'stream-chat-status' }),
    list = el('div', { className: 'overlay-edit guest-vote' }),
    latest = el('div', { className: 'stream-chat-log', id: 'stream-chat-log' });
  note.setAttribute('role', 'status');
  const settings = el('button', { type: 'button', className: 'secondary', textContent: 'Settings', id: 'stream-chat-settings', onclick: openSettings });
  const add = el('button', { type: 'button', className: 'secondary', textContent: 'Add a rule', id: 'stream-chat-add' });
  add.onclick = () => {
    change(validateChatRules([...getRules(), { when: 'word', word: '!look', does: 'do Random scene', wait: 10 }]));
    renderRules();
  };
  box.append(el('summary', { textContent: 'Stream chat' }), note, list, el('div', { className: 'seq-tools' }, add, settings), latest);
  host.append(box);

  function renderRules() {
    const rules = getRules();
    add.disabled = rules.length >= MAX_CHAT_RULES;
    list.replaceChildren(
      ...rules.map((r, i) => {
        const set = (patch, redraw = false) => {
          change(validateChatRules(getRules().map((x, k) => (k === i ? { ...x, ...patch } : x))));
          if (redraw) renderRules();
        };
        const pick = (label, options, value, onPick) => {
          const s = el('select', { ariaLabel: label + ' of rule ' + (i + 1) }, ...options.map(([v, name]) => new Option(name, v)));
          s.value = value;
          s.onchange = () => onPick(s.value);
          return field(label, s);
        };
        const input = (label, props, onSet) => {
          const n = el('input', { type: 'text', ariaLabel: label + ' of rule ' + (i + 1), ...props });
          n.onchange = () => n.reportValidity() && onSet(n);
          return field(label, n);
        };
        const on = el('input', { type: 'checkbox', checked: r.on });
        on.onchange = () => set({ on: on.checked });
        const does = el('input', { type: 'text', value: r.does, maxLength: 140, placeholder: 'does nothing', ariaLabel: 'What rule ' + (i + 1) + ' does' });
        does.onchange = () => {
          does.setCustomValidity(does.value.trim() && !goodDeed(does.value) ? DEED_HELP : '');
          if (does.reportValidity()) set({ does: does.value });
        };
        const what = [];
        if (r.when === 'word') what.push(input('Begins with', { value: r.word, maxLength: 60, placeholder: '!look' }, (n) => set({ word: n.value })));
        if (r.when === 'reward') {
          const seen = messages().filter((m) => m.what === 'reward').at(-1);
          const last = el('button', { type: 'button', className: 'secondary', textContent: 'Use the last one', disabled: !seen, title: seen ? 'Spent by ' + seen.name + ' with: ' + seen.text : 'Spend points on it once, then press this' });
          last.onclick = () => set({ reward: seen.reward }, true);
          what.push(input('Reward (empty for any)', { value: r.reward, maxLength: 60, placeholder: 'any reward' }, (n) => set({ reward: n.value })), last);
        }
        if (countsSomething(r.when)) what.push(input('At least', { type: 'number', min: 0, max: 1e6, step: 'any', value: r.least }, (n) => set({ least: n.valueAsNumber || 0 })));
        const tryIt = el('button', { type: 'button', className: 'secondary', textContent: 'Try' });
        tryIt.onclick = () => test(getRules()[i]);
        const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Remove' });
        remove.onclick = () => {
          change(getRules().filter((_, k) => k !== i));
          renderRules();
        };
        for (const b of [tryIt, remove]) b.setAttribute('aria-label', b.textContent + ' rule ' + (i + 1));
        return el('fieldset', { className: 'stream-chat-rule' }, el('legend', { textContent: 'Rule ' + (i + 1) }),
          pick('When', CHAT_EVENTS, r.when, (when) => set({ when }, true)), ...what, field('Does', does), pick('Who', CHAT_PEOPLE, r.who || 'all', (who) => set({ who })),
          input('Then rests for, s', { type: 'number', min: 0, max: 3600, step: 'any', value: r.wait }, (n) => set({ wait: n.valueAsNumber || 0 })), field('On', on), el('div', { className: 'seq-tools' }, tryIt, remove));
      }),
    );
  }
  function render() {
    const s = status();
    note.textContent = !enabled()
      ? 'Reads the chat of your Twitch or YouTube stream: people vote, send words to the picture and set things off. Turn it on in Settings.'
      : [['Twitch', s?.twitch], ['YouTube', s?.youtube]].flatMap(([name, v]) => (v && v.state !== 'off' ? [name + ': ' + (v.error || 'the chat ' + SAYS[v.state] + '.')] : [])).join(' ') || 'Enter your Twitch channel or the address of your YouTube stream in Settings.';
    if (!box.open) return;
    latest.replaceChildren(
      ...messages().slice(-12).reverse().map((m) => el('p', { dir: 'auto' }, el('strong', { textContent: m.name }), ' ' + [aboutMessage(m), m.text].filter(Boolean).join(': '))),
    );
  }
  box.addEventListener('toggle', render);
  renderRules();
  render();
  return { render, renderRules };
}
