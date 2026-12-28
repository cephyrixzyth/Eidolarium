// The page guests open on their phones (guests.py serves it): vote, cheer, and send
// photos, messages and song wishes. It asks for news every few seconds.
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

function choose(next) {
  kind = next;
  for (const b of $('kinds').children) b.setAttribute('aria-checked', String(b.dataset.kind === kind));
  const [, , , label] = KINDS.find(([k]) => k === kind) || KINDS[1];
  $('text-label').textContent = label;
  $('photo-field').hidden = kind !== 'photo';
  $('shown').hidden = kind !== 'photo' || !picture;
}

function show(next) {
  state = next;
  $('title').textContent = document.title = next.title || 'Join in';
  showVote(next.poll);
  $('cheer').hidden = !next.cheer;
  const open = KINDS.filter(([, plural]) => next[plural]);
  $('send').hidden = !open.length;
  $('nothing').hidden = !!(next.poll || next.cheer || open.length);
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

async function news() {
  // A phone in a pocket does not ask.
  if (!document.hidden)
    try {
      show(await ask('/api/guest'));
    } catch {
      /* The next round tries again. */
    }
  setTimeout(news, state.poll?.open ? 2000 : 4000);
}
document.addEventListener('visibilitychange', () => !document.hidden && ask('/api/guest').then(show, () => {}));
news();
