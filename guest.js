// The page guests open on their phones (guests.py serves it): vote, cheer, and send
// photos, messages and song wishes. It asks for news every few seconds.
import { phoneColour, withHit } from './crowd-lights.js';
import { speakPhone } from './interface-language.js';
import { languageName } from './languages.js';
const $ = (id) => document.getElementById(id);
const KINDS = [['photo', 'photos', 'Photo', 'A few words with it'], ['message', 'messages', 'Message', 'Message'], ['song', 'songs', 'Song', 'Song and artist']];
const LARGEST = 1600; // pixels of the longer side

// A random number for this phone, so it has one vote. It says nothing about the person.
const phone = (() => {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const kept = localStorage.getItem('guest');
    if (/^[0-9a-f]{32}$/.test(kept)) return kept;
    const next = make();
    localStorage.setItem('guest', next);
    return next;
  } catch {
    return make();
  }
})();

let state = {},
  kind = '',
  picture = '',
  cheers = 0;

async function ask(path, body) {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Guest': phone }, body: JSON.stringify(body) } : { headers: { 'X-Guest': phone }, cache: 'no-store' });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'That did not work. Try again.');
  return data;
}

function showVote(p) {
  $('vote').hidden = !p;
  if (!p) return;
  $('question').textContent = p.question || 'Vote';
  const total = p.counts?.reduce((a, b) => a + b, 0) || 0;
  const rows = $('options');
  if (rows.dataset.poll !== p.id) {
    rows.dataset.poll = p.id;
    $('vote-note').textContent = '';
    rows.replaceChildren(
      ...p.options.map((name, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'option';
        const label = document.createElement('span'),
          share = document.createElement('span');
        label.textContent = name;
        b.append(document.createElement('i'), label, share);
        b.onclick = async () => {
          try {
            show(await ask('/api/vote', { poll: p.id, choice: i }));
          } catch (e) {
            $('vote-note').textContent = e.message;
          }
        };
        return b;
      }),
    );
  }
  [...rows.children].forEach((b, i) => {
    const part = total ? Math.round((p.counts[i] / total) * 100) : 0;
    b.setAttribute('aria-pressed', String(p.mine === i));
    b.disabled = !p.open;
    b.firstChild.style.width = (p.counts ? part : 0) + '%';
    b.lastChild.textContent = p.counts ? part + ' %' : '';
  });
  if (!p.open) $('vote-note').textContent = 'This vote is over.';
  else if (p.mine !== null) $('vote-note').textContent = 'Thank you. You can still change your vote' + (p.left === null ? '.' : ' for ' + Math.ceil(p.left) + ' s.');
  else if (p.left !== null) $('vote-note').textContent = Math.ceil(p.left) + ' s left.';
}

function showDraw(d) {
  $('raffle').hidden = !d;
  if (!d) return;
  $('raffle-text').textContent = d.text;
  $('raffle-text').hidden = !d.text;
  $('raffle-join').hidden = !!d.mine || !d.open;
  if (d.won && $('raffle').dataset.won !== d.id) {
    $('raffle').dataset.won = d.id;
    navigator.vibrate?.([200, 100, 200, 100, 400]);
  }
  $('raffle').classList.toggle('won', d.won);
  const note = d.won ? 'You won! Show this to the crew. Your number is ' + d.mine + '.' : d.mine ? 'You take part. Your number is ' + d.mine + '.' : '';
  if (note || $('raffle').dataset.shown !== d.id) $('raffle-note').textContent = note;
  $('raffle').dataset.shown = d.id;
}
$('raffle').onsubmit = async (e) => {
  e.preventDefault();
  try {
    show(await ask('/api/join', { raffle: state.raffle?.id, name: $('raffle-name').value }));
  } catch (err) {
    $('raffle-note').textContent = err.message;
  }
};

function choose(next) {
  kind = next;
  for (const b of $('kinds').children) b.setAttribute('aria-checked', String(b.dataset.kind === kind));
  const [, , , label] = KINDS.find(([k]) => k === kind) || KINDS[1];
  $('text-label').textContent = label;
  $('songbook').replaceChildren();
  $('photo-field').hidden = kind !== 'photo';
  $('shown').hidden = kind !== 'photo' || !picture;
}

function show(next) {
  state = next;
  $('title').textContent = document.title = next.title || 'Join in';
  showVote(next.poll);
  showDraw(next.raffle);
  $('cheer').hidden = !next.cheer;
  const open = KINDS.filter(([, plural]) => next[plural]);
  $('send').hidden = !open.length;
  showGlow(next.lights);
  $('captions').hidden = !next.captions;
  $('nothing').hidden = !!(next.poll || next.raffle || next.cheer || next.lights || next.captions || open.length);
  const key = open.map(([k]) => k).join();
  if ($('kinds').dataset.open !== key) {
    $('kinds').dataset.open = key;
    $('kinds').hidden = open.length < 2;
    $('kinds').replaceChildren(
      ...open.map(([k, , label]) => {
        const b = document.createElement('button');
        Object.assign(b, { type: 'button', textContent: label, onclick: () => choose(k) });
        b.dataset.kind = k;
        b.setAttribute('role', 'radio');
        return b;
      }),
    );
    if (open.length) choose(open.some(([k]) => k === kind) ? kind : open[0][0]);
  }
}

