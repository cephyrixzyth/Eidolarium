// Naming songs by ear: the songs it knows (kept in this browser), learning new
// ones from files or from what is playing, and listening to the audio input.
import { MAX_SONGS } from './song-ear.js';
import { parseTrackName, trackName, trackOfFile } from './now-playing.js';

const AUDIO = /\.(mp3|m4a|aac|ogg|opus|flac|wav|aiff?|webm|mp4)$/i;
const LOOK_MS = 1500;
const DECODE_RATE = 16000;
const LONGEST_FILE = 400 * 1048576;

const el = (tag, props = {}, ...children) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...children);
  return n;
};

/** Songs in this browser: { id, title, artist, album, length, keys, times }. */
export function createSongStore(name = 'eidolarium-songs') {
  let opening = null;
  const open = () =>
    (opening ||= new Promise((resolve, reject) => {
      const r = indexedDB.open(name, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }).catch((e) => {
      opening = null;
      throw e;
    }));
  const run = async (mode, act) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('songs', mode),
        r = act(t.objectStore('songs'));
      t.oncomplete = () => resolve(r.result);
      t.onerror = t.onabort = () => reject(t.error || new Error('This browser has no room left.'));
    });
  };
  return {
    all: () => run('readonly', (s) => s.getAll()),
    put: (song) => run('readwrite', (s) => s.put(song)),
    remove: (id) => run('readwrite', (s) => s.delete(id)),
    clear: () => run('readwrite', (s) => s.clear()),
  };
}

async function decodeFile(file) {
  const context = new OfflineAudioContext(1, 1, DECODE_RATE),
    buffer = await context.decodeAudioData(await file.arrayBuffer());
  return { planes: Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice()), rate: buffer.sampleRate, length: buffer.duration };
}

