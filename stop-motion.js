// Pictures taken from the live video one by one: by hand for stop motion, or at a steady
// pace for a time-lapse. They are kept in this browser until the clip is made, so closing
// the page does not lose an afternoon's work.
import { encode, fitSize } from './image-sequence.js';

export const MAX_TAKES = 3000;
export const PACES = [1, 86400]; // seconds between two pictures of a time-lapse, the least and the most

/** How long a time-lapse takes and what comes out of it, for the line under the fields. */
export function lapsePlan({ every, count, fps }) {
  return { takes: every * Math.max(0, count - 1), plays: count / fps };
}

export function spell(seconds) {
  const s = Math.round(seconds);
  if (s < 60) return (seconds < 10 ? Math.round(seconds * 10) / 10 : s) + ' s';
  if (s < 3600) return Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : '');
  return Math.floor(s / 3600) + ' h' + (Math.floor(s / 60) % 60 ? ' ' + (Math.floor(s / 60) % 60) + ' min' : '');
}

/** The pictures on this computer, by number. */
export function createTakeStore(name = 'eidolarium-takes') {
  let opening = null;
  const open = () =>
    (opening ||= new Promise((resolve, reject) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('pictures', { autoIncrement: true });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).catch((e) => {
      opening = null;
      throw e;
    }));
  const run = async (mode, act) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('pictures', mode),
        r = act(t.objectStore('pictures'));
      t.oncomplete = () => resolve(r.result);
      t.onerror = t.onabort = () => reject(t.error || new Error('This browser has no room left.'));
    });
  };
  return {
    keys: () => run('readonly', (s) => s.getAllKeys()),
    get: (key) => run('readonly', (s) => s.get(key)),
    add: (blob) => run('readwrite', (s) => s.add(blob)),
    remove: (key) => run('readwrite', (s) => s.delete(key)),
    clear: () => run('readwrite', (s) => s.clear()),
  };
}

/**
 * The pictures and the clock of the time-lapse. grab(): the live video as a Blob, or null
 * while there is none. It goes on while no panel shows it.
 */
export function createTakes({ store, grab, now = () => Date.now(), later = (fn, ms) => setTimeout(fn, ms), cancel = clearTimeout, onChange = () => {} }) {
  let keys = [],
    lapse = null, // { every, left, due, missed }
    timer = 0,
    busy = Promise.resolve(),
    problem = '';
  const loaded = store.keys().then((k) => ((keys = k), onChange())).catch((e) => ((problem = e.message), onChange()));
  // One after another: a picture is never taken while another is being stored.
  const inTurn = (work) => (busy = busy.catch(() => {}).then(work));
  async function shoot() {
    await loaded;
    if (keys.length >= MAX_TAKES) throw new Error('A clip can have up to ' + MAX_TAKES + ' pictures. Make the clip, then start again.');
    const blob = await grab();
    if (!blob) return false;
    keys = [...keys, await store.add(blob)];
    problem = '';
    onChange();
    return true;
  }
  function stop() {
    cancel(timer);
    lapse = null;
    onChange();
  }
  function wait() {
    timer = later(tick, Math.max(0, lapse.due - now()));
  }
  async function tick() {
    const mine = lapse;
    if (!mine) return;
    try {
      const taken = await inTurn(shoot);
      if (lapse !== mine) return;
      if (taken) mine.left--;
      else mine.missed++;
    } catch (e) {
      problem = e.message;
      if (lapse === mine) stop();
      return;
    }
    if (mine.left <= 0) return stop();
    // By the clock, not by adding up waits, so a slow moment does not shift the rest.
    // After a long sleep it goes on from now rather than catching up all at once.
    mine.due += mine.every * 1000;
    if (mine.due < now()) mine.due = now() + mine.every * 1000;
    onChange();
    wait();
  }
  return {
    get keys() {
      return keys;
    },
    get lapse() {
      return lapse && { ...lapse };
    },
    get problem() {
      return problem;
    },
    loaded,
    get: (key) => store.get(key),
    shoot: () => inTurn(shoot),
    async remove(key) {
      await inTurn(() => store.remove(key));
      keys = keys.filter((k) => k !== key);
      onChange();
    },
    async clear() {
      stop();
      await inTurn(() => store.clear());
      keys = [];
      onChange();
    },
    start({ every, count }) {
      stop();
      lapse = { every: Math.min(PACES[1], Math.max(PACES[0], every)), left: Math.max(1, Math.round(count)), due: now(), missed: 0 };
      onChange();
      wait();
    },
    stop,
  };
}

/** Makes a clip of the pictures. back: they also play in reverse, so the loop has no jump. */
export async function takesToClip(takes, { fps = 12, back = false, name = 'Stop motion', progress }) {
  const keys = [...takes.keys];
  if (keys.length < 2) throw new Error('Take at least two pictures first.');
  const order = back ? [...keys, ...keys.slice(1, -1).reverse()] : keys;
  const first = await createImageBitmap(await takes.get(keys[0]));
  const [w, h] = fitSize(first.width, first.height);
  first.close();
  async function* frames() {
    for (const key of order) {
      const image = await createImageBitmap(await takes.get(key));
      yield { image, duration: 1e6 / fps, close: () => image.close() };
    }
  }
  const out = await encode(frames(), w, h, fps, (n) => progress?.(n / order.length));
  return new File([out.blob], name + '.webm', { type: 'video/webm' });
}
