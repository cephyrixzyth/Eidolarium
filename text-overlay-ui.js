// Live stage panel for the text and lyrics overlay: type a line and show it,
// paste lyrics and step through them, or let timed lyrics follow the song.
import {
  LYRIC_CLOCKS,
  MAX_LYRIC_LINES,
  createLyricStore,
  createPlayerClock,
  findLyrics,
  lineAt,
  nextLine,
  parseLrc,
  wordsLit,
  writeLrc,
} from './lyrics.js';
import { linesFromLrc } from './karaoke.js';
import { sayLine } from './singing.js';
import { parseTrackName, trackKey, trackName } from './now-playing.js';

const LINES_KEY = 'eidolarium.text-lines.v1',
  FOLLOW_KEY = 'eidolarium.lyrics-follow.v1';

// getTrack() names the track in Now playing; audioTime() and cueTime() give the
// place in the audio file and in the cue list in seconds, or null.
export function mountTextOverlay(host, { fx, notify, getTrack = () => null, audioTime = () => null, audioLength = () => 0, cueTime = () => null, download = () => {}, find = findLyrics }) {
  const box = document.createElement('details');
  box.className = 'text-overlay';
  box.innerHTML = `<summary>Text and lyrics</summary><div class="to-body">
<label class="to-line">Line to show<input type="text" maxlength="400" data-t="line" placeholder="Type, then press Enter to show"></label>
<div class="to-buttons"><button type="button" class="secondary" data-t="show" id="text-show">Show</button><button type="button" class="secondary" data-t="prev" id="text-prev">◀ Line</button><button type="button" class="secondary" data-t="next" id="text-next">Line ▶</button><button type="button" class="secondary" data-t="clear" id="text-clear">Hide</button><span class="to-status" data-t="status" role="status"></span></div>
<label class="to-lyrics">Lyrics or line list (one line per row, or an .lrc file with times)<textarea rows="5" data-t="lyrics" spellcheck="false"></textarea></label>
<div class="to-buttons"><button type="button" class="secondary" data-t="find" id="lyrics-find">Find lyrics</button><button type="button" class="secondary" data-t="open" id="lyrics-open">Open .lrc…</button><button type="button" class="secondary" data-t="save" id="lyrics-save">Save .lrc</button><button type="button" class="secondary" data-t="stamp" id="lyrics-time" aria-pressed="false" title="Start the song, then press Line ▶ as each line begins">Time the lines</button><input type="file" accept=".lrc,.txt" hidden data-t="file" id="lyrics-file"></div>
<div class="to-buttons"><label class="to-pick">Lines follow <select data-t="clock" id="lyrics-clock"></select></label><button type="button" class="secondary" data-t="watch" id="lyrics-watch">Start</button><label class="to-pick" title="More shows the words later">Shift <input type="number" step="0.1" min="-60" max="60" value="0" data-t="nudge" id="lyrics-nudge"> s</label></div>
<label class="to-check"><input type="checkbox" data-t="words" id="lyrics-words"> Light up word by word</label>
<label class="to-check"><input type="checkbox" data-t="auto" id="lyrics-auto"> Look up every new track on LRCLIB</label>
<p class="to-hint" data-t="note" role="status"></p>
<ol class="to-list" data-t="list"></ol>
<p class="to-hint">Style, size and position are under Settings › Text and lyrics overlay.</p></div>`;
  host.append(box);
  const q = (k) => box.querySelector('[data-t="' + k + '"]');
  q('clock').append(...LYRIC_CLOCKS.map(([v, label]) => new Option(label, v)));
  const store = createLyricStore(localStorage),
    player = createPlayerClock();
  let lines = [],
    timed = [],
    index = -1,
    // The track the lyrics in the box belong to, or null for a list of your own.
    owner = null,
    playerLength = 0,
    watchFrom = null,
    stamps = null,
    // Hide, or a line shown by hand, holds the lyrics until the next line.
    held = -2,
    sungLines = [],
    said = null, // the last line shown by hand, for faces that sing
    asked = 0;
  const follow = { clock: 'off', words: false, auto: false };
  try {
    const saved = localStorage.getItem(LINES_KEY);
    if (saved) q('lyrics').value = saved.slice(0, 60000);
    const f = JSON.parse(localStorage.getItem(FOLLOW_KEY) || '{}');
    if (LYRIC_CLOCKS.some(([v]) => v === f.clock)) follow.clock = f.clock;
    follow.words = f.words === true;
    follow.auto = f.auto === true;
  } catch {
    /* optional */
  }
  const keep = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* optional */
    }
  };
  const note = (text) => (q('note').textContent = text);
  const nudge = () => Math.max(-60, Math.min(60, q('nudge').valueAsNumber || 0));
  const following = () => follow.clock !== 'off' && timed.length > 0 && !stamps;

  function parse() {
    const text = q('lyrics').value;
    timed = parseLrc(text).lines;
    try {
      sungLines = timed.length ? linesFromLrc(text).voices[0].lines : [];
    } catch {
      sungLines = [];
    }
    lines = timed.length
      ? timed.map((l) => l.text)
      : text
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, MAX_LYRIC_LINES);
    if (index >= lines.length) index = lines.length - 1;
    held = -2;
    q('save').disabled = !timed.length;
    renderList();
  }
  function renderList() {
    const list = q('list');
    list.replaceChildren(
      ...lines.map((l, i) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = l || '(no words)';
        b.onclick = () => showLine(i);
        li.append(b);
        return li;
      }),
    );
    mark();
  }
  function mark() {
    q('list').querySelector('.on')?.classList.remove('on');
    const on = fx.text && q('list').children[index];
    if (!on) return;
    on.firstElementChild.classList.add('on');
    // Only the list scrolls, never the page.
    if (following()) q('list').scrollTop = on.offsetTop - q('list').offsetTop - q('list').clientHeight / 2;
  }
  function sync() {
    q('status').textContent = fx.text ? 'On screen' + (index >= 0 ? ' · line ' + (index + 1) + ' of ' + lines.length : '') : 'Hidden';
    mark();
  }
  function showLine(i) {
    if (!lines.length) return notify('Add lines to the lyrics box first.');
    index = Math.max(0, Math.min(lines.length - 1, i));
    if (stamps) stampLine();
    held = following() ? lineAt(timed, songTime()) : -2;
    fx.setText(lines[index]);
    said = { lines: [sayLine(lines[index], 0)], at: performance.now() };
    sync();
  }
  function hide() {
    held = following() ? lineAt(timed, songTime()) : -2;
    fx.setText('');
    sync();
  }

  // ── Following the song ──
  function rawTime() {
    const now = performance.now();
    if (follow.clock === 'track') return audioTime();
    if (follow.clock === 'player') return player.now(now);
    if (follow.clock === 'cues') return cueTime();
    if (follow.clock === 'watch') return watchFrom === null ? null : (now - watchFrom) / 1000;
    return null;
  }
  function songTime() {
    const t = rawTime();
    return t === null || !Number.isFinite(t) ? -1 : t - nudge();
  }
  // Called every frame; puts a line up only when it changes.
  function tick() {
    if (!following()) return;
    if (rawTime() === null) return;
    const t = songTime();
    const at = lineAt(timed, t);
    if (at === held) return;
    held = -2;
    const text = at < 0 ? '' : timed[at].text;
    // Before the first line, leave a title or a typed line alone.
    if (at < 0 && index < 0) return;
    fx.setText(text, follow.words && text ? wordsLit(timed, at, t) : null);
    if (at === index) return;
    index = at;
    sync();
  }

  // ── Which song the lyrics are for ──
  function load(text, track, shift = 0) {
    owner = track;
    q('lyrics').value = text;
    q('nudge').value = shift;
    index = -1;
    parse();
    keep(LINES_KEY, text);
  }
  function remember() {
    if (owner && !store.put(owner, q('lyrics').value, nudge())) notify('This browser could not keep the lyrics.');
  }
  async function lookUp(track, byHand) {
    const mine = ++asked;
    if (!track?.title) return note('Name the song first, in Line to show or in Now playing.');
    note('Looking for ' + trackName(track) + '…');
    const current = trackKey(track) === trackKey(getTrack());
    const length = !current ? 0 : follow.clock === 'player' ? playerLength : audioLength() || playerLength;
    let found;
    try {
      found = await find(track, length);
    } catch (e) {
      if (mine === asked) note('Lyrics: ' + (e instanceof TypeError ? 'LRCLIB could not be reached.' : e.message));
      return;
    }
    if (mine !== asked) return;
    if (!found) return note('LRCLIB has no lyrics for ' + trackName(track) + '.');
    load(found.text, track);
    remember();
    note(
      (byHand ? 'Found ' : 'Now ') + [found.artist, found.title].filter(Boolean).join(' - ') + '. ' +
        (!found.timed ? 'It has no times, so step through it or use Time the lines.' : found.off > 8 ? 'Its length differs by ' + Math.round(found.off) + ' s, so check the timing.' : follow.clock === 'off' ? 'Choose what the lines follow.' : ''),
    );
  }
  function newTrack(track) {
    asked++;
    player.clear();
    watchFrom = null;
    showWatch();
    const kept = store.get(track);
    if (kept) {
      load(kept.text, track, kept.nudge);
      note('Lyrics for ' + trackName(track) + ' from this computer.');
    } else {
      // Another song's words must not run over this one.
      if (owner && follow.clock !== 'off') {
        if (fx.text && lines.includes(fx.text)) fx.setText('');
        load('', null);
        sync();
      }
      note('');
      if (follow.auto) lookUp(track, false);
    }
  }

  // ── Timing the lines by hand ──
  function stampLine() {
    const t = rawTime();
    if (t === null) return notify('Start the song first, so the line can get its time.');
    stamps[index] = Math.max(0, t);
  }
  function endTiming(use) {
    const got = stamps;
    stamps = null;
    q('stamp').setAttribute('aria-pressed', 'false');
    q('stamp').textContent = 'Time the lines';
    if (!use || !got.some(Number.isFinite)) return note('');
    const done = lines.flatMap((text, i) => (Number.isFinite(got[i]) ? [{ time: got[i], text, words: null }] : [])).sort((a, b) => a.time - b.time);
    const missed = lines.length - done.length;
    if (missed) return note(missed + (missed === 1 ? ' line has' : ' lines have') + ' no time yet, so nothing was changed. Start again and go through every line.');
    owner ||= getTrack();
    load(writeLrc(done), owner);
    remember();
    note('Every line has its time now.');
  }
  q('stamp').onclick = () => {
    if (stamps) return endTiming(true);
    if (!lines.length) return notify('Add lines to the lyrics box first.');
    if (follow.clock === 'off') return note('Choose what the lines follow first, so there is a clock to time them by.');
    if (timed.length) {
      // Written again without its old times.
      const text = lines.filter(Boolean).join('\n');
      q('lyrics').value = text;
      parse();
    }
    stamps = [];
    index = -1;
    q('stamp').setAttribute('aria-pressed', 'true');
    q('stamp').textContent = 'Finish timing';
    note('Start the song and press Line ▶ as each line begins. Then press Finish timing.');
    sync();
  };

  q('lyrics').addEventListener('input', () => {
    if (stamps) endTiming(false);
    parse();
    keep(LINES_KEY, q('lyrics').value);
  });
  q('lyrics').addEventListener('change', remember);
  const showTyped = () => {
    const t = q('line').value.trim();
    if (!t) return;
    held = following() ? lineAt(timed, songTime()) : -2;
    index = -1;
    fx.setText(t);
    sync();
  };
  q('line').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      showTyped();
    }
  });
  q('show').onclick = showTyped;
  q('next').onclick = () => showLine(index + 1);
  q('prev').onclick = () => showLine(index - 1);
  q('clear').onclick = hide;
  q('find').onclick = () => lookUp(q('line').value.trim() ? parseTrackName(q('line').value) : getTrack(), true);
  q('open').onclick = () => q('file').click();
  q('file').onchange = async () => {
    const file = q('file').files[0];
    q('file').value = '';
    if (!file) return;
    if (file.size > 1048576) return notify('That file is too large for lyrics.');
    const text = await file.text();
    const { title, artist } = parseLrc(text);
    load(text.slice(0, 60000), title ? { title, artist, album: '' } : getTrack());
    remember();
    note(timed.length ? timed.length + ' timed lines from ' + file.name + '.' : file.name + ' has no times, so step through it or use Time the lines.');
  };
  q('save').onclick = () => download((trackName(owner) || 'lyrics').replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.lrc', writeLrc(timed, owner || {}));
  function saveFollow() {
    keep(FOLLOW_KEY, JSON.stringify(follow));
    held = -2;
    showWatch();
  }
  function showWatch() {
    q('watch').hidden = follow.clock !== 'watch';
    q('watch').textContent = watchFrom === null ? 'Start' : 'Stop';
  }
  q('clock').value = follow.clock;
  q('words').checked = follow.words;
  q('auto').checked = follow.auto;
  q('clock').onchange = () => {
    follow.clock = q('clock').value;
    if (follow.clock !== 'off' && !timed.length && lines.length) note('These lines have no times yet. Use Find lyrics or Time the lines.');
    if (follow.clock === 'player') note('Choose “This computer’s media player” under Now playing too.');
    saveFollow();
  };
  q('words').onchange = () => {
    follow.words = q('words').checked;
    saveFollow();
  };
  q('auto').onchange = () => {
    follow.auto = q('auto').checked;
    saveFollow();
    if (follow.auto && getTrack() && trackKey(getTrack()) !== trackKey(owner)) newTrack(getTrack());
  };
  q('watch').onclick = () => {
    watchFrom = watchFrom === null ? performance.now() : null;
    held = -2;
    showWatch();
  };
  q('nudge').onchange = () => {
    held = -2;
    remember();
  };
  parse();
  sync();
  showWatch();
  return {
    next: () => showLine(index + 1),
    prev: () => showLine(index - 1),
    clear: hide,
    tick,
    newTrack,
    // What the computer's player reports, or null when it is not read.
    playerRead(reading) {
      playerLength = reading?.duration || 0;
      if (!reading) player.clear();
      else player.read(reading.position ?? NaN, !!reading.playing, performance.now(), reading.age || 0);
    },
    /** Where the song is, in seconds, or null. */
    songTime: () => rawTime(),
    /** What is sung now, for faces: the lines with their times, and the time. */
    get sung() {
      if (following() && sungLines.length && rawTime() !== null) return { lines: sungLines, t: songTime() };
      return fx.text && said ? { lines: said.lines, t: (performance.now() - said.at) / 1000 } : null;
    },
    /** Which line is on screen, from 0; -1 when none is. */
    get place() {
      return fx.text && index >= 0 && lines.length ? index : -1;
    },
    // The line on screen and the one after it, for overlays and the stage display.
    get lyric() {
      if (!lines.length || (index < 0 && !following())) return { now: '', next: '' };
      const next = timed.length ? nextLine(timed, index) : lines[index + 1] || '';
      return { now: fx.text && index >= 0 ? lines[index] : '', next };
    },
  };
}
