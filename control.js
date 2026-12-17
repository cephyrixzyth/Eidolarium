// Phone and tablet remote for Prism Stage. Served by the launcher's remote
// port only; every request carries the PIN, or with sign-in on a session token.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PIN_KEY = 'prism-remote-pin';
  const TOKEN_KEY = 'prism-remote-token';
  const BLOCKED = new Set(['present', 'openOutput', 'pip', 'learn', 'settings', 'help', 'miniMonitor', 'hud']);
  let pin = '';
  // 'pin' or 'account'; the remote port says which on load.
  let kind = 'pin';
  let token = '';
  let events = null;
  let state = {};
  let previewTimer = 0;
  const dragging = new Set();

  try {
    pin = localStorage.getItem(PIN_KEY) || '';
    token = localStorage.getItem(TOKEN_KEY) || '';
  } catch {}
  // Pairing by QR code: the studio's code opens this page with #pin=1234. The
  // hash never reaches the server or its logs; it is saved and then cleared.
  const paired = /(?:^#|&)pin=(\d{4,12})(?:&|$)/.exec(location.hash);
  if (paired) {
    pin = paired[1];
    try {
      localStorage.setItem(PIN_KEY, pin);
    } catch {}
    history.replaceState(null, '', location.pathname + location.search);
  }
  const auth = () => (kind === 'account' ? { 'X-Prism-Token': token } : { 'X-Prism-Pin': pin });
  const authQuery = () => (kind === 'account' ? 'token=' + encodeURIComponent(token) : 'pin=' + encodeURIComponent(pin));
  const refusedText = () =>
    kind === 'account' ? 'You were signed out. Sign in again.' : 'The PIN was not accepted. Check it in Prism Stage.';

  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => (t.hidden = true), 2200);
  }

  async function send(cmd) {
    try {
      const r = await fetch('/api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...auth() },
        body: JSON.stringify(cmd),
      });
      if (r.status === 401) return logout(refusedText());
      if (!r.ok) toast('Prism Stage did not accept that.');
    } catch {
      toast('No connection to Prism Stage.');
    }
  }
  const act = (id) => send({ type: 'action', id });

  // Throttled fader sends: at most every 50 ms, always ending on the last value.
  function fader(input, sendValue) {
    let timer = 0,
      last = 0;
    const flush = () => {
      timer = 0;
      last = performance.now();
      sendValue(input.valueAsNumber);
    };
    input.addEventListener('pointerdown', () => dragging.add(input));
    // A scroll gesture cancels the pointer without a pointerup; without this
    // the fader would stop following the studio for good.
    const release = () => setTimeout(() => dragging.delete(input), 400);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) input.addEventListener(type, release);
    input.addEventListener('input', () => {
      paint(input);
      if (timer) return;
      const wait = Math.max(0, 50 - (performance.now() - last));
      timer = setTimeout(flush, wait);
    });
  }
  function paint(input) {
    input.style.setProperty('--value', input.valueAsNumber * 100 + '%');
    const out = input.parentElement.querySelector('output');
    if (out) out.textContent = Math.round(input.valueAsNumber * 100) + '%';
  }

  for (const b of document.querySelectorAll('[data-act]')) b.addEventListener('click', () => act(b.dataset.act));
  for (const input of document.querySelectorAll('[data-target]'))
    fader(input, (value) => send({ type: 'set', target: input.dataset.target, value, normalized: true }));

  $('text-form').addEventListener('submit', (e) => {
    e.preventDefault();
    send({ type: 'text', text: $('text').value });
  });

  function button(label, onClick, cls) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', onClick);
    return b;
  }

  let macroKey = '',
    cueKey = '',
    sceneKey = '',
    actionKey = '';
  function render() {
    $('show').textContent = state.show || '';
    $('scene').textContent = state.scene || '—';
    $('cue').textContent = state.cue || '';
    $('bpm').textContent = (state.bpm || '—') + ' BPM';
    for (const b of document.querySelectorAll('[data-state]')) b.setAttribute('aria-pressed', String(!!state[b.dataset.state]));
    for (const input of document.querySelectorAll('[data-key]')) {
      if (dragging.has(input) || typeof state[input.dataset.key] !== 'number') continue;
      input.value = state[input.dataset.key];
      paint(input);
    }
    const macros = state.macros || [];
    const mk = macros.map((m) => m.name).join('|');
    if (mk !== macroKey) {
      macroKey = mk;
      $('macros').replaceChildren(
        ...macros.map((m, i) => {
          const label = document.createElement('label');
          const out = document.createElement('output');
          const input = document.createElement('input');
          Object.assign(input, { type: 'range', min: 0, max: 1, step: 0.005 });
          input.dataset.macro = i;
          label.append(m.name, out, input);
          fader(input, (value) => send({ type: 'macro', index: i, value }));
          return label;
        }),
      );
    }
    for (const input of $('macros').querySelectorAll('input')) {
      const m = macros[Number(input.dataset.macro)];
      if (!m || dragging.has(input)) continue;
      input.value = m.value;
      paint(input);
    }
    const cues = state.cues || [];
    const ck = cues.join('|');
    if (ck !== cueKey) {
      cueKey = ck;
      $('cues').replaceChildren(
        ...(cues.length
          ? cues.map((name, i) => button(i + 1 + '. ' + name, () => send({ type: 'cue', index: i })))
          : [Object.assign(document.createElement('p'), { className: 'muted small', textContent: 'No cues in this show.' })]),
      );
    }
    [...$('cues').children].forEach((b, i) => b.classList?.toggle('active', i === state.cueIndex));
    const scenes = state.scenes || [];
    const sk = scenes.map((s) => s.id).join('|');
    if (sk !== sceneKey) {
      sceneKey = sk;
      $('scenes').replaceChildren(...scenes.map((s) => button(s.name, () => send({ type: 'scene', id: s.id }))));
    }
    [...$('scenes').children].forEach((b, i) => b.classList.toggle('active', scenes[i]?.id === state.sceneId));
    const actions = (state.actions || []).filter((a) => !BLOCKED.has(a.id));
    const ak = actions.map((a) => a.id).join('|');
    if (ak !== actionKey) {
      actionKey = ak;
      $('actions').replaceChildren(...actions.map((a) => button(a.label, () => act(a.id))));
    }
  }

  function connect() {
    events?.close();
    events = new EventSource('/api/stream?' + authQuery());
    events.onopen = () => $('link').classList.add('on');
    events.onerror = async () => {
      $('link').classList.remove('on');
      // A wrong PIN or an ended sign-in closes the stream; find out whether that is why.
      try {
        const r = await fetch('/api/state', { headers: auth() });
        if (r.status === 401) logout(refusedText());
      } catch {}
    };
    events.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.kind === 'state') {
          state = msg.state || {};
          render();
        }
      } catch {}
    };
    clearInterval(previewTimer);
    const img = $('preview');
    img.onload = () => (img.hidden = false);
    img.onerror = () => (img.hidden = true);
    previewTimer = setInterval(() => {
      if (document.hidden) return;
      img.src = '/api/preview.jpg?' + authQuery() + '&t=' + Date.now();
    }, 600);
  }

  // Switch the form between the PIN and a name and password.
  function showKind() {
    const account = kind === 'account';
    $('pin').hidden = $('pin').disabled = account;
    for (const id of ['username', 'password']) {
      $(id).hidden = $(id).disabled = !account;
      $(id).required = account;
    }
    $('login-hint').textContent = account
      ? 'Sign in with your Prism Stage name and password.'
      : 'Enter the PIN shown in Prism Stage under Settings › Connection status.';
    $('logout').textContent = account ? 'Sign out' : 'Forget PIN';
  }

  // Open the remote with the saved PIN or token.
  async function openRemote() {
    login.refused = false;
    const r = await fetch('/api/state', { headers: auth() }).catch(() => null);
    if (!r) return 'No connection to Prism Stage.';
    if (r.status === 401) {
      login.refused = true;
      return kind === 'account' ? '' : 'That PIN is not right, or too many tries: wait a minute.';
    }
    if (!r.ok) return 'Prism Stage answered with an error.';
    state = await r.json();
    $('login').hidden = true;
    $('app').hidden = false;
    render();
    connect();
    return '';
  }

  async function login() {
    if (kind === 'account') {
      const r = await fetch('/api/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: $('username').value.trim(), password: $('password').value }),
      }).catch(() => null);
      if (!r) return 'No connection to Prism Stage.';
      const body = await r.json().catch(() => ({}));
      if (!r.ok) return body.error || 'Prism Stage did not accept that.';
      token = body.token;
      $('password').value = '';
      try {
        localStorage.setItem(TOKEN_KEY, token);
      } catch {}
    } else {
      pin = $('pin').value.trim();
    }
    const error = await openRemote();
    if (!error && kind === 'pin') {
      try {
        localStorage.setItem(PIN_KEY, pin);
      } catch {}
    }
    return error || (login.refused ? 'Prism Stage did not accept that sign-in.' : '');
  }
  // forget: drop the saved PIN or token. They are kept when Prism Stage could not
  // be reached, so the phone signs in by itself once the studio is back.
  function logout(message, forget = true) {
    events?.close();
    clearInterval(previewTimer);
    if (forget) {
      if (kind === 'account' && token)
        fetch('/api/sign-out', { method: 'POST', headers: auth() }).catch(() => {});
      pin = token = '';
      try {
        localStorage.removeItem(PIN_KEY);
        localStorage.removeItem(TOKEN_KEY);
      } catch {}
    }
    $('app').hidden = true;
    $('login').hidden = false;
    $('login-error').textContent = message || '';
  }
  $('logout').addEventListener('click', () => logout(''));
  $('login').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('login-error').textContent = (await login()) || '';
  });
  (async () => {
    try {
      const r = await fetch('/api/sign-in-kind');
      if (r.ok) kind = (await r.json()).signIn === 'account' ? 'account' : 'pin';
    } catch {}
    showKind();
    if (kind === 'account' ? token : pin) {
      if (kind === 'pin') $('pin').value = pin;
      const error = await openRemote();
      if (error || login.refused) logout(error, login.refused === true);
    }
  })();
})();
