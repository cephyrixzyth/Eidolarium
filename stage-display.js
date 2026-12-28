// Stage display: what is on now and next, how long is left, the notes and a
// message from the operator, or the whole rundown with how late the show runs.
// Served by the launcher's remote port and read-only; it signs in like the phone
// remote and shares its saved PIN or token on this device.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PIN_KEY = 'eidolarium-remote-pin',
    TOKEN_KEY = 'eidolarium-remote-token',
    VIEW_KEY = 'eidolarium-stage-view';
  const store = {
    get(key) {
      try {
        return localStorage.getItem(key) || '';
      } catch {
        return '';
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch {}
    },
  };
  let kind = 'pin',
    pin = store.get(PIN_KEY),
    events = null,
    stage = null,
    showName = '';
  const token = store.get(TOKEN_KEY);
  const auth = () => (kind === 'account' ? { 'X-Eidolarium-Token': token } : { 'X-Eidolarium-Pin': pin });
  const query = () => (kind === 'account' ? 'token=' + encodeURIComponent(token) : 'pin=' + encodeURIComponent(pin));

  const time = (s) => {
    const whole = Math.max(0, Math.ceil(s));
    const h = Math.floor(whole / 3600);
    return (h ? h + ':' + String(Math.floor(whole / 60) % 60).padStart(2, '0') : Math.floor(whole / 60)) + ':' + String(whole % 60).padStart(2, '0');
  };
  function setText(id, text) {
    if ($(id).textContent !== text) $(id).textContent = text;
  }

  let rowsKey = '';
  function render(state) {
    stage = state.stage || null;
    showName = state.show || '';
    const s = stage || {};
    const list = s.rundown || [];
    const now = list[s.index],
      next = list[s.next];
    setText('song', [showName, s.song].filter(Boolean).join(' · '));
    setText('now', now ? now.name : 'Not running');
    setText('left', !now ? '' : s.waits ? 'Waits' : time(s.left) + (s.held ? ' held' : ''));
    $('stage').classList.toggle('soon', !!now && !s.waits && !s.held && s.left <= 10);
    $('bar').hidden = !now || s.waits;
    $('bar').firstElementChild.style.width = now ? Math.min(100, Math.max(0, 100 - (100 * s.left) / now.seconds)) + '%' : '0';
    setText('lyric', s.lyric || '');
    setText('next-lyric', s.nextLyric || '');
    $('lyric').hidden = $('next-lyric').hidden = !s.lyric && !s.nextLyric;
    setText('notes', now?.notes || '');
    setText('next', next ? next.name : 'End of the show');
    $('next').hidden = $('next-label').hidden = !list.length;
    setText('next-notes', next?.notes || '');
    setText('message', s.message || '');
    $('message').hidden = !s.message;
    const late = s.late;
    setText('delay', typeof late !== 'number' ? '' : Math.abs(late) < 2 ? 'On time' : time(Math.abs(late)) + (late > 0 ? ' late' : ' early'));
    const key = JSON.stringify(list);
    if (key !== rowsKey) {
      rowsKey = key;
      const rows = [];
      for (const [i, c] of list.entries()) {
        if (c.song) rows.push(row(['', c.song, '', ''], 'song'));
        const tr = row([i + 1, c.name, c.seconds ? time(c.starts) : '', c.waits ? 'Waits' : c.seconds ? time(c.seconds) : '']);
        tr.dataset.cue = i;
        rows.push(tr);
      }
      $('rows').replaceChildren(...rows);
    }
    for (const tr of $('rows').querySelectorAll('[data-cue]')) {
      const i = Number(tr.dataset.cue);
      const on = i === s.index;
      if (on && !tr.classList.contains('on') && !$('rundown').hidden) tr.scrollIntoView({ block: 'center' });
      tr.className = on ? 'on' : i < s.index ? 'past' : '';
    }
  }
  function row(cells, cls = '') {
    const tr = document.createElement('tr');
    tr.className = cls;
    for (const text of cells) tr.append(Object.assign(document.createElement('td'), { textContent: text }));
    return tr;
  }

  async function open() {
    const r = await fetch('/api/state', { headers: auth() }).catch(() => null);
    if (!r) return 'No connection to Eidolarium.';
    if (r.status === 401) return kind === 'account' ? 'Sign in on the phone remote on this device first.' : pin ? 'That PIN is not right, or too many tries: wait a minute.' : '';
    if (!r.ok) return 'Eidolarium answered with an error.';
    if (kind === 'pin') store.set(PIN_KEY, pin);
    $('login').hidden = true;
    $('app').hidden = false;
    render(await r.json());
    events?.close();
    events = new EventSource('/api/stream?' + query());
    events.onopen = () => ($('lost').hidden = true);
    events.onerror = () => ($('lost').hidden = false);
    events.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.kind === 'state') render(msg.state || {});
      } catch {}
    };
    // Keep the screen awake while this page is up, where the browser allows it.
    navigator.wakeLock?.request('screen').catch(() => {});
    return '';
  }
  function view(rundown) {
    $('rundown').hidden = !rundown;
    $('stage').hidden = rundown;
    $('view').textContent = rundown ? 'Stage' : 'Rundown';
    store.set(VIEW_KEY, rundown ? 'rundown' : 'stage');
  }
  $('view').addEventListener('click', () => view($('rundown').hidden));
  $('login').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (kind === 'pin') pin = $('pin').value.trim();
    $('login-error').textContent = await open();
  });
  const tick = () => setText('clock', new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  tick();
  setInterval(tick, 250);
  (async () => {
    view(store.get(VIEW_KEY) === 'rundown');
    try {
      const r = await fetch('/api/sign-in-kind');
      if (r.ok) kind = (await r.json()).signIn === 'account' ? 'account' : 'pin';
    } catch {}
    if (kind === 'account') {
      $('pin').hidden = true;
      $('login-hint').replaceChildren('Sign in on the ', Object.assign(document.createElement('a'), { href: '/', textContent: 'phone remote' }), ' on this device, then press Open.');
    }
    if (kind === 'account' ? token : pin) $('login-error').textContent = await open();
  })();
})();