// record(onChunk) taps the audio input, as signal.recordPcm does.
export function createSongEar({ record, notify, store = createSongStore(), decode = decodeFile, makeWorker = () => new Worker(new URL('./song-ear-worker.js', import.meta.url), { type: 'module' }) }) {
  let songs = null,
    worker = null,
    asked = 0,
    stale = true; // the worker does not have the list of songs yet
  const waiting = new Map();
  const ask = (message, move = []) =>
    new Promise((resolve, reject) => {
      if (!worker) {
        worker = makeWorker();
        worker.onmessage = ({ data }) => {
          const w = waiting.get(data.id);
          waiting.delete(data.id);
          if (data.error) w?.reject(new Error(data.error));
          else w?.resolve(data);
        };
        worker.onerror = () => {
          for (const w of waiting.values()) w.reject(new Error('The listening part stopped.'));
          waiting.clear();
          worker?.terminate();
          worker = null;
          stale = true;
        };
      }
      const id = message.look || message.print ? ++asked : 0;
      if (id) waiting.set(id, { resolve, reject });
      worker.postMessage(message.look ? { look: id } : message.print ? { ...message, print: id } : message, move);
      if (!id) resolve();
    });
  const load = async () => {
    if (songs) return songs;
    songs = await store.all();
    render();
    return songs;
  };

  // ── The panel ──
  const count = el('summary', { textContent: 'Songs it knows' }),
    files = el('input', { type: 'file', id: 'ear-files', multiple: true, accept: 'audio/*,video/mp4', hidden: true }),
    folder = el('input', { type: 'file', id: 'ear-folder', hidden: true }),
    add = el('button', { type: 'button', className: 'secondary', id: 'ear-add', textContent: 'Add songs…' }),
    addFolder = el('button', { type: 'button', className: 'secondary', id: 'ear-add-folder', textContent: 'Add a folder…' }),
    learn = el('button', { type: 'button', className: 'secondary', id: 'ear-learn', textContent: 'Learn what is playing' }),
    learnName = el('input', { type: 'text', id: 'ear-learn-name', maxLength: 300, placeholder: 'Artist - Title', ariaLabel: 'Name of the song to learn, as Artist - Title' }),
    find = el('input', { type: 'search', id: 'ear-find', placeholder: 'Find a song', ariaLabel: 'Find a song it knows' }),
    list = el('ul', { className: 'ear-songs', id: 'ear-songs' }),
    empty = el('button', { type: 'button', className: 'text-button', id: 'ear-clear', textContent: 'Forget all songs' }),
    status = el('p', { className: 'notes-empty', id: 'ear-status' }),
    panel = el(
      'details',
      { className: 'ear-panel', id: 'ear-panel' },
      count,
      el('p', { className: 'notes-empty', textContent: 'It names the songs you add here, by their sound alone, from a microphone or any other audio input. What it keeps is a pattern of each song, in this browser; nothing is sent anywhere.' }),
      el('div', { className: 'np-row' }, add, addFolder, files, folder),
      el('div', { className: 'np-row' }, learnName, learn),
      status,
      find,
      list,
      empty,
    );
  folder.webkitdirectory = true;
  status.setAttribute('role', 'status');
  panel.ontoggle = () => panel.open && load().catch(() => (status.textContent = 'This browser does not keep songs in private windows.'));

  function render() {
    const known = songs || [];
    count.textContent = 'Songs it knows' + (songs ? ' (' + known.length + ')' : '');
    empty.hidden = !known.length;
    find.hidden = known.length < 9;
    const words = find.value.toLowerCase().split(/\s+/).filter(Boolean),
      shown = known.filter((s) => words.every((w) => trackName(s).toLowerCase().includes(w))).sort((a, b) => trackName(a).localeCompare(trackName(b)));
    list.replaceChildren(
      ...shown.slice(0, 200).map((song) => {
        const gone = el('button', { type: 'button', className: 'icon-button', textContent: '×', title: 'Forget ' + trackName(song), ariaLabel: 'Forget ' + trackName(song) });
        gone.onclick = async () => {
          await store.remove(song.id).catch((e) => notify(e.message));
          songs = songs.filter((s) => s !== song);
          stale = true;
          render();
        };
        return el('li', {}, el('span', { textContent: trackName(song) }), gone);
      }),
      ...(shown.length > 200 ? [el('li', { textContent: 'and ' + (shown.length - 200) + ' more' })] : []),
    );
  }
  find.oninput = render;
  addFolder.onclick = () => folder.click();
  empty.onclick = async () => {
    if (!confirm('Forget all ' + songs.length + ' songs? The files stay where they are.')) return;
    await store.clear().catch((e) => notify(e.message));
    songs = [];
    stale = true;
    render();
  };

  async function keep(track, id, planes, rate, length) {
    const { print } = await ask({ print: true, planes, rate }, planes.map((p) => p.buffer));
    if (print.keys.length < 100) throw new Error('it is too short or too quiet');
    const song = { id, title: track.title, artist: track.artist, album: track.album || '', length, ...print };
    await store.put(song);
    songs = songs.filter((s) => s.id !== id).concat(song);
    stale = true;
  }
  let adding = false;
  async function addFiles(chosen) {
    if (adding) {
      adding = false;
      return;
    }
    const all = [...chosen].filter((f) => AUDIO.test(f.name));
    if (!all.length) return void (status.textContent = 'There are no audio files there.');
    adding = true;
    add.textContent = 'Stop adding';
    addFolder.disabled = true;
    const failed = [];
    let done = 0;
    try {
      await load();
      const known = new Set(songs.map((s) => s.id));
      for (const [i, file] of all.entries()) {
        if (!adding) break;
        const id = file.name + '|' + file.size;
        if (known.has(id)) continue;
        if (songs.length >= MAX_SONGS) {
          failed.push('It knows ' + MAX_SONGS + ' songs, which is as many as it can.');
          break;
        }
        status.textContent = 'Learning ' + (i + 1) + ' of ' + all.length + ': ' + file.name;
        try {
          if (file.size > LONGEST_FILE) throw new Error('it is too large');
          const { planes, rate, length } = await decode(file);
          await keep(await trackOfFile(file), id, planes, rate, length);
          done++;
        } catch (e) {
          failed.push(file.name + ': ' + (e.name === 'EncodingError' ? 'the browser cannot play it' : e.message));
        }
        if (done % 10 === 0) render();
      }
      status.textContent = 'Learned ' + done + (done === 1 ? ' song.' : ' songs.') + (failed.length ? ' Left out: ' + failed.slice(0, 3).join('; ') + (failed.length > 3 ? ' and ' + (failed.length - 3) + ' more.' : '.') : '');
    } catch (e) {
      status.textContent = 'The songs were not added. ' + e.message;
    } finally {
      adding = false;
      add.textContent = 'Add songs…';
      addFolder.disabled = false;
      render();
    }
  }
  add.onclick = () => (adding ? (adding = false) : files.click());
  files.onchange = folder.onchange = (e) => {
    const chosen = [...e.target.files];
    e.target.value = '';
    void addFiles(chosen);
  };

  // ── Learning from the input: vinyl, a live set, a song without a file ──
  let taking = null;
  learn.onclick = async () => {
    if (taking) return taking();
    const track = parseTrackName(learnName.value);
    if (!track.title) {
      status.textContent = 'Type the name of the song first.';
      return learnName.focus();
    }
    const parts = [];
    let rate = 0,
      tap = null,
      seconds = 0;
    try {
      await load();
      tap = await record((planes) => {
        const mono = new Float32Array(planes[0].length);
        for (const p of planes) for (let i = 0; i < mono.length; i++) mono[i] += p[i] / planes.length;
        parts.push(mono);
        seconds += mono.length / (rate || 48000);
        status.textContent = 'Learning “' + trackName(track) + '”: ' + Math.floor(seconds) + ' s. Press Done when the song is over.';
        if (seconds > 1200) taking?.();
      });
      if (!tap) throw new Error('This browser cannot listen here.');
      rate = tap.sampleRate;
    } catch (e) {
      return void (status.textContent = e.message);
    }
    learn.textContent = 'Done';
    taking = async () => {
      taking = null;
      tap.release();
      learn.textContent = 'Learn what is playing';
      const whole = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        whole.set(p, at);
        at += p.length;
      }
      try {
        await keep(track, 'heard|' + trackName(track).toLowerCase(), [whole], rate, 0);
        status.textContent = 'Learned “' + trackName(track) + '”.';
        learnName.value = '';
      } catch (e) {
        status.textContent = 'The song was not learned: ' + e.message + '.';
      }
      render();
    };
  };

  // ── Listening ──
  let listening = null;
  async function listen(onSong, onState) {
    stop();
    const mine = (listening = { tap: null, timer: 0 });
    let heardAt = 0,
      trying = false,
      missed = 0;
    const attach = async () => {
      if (trying) return;
      trying = true;
      mine.tap?.release();
      mine.tap = null;
      try {
        let rate = 48000;
        const tap = await record((planes) => {
          heardAt = performance.now();
          if (listening === mine) worker?.postMessage({ hear: planes, rate });
        });
        if (!tap) throw new Error('This browser cannot listen here.');
        rate = tap.sampleRate;
        if (listening !== mine) return tap.release();
        mine.tap = tap;
        heardAt = performance.now();
      } catch (e) {
        onState(e.message);
      } finally {
        trying = false;
      }
    };
    const look = async () => {
      try {
        await load();
        if (listening !== mine) return;
        if (!songs.length) onState('It knows no songs yet. Add some below.');
        else {
          if (stale) {
            await ask({ songs: songs.map(({ keys, times }) => ({ keys, times })) });
            stale = false;
          }
          // The input was changed, so its sound comes from somewhere else now.
          if (!mine.tap || performance.now() - heardAt > 2500) await attach();
          if (mine.tap && listening === mine) {
            const known = songs,
              { found, ready } = await ask({ look: true });
            if (listening !== mine) return;
            const song = found && known[found.song];
            if (song) {
              missed = 0;
              onState('');
              onSong({ title: song.title, artist: song.artist, album: song.album, playing: true, position: found.position, duration: song.length, age: 0, speed: found.speed });
            } else if (++missed > 6 || !ready) onState(ready ? 'Listening. This is not one of the songs it knows.' : 'Listening…');
          }
        }
      } catch (e) {
        if (listening === mine) onState('It cannot listen: ' + e.message);
      }
      if (listening === mine) mine.timer = setTimeout(look, LOOK_MS);
    };
    void look();
  }
  function stop() {
    if (!listening) return;
    clearTimeout(listening.timer);
    listening.tap?.release();
    listening = null;
    void (worker && ask({ clear: true }));
  }
  render();
  return { panel, listen, stop, addFiles };
}