// Made smaller here, which also leaves out where and when it was taken.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, LARGEST / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}
$('photo').onchange = async () => {
  picture = '';
  $('send-note').textContent = '';
  try {
    if ($('photo').files[0]) picture = await shrink($('photo').files[0]);
  } catch {
    $('send-note').textContent = 'That picture could not be read. Try another one.';
  }
  $('shown').hidden = !picture;
  if (picture) $('shown').src = picture;
};
// Song wishes: the songs that are there come up while you type.
let looking = 0;
$('text').addEventListener('input', () => {
  clearTimeout(looking);
  if (kind !== 'song' || !state.songbook) return $('songbook').replaceChildren();
  looking = setTimeout(async () => {
    const { songs } = await ask('/api/songbook?q=' + encodeURIComponent($('text').value)).catch(() => ({ songs: [] }));
    if (kind === 'song') $('songbook').replaceChildren(...songs.map((s) => new Option(s, s)));
  }, 250);
});
$('send').onsubmit = async (e) => {
  e.preventDefault();
  const note = $('send-note'),
    button = $('send').querySelector('[type=submit]');
  if (kind === 'photo' && !picture) return (note.textContent = 'Choose a photo first.');
  if (kind !== 'photo' && !$('text').value.trim()) return (note.textContent = 'Write something first.');
  button.disabled = true;
  note.textContent = 'Sending…';
  try {
    show(await ask('/api/send', { kind, text: $('text').value, name: $('name').value, ...(kind === 'photo' && { photo: picture.split(',')[1] }) }));
    note.textContent = 'Sent. Thank you!';
    $('text').value = $('photo').value = picture = '';
    $('shown').hidden = true;
  } catch (err) {
    note.textContent = err.message;
  }
  button.disabled = false;
};
$('cheer').onclick = () => {
  cheers++;
  navigator.vibrate?.(15);
};
setInterval(() => {
  if (cheers) ask('/api/cheer', { n: cheers }).catch(() => {});
  cheers = 0;
}, 500);

// ── The phone as a light ──
// The launcher says what to show and since when; each phone works out its colour by
// itself, so all of them change together however slow the network is.
const own = parseInt(phone.slice(0, 8), 16) / 2 ** 32; // where a phone without a block stands
let live = null,
  ahead = 0, // the launcher's clock minus this phone's, in seconds
  glowing = false,
  asking = null,
  awake = null;
const clock = () => performance.now() / 1000;
async function setClock() {
  // The quickest answer of a few says the time best.
  let best = Infinity;
  for (let i = 0; i < 6 && glowing; i++) {
    const from = clock();
    try {
      const { now } = await ask('/api/clock'),
        took = clock() - from;
      if (took < best) {
        best = took;
        ahead = now - (from + took / 2);
      }
    } catch {
      /* One of the others will do. */
    }
  }
}
function showGlow(open) {
  $('glow').hidden = !open;
  if (open && !live) listen(false);
}
function blocks(names) {
  const box = $('block'),
    key = names.join('\n');
  $('block-field').hidden = !names.length;
  if (box.dataset.names === key) return;
  box.dataset.names = key;
  const was = box.value;
  box.replaceChildren(...names.map((name) => new Option(name, name)));
  if (names.includes(was)) box.value = was;
}
// One question without waiting, or again and again while the phone is a light.
async function listen(wait) {
  asking = new AbortController();
  try {
    const r = await fetch('/api/live?since=' + (wait && live ? live.version : ''), { headers: { 'X-Guest': phone }, cache: 'no-store', signal: asking.signal });
    const next = await r.json();
    if (!r.ok) throw new Error();
    live = next;
    blocks(live.show?.blocks || []);
    if (wait && glowing) listen.next = setTimeout(listen, live.again * 1000, true);
  } catch {
    if (wait && glowing) listen.next = setTimeout(listen, 1500, true);
  }
}
function glow() {
  if (!glowing) return;
  const show = live?.show,
    now = clock() + ahead;
  let colour = [0, 0, 0];
  if (show) {
    const at = show.blocks.indexOf($('block').value);
    colour = phoneColour(show, { beats: live.beats + ((now - live.at) * live.bpm) / 60, bpm: live.bpm, perBar: show.perBar, place: at < 0 || show.blocks.length < 2 ? own : at / (show.blocks.length - 1), seed: own }).map((v) => v * show.level);
  }
  if (live?.hit) colour = withHit(colour, live.hit.colour, now - live.hit.at);
  $('light').style.background = 'rgb(' + colour.map(Math.round).join() + ')';
  requestAnimationFrame(glow);
}
// Browsers keep the screen on only for pages opened over https.
const keepAwake = () => navigator.wakeLock?.request('screen').then((lock) => (awake = lock), () => {});
$('glow-start').onclick = () => {
  glowing = true;
  $('light').hidden = false;
  $('light').focus();
  $('light-note').textContent = navigator.wakeLock ? 'Tap to stop' : 'Tap to stop. If your screen goes dark, wake it and it goes on.';
  clearTimeout(glow.note);
  glow.note = setTimeout(() => ($('light-note').textContent = ''), 5000);
  document.documentElement.requestFullscreen?.().catch(() => {});
  keepAwake();
  setClock();
  asking?.abort();
  clearTimeout(listen.next);
  listen(true);
  glow();
};
$('light').onclick = () => {
  glowing = false;
  $('light').hidden = true;
  asking?.abort();
  awake?.release();
  awake = null;
  if (document.fullscreenElement) document.exitFullscreen();
  $('glow-start').focus();
};
// Clocks drift apart, a little.
setInterval(() => glowing && !document.hidden && setClock(), 60_000);

