// Split this track, under the player of a local audio file: the quick split on
// this page, or Demucs on the computer that runs the launcher. The level curves
// are kept in this browser, so a song is split only once.
import { stemLevels } from './stems.js';

export const SPLITTERS = [
  ['quick', 'Quick and rough, in this browser'],
  ['4', 'Demucs: drums, bass, voice, rest'],
  ['6', 'Demucs: guitar and piano too'],
  ['fine', 'Demucs: finest, four times as slow'],
];
export const MAX_KEPT = 60;
const DB = 'eidolarium-song-split';
// What Demucs calls its parts, and what they are here.
const NAMES = { drums: 'drums', bass: 'bassline', vocals: 'voice', other: 'rest', guitar: 'guitar', piano: 'piano' };
const FILE_NAMES = Object.fromEntries(Object.entries(NAMES).map(([a, b]) => [b, a]));

/** One name for a file: its name, size and date. */
export const songKey = (file, how) => [how, file.name, file.size, file.lastModified || 0].join('|');

/** Level curves by song, the oldest going first. */
export function createSplitStore(idb = globalThis.indexedDB) {
  let opening = null;
  const db = () =>
    (opening ||= new Promise((resolve, reject) => {
      const r = idb.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'key' }).createIndex('used', 'used');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const run = async (mode, job) => {
    const t = (await db()).transaction('songs', mode);
    let value;
    const request = job(t.objectStore('songs'));
    if (request) request.onsuccess = () => (value = request.result);
    return new Promise((resolve, reject) => {
      t.oncomplete = () => resolve(value);
      t.onerror = t.onabort = () => reject(t.error);
    });
  };
  return {
    async get(key) {
      const found = await run('readonly', (s) => s.get(key)).catch(() => null);
      if (!found) return null;
      void run('readwrite', (s) => s.put({ ...found, used: Date.now() })).catch(() => {});
      return Object.fromEntries(Object.entries(found.levels).map(([part, bytes]) => [part, Float32Array.from(bytes, (b) => b / 255)]));
    },
    async put(key, levels) {
      const small = Object.fromEntries(Object.entries(levels).map(([part, curve]) => [part, Uint8Array.from(curve, (v) => Math.round(v * 255))]));
      await run('readwrite', (s) => s.put({ key, used: Date.now(), levels: small }));
      const all = await run('readonly', (s) => s.index('used').getAllKeys());
      const old = all.slice(0, Math.max(0, all.length - MAX_KEPT));
      if (old.length) await run('readwrite', (s) => void old.forEach((k) => s.delete(k)));
    },
  };
}

/** Runs the quick split in a worker. Aborting the signal ends it. */
export function quickSplit(buffer, { keep = false, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./song-split-worker.js', import.meta.url), { type: 'module' });
    const end = (then, value) => {
      worker.terminate();
      then(value);
    };
    signal?.addEventListener('abort', () => end(reject, new DOMException('Stopped.', 'AbortError')));
    worker.onerror = (e) => end(reject, new Error(e.message || 'The song could not be split.'));
    worker.onmessage = ({ data }) => {
      if (data.done !== undefined) onProgress(data.done);
      else if (data.error) end(reject, new Error(data.error));
      else end(resolve, data);
    };
    const channels = Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice());
    worker.postMessage({ channels, sampleRate: buffer.sampleRate, keep }, channels.map((c) => c.buffer));
  });
}

/** Hands the song to Demucs, waits for it and fetches the parts. */
export async function demucsSplit(file, model, { bridge, decode, keep = false, onProgress, signal, wait = 1000 }) {
  const ask = async (path, body) => {
    const r = await bridge.post(path, body ?? '{}', body ? 'application/octet-stream' : undefined);
    const answer = await r.json().catch(() => null);
    if (!answer) throw new Error(r.status === 413 ? 'The song is larger than 400 MB.' : 'The launcher refused the song (' + r.status + ').');
    if (answer.ok === false) throw new Error(answer.error);
    return answer;
  };
  const { job } = await ask('/api/song-split?model=' + model + '&name=' + encodeURIComponent(file.name), file);
  try {
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (signal?.aborted) throw new DOMException('Stopped.', 'AbortError');
      const now = await (await fetch('/api/song-split')).json();
      if (now.job !== job) throw new Error('Another song took its place.');
      if (now.state === 'failed') throw new Error(now.error);
      onProgress(now.done);
      if (now.state !== 'done') continue;
      const levels = {},
        files = {};
      for (const part of now.parts) {
        const r = await fetch('/api/song-split/part?job=' + job + '&part=' + part, { headers: { 'X-Eidolarium-Bridge': '1' } });
        if (!r.ok) throw new Error('A part could not be fetched.');
        const wav = await r.blob(),
          sound = await decode(await wav.arrayBuffer());
        if (signal?.aborted) throw new DOMException('Stopped.', 'AbortError');
        levels[NAMES[part]] = stemLevels(Array.from({ length: sound.numberOfChannels }, (_, c) => sound.getChannelData(c)), sound.sampleRate);
        if (keep) files[NAMES[part]] = wav;
      }
      return { levels, files };
    }
  } finally {
    // Its folder on the launcher's computer is cleared either way.
    bridge.post('/api/song-split/stop', '{}').catch(() => {});
  }
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

