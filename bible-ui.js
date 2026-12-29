// Bible verses for the text overlay: open a translation once, then type a place or some
// words. The files stay in this browser; none come with the studio.
import { passage, passageSections, readBible, readReference, searchBible } from './bible-text.js';
import { decodeText } from './xml-tree.js';

const DB = 'eidolarium-bibles';
export function createBibleStore(idb = globalThis.indexedDB) {
  const run = (mode, act) =>
    new Promise((resolve, reject) => {
      const open = idb.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore('bibles');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result,
          t = db.transaction('bibles', mode),
          r = act(t.objectStore('bibles'));
        t.oncomplete = () => (db.close(), resolve(r.result));
        t.onerror = t.onabort = () => (db.close(), reject(t.error));
      };
    });
  return { names: () => run('readonly', (s) => s.getAllKeys()), get: (name) => run('readonly', (s) => s.get(name)), put: (b) => run('readwrite', (s) => s.put(b, b.name)), remove: (name) => run('readwrite', (s) => s.delete(name)) };
}

/** show(sections, title) puts a passage in the words and on the screen; put(sections, title) only in the words. */
export function mountBible(host, { show, put, notify, store = createBibleStore() }) {
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };
  const pick = el('select', { id: 'bible-pick', ariaLabel: 'Translation' }),
    file = el('input', { type: 'file', hidden: true, id: 'bible-file', accept: '.xml,.usfx,.osis,.txt,.vpl' }),
    place = el('input', { type: 'text', id: 'bible-place', maxLength: 80, placeholder: 'John 3:16-17, or words to look for', autocomplete: 'off' }),
    answer = el('p', { className: 'to-hint', id: 'bible-answer' }),
    found = el('ol', { className: 'to-list', id: 'bible-found', hidden: true }),
    button = (id, text, act) => el('button', { type: 'button', className: 'secondary', id, textContent: text, onclick: act }),
    remove = button('bible-remove', 'Remove', async () => {
      await store.remove(pick.value).catch(() => {});
      bible = null;
      fill();
    });
  answer.setAttribute('role', 'status');
  let bible = null;
  const box = el('details', { className: 'to-bible' }, el('summary', { textContent: 'Bible verses' }),
    el('div', { className: 'to-body' },
      el('div', { className: 'to-buttons' }, pick, button('bible-open', 'Open a Bible file…', () => file.click()), remove, file),
      el('label', { className: 'to-line', textContent: 'Place or words' }, place),
      el('div', { className: 'to-buttons' }, button('bible-show', 'Show', () => go(show)), button('bible-put', 'Put in the box', () => go(put))),
      answer, found));
  host.append(box);
  async function fill(name) {
    const names = await store.names().catch(() => []);
    pick.replaceChildren(...names.map((n) => el('option', { value: n, textContent: n })));
    pick.hidden = remove.hidden = !names.length;
    if (name) pick.value = name;
    answer.textContent = names.length ? '' : 'Open a translation you may use: an OpenSong, Zefania, OSIS or USFX file.';
  }
  async function current() {
    if (!pick.value) throw new Error('Open a Bible file first.');
    if (bible?.name !== pick.value) bible = await store.get(pick.value);
    if (!bible) throw new Error('That Bible is no longer kept in this browser. Open its file again.');
    return bible;
  }
  async function go(use) {
    const wanted = place.value.trim();
    if (!wanted) return;
    found.hidden = true;
    try {
      const b = await current();
      if (readReference(wanted)) {
        const got = passage(b, wanted);
        answer.textContent = got.title;
        return use(passageSections(got, b.name), got.title);
      }
      const hits = searchBible(b, wanted);
      answer.textContent = hits.length ? 'Choose a verse.' : 'No verse in ' + b.name + ' has all these words.';
      found.replaceChildren(...hits.map((h) => el('li', {}, el('button', {
        type: 'button', textContent: h.place + ': ' + h.text,
        onclick() {
          place.value = h.place;
          go(use);
        },
      }))));
      found.hidden = !hits.length;
    } catch (e) {
      answer.textContent = e.message;
    }
  }
  place.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    go(show);
  });
  file.onchange = async () => {
    const chosen = file.files[0];
    file.value = '';
    if (!chosen) return;
    if (chosen.size > 60 * 1048576) return notify('That file is too large for a Bible.');
    answer.textContent = 'Reading ' + chosen.name + '…';
    try {
      const got = readBible(decodeText(await chosen.arrayBuffer()), chosen.name);
      await store.put(got);
      bible = got;
      await fill(got.name);
      answer.textContent = got.name + ' is ready, with ' + got.books.length + (got.books.length === 1 ? ' book.' : ' books.');
    } catch (e) {
      answer.textContent = e.message || 'This browser could not keep the file.';
    }
  };
  box.addEventListener('toggle', () => box.open && fill(pick.value), { once: true });
  return { refresh: fill };
}
