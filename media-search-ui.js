// Find online: searches free media libraries through the launcher, and hands
// the chosen picture or clip on as a file, with its credit.
import { creditsText, licenceNote } from './media-credits.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/webm': 'webm', 'video/mp4': 'mp4', 'video/ogg': 'ogv', 'application/ogg': 'ogv' };
const HEADERS = { 'X-Eidolarium-Bridge': '1' };
const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

let credited = () => {};
/** Called with the credit of every file that was used. */
export function onMediaCredit(handler) {
  credited = handler;
}

async function answer(path, options) {
  let r;
  try {
    r = await fetch(path, { cache: 'no-store', ...options, headers: { ...HEADERS, ...options?.headers } });
  } catch {
    throw new Error('The studio’s launcher is not reachable. Online search needs it.');
  }
  if (r.ok) return r;
  const why = await r.json().catch(() => null);
  throw new Error(why?.error || 'The launcher could not do that.');
}

/** use(file, item) places the file and resolves to whether it did. */
export function openMediaSearch({ kinds = ['image', 'video'], use }) {
  const dialog = el('dialog', 'media-search');
  dialog.setAttribute('aria-label', 'Find pictures and clips online');
  const form = el('form', 'media-search-form'),
    words = el('input'),
    kind = el('select'),
    library = el('select'),
    go = el('button', 'primary', 'Search'),
    close = el('button', 'secondary', 'Close');
  words.type = 'search';
  words.placeholder = 'For example: nebula, smoke, city at night';
  words.setAttribute('aria-label', 'What to look for');
  kind.setAttribute('aria-label', 'Kind');
  for (const k of kinds) kind.add(new Option(k === 'image' ? 'Pictures' : 'Clips', k));
  library.setAttribute('aria-label', 'Library');
  library.append(new Option('Wikimedia Commons', 'commons'), new Option('Openverse', 'openverse'));
  close.type = 'button';
  form.append(words, kind, library, go, close);
  const about = el('p', 'hint', 'Your words go to the chosen library only when you press Search. Each result shows its licence; what you use is added to the show’s credits.'),
    status = el('p', 'media-search-status'),
    list = el('div', 'media-search-list'),
    more = el('button', 'secondary', 'More results');
  status.setAttribute('role', 'status');
  more.type = 'button';
  more.hidden = true;
  dialog.append(form, about, status, list, more);
  document.body.append(dialog);
  let page = 0,
    ticket = 0;
  const syncKind = () => {
    // Openverse has pictures only.
    library.options[1].disabled = kind.value === 'video';
    if (kind.value === 'video') library.value = 'commons';
  };
  kind.onchange = syncKind;
  syncKind();
  async function choose(item, button) {
    const mine = ++ticket;
    for (const b of list.querySelectorAll('button')) b.disabled = true;
    status.textContent = 'Fetching ' + item.title + '…';
    try {
      const r = await answer('/api/media-found?id=' + item.id);
      const blob = await r.blob();
      const name = (item.title.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'Found').slice(0, 100) + '.' + (EXT[blob.type] ?? 'bin');
      if (mine !== ticket || !dialog.isConnected) return;
      if (await use(new File([blob], name, { type: blob.type }), item)) {
        credited(item);
        button.textContent = 'Used';
        status.textContent = item.title + ' is in the show, and its credit is saved with it.';
      } else status.textContent = item.title + ' could not be added.';
    } catch (e) {
      if (mine === ticket) status.textContent = e.message;
    } finally {
      if (mine === ticket) for (const b of list.querySelectorAll('button')) b.disabled = false;
    }
  }
  function card(item) {
    const box = el('article', 'media-search-card'),
      img = el('img'),
      take = el('button', 'secondary', 'Use');
    img.alt = '';
    img.loading = 'lazy';
    // An image tag cannot send the bridge header, so the thumbnail is fetched.
    answer('/api/media-found?thumb=1&id=' + item.id)
      .then((r) => r.blob())
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        img.onload = img.onerror = () => URL.revokeObjectURL(url);
        img.src = url;
        img.loading = 'eager';
      })
      .catch(() => {});
    const licence = item.licenceUrl ? el('a', null, item.licence) : el('span', null, item.licence);
    if (item.licenceUrl) Object.assign(licence, { href: item.licenceUrl, target: '_blank', rel: 'noopener noreferrer' });
    const title = item.page ? el('a', 'media-search-title', item.title) : el('span', 'media-search-title', item.title);
    if (item.page) Object.assign(title, { href: item.page, target: '_blank', rel: 'noopener noreferrer' });
    const facts = el('small', null, [item.by, item.width && item.height ? item.width + ' × ' + item.height : '', item.seconds ? clock(item.seconds) : ''].filter(Boolean).join(' · '));
    take.type = 'button';
    take.setAttribute('aria-label', 'Use ' + item.title);
    take.onclick = () => choose(item, take);
    box.append(img, title, facts, licence);
    const note = licenceNote(item.licence);
    if (note) box.append(el('small', 'media-search-note', note));
    box.append(take);
    return box;
  }
  async function search(next) {
    const mine = ++ticket;
    page = next;
    status.textContent = 'Searching…';
    go.disabled = more.disabled = true;
    try {
      const r = await answer('/api/media-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: words.value, kind: kind.value, library: library.value, page }),
      });
      const found = await r.json();
      if (mine !== ticket) return;
      if (!found.ok) throw new Error(found.error);
      if (!page) list.replaceChildren();
      list.append(...found.items.map(card));
      more.hidden = !found.items.length;
      status.textContent = found.items.length ? '' : page ? 'No more results.' : 'Nothing found. Try other words.';
    } catch (e) {
      if (mine === ticket) status.textContent = e.message;
    } finally {
      go.disabled = more.disabled = false;
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    search(0);
  };
  more.onclick = () => search(page + 1);
  close.onclick = () => dialog.close();
  dialog.onclose = () => {
    ticket++;
    dialog.remove();
  };
  dialog.showModal();
  words.focus();
}

/** The credits of the show's online media: shown only when there are any. */
export function mountMediaCredits({ host, getCredits, change, download, notify }) {
  const panel = el('details', 'panel media-credits'),
    head = el('summary'),
    list = el('ul'),
    row = el('div', 'ws-buttons'),
    copy = el('button', 'secondary', 'Copy credits'),
    save = el('button', 'secondary', 'Save as text');
  panel.id = 'media-credits';
  copy.type = save.type = 'button';
  row.append(copy, save);
  panel.append(head, list, row);
  host.append(panel);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(creditsText(getCredits()));
      notify('The credits are on the clipboard.');
    } catch {
      notify('The browser did not allow copying. Use Save as text.');
    }
  };
  save.onclick = () => download(new Blob([creditsText(getCredits())], { type: 'text/plain' }), 'credits.txt');
  function render() {
    const credits = getCredits();
    panel.hidden = !credits.length;
    head.textContent = 'Media credits (' + credits.length + ')';
    list.replaceChildren(
      ...credits.map((c, i) => {
        const item = el('li'),
          title = el(c.page ? 'a' : 'span', null, c.title),
          remove = el('button', 'text-button', 'Remove');
        if (c.page) Object.assign(title, { href: c.page, target: '_blank', rel: 'noopener noreferrer' });
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remove the credit of ' + c.title);
        remove.onclick = () => {
          change(credits.filter((_, k) => k !== i));
          render();
        };
        item.append(title, ' ' + [c.by, c.licence, c.library].filter(Boolean).join(' · ') + ' ', remove);
        return item;
      }),
    );
  }
  render();
  return { render };
}
