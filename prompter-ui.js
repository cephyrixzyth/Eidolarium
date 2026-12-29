// The Teleprompter panel on the Cue list page: the script and where the speaker is.
// The script itself is read from the stage display (stage-display.js).
import { MAX_SCRIPT, PROMPTER_MODES, usesPrompter, validatePrompter } from './prompter.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);

export function mountPrompter({ host, get, change, prompter, problem, heard, stageAddress }) {
  const box = el('details', { id: 'prompter', className: 'flow-section' }),
    note = el('p', { className: 'cue-note', id: 'prompter-note' }),
    state = el('p', { className: 'cue-note', id: 'prompter-state' }),
    script = el('textarea', { id: 'prompter-script', rows: 10, maxLength: MAX_SCRIPT, spellcheck: true, placeholder: '# Welcome\nGood evening, everyone. [smile]' });
  state.setAttribute('role', 'status');
  script.setAttribute('aria-label', 'Script');
  const set = (patch) => change(validatePrompter({ ...get(), ...patch }));
  script.onchange = () => set({ script: script.value });
  const pick = (id, label, key, options) => {
    const s = el('select', { id }, ...options.map(([v, name]) => new Option(name, v)));
    s.onchange = () => (set({ [key]: s.value }), render());
    return field(label, s);
  };
  const number = (id, label, key, min, max, step) => {
    const i = el('input', { id, type: 'number', min, max, step });
    i.onchange = () => i.reportValidity() && set({ [key]: i.valueAsNumber });
    return field(label, i);
  };
  const button = (id, text, title, onclick, cls = 'secondary') => el('button', { type: 'button', id, className: cls, textContent: text, title, onclick });
  const lang = el('input', { id: 'prompter-lang', type: 'text', maxLength: 12, placeholder: 'as in Settings' });
  lang.onchange = () => {
    set({ lang: lang.value });
    lang.value = get().lang;
  };
  const mirror = el('input', { id: 'prompter-mirror', type: 'checkbox' });
  mirror.onchange = () => set({ mirror: mirror.checked });
  const parts = el('select', { id: 'prompter-part', ariaLabel: 'Go to a part of the script' });
  parts.onchange = () => {
    if (parts.value) prompter.go(Number(parts.value));
    parts.value = '';
  };
  const run = button('prompter-run', 'Start', 'Start or stop the teleprompter', () => prompter.run());
  const near = el('p', { id: 'prompter-near', className: 'prompter-near', dir: 'auto' });
  const paceField = number('prompter-pace', 'Words a minute', 'pace', 40, 300, 5),
    langField = field('Language', lang);
  box.append(
    el('summary', { textContent: 'Teleprompter' }), note, script,
    el('div', { className: 'overlay-edit' }, pick('prompter-mode', 'Moves', 'mode', PROMPTER_MODES), paceField, langField, number('prompter-size', 'Letters, % of the screen', 'size', 4, 20, 0.5), field('Mirrored (for a glass)', mirror)),
    el('div', { className: 'cue-settings' }, run, button('prompter-back', 'Back', 'One line back', () => prompter.step(-1)), button('prompter-next', 'Forward', 'One line on', () => prompter.step(1)), button('prompter-top', 'To the top', 'To the beginning of the script', () => prompter.go(0), 'text-button'), parts),
    near, state,
  );
  host.append(box);
  box.ontoggle = () => render();

  let shownParts = '';
  /** Where it is, a few times a second. */
  function tick() {
    if (!box.open) return;
    const { words, headings, lines } = prompter.script,
      at = prompter.at;
    run.textContent = prompter.on ? 'Stop' : 'Start';
    run.disabled = !words.length;
    const line = lines.findLast((l) => l.at <= at && l.parts.some((p) => p.word !== undefined));
    const said = line ? line.parts.filter((p) => p.word !== undefined && p.word < at) : [],
      still = line ? line.parts.filter((p) => p.word >= at) : [];
    const text = (list) => list.map((p) => p.text).join('');
    if (near.textContent !== text(said) + text(still) || Number(near.dataset.at) !== at) near.replaceChildren(el('span', { textContent: text(said) }), text(still));
    near.dataset.at = at;
    const listens = prompter.on && get().mode === 'listen';
    const words2 = !words.length ? '' : at + ' of ' + words.length + ' words. ' + (!prompter.on ? 'Stopped.' : listens ? problem() || (heard() === undefined ? 'Listening.' : prompter.waiting ? 'Waiting for words from the script.' : 'Following.') : 'Running.');
    if (state.textContent !== words2) state.textContent = words2;
    const key = JSON.stringify(headings);
    if (key !== shownParts) {
      shownParts = key;
      parts.hidden = !headings.length;
      parts.replaceChildren(new Option('Go to a part…', ''), ...headings.map((h) => new Option(h.name || '(no name)', h.at)));
    }
  }
  function render() {
    const p = get();
    if (document.activeElement !== script) script.value = p.script;
    for (const [id, v] of [['mode', p.mode], ['pace', p.pace], ['size', p.size], ['lang', p.lang]]) box.querySelector('#prompter-' + id).value = v;
    mirror.checked = p.mirror;
    paceField.hidden = p.mode !== 'steady';
    langField.hidden = p.mode !== 'listen';
    const url = stageAddress();
    note.replaceChildren(
      'Lines that start with # name a part. Text in [brackets] is a note that is not spoken. ',
      ...(url ? ['Read it on ', el('a', { href: url + 'stage.html#prompter', target: '_blank', rel: 'noopener', textContent: url + 'stage.html' }), ', under Prompter.'] : ['Turn on Phone and tablet remote in Settings to open it on another screen.']),
    );
    tick();
  }
  render();
  return { render, tick, uses: () => usesPrompter(get()) };
}
