// The songbook of the karaoke panel: songs kept in this browser, and folders on
// this computer that are only listed and read when a song is sung.
import { groupFiles, isCdg, isVideo, linesFromLrc, parseUltraStar, songName } from './karaoke.js';
import { readZip } from './show-package.js';

const MOST_FILES = 60000;
const DB = 'eidolarium-karaoke';

export function createSongbook(idb = globalThis.indexedDB) {
  let opening = null;
  const open = () =>
    (opening ||= new Promise((resolve, reject) => {
      const r = idb.open(DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('songs', { keyPath: 'id' });
        r.result.createObjectStore('files');
        r.result.createObjectStore('folders', { keyPath: 'id' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).catch((e) => {
      opening = null;
      throw e;
    }));
  async function run(stores, mode, act) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(stores, mode),
        r = act(...stores.map((s) => t.objectStore(s)));
      t.oncomplete = () => resolve(r?.result);
      t.onerror = t.onabort = () => reject(t.error || new Error('This browser has no room left for songs.'));
    });
  }
  const all = () => run(['songs'], 'readonly', (s) => s.getAll());
  const idOf = (s) => (s.folder || '') + '|' + (s.kind === 'zip' ? s.zip : s.cdg || s.text);
  // What a song's own text says is better than its file name.
  async function describe(song, read) {
    const { find, ...s } = song;
    if (s.kind !== 'ultrastar') return s.kind === 'lrc' ? { ...s, ...named(linesFromLrc(await (await read(s.text)).text()), s) } : s;
    const u = parseUltraStar(await (await read(s.text)).text()),
      audio = find(u.audio) || s.audio;
    if (!audio) return null;
    const video = isVideo(u.video) ? find(u.video) : null;
    return { ...s, ...named(u, s), audio, ...(video && { video }), ...(u.voices.length > 1 && { duet: true }) };
  }
  const named = (u, s) => ({ title: (u.title || s.title).slice(0, 200), artist: (u.artist || s.artist).slice(0, 200) });

  /** Adds files someone opened; they are copied into this browser. Returns how many songs, and the names that were none. */
  async function addFiles(files, onStep = () => {}) {
    const byPath = new Map(files.map((f) => [f.webkitRelativePath || f.name, f])),
      groups = groupFiles([...byPath.keys()]),
      failed = [];
    let added = 0;
    for (const [i, g] of groups.entries()) {
      onStep(i, groups.length);
      try {
        const s = await describe(g, (p) => byPath.get(p));
        if (!s) throw new Error('its sound file is missing');
        if (s.kind === 'zip') await readKaraokeZip(byPath.get(s.zip));
        const kept = {};
        for (const key of ['audio', 'cdg', 'text', 'zip', 'video']) if (s[key]) kept[key] = byPath.get(s[key]);
        s.id = 'own' + idOf(s);
        await run(['songs', 'files'], 'readwrite', (songs, store) => {
          songs.put(s);
          store.put(kept, s.id);
        });
        added++;
      } catch (e) {
        failed.push((g.zip || g.text || g.cdg).replace(/^.*[\\/]/, '') + ': ' + e.message);
      }
    }
    return { added, failed, found: groups.length };
  }
  async function listFolder(handle, onStep) {
    const paths = [],
      left = [['', handle]];
    while (left.length && paths.length < MOST_FILES) {
      const [at, dir] = left.pop();
      for await (const [name, entry] of dir.entries()) {
        if (entry.kind === 'directory') left.push([at + name + '/', entry]);
        else paths.push(at + name);
        if (paths.length % 500 === 0) onStep(paths.length);
        if (paths.length >= MOST_FILES) break;
      }
    }
    return paths;
  }
  async function fileIn(folder, path) {
    const parts = path.split('/');
    let dir = folder.handle;
    for (const name of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(name);
    return (await dir.getFileHandle(parts.at(-1))).getFile();
  }
  /** Lists the songs of a folder; the songs themselves stay where they are. */
  async function addFolder(handle, onStep = () => {}) {
    const folders = await run(['folders'], 'readonly', (s) => s.getAll());
    let folder = null;
    for (const f of folders) if (await f.handle.isSameEntry?.(handle)) folder = f;
    folder ||= { id: 'f' + Math.random().toString(36).slice(2, 10), name: handle.name, handle };
    const groups = groupFiles(await listFolder(handle, onStep)),
      songs = [];
    let failed = 0;
    for (const g of groups) {
      try {
        const s = await describe(g, (p) => fileIn(folder, p));
        if (!s) throw new Error('no sound');
        songs.push({ ...s, folder: folder.id, id: folder.id + idOf(s) });
      } catch {
        failed++;
      }
      if (songs.length % 50 === 0) onStep(songs.length, groups.length);
    }
    await forgetFolder(folder.id);
    await run(['songs', 'folders'], 'readwrite', (store, list) => {
      list.put(folder);
      for (const s of songs) store.put(s);
    });
    return { added: songs.length, failed };
  }
  const range = (id) => IDBKeyRange.bound(id, id + '\uffff');
  const forgetFolder = (id) =>
    run(['songs', 'folders'], 'readwrite', (songs, list) => {
      songs.delete(range(id));
      list.delete(id);
    });

  /** Everything needed to sing a song: { kind, audio: File, cdg: bytes, lines: parsed, video }. */
  async function load(song) {
    let get;
    if (song.folder) {
      const folder = await run(['folders'], 'readonly', (s) => s.get(song.folder));
      if (!folder) throw new Error('The folder of this song is no longer in the songbook.');
      if ((await folder.handle.queryPermission?.({ mode: 'read' })) !== 'granted') {
        const answer = await folder.handle.requestPermission?.({ mode: 'read' }).catch(() => 'denied');
        if (answer !== 'granted') throw new Error('Allow reading the folder ' + folder.name + ' first: press Allow the folders.');
      }
      get = (key) => (song[key] ? fileIn(folder, song[key]) : null);
    } else {
      const files = await run(['files'], 'readonly', (s) => s.get(song.id));
      if (!files) throw new Error('This song is no longer in this browser. Open its files again.');
      get = (key) => files[key] || null;
    }
    if (song.kind === 'zip') return readKaraokeZip(await get('zip'));
    const out = { kind: song.kind, audio: await get('audio'), video: await get('video') };
    if (song.kind === 'cdg') out.cdg = new Uint8Array(await (await get('cdg')).arrayBuffer());
    else out.lines = (song.kind === 'lrc' ? linesFromLrc : parseUltraStar)(await (await get('text')).text());
    return out;
  }
  return {
    all,
    addFiles,
    addFolder,
    load,
    folders: () => run(['folders'], 'readonly', (s) => s.getAll()),
    forgetFolder,
    /** Asks for each folder again after the browser was closed. Needs a click. */
    async allowFolders() {
      let ok = true;
      for (const f of await run(['folders'], 'readonly', (s) => s.getAll())) if ((await f.handle.requestPermission?.({ mode: 'read' })) !== 'granted') ok = false;
      return ok;
    },
    remove: (id) =>
      run(['songs', 'files'], 'readwrite', (songs, files) => {
        songs.delete(id);
        files.delete(id);
      }),
  };
}

/** A zip with a .cdg and its sound inside, as karaoke shops sell them; UltraStar and .lrc work as well. */
export async function readKaraokeZip(blob) {
  const entries = (await readZip(blob, { inflate: true })).filter((e) => !/(^|\/)(__MACOSX|\._)/.test(e.name)),
    byName = new Map(entries.map((e) => [e.name, e.blob])),
    names = [...byName.keys()];
  let g = groupFiles(names).find((s) => s.kind !== 'zip');
  // Inside one zip the names need not match.
  const cdg = names.find((n) => /\.cdg$/i.test(n)),
    sound = names.find((n) => /\.(mp3|ogg|m4a|wav|flac|opus)$/i.test(n));
  if (!g && cdg && sound) g = { kind: 'cdg', cdg, audio: sound };
  if (!g) throw new Error('there is no karaoke song in this zip');
  const file = (n) => n && new File([byName.get(n)], n.replace(/^.*\//, ''), { type: /\.mp3$/i.test(n) ? 'audio/mpeg' : '' });
  if (g.kind === 'cdg') {
    const bytes = new Uint8Array(await byName.get(g.cdg).arrayBuffer());
    if (!isCdg(bytes)) throw new Error('its .cdg file has no pictures');
    return { kind: 'cdg', audio: file(g.audio), cdg: bytes };
  }
  const text = await byName.get(g.text).text();
  if (g.kind === 'lrc') return { kind: 'lrc', audio: file(g.audio), lines: linesFromLrc(text) };
  const lines = parseUltraStar(text),
    audio = g.find(lines.audio) || g.audio;
  if (!audio) throw new Error('its sound file is missing');
  return { kind: 'ultrastar', audio: file(audio), lines, video: file(isVideo(lines.video) && g.find(lines.video)) || null };
}
export { songName };
