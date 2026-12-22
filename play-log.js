// Proof of play: which cue was on, from when to when, kept in this browser. Each
// entry is written when the cue starts and gets its end when the next one does,
// so a power cut loses at most an end time. Exported as CSV.

const DB = 'eidolarium-play-log';
export const KEEP = 50000;

export function playCsv(entries) {
  const q = (s) => {
    const t = String(s ?? '');
    const safe = /^[=+\-@\t]/.test(t) ? "'" + t : t;
    return /[",\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
  };
  // Local time with its offset, so a report reads right and still sorts across a clock change.
  const stamp = (ms) => {
    if (!ms) return '';
    const d = new Date(ms),
      off = -d.getTimezoneOffset();
    const pad = (n) => String(n).padStart(2, '0');
    return new Date(ms + off * 60000).toISOString().slice(0, 19) + (off < 0 ? '-' : '+') + pad(Math.floor(Math.abs(off) / 60)) + ':' + pad(Math.abs(off) % 60);
  };
  const rows = entries.map((e) => [stamp(e.start), stamp(e.end), e.end ? Math.round((e.end - e.start) / 1000) : '', e.show, e.song, e.cue, e.name, e.scene, e.outputs, e.note].map(q).join(','));
  return ['started,ended,seconds,show,song,cue,name,scene,outputs open,note', ...rows].join('\r\n') + '\r\n';
}

export function createPlayLog({ onError = () => {}, idb = globalThis.indexedDB } = {}) {
  let opening = null,
    open = null, // key and entry of the cue that is on
    chain = Promise.resolve();
  const db = () =>
    (opening ||= new Promise((resolve, reject) => {
      const r = idb.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('plays', { autoIncrement: true });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  async function store(mode, run) {
    const t = (await db()).transaction('plays', mode);
    let value;
    const request = run(t.objectStore('plays'));
    if (request) request.onsuccess = () => (value = request.result);
    return new Promise((resolve, reject) => {
      t.oncomplete = () => resolve(value);
      t.onerror = t.onabort = () => reject(t.error);
    });
  }
  // One write after another, so an end never overtakes its start.
  const queue = (job) => (chain = chain.then(job).catch(onError));
  let count = 0;
  return {
    start(entry) {
      this.end(entry.start);
      const mine = (open = { entry });
      queue(async () => {
        mine.key = await store('readwrite', (s) => s.add(entry));
        if (++count % 200 === 1) await this.trim();
      });
    },
    end(at = Date.now()) {
      const last = open;
      open = null;
      if (!last) return;
      queue(() => last.key !== undefined && store('readwrite', (s) => s.put({ ...last.entry, end: at }, last.key)));
    },
    async trim() {
      const n = await store('readonly', (s) => s.count());
      if (n <= KEEP) return;
      const keys = await store('readonly', (s) => s.getAllKeys(null, n - KEEP));
      await store('readwrite', (s) => void s.delete(IDBKeyRange.upperBound(keys.at(-1))));
    },
    async read() {
      await chain;
      return (await store('readonly', (s) => s.getAll())) || [];
    },
    async clear() {
      open = null;
      await queue(() => store('readwrite', (s) => void s.clear()));
    },
  };
}