/**
 * decode(arrayBuffer): an AudioBuffer. give(levels, name): uses the curves for
 * the track that plays. save(blob, name): keeps a part as a file.
 */
export function mountSongSplit({ host, settings, bridge, decode, give, save, notify, store = createSplitStore() }) {
  const how = el('select', { id: 'split-how', ariaLabel: 'How to split the track' }, ...SPLITTERS.map(([v, l]) => new Option(l, v))),
    go = el('button', { type: 'button', className: 'text-button', id: 'split-track', textContent: 'Split this track' }),
    keep = el('input', { type: 'checkbox', id: 'split-keep' }),
    every = el('input', { type: 'checkbox', id: 'split-every' }),
    status = el('small', { id: 'split-status' });
  status.setAttribute('role', 'status');
  host.append(el('details', { id: 'song-split' }, el('summary', { textContent: 'Split into parts' }), how, el('label', {}, every, ' Split every track'), el('label', {}, keep, ' Save the parts as files'), go), status);
  let file = null,
    work = null;
  const read = () => {
    how.value = settings.get('split.how');
    every.checked = settings.get('split.every');
  };
  how.onchange = () => settings.set('split.how', how.value);
  every.onchange = () => {
    settings.set('split.every', every.checked);
    if (every.checked && file && !work) void split();
  };
  async function split({ quiet = false } = {}) {
    work?.abort();
    const mine = (work = new AbortController()),
      song = file,
      way = how.value,
      files = keep.checked;
    const say = (text) => work === mine && (status.textContent = text);
    go.textContent = 'Stop splitting';
    try {
      const key = songKey(song, way);
      let levels = files ? null : await store.get(key);
      if (!levels) {
        const onProgress = (d) => say('Splitting… ' + Math.round(d * 100) + '%');
        say('Splitting…');
        const options = { keep: files, onProgress, signal: mine.signal };
        const made = way === 'quick' ? await quickSplit(await decode(await song.arrayBuffer()), options) : await demucsSplit(song, way, { ...options, bridge, decode });
        levels = made.levels;
        await store.put(key, levels).catch(() => {});
        const base = song.name.replace(/\.[^.]+$/, '');
        for (const [part, blob] of Object.entries(made.files || {})) await save(blob, base + ' - ' + FILE_NAMES[part] + '.wav');
      }
      if (work !== mine || song !== file) return;
      give(levels, way === 'quick' ? 'Quick split' : 'Demucs');
      say('');
    } catch (e) {
      if (e.name === 'AbortError') return say('');
      say('');
      if (!quiet || work === mine) notify('The track was not split. ' + e.message);
    } finally {
      if (work === mine) {
        work = null;
        go.textContent = 'Split this track';
      }
    }
  }
  go.onclick = () => {
    if (work) {
      work.abort();
      work = null;
      go.textContent = 'Split this track';
      status.textContent = '';
    } else if (file) void split();
  };
  // Whether Demucs is there, asked again for each track: it may have been installed since.
  async function look() {
    const there = await fetch('/api/song-split').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const yes = !!there?.available;
    for (const o of how.options) if (o.value !== 'quick') o.disabled = !yes;
    how.title = yes ? '' : 'Demucs splits far better. Install it on the computer that runs Eidolarium: pip install demucs';
    if (yes) read();
    else how.value = 'quick';
  }
  const stop = settings.subscribe((keys) => keys.some((k) => k.startsWith('split.')) && read());
  read();
  return {
    /** Another track plays, or none. */
    async track(next) {
      work?.abort();
      work = null;
      go.textContent = 'Split this track';
      status.textContent = '';
      file = next;
      if (!file) return;
      await look();
      if (file === next && every.checked) void split({ quiet: true });
    },
    dispose: stop,
  };
}
