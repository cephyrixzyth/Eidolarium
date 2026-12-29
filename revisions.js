// Show revisions: named versions you save on purpose plus automatic
// checkpoints every few minutes while the show changes. The show text lives in
// the browser database (snapshotStore, which the clip sweep also reads, so the
// clips a revision uses are kept); a small list lives in localStorage.
import { uiLocale } from './languages.js';
export const REVISIONS_KEY = 'eidolarium.revisions.v1';
export const MAX_NAMED = 50;
const PREFIX = 'revision:';

// A short fingerprint, to skip checkpoints when nothing changed.
export function fingerprint(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return text.length + ':' + (h >>> 0).toString(36);
}

export function cleanRevisionName(name) {
  return String(name ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 60);
}

// Which automatic checkpoints to drop so that `keep` remain (oldest first).
export function pruneAuto(list, keep) {
  const autos = list.filter((r) => r.auto).sort((a, b) => b.at - a.at);
  return autos.slice(Math.max(0, keep)).map((r) => r.id);
}

export function createRevisions({ store, storage = globalThis.localStorage, key = REVISIONS_KEY, now = () => Date.now() }) {
  const read = () => {
    try {
      const list = JSON.parse(storage?.getItem(key) || '[]');
      return Array.isArray(list) ? list.filter((r) => r && typeof r.id === 'string' && Number.isFinite(r.at)) : [];
    } catch {
      return [];
    }
  };
  const write = (list) => {
    try {
      storage.setItem(key, JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  };
  let seq = 0;
  return {
    // Newest first.
    list: () => read().sort((a, b) => b.at - a.at),
    async save(text, { name = '', auto = false, show = '', keepAuto = 20 } = {}) {
      const list = read();
      const clean = cleanRevisionName(name);
      if (!auto && !clean) throw new Error('Give the revision a name.');
      if (!auto && list.filter((r) => !r.auto).length >= MAX_NAMED)
        throw new Error('Keep up to ' + MAX_NAMED + ' named revisions. Delete one first.');
      const at = now();
      const id = PREFIX + at.toString(36) + '-' + (seq++).toString(36);
      await store.put(id, text);
      const entry = { id, at, auto, name: clean, show: String(show).slice(0, 72), size: text.length, print: fingerprint(text) };
      list.push(entry);
      const drop = auto ? pruneAuto(list, keepAuto) : [];
      const next = list.filter((r) => !drop.includes(r.id));
      if (!write(next)) {
        await store.delete(id);
        throw new Error('Browser storage is full.');
      }
      for (const old of drop) await Promise.resolve(store.delete(old)).catch(() => {});
      return entry;
    },
    async text(id) {
      const text = await store.get(id);
      if (typeof text !== 'string') throw new Error('That revision is no longer in browser storage.');
      return text;
    },
    rename(id, name) {
      const clean = cleanRevisionName(name);
      if (!clean) throw new Error('Give the revision a name.');
      const list = read();
      const r = list.find((x) => x.id === id);
      if (!r) return false;
      r.name = clean;
      r.auto = false;
      return write(list);
    },
    async remove(id) {
      write(read().filter((r) => r.id !== id));
      await Promise.resolve(store.delete(id)).catch(() => {});
    },
    // The newest checkpoint's fingerprint, for skipping unchanged checkpoints.
    latestPrint: () => read().sort((a, b) => b.at - a.at)[0]?.print || '',
  };
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// The Revisions dialog, opened from the rail. restore(text) opens a revision
// as the current show (the show it replaces goes to Restore previous).
export function mountRevisions({ button, revisions, showText, showName, restore, notify, settings }) {
  const dialog = el('dialog', 'revisions-dialog');
  dialog.id = 'revisions-dialog';
  dialog.setAttribute('aria-label', 'Show revisions');
  document.body.append(dialog);
  const when = (at) => new Date(at).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' });

  async function saveNamed(name) {
    try {
      const r = await revisions.save(showText(), { name, show: showName() });
      notify('Saved revision "' + r.name + '".');
      render();
    } catch (e) {
      notify(e.message);
    }
  }
  function render() {
    const head = el('div', 'rev-head');
    head.append(el('h2', null, 'Revisions'));
    const close = el('button', 'icon-button', '×');
    close.type = 'button';
    close.title = close.ariaLabel = 'Close revisions';
    close.onclick = () => dialog.close();
    head.append(close);
    const form = el('form', 'rev-save');
    const name = el('input');
    Object.assign(name, { type: 'text', id: 'revision-name', maxLength: 60, placeholder: 'Name this version, e.g. Before soundcheck', autocomplete: 'off' });
    name.setAttribute('aria-label', 'Revision name');
    const save = el('button', 'secondary', 'Save revision');
    save.id = 'revision-save';
    form.append(name, save);
    form.onsubmit = (e) => {
      e.preventDefault();
      saveNamed(name.value);
    };
    const minutes = settings.get('revisions.autoMinutes');
    const note = el(
      'p',
      'rev-note',
      minutes
        ? 'A checkpoint is also kept every ' + minutes + ' minutes while the show changes (Settings › Revisions). Restoring keeps the current show under Restore previous.'
        : 'Automatic checkpoints are off (Settings › Revisions). Restoring keeps the current show under Restore previous.',
    );
    const list = el('ul', 'rev-list');
    list.id = 'revision-list';
    const items = revisions.list();
    if (!items.length) list.append(el('li', 'rev-empty', 'No revisions yet.'));
    for (const r of items) {
      const li = el('li');
      li.dataset.id = r.id;
      li.dataset.auto = String(!!r.auto);
      const label = el('div', 'rev-label');
      label.append(el('strong', null, r.auto ? 'Checkpoint' : r.name), el('small', null, when(r.at) + (r.show ? ' · ' + r.show : '')));
      const open = el('button', 'secondary', 'Restore');
      open.type = 'button';
      open.onclick = async () => {
        try {
          const text = await revisions.text(r.id);
          dialog.close();
          if (await restore(text)) notify('Restored ' + (r.auto ? 'the checkpoint from ' + when(r.at) : '"' + r.name + '"') + '. The show it replaced is under Restore previous.');
        } catch (e) {
          notify(e.message);
        }
      };
      const keep = el('button', 'text-button', r.auto ? 'Keep' : 'Rename');
      keep.type = 'button';
      keep.title = r.auto ? 'Name this checkpoint so it is never pruned' : 'Rename this revision';
      keep.onclick = () => {
        const input = el('input');
        Object.assign(input, { type: 'text', maxLength: 60, value: r.name || 'Checkpoint ' + when(r.at) });
        input.setAttribute('aria-label', 'Revision name');
        const done = () => {
          try {
            revisions.rename(r.id, input.value);
          } catch (e) {
            notify(e.message);
          }
          render();
        };
        input.onkeydown = (e) => {
          if (e.key === 'Enter') done();
          if (e.key === 'Escape') {
            e.preventDefault();
            render();
          }
        };
        input.onblur = done;
        label.firstChild.replaceWith(input);
        input.select();
      };
      const del = el('button', 'text-button', 'Delete');
      del.type = 'button';
      del.onclick = async () => {
        if (!r.auto && !confirm('Delete the revision "' + r.name + '"?')) return;
        await revisions.remove(r.id);
        render();
      };
      li.append(label, open, keep, del);
      list.append(li);
    }
    dialog.replaceChildren(head, form, note, list);
    return name;
  }
  button.onclick = () => {
    const name = render();
    dialog.showModal();
    name.focus();
  };
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });

  // Automatic checkpoints: once a minute, check whether one is due.
  let last = Date.now();
  async function checkpoint(force = false) {
    const minutes = settings.get('revisions.autoMinutes');
    if (!minutes && !force) return null;
    if (!force && Date.now() - last < minutes * 60000) return null;
    const text = showText();
    last = Date.now();
    if (fingerprint(text) === revisions.latestPrint()) return null;
    try {
      const r = await revisions.save(text, { auto: true, show: showName(), keepAuto: settings.get('revisions.keepAuto') });
      if (dialog.open) render();
      return r;
    } catch {
      return null;
    }
  }
  setInterval(checkpoint, 60000);
  return { checkpoint, saveNamed, render };
}
