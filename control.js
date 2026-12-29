// Phone and tablet remote for Eidolarium. Served by the launcher's remote
// port only; every request carries the PIN, or with sign-in on a session token.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  // In the language of the phone, if Eidolarium has it.
  import('./interface-language.js').then((m) => m.speakPhone()).catch(() => {});
  const PIN_KEY = 'eidolarium-remote-pin';
  const TOKEN_KEY = 'eidolarium-remote-token';
  const BLOCKED = new Set(['present', 'openOutput', 'pip', 'learn', 'settings', 'help', 'miniMonitor', 'hud']);
  let pin = '';
  // 'pin' or 'account'; the remote port says which on load.
  let kind = 'pin';
  let token = '';
  let events = null;
  let state = {};
  let previewTimer = 0;
  const dragging = new Set();

  // Saved under the old app name before the rename. This page is served on its
  // own port without the studio's modules, so it moves its two keys itself.
  try {
    for (const [old, key] of [['prism-remote-pin', PIN_KEY], ['prism-remote-token', TOKEN_KEY]]) {
      const value = localStorage.getItem(old);
      if (value === null) continue;
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
      localStorage.removeItem(old);
    }
  } catch {}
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
  const auth = () => (kind === 'account' ? { 'X-Eidolarium-Token': token } : { 'X-Eidolarium-Pin': pin });
  const authQuery = () => (kind === 'account' ? 'token=' + encodeURIComponent(token) : 'pin=' + encodeURIComponent(pin));
  const refusedText = () =>
    kind === 'account' ? 'You were signed out. Sign in again.' : 'The PIN was not accepted. Check it in Eidolarium.';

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
      if (!r.ok) toast('Eidolarium did not accept that.');
    } catch {
      toast('No connection to Eidolarium.');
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
  let previewTurn = 0;
  function render() {
    showPaint();
    showPlay();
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
    const layers = Math.max(0, Math.min(32, state.clipLayers | 0));
    const pick = $('media-layer');
    if (pick.options.length !== layers + 1) {
      const keep = pick.value;
      pick.replaceChildren(new Option('Any layer', ''), ...Array.from({ length: layers }, (_, i) => new Option('Layer ' + (i + 1), String(i + 1))));
      pick.value = Number(keep) <= layers ? keep : '';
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

  // ── Control surface: the pages laid out in the studio ──
  // surface-view.js is loaded the first time the show has a page.
  const PAGE_KEY = 'eidolarium-remote-surface-page';
  let surfaceView = null,
    surfacePages = [],
    surfaceVersion = '',
    surfacePage = Number(sessionStorage.getItem(PAGE_KEY)) || 0;
  async function syncSurface() {
    const version = state.surfacesVersion || '';
    if (version !== surfaceVersion) {
      surfaceVersion = version;
      if (!version) surfacePages = [];
      else {
        try {
          const r = await fetch('/api/surfaces', { headers: auth(), cache: 'no-store' });
          if (!r.ok) throw new Error();
          const data = await r.json();
          surfacePages = Array.isArray(data.pages) ? data.pages : [];
          const { createSurfaceView } = await import('./surface-view.js');
          surfaceView ||= createSurfaceView({ host: $('surface-stage'), send, wait: 50 });
        } catch {
          surfaceVersion = ''; // try again with the next state
          return;
        }
      }
      showSurface();
    }
    surfaceView?.update(state);
  }
  function showSurface() {
    surfacePage = Math.min(surfacePage, Math.max(0, surfacePages.length - 1));
    $('surface-section').hidden = !surfacePages.length;
    if (!surfacePages.length) fillScreen(false);
    $('surface-pages').replaceChildren(
      ...(surfacePages.length < 2 ? [] : surfacePages).map((p, i) => {
        const b = button(p.name, () => {
          surfacePage = i;
          sessionStorage.setItem(PAGE_KEY, i);
          showSurface();
        });
        b.setAttribute('aria-pressed', String(i === surfacePage));
        return b;
      }),
    );
    const page = surfacePages[surfacePage];
    if (page && surfaceView) {
      $('surface-stage').style.setProperty('--rows', page.rows);
      surfaceView.render(page);
    }
  }
  function fillScreen(on) {
    $('surface-section').classList.toggle('full', on);
    $('surface-full').textContent = on ? 'Back to the remote' : 'Fill the screen';
    $('surface-full').setAttribute('aria-pressed', String(on));
  }
  $('surface-full').addEventListener('click', () => fillScreen(!$('surface-section').classList.contains('full')));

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
          syncSurface();
        }
      } catch {}
    };
    clearInterval(previewTimer);
    const img = $('preview');
    img.onload = () => {
      img.hidden = false;
      showUnderPad(img);
    };
    img.onerror = () => (img.hidden = true);
    previewTimer = setInterval(() => {
      // Painters and players get to see more of the picture.
      if (document.hidden || (++previewTurn % 2 && $('paint-box').hidden && $('play-box').hidden)) return;
      img.src = '/api/preview.jpg?' + authQuery() + '&t=' + Date.now();
    }, 300);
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
      ? 'Sign in with your Eidolarium name and password.'
      : 'Enter the PIN shown in Eidolarium under Settings › Connection status.';
    $('logout').textContent = account ? 'Sign out' : 'Forget PIN';
  }

  // Open the remote with the saved PIN or token.
  async function openRemote() {
    login.refused = false;
    const r = await fetch('/api/state', { headers: auth() }).catch(() => null);
    if (!r) return 'No connection to Eidolarium.';
    if (r.status === 401) {
      login.refused = true;
      return kind === 'account' ? '' : 'That PIN is not right, or too many tries: wait a minute.';
    }
    if (!r.ok) return 'Eidolarium answered with an error.';
    state = await r.json();
    $('login').hidden = true;
    $('app').hidden = false;
    render();
    syncSurface();
    connect();
    offerXr();
    return '';
  }

  async function login() {
    if (kind === 'account') {
      const r = await fetch('/api/sign-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: $('username').value.trim(), password: $('password').value }),
      }).catch(() => null);
      if (!r) return 'No connection to Eidolarium.';
      const body = await r.json().catch(() => ({}));
      if (!r.ok) return body.error || 'Eidolarium did not accept that.';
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
    return error || (login.refused ? 'Eidolarium did not accept that sign-in.' : '');
  }
  // forget: drop the saved PIN or token. They are kept when Eidolarium could not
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
    if (forget) stopCamera('');
    $('app').hidden = true;
    $('login').hidden = false;
    $('login-error').textContent = message || '';
  }
  $('logout').addEventListener('click', () => logout(''));

  // Media drop: photos in a format the studio may not read (HEIC) or very large
  // ones are redrawn as a JPEG on the phone first.
  const SENDABLE = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'];
  async function asJpeg(file) {
    const image = await createImageBitmap(file);
    const s = Math.min(1, 2560 / Math.max(image.width, image.height));
    const c = document.createElement('canvas');
    c.width = Math.round(image.width * s);
    c.height = Math.round(image.height * s);
    c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
    return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('convert'))), 'image/jpeg', 0.88));
  }
  $('media-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = $('media-file').files[0];
    if (!file) return toast('Pick a photo or video first.');
    const button = $('media-send');
    button.disabled = true;
    button.textContent = 'Sending…';
    try {
      let body = file,
        type = (file.type || '').toLowerCase();
      if (type.startsWith('image/') && (!SENDABLE.includes(type) || file.size > 8 * 1048576)) {
        body = await asJpeg(file);
        type = 'image/jpeg';
      }
      if (!SENDABLE.includes(type)) return toast('Send a photo, or an MP4, WebM or MOV video.');
      const query = 'name=' + encodeURIComponent(file.name || 'Phone media') + '&layer=' + encodeURIComponent($('media-layer').value) + ($('media-show').checked ? '&show=1' : '');
      const r = await fetch('/api/media?' + query, { method: 'POST', headers: { 'Content-Type': type, ...auth() }, body });
      if (r.status === 401) return logout(refusedText());
      if (!r.ok) return toast(r.status === 413 ? 'That file is too large.' : 'Eidolarium did not accept that file.');
      toast('Sent ' + (file.name || 'the file') + '.');
      $('media-file').value = '';
    } catch {
      toast('Could not send that file.');
    } finally {
      button.disabled = false;
      button.textContent = 'Send';
    }
  });

  // Phone camera: straight to the studio over WebRTC. The launcher only passes
  // the two connection descriptions along.
  let camera = null;
  function cameraName() {
    const ua = navigator.userAgent;
    return /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : (/; ([^;)]+?)(?: Build[^)]*)?\)/.exec(ua) || [])[1]?.slice(0, 40) || 'Phone';
  }
  function stopCamera(text) {
    const old = camera;
    camera = null;
    if (old) {
      old.peer?.close();
      old.stream?.getTracks().forEach((t) => t.stop());
      old.lock?.release?.().catch(() => {});
    }
    $('camera-view').srcObject = null;
    $('camera-view').hidden = true;
    $('camera-start').textContent = 'Start';
    $('camera-start').setAttribute('aria-pressed', 'false');
    $('camera-status').textContent = text || '';
  }
  async function startCamera() {
    const mine = (camera = {});
    const alive = () => camera === mine;
    $('camera-start').textContent = 'Stop';
    $('camera-start').setAttribute('aria-pressed', 'true');
    $('camera-status').textContent = 'Connecting…';
    try {
      const height = Number($('camera-size').value);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: $('camera-side').value, height: { ideal: height }, width: { ideal: Math.round((height * 16) / 9) }, frameRate: { ideal: 30 } },
      });
      if (!alive()) return stream.getTracks().forEach((t) => t.stop());
      mine.stream = stream;
      $('camera-view').srcObject = stream;
      $('camera-view').hidden = false;
      $('camera-view').play().catch(() => {});
      const peer = (mine.peer = new RTCPeerConnection());
      // Closing this channel tells the studio at once that the camera stopped.
      peer.createDataChannel('eidolarium-camera');
      for (const track of stream.getVideoTracks()) {
        track.onended = () => alive() && stopCamera('The camera stopped.');
        peer.addTrack(track, stream);
      }
      peer.onconnectionstatechange = () => {
        if (!alive()) return;
        if (peer.connectionState === 'connected') $('camera-status').textContent = 'Sending. In Eidolarium, choose this phone under Live video.';
        else if (peer.connectionState === 'failed') stopCamera('The connection was lost. Phone and computer must be on the same network.');
      };
      await peer.setLocalDescription(await peer.createOffer());
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 2500);
        peer.onicegatheringstatechange = () => {
          if (peer.iceGatheringState !== 'complete') return;
          clearTimeout(timer);
          resolve();
        };
      });
      if (!alive()) return;
      const r = await fetch('/api/camera', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...auth() },
        body: JSON.stringify({ sdp: peer.localDescription.sdp, name: cameraName() }),
      });
      if (!alive()) return;
      if (r.status === 401) {
        stopCamera('');
        return logout(refusedText());
      }
      const answer = await r.json();
      if (!r.ok) return stopCamera(answer.error || 'Eidolarium did not accept the camera.');
      await peer.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
      // A sleeping screen stops the camera.
      navigator.wakeLock?.request('screen').then((lock) => (alive() ? (mine.lock = lock) : lock.release())).catch(() => {});
    } catch (e) {
      if (!alive()) return;
      stopCamera(e.name === 'NotAllowedError' ? 'Camera access was refused. Allow it for this page in the browser.' : 'The camera could not start. ' + e.message);
    }
  }
  $('camera-start').addEventListener('click', () => (camera ? stopCamera('') : startCamera()));
  for (const id of ['camera-side', 'camera-size'])
    $(id).addEventListener('change', () => {
      if (!camera) return;
      stopCamera('');
      startCamera();
    });
  if (!navigator.mediaDevices?.getUserMedia) {
    $('camera-start').disabled = true;
    $('camera-note').textContent = 'Phones only share their camera with a secure page. Turn on Secure remote (HTTPS) in Eidolarium under Settings › Remote control and OSC, then open the new address.';
  }

  // Phone sensors: tilt and compass from the motion sensors, and the touch pad,
  // sent at most 15 times a second as values 0..1.
  const sensed = {};
  let sensorTimer = 0;
  const unit = (v) => Math.min(1, Math.max(0, v));
  function queueSensors(values) {
    Object.assign(sensed, values);
    if (sensorTimer) return;
    sensorTimer = setTimeout(() => {
      sensorTimer = 0;
      const values = { ...sensed };
      for (const k of Object.keys(sensed)) delete sensed[k];
      send({ type: 'sensor', values });
    }, 66);
  }
  function oriented(e) {
    if (e.gamma === null && e.beta === null) return;
    // gamma -90..90 is left-right, beta -180..180 is forward-back (held upright
    // the phone reads about 0.5 on both); alpha is the compass, 0..360.
    const values = { tiltX: unit((e.gamma + 90) / 180), tiltY: unit((e.beta + 180) / 360) };
    const heading = typeof e.webkitCompassHeading === 'number' ? e.webkitCompassHeading : typeof e.alpha === 'number' ? 360 - e.alpha : null;
    if (heading !== null) values.compass = unit((((heading % 360) + 360) % 360) / 360);
    $('sensor-read').textContent = 'Tilt ' + values.tiltX.toFixed(2) + ' / ' + values.tiltY.toFixed(2) + (values.compass !== undefined ? ' · compass ' + Math.round(values.compass * 360) + '°' : '');
    queueSensors(values);
  }
  $('sensors-on').addEventListener('change', async (e) => {
    if (!e.target.checked) return removeEventListener('deviceorientation', oriented);
    // iPhone and iPad ask for permission, and only from a tap.
    try {
      if (typeof DeviceOrientationEvent?.requestPermission === 'function' && (await DeviceOrientationEvent.requestPermission()) !== 'granted') {
        e.target.checked = false;
        return toast('Motion sensors were not allowed.');
      }
    } catch {}
    if (typeof DeviceOrientationEvent === 'undefined') {
      e.target.checked = false;
      return toast('This browser has no motion sensors.');
    }
    addEventListener('deviceorientation', oriented);
  });
  const pad = $('sensor-pad');
  function padAt(e) {
    const box = pad.getBoundingClientRect();
    const x = unit((e.clientX - box.left) / box.width),
      y = unit((e.clientY - box.top) / box.height);
    pad.firstElementChild.style.left = x * 100 + '%';
    pad.firstElementChild.style.top = y * 100 + '%';
    pad.setAttribute('aria-valuetext', Math.round(x * 100) + '% across, ' + Math.round(y * 100) + '% down');
    // Pad Y reads upward, like a fader.
    queueSensors({ padX: x, padY: 1 - y });
  }
  pad.addEventListener('pointerdown', (e) => {
    pad.setPointerCapture(e.pointerId);
    padAt(e);
  });
  pad.addEventListener('pointermove', (e) => {
    if (pad.hasPointerCapture(e.pointerId)) padAt(e);
  });

  function showUnderPad(img) {
    for (const pad of ['paint', 'play']) {
      if ($(pad + '-box').hidden || !img.naturalWidth) continue;
      const view = $(pad + '-view');
      if (view.width !== img.naturalWidth || view.height !== img.naturalHeight) {
        view.width = img.naturalWidth;
        view.height = img.naturalHeight;
        $(pad + '-pad').style.aspectRatio = view.width + ' / ' + view.height;
      }
      view.getContext('2d').drawImage(img, 0, 0);
    }
  }
  // Paint pad: strokes go out about 25 times a second, a few points at a time.
  let paintColour = 0,
    paintTimer = 0,
    paintSending = false;
  const strokes = [],
    painting = new Map(),
    paintPad = $('paint-pad'),
    trace = $('paint-trace');
  async function sendStrokes() {
    paintTimer = 0;
    if (paintSending) return;
    paintSending = true;
    try {
      while (strokes.length) await send({ type: 'paint', points: strokes.splice(0, 64) });
    } finally {
      paintSending = false;
    }
  }
  let strokeAt = 0;
  function stroke(e, first) {
    strokeAt = performance.now();
    const r = paintPad.getBoundingClientRect(),
      x = unit((e.clientX - r.left) / r.width),
      y = unit((e.clientY - r.top) / r.height),
      force = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5,
      ratio = Math.min(2, devicePixelRatio || 1);
    strokes.push([e.pointerId % 1e6 | 0, Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4, Math.round(force * 100) / 100, paintColour, first ? 1 : 0]);
    if (!paintTimer) paintTimer = setTimeout(sendStrokes, 40);
    // The stroke shows here at once; the studio's picture follows a moment later.
    if (trace.width !== Math.round(r.width * ratio)) {
      trace.width = Math.round(r.width * ratio);
      trace.height = Math.round(r.height * ratio);
    }
    const g = trace.getContext('2d'),
      was = first ? [x, y] : painting.get(e.pointerId);
    g.strokeStyle = state?.paint?.colours?.[paintColour] || '#ffffff';
    g.lineCap = 'round';
    g.lineWidth = (4 + 16 * force) * ratio;
    g.beginPath();
    g.moveTo(was[0] * trace.width, was[1] * trace.height);
    g.lineTo(x * trace.width, y * trace.height);
    g.stroke();
    painting.set(e.pointerId, [x, y]);
  }
  paintPad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    paintPad.setPointerCapture(e.pointerId);
    stroke(e, true);
  });
  paintPad.addEventListener('pointermove', (e) => {
    if (!painting.has(e.pointerId)) return;
    const steps = e.getCoalescedEvents?.() || [];
    for (const s of steps.length ? steps.filter((_, i) => i % Math.ceil(steps.length / 4) === 0 || i === steps.length - 1) : [e]) stroke(s, false);
  });
  for (const type of ['pointerup', 'pointercancel']) paintPad.addEventListener(type, (e) => painting.delete(e.pointerId));
  // The traces on the pad fade while the real paint shows in the picture below.
  setInterval(() => {
    if ($('paint-box').hidden || !trace.width) return;
    const g = trace.getContext('2d');
    // Fading never quite reaches nothing, so an old trace is wiped.
    if (performance.now() - strokeAt > 2000) return g.clearRect(0, 0, trace.width, trace.height);
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(0, 0, trace.width, trace.height);
    g.restore();
  }, 80);
  $('paint-on').addEventListener('change', (e) => send({ type: 'paint', on: e.target.checked }));
  $('paint-clear').addEventListener('click', () => send({ type: 'paint', clear: true }));
  function padLarge(pad, on) {
    $(pad + '-box').classList.toggle('large', on);
    $(pad + '-large').setAttribute('aria-pressed', String(on));
    $(pad + '-large').textContent = on ? 'Close' : 'Large pad';
  }
  for (const pad of ['paint', 'play']) $(pad + '-large').addEventListener('click', () => padLarge(pad, !$(pad + '-box').classList.contains('large')));
  function showPaint() {
    const paint = state?.paint;
    if (!paint) return;
    if (document.activeElement !== $('paint-on') || $('paint-on').checked === paint.on) $('paint-on').checked = paint.on;
    $('paint-box').hidden = !paint.on;
    if (!paint.on) padLarge('paint', false);
    const key = paint.colours.join() + paintColour,
      host = $('paint-colours');
    if (host.dataset.key === key) return;
    host.dataset.key = key;
    host.replaceChildren(
      ...paint.colours.map((c, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.style.background = c;
        b.setAttribute('aria-label', 'Colour ' + (i + 1));
        b.setAttribute('aria-pressed', String(i === paintColour));
        b.addEventListener('click', () => {
          paintColour = i;
          showPaint();
        });
        return b;
      }),
    );
  }

  // Play by hand: where each finger is goes out about 30 times a second, with 1
  // where it lands and 2 where it lifts. The studio lets go of a finger it has not
  // heard of for 3 seconds, so a finger that rests says so once a second.
  const playPad = $('play-pad'),
    touches = $('play-touches'),
    fingers = new Map(), // pointer -> { x, y, force, moved, sent }
    playQueue = [];
  let playSending = false,
    playTimer = 0;
  const four = (v) => Math.round(v * 1e4) / 1e4;
  const fingerPoint = (id, f, what) => [id % 1e6 | 0, four(f.x), four(f.y), four(f.force), 0, what];
  async function sendFingers() {
    playTimer = 0;
    if (playSending) return;
    playSending = true;
    try {
      for (;;) {
        const now = performance.now();
        for (const [id, f] of fingers)
          if (f.moved || now - f.sent > 1000) {
            playQueue.push(fingerPoint(id, f, 0));
            f.moved = false;
            f.sent = now;
          }
        if (!playQueue.length) break;
        await send({ type: 'play', points: playQueue.splice(0, 64) });
      }
    } finally {
      playSending = false;
    }
  }
  const sendSoon = () => (playTimer ||= setTimeout(sendFingers, 33));
  setInterval(() => fingers.size && sendSoon(), 500);
  function drawFingers() {
    const r = playPad.getBoundingClientRect(),
      ratio = Math.min(2, devicePixelRatio || 1);
    touches.width = Math.round(r.width * ratio);
    touches.height = Math.round(r.height * ratio);
    const g = touches.getContext('2d');
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2 * ratio;
    for (const f of fingers.values()) {
      g.beginPath();
      g.arc(f.x * touches.width, f.y * touches.height, (18 + 22 * f.force) * ratio, 0, Math.PI * 2);
      g.stroke();
    }
  }
  function finger(e) {
    const r = playPad.getBoundingClientRect();
    return { x: unit((e.clientX - r.left) / r.width), y: unit((e.clientY - r.top) / r.height), force: e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5, moved: false, sent: performance.now() };
  }
  function lift(id) {
    const f = fingers.get(id);
    if (!f) return;
    fingers.delete(id);
    playQueue.push(fingerPoint(id, f, 2));
    sendSoon();
    drawFingers();
  }
  playPad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    playPad.setPointerCapture(e.pointerId);
    const f = finger(e);
    fingers.set(e.pointerId, f);
    playQueue.push(fingerPoint(e.pointerId, f, 1));
    // A touch is felt at once; what follows can wait a moment.
    sendFingers();
    drawFingers();
  });
  playPad.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    Object.assign(f, finger(e), { moved: true, sent: f.sent });
    sendSoon();
    drawFingers();
  });
  for (const type of ['pointerup', 'pointercancel']) playPad.addEventListener(type, (e) => lift(e.pointerId));
  playPad.addEventListener('contextmenu', (e) => e.preventDefault());
  $('play-on').addEventListener('change', (e) => send({ type: 'play', on: e.target.checked }));
  $('play-clear').addEventListener('click', () => send({ type: 'play', clear: true }));
  $('play-record').addEventListener('click', () => send({ type: 'play', record: !state.play?.recording }));
  $('play-hold').addEventListener('click', () => send({ type: 'play', hold: !state.play?.held }));
  $('play-instrument').addEventListener('change', (e) => e.target.value && send({ type: 'play', instrument: Number(e.target.value) }));
  const PLAY_SLIDERS = { length: 'Length', size: 'Size', count: 'How many', spread: 'Reach', speed: 'Speed', wobble: 'Wobble', hue: 'Colour', copies: 'Copies', driftX: 'Scroll', zoom: 'Pull in, push out', twist: 'Twist' };
  for (const [key, name] of Object.entries(PLAY_SLIDERS)) {
    const label = document.createElement('label'),
      input = document.createElement('input');
    Object.assign(input, { type: 'range', min: 0, max: 1, step: 0.01 });
    input.dataset.play = 'play.' + key;
    label.append(name, input);
    fader(input, (value) => send({ type: 'set', target: 'play.' + key, value, normalized: true }));
    $('play-sliders').append(label);
  }
  function showPlay() {
    const now = state?.play;
    if (!now) return;
    $('play-on').checked = now.on;
    $('play-box').hidden = !now.on;
    if (!now.on) {
      padLarge('play', false);
      for (const id of [...fingers.keys()]) lift(id);
    }
    $('play-record').setAttribute('aria-pressed', String(now.recording));
    $('play-record').textContent = now.recording ? 'Close the loop' : 'Record a loop';
    $('play-hold').setAttribute('aria-pressed', String(now.held));
    const pick = $('play-instrument'),
      key = now.instruments.join('\n');
    if (pick.dataset.key !== key) {
      pick.dataset.key = key;
      pick.replaceChildren(new Option('Your own settings', ''), ...now.instruments.map((name, i) => new Option(name, i)));
    }
    if (document.activeElement !== pick) pick.value = now.instrument >= 0 ? now.instrument : '';
    for (const input of $('play-sliders').querySelectorAll('input')) {
      const v = state.controls?.[input.dataset.play];
      if (dragging.has(input) || typeof v !== 'number') continue;
      input.value = v;
      paint(input);
    }
  }

  // Mapping nudge: each tap moves a corner by the chosen step, held taps repeat.
  for (const b of document.querySelectorAll('.nudge-pad button')) {
    let repeat = 0;
    const nudge = () => {
      const corner = $('nudge-corner').value;
      send({ type: 'nudge', dx: Number(b.dataset.dx), dy: Number(b.dataset.dy), px: Number($('nudge-step').value), corner: corner === '' ? null : Number(corner) });
    };
    const stop = () => clearInterval(repeat);
    b.addEventListener('pointerdown', () => {
      nudge();
      stop();
      repeat = setInterval(nudge, 150);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(type, stop);
    // Keyboard and switch access: a click with no pointer.
    b.addEventListener('click', (e) => {
      if (e.detail === 0) nudge();
    });
  }
  // A headset, or a phone with AR, can run and map this studio (xr-remote.js).
  let xrReady = false;
  async function offerXr() {
    if (xrReady || !navigator.xr) return;
    xrReady = true;
    try {
      const { mountRemoteXr } = await import('./xr-remote.js');
      await mountRemoteXr($('xr-stage'), {
        getState: () => state,
        send,
        pictureUrl: () => '/api/preview.jpg?' + authQuery() + '&t=' + Date.now(),
        notify: toast,
      });
      $('xr-section').hidden = $('xr-stage').hidden;
    } catch {
      xrReady = false; // try again at the next sign-in
    }
  }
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
