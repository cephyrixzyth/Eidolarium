// The Captions panel on the Live stage (captions.js).
import { CAPTION_SOURCES, MAX_LANGUAGES, TRANSLATORS, captionName, validateCaptions } from './captions.js';
import { languageList, languageName } from './languages.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);

export function mountCaptions({ host, get, change, turn, captions, problem, language, status, fetchLanguages, openSettings }) {
  const set = (patch) => change(validateCaptions({ ...get(), ...patch }));
  const on = el('input', { type: 'checkbox', id: 'captions-on' });
  on.onchange = () => turn(on.checked);
  const note = el('p', { className: 'notes-empty', id: 'captions-status' });
  note.setAttribute('role', 'status');
  const pick = (id, label, key, options) => {
    const s = el('select', { id }, ...options.map(([v, name]) => new Option(name, v)));
    s.onchange = () => (set({ [key]: s.value }), render());
    return [s, field(label, s)];
  };
  const [from, fromField] = pick('captions-from', 'Captions of', 'from', CAPTION_SOURCES),
    [by, byField] = pick('captions-by', 'Translated by', 'by', TRANSLATORS);
  const lang = el('input', { type: 'text', id: 'captions-lang', maxLength: 12, placeholder: 'as in Settings' });
  lang.onchange = () => (set({ lang: lang.value }), render());
  const to = el('input', { type: 'text', id: 'captions-to', maxLength: 80, placeholder: 'nl, de, fr' });
  to.onchange = () => (set({ to: languageList(to.value, MAX_LANGUAGES) }), render());
  const fetchButton = el('button', { type: 'button', className: 'secondary', id: 'captions-fetch', textContent: 'Get the languages' });
  fetchButton.onclick = () => fetchLanguages();
  const clear = el('button', { type: 'button', className: 'secondary', id: 'captions-clear', textContent: 'Clear', onclick: () => captions.clear() });
  const settings = el('button', { type: 'button', className: 'secondary', textContent: 'Settings', id: 'captions-settings', onclick: openSettings });
  const states = el('ul', { className: 'captions-states', id: 'captions-states' }),
    own = el('div', { className: 'captions-own', id: 'captions-own' }),
    now = el('div', { id: 'captions-now' });
  host.append(
    el('section', { className: 'panel seq-panel', id: 'captions-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Captions' }), el('div', { className: 'seq-tools' }, settings)),
      note,
      el('div', { className: 'overlay-edit' }, field('Captions', on), fromField, field('Language spoken', lang), field('Also in (up to ' + MAX_LANGUAGES + ')', to), byField, el('div', { className: 'seq-tools' }, fetchButton, clear)),
      states, own, now),
  );
  let ownKey = '';
  function render() {
    const c = get();
    on.checked = c.on;
    from.value = c.from;
    by.value = c.by;
    if (document.activeElement !== lang) lang.value = c.lang;
    if (document.activeElement !== to) to.value = c.to.join(', ');
    byField.hidden = !c.to.length;
    fetchButton.hidden = !c.to.length || c.by !== 'browser';
    // One's own translation needs lines that are known beforehand.
    const wanted = c.from === 'speech' ? [] : c.to,
      key = wanted.join() + c.from;
    if (key !== ownKey) {
      ownKey = key;
      own.replaceChildren(
        ...wanted.map((l) => {
          const box = el('textarea', { rows: 5, maxLength: 60_000, value: get().own?.[l] || '', placeholder: 'Leave empty to have it translated', lang: l, dir: 'auto' });
          box.onchange = () => set({ own: { ...get().own, [l]: box.value } });
          return field('Own translation, ' + languageName(l) + ', line for line', box);
        }),
      );
    }
    tick();
  }
  let stamp = '';
  function tick() {
    const c = get(),
      from2 = c.lang || language();
    const said = !c.on
      ? 'Puts what is said, sung or read on the picture and on people’s phones. Add a Captions overlay to show it, or write {caption} in a text overlay.'
      : c.from === 'speech'
        ? problem() || 'Listening for ' + languageName(from2) + '.'
        : c.from === 'script' ? 'Follows the teleprompter.' : 'Follows the lyrics and text lines.';
    if (note.textContent !== said) note.textContent = said;
    const rows = c.to.map((l) => {
      const s = status(from2, l, c);
      return languageName(l) + ' {' + captionName(l) + '}: ' + (s.error || { ready: 'ready.', same: 'the language spoken.', fetching: 'being fetched' + (s.part ? ', ' + Math.round(s.part * 100) + ' %' : '') + '.', new: 'not used yet.', own: 'your own translation.' }[s.state] || s.state);
    });
    const lines = captions.lines.slice(-3).map((l) => [l.text[''], ...c.to.map((t) => l.text[t]).filter(Boolean)]);
    const next = JSON.stringify([rows, lines]);
    if (next === stamp) return;
    stamp = next;
    states.replaceChildren(...rows.map((textContent) => el('li', { textContent })));
    now.replaceChildren(...lines.map(([first, ...rest]) => el('p', { dir: 'auto' }, el('strong', { textContent: first }), ...rest.flatMap((t) => [el('br'), t]))));
  }
  render();
  return { render, tick };
}
