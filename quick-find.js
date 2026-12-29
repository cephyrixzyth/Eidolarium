// Quick find: one search box over pages, actions, settings, cues and scenes.
// rankEntries is pure so it is unit tested in Node; mountQuickFind draws the
// dialog (Ctrl+K or Cmd+K, or the Search button in the top bar).

const words = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Scores one entry against the query words: every word must match. A word
// that starts a word of the label scores most, then one inside the label, then
// one found only in the entry's extra search text. A label that starts with the
// first word gets a bonus. Shorter labels win ties.
export function scoreEntry(entry, query) {
  const label = entry.label.toLowerCase();
  const labelWords = words(entry.label);
  const extra = (entry.search || '').toLowerCase();
  let score = 0;
  for (const q of query) {
    if (labelWords.some((w) => w === q)) score += 6;
    else if (labelWords.some((w) => w.startsWith(q))) score += 4;
    else if (label.includes(q)) score += 2;
    else if (extra.includes(q)) score += 1;
    else return 0;
  }
  if (labelWords[0]?.startsWith(query[0])) score += 3;
  return score + (entry.weight || 0) - label.length / 1000;
}

// entries: [{ kind, label, detail?, search?, weight?, run }]. Returns up to
// limit entries, best first; an empty query returns the entries in order.
export function rankEntries(entries, text, limit = 12) {
  const query = words(text || '');
  if (!query.length) return entries.slice(0, limit);
  const scored = [];
  for (const entry of entries) {
    const score = scoreEntry(entry, query);
    if (score > 0) scored.push([score, entry]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map(([, entry]) => entry);
}

const KIND_LABELS = { page: 'Page', action: 'Action', panel: 'Panel', setting: 'Setting', cue: 'Cue', scene: 'Scene' };

// sources() returns the entries when the dialog opens, so it always reflects
// the current cue list and scene library.
export function mountQuickFind({ sources, notify, openButton, say = () => null }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'quick-find';
  dialog.setAttribute('aria-label', 'Quick find');
  const input = document.createElement('input');
  Object.assign(input, { type: 'search', id: 'quick-find-input', placeholder: 'Find a page, panel, action, setting, cue or scene', autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', 'Quick find');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', 'quick-find-results');
  const list = document.createElement('ul');
  list.id = 'quick-find-results';
  list.setAttribute('role', 'listbox');
  const hint = document.createElement('p');
  hint.className = 'quick-find-hint';
  hint.textContent = '↑ ↓ to choose · Enter to run · Esc to close';
  dialog.append(input, list, hint);
  document.body.append(dialog);
  let entries = [],
    shown = [],
    chosen = 0;
  function paint() {
    shown = rankEntries(entries, input.value);
    chosen = Math.min(chosen, Math.max(0, shown.length - 1));
    list.replaceChildren(
      ...shown.map((entry, i) => {
        const item = document.createElement('li');
        item.id = 'quick-find-' + i;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(i === chosen));
        const kind = document.createElement('span');
        kind.className = 'quick-find-kind';
        kind.textContent = KIND_LABELS[entry.kind] || entry.kind;
        const label = document.createElement('span');
        label.textContent = entry.label;
        item.append(kind, label);
        if (entry.detail) {
          const detail = document.createElement('small');
          detail.textContent = entry.detail;
          item.append(detail);
        }
        item.addEventListener('pointerdown', (e) => e.preventDefault());
        item.addEventListener('click', () => choose(i));
        return item;
      }),
    );
    if (!shown.length) {
      const none = document.createElement('li');
      none.className = 'quick-find-none';
      none.textContent = 'Nothing matches “' + input.value.trim() + '”.';
      list.append(none);
    }
    input.setAttribute('aria-activedescendant', shown.length ? 'quick-find-' + chosen : '');
    list.children[chosen]?.scrollIntoView?.({ block: 'nearest' });
  }
  function choose(i) {
    const entry = shown[i];
    if (!entry) return;
    close();
    try {
      entry.run();
    } catch (error) {
      notify?.(error.message);
    }
  }
  function open() {
    if (dialog.open) return input.select();
    // In another language both its words and the English ones find a thing. Cues and scenes keep their names.
    entries = sources().map((e) => {
      const label = e.kind === 'cue' || e.kind === 'scene' ? null : say(e.label);
      return label ? { ...e, label, search: (e.search || '') + ' ' + e.label } : e;
    });
    input.value = '';
    chosen = 0;
    paint();
    dialog.showModal();
    input.focus();
  }
  function close() {
    if (dialog.open) dialog.close();
  }
  input.addEventListener('input', () => {
    chosen = 0;
    paint();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) chosen = (chosen + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      paint();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(chosen);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
    // Keys typed here never reach the show's shortcuts.
    e.stopPropagation();
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        e.preventDefault();
        e.stopPropagation();
        open();
      }
    },
    true,
  );
  openButton?.addEventListener('click', open);
  return { open, close };
}