// ── Captions ──
const kept = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch {
    /* It works without. */
  }
  return null;
};
let reading = false,
  told = null, // the captions as the launcher last told them
  following = null,
  letters = Math.min(5, Math.max(1, Number(kept('letters')) || 2));
function showCaptions() {
  const box = $('reader-lines'),
    pick = $('reader-language'),
    names = ['', ...(told?.languages || [])],
    key = names.join();
  $('reader-language-field').hidden = names.length < 2;
  if (pick.dataset.names !== key) {
    pick.dataset.names = key;
    const own = kept('captions'),
      mine = navigator.languages || [navigator.language];
    pick.replaceChildren(...names.map((l) => new Option(l ? languageName(l) : 'As spoken', l)));
    // The language chosen before, or else the phone's own.
    const best = names.includes(own) ? own : names.find((l) => l && mine.some((m) => m.split('-')[0] === l.split('-')[0]));
    pick.value = best ?? '';
  }
  document.documentElement.style.setProperty('--letters', letters + 'rem');
  const lines = (told?.lines || []).map((l) => ({ id: l.id, text: l.text[pick.value] || (pick.value ? '' : l.text['']) || '' })).filter((l) => l.text);
  box.lang = pick.value;
  const old = new Map([...box.children].map((n) => [n.dataset.id, n]));
  box.replaceChildren(
    ...(lines.length
      ? lines.map((l) => {
          const n = old.get(String(l.id)) || document.createElement('p');
          n.dataset.id = l.id;
          n.dir = 'auto';
          if (n.textContent !== l.text) n.textContent = l.text;
          return n;
        })
      : [Object.assign(document.createElement('p'), { textContent: told && !told.on ? 'The captions have stopped.' : '…', className: 'small' })]),
  );
  box.scrollTop = box.scrollHeight;
}
async function follow() {
  if (!reading) return;
  following = new AbortController();
  let wait = 1500;
  try {
    const r = await fetch('/api/captions?since=' + (told ? told.version : ''), { cache: 'no-store', signal: following.signal });
    if (r.ok) {
      told = await r.json();
      wait = told.again * 1000;
      showCaptions();
    }
  } catch {
    /* Asked again soon. */
  }
  if (reading) follow.next = setTimeout(follow, wait);
}
$('captions-start').onclick = () => {
  reading = true;
  told = null;
  $('reader').hidden = false;
  $('reader-stop').focus();
  keepAwake();
  follow();
};
$('reader-stop').onclick = () => {
  reading = false;
  following?.abort();
  clearTimeout(follow.next);
  $('reader').hidden = true;
  awake?.release();
  awake = null;
  $('captions-start').focus();
};
$('reader-language').onchange = () => {
  kept('captions', $('reader-language').value);
  showCaptions();
};
for (const [id, by] of [['reader-smaller', -0.5], ['reader-larger', 0.5]])
  $(id).onclick = () => {
    letters = Math.min(5, Math.max(1, letters + by));
    kept('letters', String(letters));
    showCaptions();
  };

async function news() {
  // A phone in a pocket does not ask.
  if (!document.hidden)
    try {
      show(await ask('/api/guest'));
    } catch {
      /* The next round tries again. */
    }
  setTimeout(news, glowing ? 12000 : state.poll?.open || state.raffle?.mine ? 2000 : 4000);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  ask('/api/guest').then(show, () => {});
  if (reading) keepAwake();
  if (!glowing) return;
  keepAwake();
  setClock();
});
speakPhone().catch(() => {});
news();
