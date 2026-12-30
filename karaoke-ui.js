// The Karaoke panel: the songbook, the singers' queue and the song that is on,
// with key, speed, less voice and points for singing into a microphone.
import { uiLocale } from './languages.js';
import { createCdg, createScore, orderQueue, roundFor, roundOf, searchSongs, singerKey, songWished, voicePitch } from './karaoke.js';
import { paintCdg } from './karaoke-draw.js';
import { createSongbook } from './karaoke-store.js';

const KEY = 'eidolarium.karaoke.v1';
const HEAR_MS = 40;
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);
const title = (s) => [s.artist, s.title].filter(Boolean).join(' – ');
const text = (v, most = 60) => (typeof v === 'string' ? v.trim().slice(0, most) : '');

export function mountKaraoke({ host, audio, notify, onSong = () => {}, onChange = () => {}, addOverlay, hasOverlay, songbook = createSongbook(), tellGuests = null, guestsOpen = () => false, pickFolder = globalThis.showDirectoryPicker?.bind(globalThis) }) {
  let songs = [],
    queue = [],
    sung = {},
    now = null, // { q, song, data, cdg, voices, scores, key, voice }
    phase = 'idle',
    startsAt = 0,
    last = null, // the singer who just finished, with points
    ears = [],
    hearing = null,
    disposed = false,
    turn = 0; // counts starts, so that a slow one gives way to the next
  const opts = { turns: true, pause: 0, points: false, late: 0.12, ease: 1, wishes: true, mics: ['', 'off'] };
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (Array.isArray(kept.queue)) queue = kept.queue.filter((q) => q && text(q.singer) && typeof q.song === 'string').slice(0, 500).map((q) => ({ id: String(q.id), singer: text(q.singer), song: q.song.slice(0, 2000), title: text(q.title, 400), key: Math.round(Number(q.key)) || 0, round: Math.max(0, Math.round(q.round) || 0), ...(q.first === true && { first: true }) }));
    if (kept.sung && typeof kept.sung === 'object') for (const [k, v] of Object.entries(kept.sung)) if (Number.isInteger(v)) sung[k.slice(0, 60)] = v;
    for (const k of ['turns', 'points', 'wishes']) if (typeof kept.opts?.[k] === 'boolean') opts[k] = kept.opts[k];
    for (const [k, most] of [['pause', 120], ['late', 1], ['ease', 3]]) if (Number.isFinite(kept.opts?.[k])) opts[k] = Math.min(most, Math.max(0, kept.opts[k]));
    if (Array.isArray(kept.opts?.mics)) opts.mics = [0, 1].map((i) => text(kept.opts.mics[i], 200) || (i ? 'off' : ''));
  } catch {
    /* starts empty */
  }
  const keep = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ queue, sung, opts }));
    } catch {
      /* optional */
    }
  };
  const player = audio.player;
  const waiting = () => orderQueue(queue, opts.turns, sung);

  // ---- Singing ----
  async function begin(q) {
    const mine = ++turn;
    stopSong();
    const song = songs.find((s) => s.id === q.song);
    if (!song) return fail(q, 'It is no longer in the songbook.');
    let data;
    try {
      data = await songbook.load(song);
      if (!(await audio.useTrack(data.audio))) return;
    } catch (e) {
      if (mine === turn) fail(q, e.message);
      return;
    }
    if (mine !== turn || disposed) return;
    player.loop = false;
    queue = queue.filter((x) => x.id !== q.id);
    sung[singerKey(q.singer)] = roundOf(q, sung);
    const voices = data.lines?.voices || [];
    now = { q, song, data, voices, key: q.key || 0, voice: 1, cdg: data.cdg ? createCdg(data.cdg) : null, scores: [], canvas: null, clear: null, drawn: 0, clearDrawn: 0, version: 1 };
    if (data.lines?.start) player.currentTime = data.lines.start;
    if (data.video) {
      now.video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, src: URL.createObjectURL(data.video) });
      now.video.play().catch(() => {});
    }
    await audio.shapeTrack({ key: now.key, voice: 1 }).catch(() => {});
    player.playbackRate = 1;
    last = null;
    phase = 'sing';
    keep();
    onSong(song);
    listen();
    if (!hasOverlay()) notify('Add a Karaoke overlay to show the words.');
    render();
    onChange();
  }
  function fail(q, why) {
    phase = 'idle';
    notify((q.title || 'That song') + ' did not start. ' + why);
    render();
    onChange();
  }
  function stopSong() {
    startsAt = 0;
    if (now?.video) {
      now.video.pause();
      URL.revokeObjectURL(now.video.src);
    }
    hush();
    player.playbackRate = 1;
    if (now) {
      audio.shapeTrack({ key: 0, voice: 1 }).catch(() => {});
      player.pause();
    }
    now = null;
  }
  function finish() {
    if (!now) return;
    const points = now.scores.some((s) => s.possible) && ears.length ? Math.max(...now.scores.map((s) => s.points)) : null;
    last = { singer: now.q.singer, points };
    stopSong();
    const next = waiting()[0];
    phase = 'done';
    startsAt = next && opts.pause ? performance.now() + opts.pause * 1000 : 0;
    render();
    onChange();
  }
  player.addEventListener('ended', ended);
  function ended() {
    if (now && audio.mode === 'track') finish();
  }
  const start = (id) => {
    const q = id ? queue.find((x) => x.id === id) : waiting()[0];
    if (q) begin(q);
    else notify('The queue is empty. Choose a song and enter a name first.');
  };

  // ---- Microphones ----
  async function listen() {
    hush();
    const mine = turn;
    if (!opts.points || !now?.voices.some((v) => createScore(v.lines).possible)) return;
    const wanted = opts.mics.filter((m) => m !== 'off');
    try {
      for (const [i, id] of wanted.entries()) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(id && { deviceId: { exact: id } }) } });
        if (mine !== turn || !now) return stream.getTracks().forEach((t) => t.stop());
        const context = new AudioContext(),
          analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        context.createMediaStreamSource(stream).connect(analyser);
        ears.push({ stream, context, analyser, voice: Math.min(i, now.voices.length - 1), wave: new Float32Array(2048) });
      }
    } catch (e) {
      notify('Points need a microphone: ' + (e.name === 'NotAllowedError' ? 'allow it for this page.' : e.message));
    }
    if (mine !== turn || !now) return;
    now.scores = ears.map((e) => Object.assign(createScore(now.voices[e.voice].lines), { voice: e.voice }));
    let before = player.currentTime;
    hearing = setInterval(() => {
      const at = player.currentTime,
        rate = player.playbackRate || 1;
      if (player.paused || at <= before || at - before > 0.5) return void (before = at);
      ears.forEach((ear, i) => {
        ear.analyser.getFloatTimeDomainData(ear.wave);
        const pitch = voicePitch(ear.wave, ear.context.sampleRate);
        // The singer hears the song in another key, but the notes are written in the first one.
        now.scores[i].hear(pitch === null ? null : pitch - now.key, before - opts.late * rate, at - opts.late * rate, opts.ease);
      });
      before = at;
    }, HEAR_MS);
  }
  function hush() {
    clearInterval(hearing);
    hearing = null;
    for (const e of ears) {
      e.stream.getTracks().forEach((t) => t.stop());
      e.context.close();
    }
    ears = [];
  }

  // ---- What the overlay draws ----
  const picture = (clear) => () => {
    const which = clear ? 'clear' : 'canvas',
      seen = clear ? 'clearDrawn' : 'drawn';
    now[which] ||= document.createElement('canvas');
    if (now[seen] !== now.version) {
      paintCdg(now[which], now.cdg, clear);
      now[seen] = now.version;
    }
    return now[which];
  };
  function view() {
    const list = waiting(),
      card = list[0] && { singer: list[0].singer, title: list[0].title, artist: '' },
      later = list.slice(1);
    if (phase === 'sing' && now) {
      const t = player.currentTime;
      if (now.cdg?.to(t)) now.version++;
      return {
        phase, time: t, singer: now.q.singer, voices: now.voices, video: now.video || null,
        cdg: now.cdg ? picture(false) : null, cdgClear: picture(true), shift: now.cdg?.shift,
        points: now.scores.length ? now.scores[0].points : null, scores: now.scores, traces: now.scores.map((s) => ({ voice: s.voice, trace: s.trace })),
      };
    }
    if (phase === 'done' || phase === 'next') return { phase: last ? 'done' : 'next', singer: last?.singer || '', points: last?.points ?? null, next: card || null, later, startsIn: startsAt ? Math.max(0, (startsAt - performance.now()) / 1000) : 0 };
    return { phase: 'idle' };
  }
  const beat = setInterval(() => {
    if (phase === 'sing' && now) {
      const t = player.currentTime,
        end = now.data.lines?.end;
      // Another sound was chosen: the song is over.
      if (audio.mode !== 'track' || !player.src) {
        stopSong();
        phase = 'idle';
        render();
      } else if (end && t > end) finish();
      else {
        if (now.video && Math.abs(now.video.currentTime - (t + (now.data.lines?.videoGap || 0))) > 0.3) now.video.currentTime = Math.max(0, t + (now.data.lines?.videoGap || 0));
        if (now.video && now.video.paused !== player.paused) player.paused ? now.video.pause() : now.video.play().catch(() => {});
        place.value = player.duration ? t / player.duration : 0;
      }
      onChange();
    } else if (startsAt) {
      if (performance.now() >= startsAt) start();
      else onChange();
    }
  }, 200);

  // ---- The panel ----
  const search = el('input', { type: 'search', id: 'karaoke-search', placeholder: 'Title or artist', maxLength: 100 }),
    results = el('ul', { className: 'karaoke-songs', id: 'karaoke-results' }),
    status = el('p', { className: 'notes-empty', id: 'karaoke-status' }),
    singer = el('input', { type: 'text', id: 'karaoke-singer', maxLength: 40, placeholder: 'Who sings', autocomplete: 'off' }),
    names = el('datalist', { id: 'karaoke-names' }),
    list = el('ol', { className: 'karaoke-queue', id: 'karaoke-queue' }),
    files = el('input', { type: 'file', multiple: true, hidden: true, id: 'karaoke-files', accept: '.cdg,.mp3,.ogg,.m4a,.wav,.flac,.opus,.txt,.lrc,.zip,.mp4,.webm' }),
    on = el('strong', { id: 'karaoke-now' }),
    result = el('p', { className: 'notes-empty', id: 'karaoke-result', hidden: true }),
    place = el('meter', { min: 0, max: 1, ariaLabel: 'How far the song is' });
  status.setAttribute('role', 'status');
  singer.setAttribute('list', 'karaoke-names');
  const button = (label, id, act, more = {}) => el('button', { type: 'button', className: 'secondary', textContent: label, id, onclick: act, ...more });
  const say = (t) => (status.textContent = t);
  files.onchange = async () => {
    const chosen = [...files.files];
    files.value = '';
    if (!chosen.length) return;
    say('Reading the songs…');
    const r = await songbook.addFiles(chosen, (i, n) => say('Reading song ' + (i + 1) + ' of ' + n + '…')).catch((e) => ({ added: 0, failed: [e.message], found: 1 }));
    await refresh();
    if (r.failed.length) notify(r.failed.slice(0, 3).join('. ') + (r.failed.length > 3 ? '. And ' + (r.failed.length - 3) + ' more.' : '.'));
    else if (!r.found) notify('Choose the words together with their sound: a .cdg, .txt or .lrc and the .mp3 of the same name, or a .zip.');
  };
  const folderButton = button('Add a folder…', 'karaoke-folder', async () => {
    try {
      const handle = await pickFolder({ mode: 'read' });
      say('Looking through ' + handle.name + '…');
      const r = await songbook.addFolder(handle, (n, of) => say(of ? 'Reading song ' + n + ' of ' + of + '…' : n + ' files so far…'));
      await refresh();
      notify(r.added + (r.added === 1 ? ' song' : ' songs') + ' from ' + handle.name + (r.failed ? '. ' + r.failed + ' could not be used.' : '.'));
    } catch (e) {
      if (e.name !== 'AbortError') notify('The folder could not be read. ' + e.message);
      say('');
    }
  }, { hidden: !pickFolder });
  const allow = button('Allow the folders', 'karaoke-allow', async () => {
    if (await songbook.allowFolders()) allow.hidden = true;
  }, { hidden: true });
  const key = el('output', { textContent: '0', id: 'karaoke-key' }),
    speed = el('input', { type: 'range', min: 0.7, max: 1.3, step: 0.01, value: 1, id: 'karaoke-speed' }),
    voice = el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: 1, id: 'karaoke-voice' });
  const shape = () => audio.shapeTrack({ key: now.key, voice: now.voice }).catch((e) => notify(e.message));
  const turnKey = (by) => () => {
    if (!now) return;
    now.key = Math.max(-6, Math.min(6, now.key + by));
    key.textContent = (now.key > 0 ? '+' : '') + now.key;
    shape();
  };
  speed.oninput = () => now && (player.playbackRate = speed.valueAsNumber);
  voice.oninput = () => {
    if (!now) return;
    now.voice = voice.valueAsNumber;
    shape();
  };
  const pause = button('Pause', 'karaoke-pause', () => {
    if (!now) return;
    if (player.paused) player.play().catch(() => {});
    else player.pause();
    setTimeout(render, 50);
  });
  const live = el('div', { className: 'karaoke-live', id: 'karaoke-live' }, on, place,
    el('div', { className: 'seq-tools' }, pause, button('Again from the start', 'karaoke-again', () => now && (player.currentTime = now.data.lines?.start || 0)), button('End the song', 'karaoke-end', finish)),
    el('div', { className: 'overlay-edit' }, field('Key', el('span', { className: 'karaoke-key' }, button('−', 'karaoke-lower', turnKey(-1), { ariaLabel: 'Lower key' }), key, button('+', 'karaoke-higher', turnKey(1), { ariaLabel: 'Higher key' }))), field('Speed', speed), field('Voice on the record', voice)));
  const check = (label, k, id) => {
    const box = el('input', { type: 'checkbox', checked: opts[k], id });
    box.onchange = () => {
      opts[k] = box.checked;
      keep();
      if (k === 'points') now ? listen() : mics();
      if (k === 'wishes') told = '';
      render();
      onChange();
    };
    return field(label, box);
  };
  const count = (label, k, max, step, id) => {
    const box = el('input', { type: 'number', min: 0, max, step, value: opts[k], id });
    box.onchange = () => {
      opts[k] = Math.min(max, Math.max(0, box.valueAsNumber || 0));
      box.value = opts[k];
      keep();
    };
    return field(label, box);
  };
  const micBoxes = [0, 1].map((i) => {
    const s = el('select', { id: 'karaoke-mic-' + (i + 1) });
    s.onchange = () => {
      opts.mics[i] = s.value;
      keep();
      if (now) listen();
    };
    return s;
  });
  async function mics() {
    const all = (await navigator.mediaDevices?.enumerateDevices?.().catch(() => [])) || [],
      inputs = all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default');
    micBoxes.forEach((s, i) => {
      const lines = [...(i ? [['off', 'None']] : []), ['', 'The usual microphone'], ...inputs.map((d, k) => [d.deviceId, d.label || 'Microphone ' + (k + 1)])];
      if (!lines.some(([v]) => v === opts.mics[i])) lines.push([opts.mics[i], 'A microphone that is not connected']);
      s.replaceChildren(...lines.map(([v, l]) => new Option(l, v)));
      s.value = opts.mics[i];
    });
  }
  const micFields = [field('Microphone', micBoxes[0]), field('Second microphone', micBoxes[1]), count('Sound arrives late by, s', 'late', 1, 0.01, 'karaoke-late'), count('Counts when off by up to, semitones', 'ease', 3, 1, 'karaoke-ease')];
  const folders = el('ul', { className: 'karaoke-folders' });
  host.append(
    el('section', { className: 'panel seq-panel', id: 'karaoke-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Karaoke' }), el('div', { className: 'seq-tools' }, button('Open songs…', 'karaoke-open', () => files.click()), folderButton, allow)),
      files, status, live, result,
      el('div', { className: 'seq-tools' }, button('Start the next singer', 'karaoke-start', () => start(), { className: 'primary' }), button('Announce the next', 'karaoke-announce', () => {
        if (now) return notify('A song is on.');
        last = null;
        phase = phase === 'next' ? 'idle' : 'next';
        render();
        onChange();
      }), button('Add the overlay', 'karaoke-overlay', () => (addOverlay(), render()))),
      el('h3', { textContent: 'Queue' }), list,
      el('h3', { textContent: 'Songbook' }),
      el('div', { className: 'overlay-edit' }, field('Search', search), field('Singer', singer)), names, results,
      el('details', {}, el('summary', { textContent: 'How it works' }),
        el('div', { className: 'overlay-edit' }, check('Everyone once before anyone again', 'turns', 'karaoke-turns'), count('The next song starts by itself after, s (0 waits)', 'pause', 120, 1, 'karaoke-pause-seconds'), check('Song wishes from phones join the queue', 'wishes', 'karaoke-wishes'), check('Points for singing the right notes', 'points', 'karaoke-points'), ...micFields),
        folders)),
  );
  function add(song, who, key = 0) {
    const q = { id: Math.random().toString(36).slice(2, 10), singer: who, song: song.id, title: title(song), key, round: roundFor(who, sung, queue) };
    queue.push(q);
    keep();
    render();
    onChange();
    return q;
  }
  function renderResults() {
    const found = searchSongs(songs, search.value, 40);
    results.replaceChildren(
      ...found.map((s) => {
        const b = el('button', { type: 'button', className: 'secondary', textContent: 'Add' });
        b.setAttribute('aria-label', 'Add ' + title(s));
        b.onclick = () => {
          const who = text(singer.value, 40);
          if (!who) {
            singer.focus();
            return notify('Enter who sings first.');
          }
          add(s, who);
          singer.value = '';
        };
        const drop = el('button', { type: 'button', className: 'text-button', textContent: 'Remove', hidden: Boolean(s.folder), ariaLabel: 'Remove ' + title(s) + ' from the songbook' });
        drop.onclick = async () => {
          await songbook.remove(s.id);
          refresh();
        };
        return el('li', {}, b, el('span', { textContent: title(s), dir: 'auto' }), el('small', { textContent: { cdg: 'CD+G', zip: 'CD+G', ultrastar: s.duet ? 'notes, duet' : 'notes', lrc: 'words' }[s.kind] }), drop);
      }),
    );
  }
  search.oninput = renderResults;
  function render() {
    if (disposed) return;
    live.hidden = !now;
    result.hidden = !last || last.points === null;
    if (!result.hidden) result.textContent = last.singer + ' sang ' + last.points.toLocaleString(uiLocale()) + ' points.';
    if (now) {
      on.textContent = now.q.singer + ': ' + title(now.song);
      pause.textContent = player.paused ? 'Go on' : 'Pause';
      key.textContent = (now.key > 0 ? '+' : '') + now.key;
      voice.value = now.voice;
      speed.value = player.playbackRate;
    }
    host.querySelector('#karaoke-overlay').hidden = hasOverlay();
    const announce = host.querySelector('#karaoke-announce');
    announce.setAttribute('aria-pressed', String(phase === 'next'));
    announce.disabled = Boolean(now) || !queue.length;
    host.querySelector('#karaoke-start').disabled = !queue.length;
    for (const f of micFields) f.hidden = !opts.points;
    names.replaceChildren(...[...new Set(queue.map((q) => q.singer))].map((n) => el('option', { value: n })));
    const order = waiting();
    list.replaceChildren(
      ...order.map((q, i) => {
        const go = el('button', { type: 'button', className: 'secondary', textContent: 'Start', onclick: () => start(q.id), ariaLabel: 'Start ' + q.singer });
        const first = el('button', { type: 'button', className: 'text-button', textContent: q.first ? 'In turn' : 'First', hidden: !i && !q.first, ariaLabel: (q.first ? 'Put back in turn: ' : 'Sing first: ') + q.singer });
        first.onclick = () => {
          if (q.first) delete q.first;
          else q.first = true;
          // The latest one put first is the first.
          queue = [q, ...queue.filter((x) => x !== q)];
          keep();
          render();
          onChange();
        };
        const k = el('input', { type: 'number', min: -6, max: 6, step: 1, value: q.key || 0, ariaLabel: 'Key for ' + q.singer });
        k.onchange = () => {
          q.key = Math.max(-6, Math.min(6, Math.round(k.valueAsNumber) || 0));
          k.value = q.key;
          keep();
        };
        const drop = el('button', { type: 'button', className: 'text-button', textContent: 'Remove', ariaLabel: 'Remove ' + q.singer });
        drop.onclick = () => {
          queue = queue.filter((x) => x !== q);
          keep();
          render();
          onChange();
        };
        return el('li', {}, el('strong', { textContent: q.singer, dir: 'auto' }), el('span', { textContent: q.title, dir: 'auto' }), field('Key', k), go, first, drop);
      }),
    );
    if (!order.length) list.append(el('li', { className: 'notes-empty', textContent: 'Nobody yet.' }));
    renderResults();
  }
  async function refresh() {
    try {
      songs = (await songbook.all()).sort((a, b) => title(a).localeCompare(title(b)));
      const dirs = await songbook.folders();
      folders.replaceChildren(
        ...dirs.map((f) => {
          const b = el('button', { type: 'button', className: 'text-button', textContent: 'Remove', ariaLabel: 'Remove the folder ' + f.name });
          b.onclick = async () => {
            await songbook.forgetFolder(f.id);
            refresh();
          };
          return el('li', {}, el('span', { textContent: 'Folder ' + f.name + ', ' + songs.filter((s) => s.folder === f.id).length + ' songs' }), b);
        }),
      );
      const asked = await Promise.all(dirs.map((f) => f.handle.queryPermission?.({ mode: 'read' })));
      allow.hidden = asked.every((a) => a === 'granted' || a === undefined);
      say(songs.length ? songs.length.toLocaleString(uiLocale()) + (songs.length === 1 ? ' song' : ' songs') + ' in the songbook.' : 'Open CD+G songs (.cdg with .mp3, or .zip), UltraStar songs (.txt) or .lrc files with their sound.');
    } catch (e) {
      say('The songbook could not be opened: ' + e.message);
    }
    told = '';
    render();
    tell();
  }
  // Phones search the same songbook, so that a wish names a song that is there.
  let told = '';
  function tell() {
    if (!tellGuests) return;
    const open = opts.wishes && guestsOpen(),
      stamp = open + ' ' + songs.length + ' ' + (songs[0]?.id || '');
    if (stamp === told) return;
    told = stamp;
    tellGuests(open ? songs.map(title) : []).catch(() => (told = ''));
  }
  const teller = setInterval(tell, 5000);
  /** A wish a guest sent: { text, name }. Returns true when it went into the queue. */
  function wish({ text: said, name }) {
    if (!opts.wishes) return false;
    const song = songWished(songs, said);
    if (!song) return false;
    add(song, text(name, 40) || 'Guest');
    return true;
  }
  mics();
  refresh();
  return {
    view,
    wish,
    render,
    start,
    finish,
    get phase() {
      return phase;
    },
    get queue() {
      return waiting();
    },
    get now() {
      return now;
    },
    dispose() {
      disposed = true;
      clearInterval(beat);
      clearInterval(teller);
      player.removeEventListener('ended', ended);
      stopSong();
    },
  };
}
