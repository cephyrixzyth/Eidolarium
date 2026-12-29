// The Library window: looks and shows to take into this studio, from your own
// library, the server you share with others and the community, and a form to put
// one of yours there.
import { uiLocale } from './languages.js';
import { COMMUNITY_PAGE } from './library-store.js';
import { LICENCES, ORDERS, cleanTags, communityProblem, findItems, readItem, slugOf, sortItems, tagCounts, videosIn } from './library-item.js';
import { ask, copyLink, itemLink, readItemLink } from './look-link.js';

const el = (tag, props = {}, ...children) => {
  const { dataset, ...rest } = props;
  const n = Object.assign(document.createElement(tag), rest);
  Object.assign(n.dataset, dataset);
  n.append(...children.filter((c) => c != null && c !== false));
  return n;
};
const button = (text, run, props = {}) => el('button', { type: 'button', className: 'secondary', textContent: text, onclick: run, ...props });
const SOURCES = { mine: 'Yours', server: 'This server', community: 'Community' };
const SHOWN = 60;
const kindName = (kind) => (kind === 'show' ? 'Show' : 'Look');
const count = (n, one, many) => n + ' ' + (n === 1 ? one : many);

/**
 * library: createLibrary(). studio: {
 *   make(kind) → { title, doc, thumb }   the show, or the look on screen, ready to share
 *   use(item) → true when it was opened or added
 *   author: { get, set }                 the name used last time
 *   preview(item) → { canvas, stop() }   the look moving by itself, without the show
 *   openLink(address), download(blob, name), notify(text) }
 */
