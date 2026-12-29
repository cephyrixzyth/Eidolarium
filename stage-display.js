// Stage display: what is on now and next, how long is left, the notes and a
// message from the operator, or the whole rundown with how late the show runs.
// Served by the launcher's remote port and read-only; it signs in like the phone
// remote and shares its saved PIN or token on this device.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PIN_KEY = 'eidolarium-remote-pin',
    TOKEN_KEY = 'eidolarium-remote-token',
    VIEW_KEY = 'eidolarium-stage-view',
    VIEWS = ['rundown', 'prompter', 'timers'];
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

  // ── The teleprompter: the script glides so that what is spoken now stays at one height ──
  let scriptVersion = '',
    spans = [],
    reads = null,
    y = 0,
    glideAt = 0,
    gliding = false;
  async function fetchScript(version) {
    scriptVersion = version;
    if (!version) return $('script').replaceChildren();
    try {
      const [{ readScript }, r] = await Promise.all([import('./prompter.js'), fetch('/api/prompter', { headers: auth() })]);
      if (!r.ok) throw new Error('refused');
      const { script } = await r.json();
      if (version !== scriptVersion) return;
      spans = [];
      $('script').replaceChildren(
        ...readScript(script).lines.map((line) => {
          const p = document.createElement(line.heading === undefined ? 'p' : 'h2');
          p.dir = 'auto';
          if (line.heading !== undefined) p.textContent = line.heading;
          for (const part of line.parts) {
            const s = document.createElement(part.note ? 'em' : 'span');
            s.textContent = part.text;
            if (part.word !== undefined) spans[part.word] = s;
            p.append(s);
          }
          return p;
        }),
      );
      mark(true);
    } catch {
      scriptVersion = ''; // asked for again with the next state
    }
  }
  let marked = 0;
  function mark(all) {
    const at = reads?.at || 0;
    for (let i = all ? 0 : Math.min(marked, at); i < (all ? spans.length : Math.max(marked, at)); i++) spans[i]?.classList.toggle('said', i < at);
    marked = at;
    if (!gliding && !$('prompter').hidden) {
      gliding = true;
      glideAt = performance.now();
      requestAnimationFrame(glide);
    }
  }
  function glide(now) {
    const box = $('prompter'),
      word = spans[Math.min(reads?.at || 0, spans.length - 1)];
    const dt = Math.min(0.1, (now - glideAt) / 1000);
    glideAt = now;
    if (box.hidden || !word) return void (gliding = false);
    const goal = word.offsetTop - box.clientHeight * 0.3;
    y += (goal - y) * (1 - Math.exp(-dt * 3));
    if (Math.abs(goal - y) < 0.3) y = goal;
    $('script').style.transform = 'translateY(' + -y + 'px)';
    if (y === goal) return void (gliding = false);
    requestAnimationFrame(glide);
  }
  addEventListener('resize', () => mark(false));
  function renderPrompter(state) {
    reads = state.stage?.prompter || null;
    $('read').hidden = !reads;
    if (!reads && !$('prompter').hidden) view('stage');
    if (!reads) return;
    const box = $('prompter');
    box.style.setProperty('--letters', reads.size + 'vmin');
    box.classList.toggle('mirror', !!reads.mirror);
    setText('reading', !reads.on ? 'Stopped' : reads.waits ? 'Waiting for you' : '');
    if ((state.prompterVersion || '') !== scriptVersion) fetchScript(state.prompterVersion || '');
    else mark(false);
  }

  // ── Stage timers: small under the cue, large in a view of their own ──
  let faces = [];
  function renderTimers(list = []) {
    $('clocks').hidden = !list.length;
    if (!list.length && !$('timers').hidden) view('stage');
    if (faces.length !== list.length) {
      const make = (host) => {
        const rows = list.map(() => {
          const row = document.createElement('div'),
            [name, text, bar] = ['span', 'b', 'i'].map((tag) => document.createElement(tag));
          row.className = 'timer';
          row.append(name, text, bar);
          return { row, name, text, bar };
        });
        $(host).replaceChildren(...rows.map((r) => r.row));
        return rows;
      };
      const [small, large] = ['stage-timers', 'timers'].map(make);
      faces = list.map((_, i) => [small[i], large[i]]);
    }
    $('timers').style.setProperty('--timers', Math.max(1, list.length));
    for (const [i, t] of list.entries())
      for (const f of faces[i]) {
        if (f.name.textContent !== t.name) f.name.textContent = t.name;
        if (f.text.textContent !== t.text) f.text.textContent = t.text;
        f.row.className = 'timer ' + (t.tone || '') + (t.running ? '' : ' still');
        f.bar.hidden = t.part === undefined;
        f.bar.style.setProperty('--part', t.part ?? 0);
      }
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
    renderPrompter(state);
    renderTimers(s.timers);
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
  function view(which) {
    for (const id of ['stage', 'rundown', 'prompter', 'timers']) $(id).hidden = id !== which;
    $('view').textContent = which === 'stage' ? 'Rundown' : 'Stage';
    $('app').classList.toggle('reads', which === 'prompter');
    store.set(VIEW_KEY, which);
    mark(false);
  }
  $('view').addEventListener('click', () => view($('stage').hidden ? 'stage' : 'rundown'));
  $('clocks').addEventListener('click', () => view('timers'));
  $('read').addEventListener('click', () => view('prompter'));
  $('login').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (kind === 'pin') pin = $('pin').value.trim();
    $('login-error').textContent = await open();
  });
  const tick = () => setText('clock', new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  tick();
  setInterval(tick, 250);
  (async () => {
    // A QR code brings the PIN and the view along: #pin=1234&timers. Neither reaches the server's log.
    const asked = location.hash.slice(1).split('&'),
      paired = asked.map((x) => /^pin=(\d{4,12})$/.exec(x)?.[1]).find(Boolean);
    if (paired) {
      pin = paired;
      history.replaceState(null, '', location.pathname);
    }
    const kept = asked.find((x) => VIEWS.includes(x)) || store.get(VIEW_KEY);
    view(VIEWS.includes(kept) ? kept : 'stage');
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
