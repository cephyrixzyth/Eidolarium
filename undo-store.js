// Undo that survives a restart: keeps the undo steps of the cue list, the projection
// mapping and the controls in the browser database, beside the show they belong to.
// Clips that only an undo step still uses are kept too, because the clip sweep reads
// the same store (media-assets.js).
import { fingerprint } from './revisions.js';

const MOST = 6_000_000; // characters for all steps together
const MOST_AT_ONCE = 300_000; // what is written at the last moment, when only localStorage is quick enough

/** The newest steps that fit in `room` characters; `list` ends with the newest. */
export function newestThatFit(list, room) {
  let from = list.length,
    used = 0;
  while (from && used + list[from - 1].length <= room) used += list[--from].length;
  return { steps: list.slice(from), used };
}

/**
 * histories: { name: { dump(room), adopt(kept) } }. saved() is the show text as it was
 * last stored; the steps are taken up again only by the very same show.
 */
export function createUndoStore({ store, key, histories, saved, storage = null, delay = 1200, timers = globalThis }) {
  let timer = 0,
    last = '',
    ready = false;
  function pack(most) {
    const show = saved();
    if (!show) return '';
    const kept = {};
    let room = most;
    for (const [name, history] of Object.entries(histories)) {
      kept[name] = history.dump(room);
      room -= JSON.stringify(kept[name]).length;
      if (room < 0) room = 0;
    }
    return JSON.stringify({ show: fingerprint(show), kept });
  }
  async function write() {
    const text = pack(MOST);
    if (!text || text === last) return;
    last = text;
    await store.put(key, text).catch(() => {});
  }
  return {
    /** Call when the show was stored. */
    touch() {
      if (!ready) return;
      timers.clearTimeout(timer);
      timer = timers.setTimeout(write, delay);
    },
    /** The page is closing: the database would be too slow for what was just changed. */
    close() {
      timers.clearTimeout(timer);
      if (!ready) return;
      try {
        const all = pack(MOST);
        if (all && all !== last) storage.setItem(key, all.length > MOST_AT_ONCE ? pack(MOST_AT_ONCE) : all);
      } catch {
        /* No room: the steps of a moment ago are in the database. */
      }
    },
    /** Takes up the steps of the last visit. `show` is the text that was opened. */
    async restore(show) {
      try {
        const late = storage?.getItem(key);
        storage?.removeItem(key);
        const fits = (text) => {
          const data = show && text ? JSON.parse(text) : null;
          return data?.show === fingerprint(show || '') ? data : null;
        };
        const data = fits(late) || fits(await store.get(key));
        if (!data) return false;
        let any = false;
        for (const [name, history] of Object.entries(histories)) any = history.adopt(data.kept?.[name]) || any;
        return any;
      } catch {
        return false;
      } finally {
        ready = true;
      }
    },
  };
}