export function mountLibrary(library, studio) {
  const { notify } = studio;
  const dialog = el('dialog', { id: 'library-window', className: 'start-window library-window' });
  dialog.setAttribute('aria-labelledby', 'library-title');
  document.body.append(dialog);
  let items = [],
    fetched = 0,
    limit = SHOWN,
    problem = '',
    busy = false;
  const want = { words: '', kind: '', source: '', tag: '', order: 'new' };

  const close = button('×', () => dialog.close(), { className: 'icon-button', title: 'Close' });
  close.setAttribute('aria-label', 'Close the library');
  const search = el('input', { type: 'search', id: 'library-search', placeholder: 'Search titles, names and tags' });
  search.setAttribute('aria-label', 'Search the library');
  const pick = (id, label, options, key) => {
    const s = el('select', { id });
    s.setAttribute('aria-label', label);
    for (const [value, text] of options) s.append(new Option(text, value));
    s.onchange = () => ((want[key] = s.value), (limit = SHOWN), render());
    return s;
  };
  const kind = pick('library-kind', 'Looks or shows', [['', 'Looks and shows'], ['look', 'Looks'], ['show', 'Shows']], 'kind');
  const source = pick('library-source', 'Where from', [['', 'From everywhere'], ...Object.entries(SOURCES).filter(([id]) => library.source(id))], 'source');
  const tag = pick('library-tag', 'Tag', [['', 'All tags']], 'tag');
  const order = pick('library-order', 'Order', Object.entries(ORDERS).filter(([id]) => id !== 'taken' || library.rates.shared), 'order');
  search.oninput = () => ((want.words = search.value), (limit = SHOWN), render());
  const online = button('Look for new community items', () => refresh(), { id: 'library-refresh', title: 'Asks the community library on the internet for its newest list' });
  const put = button('Add yours…', () => openForm(), { id: 'library-add', className: 'primary' });
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, id: 'library-file' });
  const fromFile = button('Open an item file…', () => file.click());
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      const item = readItem(await f.text());
      await library.own.add(item);
      await load();
      notify('Added ' + item.title + ' to your library.');
    } catch (e) {
      notify(e.message);
    }
  };
  const status = el('p', { className: 'library-status', id: 'library-status' });
  status.setAttribute('role', 'status');
  const grid = el('ul', { className: 'start-grid library-grid', id: 'library-list' });
  const more = button('Show more', () => ((limit += SHOWN), render()));
  const form = el('form', { className: 'library-form', id: 'library-form', hidden: true });
  dialog.append(el('div', { className: 'rev-head' }, el('h2', { id: 'library-title', textContent: 'Shared library' }), close), el('div', { className: 'library-bar' }, search, kind, source, tag, order), el('div', { className: 'start-quick' }, put, fromFile, online, file), form, status, grid, more);
  dialog.addEventListener('click', (e) => e.target === dialog && dialog.close());
  dialog.addEventListener('close', () => stopTrying());

  async function load() {
    const lists = await Promise.allSettled([library.own.list(), library.server?.list() ?? [], library.community.list()]);
    problem = lists.filter((l) => l.status === 'rejected').map((l) => l.reason.message).join(' ');
    const [own, server, community] = lists.map((l) => l.value);
    fetched = community?.at || 0;
    items = [...(own || []), ...(server || []), ...(community?.items || [])];
    await rateAll();
    const tags = tagCounts(items).slice(0, 80);
    tag.replaceChildren(new Option('All tags', ''), ...tags.map(([name, n]) => new Option(name + ' (' + n + ')', name)));
    if (!tags.some(([name]) => name === want.tag)) want.tag = '';
    tag.value = want.tag;
    render();
  }
  async function rateAll() {
    const rateOf = await library.rates.load();
    for (const e of items) e.rate = rateOf(e);
  }
  // One look at a time moves in its card, with the sound that plays, and leaves the show alone.
  let trying = null;
  function stopTrying() {
    if (!trying) return;
    trying.stop();
    trying.canvas.remove();
    trying.button.textContent = 'Try';
    trying.button.setAttribute('aria-pressed', 'false');
    trying = null;
  }
  async function tryOut(entry, art, button) {
    const again = trying?.button === button;
    stopTrying();
    if (again) return;
    button.textContent = 'Loading…';
    try {
      const shown = await studio.preview(await open(entry));
      if (!button.isConnected || !dialog.open) return shown.stop();
      trying = { ...shown, button };
      art.append(shown.canvas);
      button.textContent = 'Stop';
      button.setAttribute('aria-pressed', 'true');
    } catch (e) {
      button.textContent = 'Try';
      throw e;
    }
  }
  function stars(entry) {
    const r = entry.rate,
      box = el('span', { className: 'library-stars' });
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Your stars for ' + entry.title);
    const say = el('small');
    const show = () => {
      const now = entry.rate;
      [...box.querySelectorAll('button')].forEach((b, i) => {
        b.textContent = i < (now?.mine || 0) ? '★' : '☆';
        b.setAttribute('aria-pressed', String(now?.mine === i + 1));
      });
      say.textContent = [now?.votes && (library.rates.shared && entry.source !== 'mine' ? (now.sum / now.votes).toFixed(1) + ' of 5 from ' + count(now.votes, 'person', 'people') : ''), now?.taken && 'used by ' + now.taken].filter(Boolean).join(', ');
    };
    const send = (n, note) =>
      run(async () => {
        await library.rates.rate(entry, n, note);
        await rateAll();
        show();
        words.hidden = !entry.rate?.mine;
      });
    for (let n = 1; n <= 5; n++) {
      const b = el('button', { type: 'button', className: 'library-star', title: count(n, 'star', 'stars') });
      b.setAttribute('aria-label', count(n, 'star', 'stars'));
      // The same star again takes it back.
      b.onclick = () => send(entry.rate?.mine === n ? 0 : n, entry.rate?.note || '');
      box.append(b);
    }
    const words = el('input', { type: 'text', maxLength: 200, placeholder: 'What you think of it', value: r?.note || '', hidden: !r?.mine });
    words.setAttribute('aria-label', 'What you think of ' + entry.title);
    words.onchange = () => send(entry.rate?.mine || 0, words.value);
    box.append(say);
    show();
    return [box, words, ...(r?.notes || []).map((n) => el('small', { className: 'library-note', textContent: '“' + n.text + '” ' + n.by + (n.stars ? ', ' + n.stars + ' ★' : '') }))];
  }
  async function refresh() {
    online.disabled = true;
    status.textContent = 'Asking the community library…';
    try {
      const had = items.filter((i) => i.source === 'community').length;
      const { items: now } = await library.community.refresh();
      await load();
      notify(now.length > had ? count(now.length - had, 'new community item.', 'new community items.') : 'You have the newest list.');
    } catch (e) {
      render();
      notify(e.message + ' What is shown is the list from before.');
    } finally {
      online.disabled = false;
    }
  }
  async function run(work) {
    if (busy) return;
    busy = true;
    dialog.setAttribute('aria-busy', 'true');
    try {
      return await work();
    } catch (e) {
      notify(e.message);
    } finally {
      busy = false;
      dialog.removeAttribute('aria-busy');
    }
  }
  const open = (entry) => library.source(entry.source).open(entry.id);

  function card(entry) {
    const art = el('span', { className: 'start-art' });
    if (entry.thumb) art.style.backgroundImage = 'url("' + entry.thumb + '")';
    const use = el('button', { type: 'button', className: 'start-card' }, art, el('strong', { textContent: entry.title }));
    use.title = entry.kind === 'show' ? 'Open this show. Your projector set-up stays, and the show that is open is kept under Recent shows.' : 'Add this look to the show and put it on screen';
    use.setAttribute('aria-label', (entry.kind === 'show' ? 'Open the show ' : 'Add the look ') + entry.title);
    use.onclick = () =>
      run(async () => {
        if (!(await studio.use(await open(entry)))) return;
        void library.rates.took(entry);
        dialog.close();
      });
    const badges = el(
      'span',
      { className: 'library-badges' },
      el('span', { textContent: kindName(entry.kind) }),
      el('span', { textContent: entry.source === 'community' && entry.bundled ? 'Comes with Eidolarium' : SOURCES[entry.source], dataset: { source: entry.source } }),
      entry.made === 'ai' && el('span', { textContent: 'Made with AI' }),
    );
    const who = [entry.author || entry.by, LICENCES.some(([id]) => id === entry.licence) && entry.licence].filter(Boolean).join(' · ');
    const act = (text, title, work) => {
      const b = button(text, () => run(work), { className: 'text-button', title });
      b.setAttribute('aria-label', text + ': ' + entry.title);
      return b;
    };
    const tryButton = act('Try', 'See it move here, with the sound that plays. The show stays as it is', () => tryOut(entry, art, tryButton));
    return el(
      'li',
      { dataset: { id: entry.id } },
      use,
      badges,
      who && el('small', { textContent: who }),
      entry.description && el('small', { textContent: entry.description }),
      entry.tags.length > 0 && el('small', { className: 'library-tags', textContent: entry.tags.map((t) => '#' + t).join(' ') }),
      ...stars(entry),
      el(
        'span',
        { className: 'library-acts' },
        entry.kind === 'look' && tryButton,
        act('Link', 'Copy a link that opens it in another Eidolarium', async () => {
          const base = location.origin + location.pathname;
          const link = entry.source === 'community' ? base + '#library=' + entry.id : await itemLink(await open(entry), base);
          await copyLink(link, 'Copied a link to ' + entry.title + '.', notify);
        }),
        act('Save file', 'Save it as a file', async () => studio.download(new Blob([JSON.stringify(await open(entry))], { type: 'application/json' }), entry.title.replace(/[^\w -]+/g, '') + '.item.json')),
        entry.source !== 'mine' &&
          act('Keep', 'Put a copy in your own library', async () => {
            await library.own.add(await open(entry));
            await load();
            notify('Kept a copy of ' + entry.title + ' in your library.');
          }),
        entry.own &&
          act('Remove', 'Take it out of the library', async () => {
            if (!(await ask('Remove “' + entry.title + '”?', entry.source === 'server' ? 'Nobody on this server can take it any more. Shows that already use it keep it.' : 'It leaves your library. Shows that already use it keep it.', 'Remove'))) return;
            await library.source(entry.source).remove(entry.id);
            await load();
          }),
      ),
    );
  }
  function render() {
    stopTrying();
    const found = sortItems(findItems(items, want), want.order);
    grid.replaceChildren(...found.slice(0, limit).map(card));
    more.hidden = found.length <= limit;
    status.textContent = [
      found.length ? count(found.length, 'item', 'items') : items.length ? 'Nothing fits that search.' : 'Nothing here yet. Add a look or show of your own.',
      fetched ? 'Community list from ' + new Date(fetched).toLocaleDateString(uiLocale(), { dateStyle: 'medium' }) + '.' : '',
      problem,
    ].filter(Boolean).join(' · ');
  }

  // ── Adding one ──
  async function openForm() {
    if (!form.hidden) return void (form.hidden = true);
    const row = (label, ...control) => el('label', {}, el('span', { textContent: label }), ...control);
    const what = el('select', { id: 'library-what' }, new Option('The look on screen', 'look'), new Option('This whole show', 'show'));
    const title = el('input', { type: 'text', id: 'library-name', maxLength: 96, required: true });
    const about = el('input', { type: 'text', maxLength: 500, placeholder: 'What it is good for' });
    const author = el('input', { type: 'text', id: 'library-author', maxLength: 80, value: studio.author.get(), placeholder: 'The name to credit' });
    const licence = el('select', { id: 'library-licence' }, new Option('Not said', ''), ...LICENCES.map(([id, text]) => new Option(text, id)));
    const tags = el('input', { type: 'text', id: 'library-tags', maxLength: 300, placeholder: 'calm, stars, opener' });
    const ai = el('input', { type: 'checkbox' });
    const where = el(
      'select',
      { id: 'library-where' },
      new Option('My library, in this browser', 'mine'),
      ...(library.server ? [new Option('This server, for everybody who can sign in', 'server')] : []),
      new Option('The community library, for everybody', 'community'),
    );
    const note = el('p', { className: 'library-status' });
    const send = el('button', { type: 'submit', className: 'primary', textContent: 'Add' });
    const names = { look: '', show: '' };
    let made = null;
    const prepare = async () => {
      send.disabled = true;
      made = null;
      try {
        const wanted = what.value;
        const next = await studio.make(wanted);
        if (wanted !== what.value || form.hidden) return;
        made = next;
        if (!title.value || title.value === names.look || title.value === names.show) title.value = made.title;
        names[wanted] = made.title;
        send.disabled = false;
      } catch (e) {
        notify(e.message);
      }
      explain();
    };
    const itemNow = () => ({
      format: 'eidolarium-library-item', version: 1, kind: what.value, title: title.value.trim(),
      ...(about.value.trim() && { description: about.value.trim() }),
      ...(author.value.trim() && { author: author.value.trim() }),
      ...(licence.value && { licence: licence.value }),
      ...(ai.checked && { made: 'ai' }),
      tags: cleanTags(tags.value),
      ...(made.thumb && { thumb: made.thumb }),
      doc: made.doc,
    });
    function explain() {
      if (!made) return (note.textContent = '');
      const videos = [...videosIn(made.doc).values()];
      const parts = [];
      if (what.value === 'show') parts.push('Your projector set-up, network addresses, messages to other equipment, scripts, schedule and notes stay out.');
      if (where.value === 'community') {
        const why = communityProblem(itemNow());
        parts.push(why || 'This saves a file and opens the library’s page on GitHub, where you hand it in with an account of yours. It is public once it is accepted.');
        send.disabled = !!why;
        send.textContent = 'Save the file and hand it in';
      } else {
        send.disabled = false;
        send.textContent = 'Add';
        if (videos.length) parts.push('It uses ' + count(videos.length, 'video or sound file', 'video or sound files') + ' (' + videos.slice(0, 3).join(', ') + (videos.length > 3 ? '…' : '') + '), which ' + (where.value === 'server' ? 'come along from your account.' : 'stay in this browser.'));
      }
      note.textContent = parts.join(' ');
    }
    what.onchange = prepare;
    for (const n of [where, licence]) n.onchange = explain;
    author.oninput = explain;
    form.replaceChildren(
      row('What', what), row('Title', title), row('About it', about), row('Your name', author), row('Others may use it for', licence), row('Tags', tags),
      el('label', { className: 'library-check' }, ai, ' Made with AI'), row('Where', where), note, el('span', { className: 'start-quick' }, send, button('Cancel', () => (form.hidden = true))),
    );
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!made || !title.value.trim()) return title.focus();
      void run(async () => {
        const item = readItem(itemNow());
        studio.author.set(author.value.trim());
        if (where.value === 'community') {
          studio.download(new Blob([JSON.stringify(item)], { type: 'application/json' }), slugOf(item.title) + '.json');
          studio.openLink(COMMUNITY_PAGE);
          notify('Saved the file. On the page that opened, Handing something in says where it goes.');
        } else {
          await library.source(where.value).add(item);
          await load();
          notify('Added ' + item.title + (where.value === 'server' ? '. Everybody on this server can take it now.' : ' to your library.'));
        }
        form.hidden = true;
      });
    };
    form.hidden = false;
    title.focus();
    await prepare();
  }

  return {
    async open({ kind: only = '' } = {}) {
      kind.value = want.kind = only;
      form.hidden = true;
      if (!dialog.open) dialog.showModal();
      search.focus();
      render();
      await load();
    },
    close: () => dialog.close(),
    /** A link that holds an item, or names one in the community library. Asks first. */
    async openLink(link) {
      const { item, id } = await readItemLink(link);
      const found = item || (await library.community.open(id));
      const missing = videosIn(found.doc).size;
      const words = [
        found.kind === 'show' ? 'This link holds a show with ' + count(found.doc.cues.length, 'cue', 'cues') : 'This link holds a look',
        found.author ? ' by ' + found.author : '',
        found.licence ? ' (' + found.licence + ')' : '',
        found.kind === 'show' ? '. It takes the place of the show that is open, which is kept under Recent shows. Your projector set-up stays.' : '. It joins the scene library of this show and goes on screen.',
        missing ? ' ' + count(missing, 'video or sound file is', 'video or sound files are') + ' not in the link.' : '',
      ].join('');
      if (await ask((found.kind === 'show' ? 'Open “' : 'Add “') + found.title + '”?', words, found.kind === 'show' ? 'Open show' : 'Add look')) await studio.use(found);
    },
  };
}
