// Where library items come from: your own library in this browser, the server you
// are signed in to, and the community library, which also comes with Eidolarium
// and is kept for use without the internet.
import { personalKey } from './account-client.js';
import { isItemId, readIndex, readItem, slugOf } from './library-item.js';

export const COMMUNITY_ADDRESS = 'https://raw.githubusercontent.com/cephyrixzyth/Eidolarium/main/library/';
export const COMMUNITY_PAGE = 'https://github.com/cephyrixzyth/Eidolarium/tree/main/library';
const KEPT = 60; // community items kept for use offline

/** store: { get, put, delete } for text (snapshotStore). request: accountRequest, or null without sign-in. */
export function createLibrary({ store, request = null, address = () => COMMUNITY_ADDRESS, bundled = 'library/', fetchImpl = (...a) => fetch(...a) }) {
  const mine = personalKey('library:mine');
  const readJson = async (key, fallback) => {
    try {
      return JSON.parse(await store.get(key)) ?? fallback;
    } catch {
      return fallback;
    }
  };
  // One change at a time, so two quick ones do not overwrite each other.
  let last = Promise.resolve();
  const inTurn = (run) => (last = last.catch(() => {}).then(run));
  const base = () => {
    const url = new URL(address() || COMMUNITY_ADDRESS, globalThis.location?.href);
    if (!/^https?:$/.test(url.protocol)) throw new Error('The library address must start with https://.');
    return url.href.replace(/\/?(library\.json)?$/, '/');
  };
  async function get(url, most, options) {
    let r;
    try {
      r = await fetchImpl(url, { credentials: 'same-origin', ...options });
    } catch {
      throw new Error('The library could not be reached.');
    }
    if (!r.ok) throw new Error(r.status === 404 ? 'That is not in the library.' : 'The library answered ' + r.status + '.');
    const text = await r.text();
    if (text.length > most) throw new Error('That is too large to be a library item.');
    return text;
  }

  const own = {
    list: async () => (await readJson(mine, [])).map((e) => ({ ...e, source: 'mine', own: true })),
    open: async (id) => readItem((await store.get(mine + ':' + id)) || 'null'),
    add: (item) =>
      inTurn(async () => {
        const id = slugOf(item.title);
        const { doc: _, format: __, version: ___, ...meta } = readItem(item);
        const text = JSON.stringify(item);
        await store.put(mine + ':' + id, text);
        await store.put(mine, JSON.stringify([{ id, ...meta, bytes: text.length, at: Date.now() }, ...(await readJson(mine, []))]));
        return id;
      }),
    remove: (id) =>
      inTurn(async () => {
        await store.put(mine, JSON.stringify((await readJson(mine, [])).filter((e) => e.id !== id)));
        await store.delete(mine + ':' + id);
      }),
  };
  const server = request && {
    list: async () => (await request('library')).items.map((e) => ({ ...e, tags: e.tags || [], source: 'server', at: e.at * 1000 })),
    open: async (id) => readItem((await request('library/open?id=' + encodeURIComponent(id))).text),
    add: async (item) => (await request('library/add', { item })).id,
    remove: (id) => request('library/remove', { id }),
  };
  const community = {
    /** What is known without asking the internet: the last list that was fetched, or the one that came with Eidolarium. */
    async list() {
      const cached = await readJson('library:community:' + base(), null);
      const shipped = await get(bundled + 'library.json', 8e6)
        .then(readIndex)
        .catch(() => []);
      const here = new Set(shipped.map((e) => e.id));
      let items = shipped;
      try {
        if (cached) items = readIndex(cached.index);
      } catch {}
      return { items: items.map((e) => ({ ...e, source: 'community', bundled: here.has(e.id) })), at: cached?.at || 0 };
    },
    /** Asks the library for its newest list. */
    async refresh() {
      const text = await get(base() + 'library.json', 8e6, { cache: 'no-cache' });
      readIndex(text);
      await store.put('library:community:' + base(), JSON.stringify({ at: Date.now(), index: JSON.parse(text) }));
      return community.list();
    },
    async open(id) {
      if (!isItemId(id)) throw new Error('That is not in the library.');
      const key = 'library:item:' + base() + id;
      const file = 'items/' + id + '.json';
      // An item never changes once it is in the library, so a copy that is here is as good.
      const here = (await store.get(key).catch(() => null)) || (await get(bundled + file, 8e6).catch(() => null));
      if (here) {
        try {
          return readItem(here);
        } catch {}
      }
      const text = await get(base() + file, 8e6);
      const item = readItem(text);
      void inTurn(async () => {
        await store.put(key, text);
        const kept = [key, ...(await readJson('library:kept', [])).filter((k) => k !== key)];
        for (const k of kept.splice(KEPT)) await store.delete(k);
        await store.put('library:kept', JSON.stringify(kept));
      }).catch(() => {});
      return item;
    },
  };
  return { own, server, community, source: (name) => ({ mine: own, server, community })[name] };
}
