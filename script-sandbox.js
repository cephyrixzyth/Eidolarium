// Runs one script of the show in a worker of its own, inside a frame that has no
// origin, no network and no storage (user-scripts.js makes the frame). All the
// script can do is send commands back, which the studio checks one by one.
function scriptWorker() {
  const scope = globalThis;
  let port = null,
    out = [],
    sending = false;
  const state = { show: {}, audio: {}, data: {} };
  const handlers = [];
  const flush = () => {
    sending = false;
    if (out.length) port.postMessage({ out: out.splice(0) });
  };
  const send = (item) => {
    if (out.length < 500) out.push(item);
    if (!sending) {
      sending = true;
      queueMicrotask(flush);
    }
  };
  const words = (v) => {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.message;
    try {
      return JSON.stringify(v) ?? String(v);
    } catch {
      return String(v);
    }
  };
  // The line of the script an error came from; new Function puts two lines in front.
  const lineOf = (e) => {
    const m = /<anonymous>:(\d+):\d+/.exec(e?.stack || '');
    return m ? Number(m[1]) - 2 : 0;
  };
  const fail = (e) => send({ error: words(e?.message || e), line: lineOf(e) });
  const guard = (fn, ...args) => {
    try {
      const r = fn(...args);
      if (r?.then) r.then(null, fail);
    } catch (e) {
      fail(e);
    }
  };
  const isFn = (fn) => {
    if (typeof fn !== 'function') throw new TypeError('This needs a function to run.');
    return fn;
  };
  const command = (type, props) => send({ do: { type, ...props } });
  const { setTimeout: later, setInterval: often } = scope;
  const api = {
    show: state.show,
    audio: state.audio,
    data: state.data,
    on(event, a, b) {
      handlers.push(typeof a === 'function' ? { event, fn: a } : { event, only: String(a), fn: isFn(b) });
    },
    every: (seconds, fn) => often(guard, Math.max(0.02, Number(seconds) || 1) * 1000, isFn(fn)),
    after: (seconds, fn) => later(guard, Math.max(0, Number(seconds) || 0) * 1000, isFn(fn)),
    stop: (timer) => (clearInterval(timer), clearTimeout(timer)),
    wait: (seconds) => new Promise((done) => later(done, Math.max(0, Number(seconds) || 0) * 1000)),
    log: (...args) => send({ log: args.map(words).join(' ').slice(0, 500) }),
    go: () => command('action', { id: 'nextCue' }),
    back: () => command('action', { id: 'prevCue' }),
    action: (id) => command('action', { id: String(id) }),
    cue: (which) => command('cue', { which }),
    scene: (which) => command('scene', { which: String(which) }),
    clip: (layer, slot) => command('clip', { layer: layer - 1, slot: slot === undefined ? null : slot - 1 }),
    column: (n) => command('clip', { column: n - 1 }),
    stopClips: () => command('clip', { layer: null, slot: null }),
    macro: (n, value) => command('macro', { index: n - 1, value: Number(value) }),
    set: (target, value) => command('set', { target: String(target), value: Number(value), normalized: false }),
    param: (n, value, axis) => command('param', { index: n - 1, value: Number(value), axis: axis ?? null }),
    tempo: (bpm) => command('tempo', { bpm: Number(bpm) }),
    text: (words) => command('text', { text: String(words).slice(0, 400) }),
    stage: (words) => command('stage', { text: String(words).slice(0, 200) }),
    overlay: (name, change) => command('overlay', { name: String(name), change: typeof change === 'object' && change ? { ...change } : change !== false }),
    osc: (address, ...args) => command('osc', { address: String(address), args }),
    mqtt: (topic, value, keep) => command('mqtt', { topic: String(topic), value, keep: keep === true }),
    send: (line) => command('send', { line: String(line).slice(0, 600) }),
    put: (name, value) => command('put', { name: String(name), value: typeof value === 'object' ? words(value) : value }),
    random: (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a)),
    choose: (...list) => {
      const from = list.length === 1 && Array.isArray(list[0]) ? list[0] : list;
      return from[Math.floor(Math.random() * from.length)];
    },
  };
  const heard = (m) => {
    for (const key of ['show', 'audio', 'data']) if (m[key]) Object.assign(state[key], m[key]);
    if (m.gone) for (const key of m.gone) delete state.data[key];
    for (const e of m.events || [])
      for (const h of handlers) if (h.event === e.event && (h.only === undefined || h.only === e.name)) guard(h.fn, e.value, e.name);
    port.postMessage({ ready: true });
  };
  scope.onmessage = (e) => {
    port = e.ports[0];
    scope.onmessage = null;
    port.onmessage = (m) => heard(m.data);
    scope.addEventListener('unhandledrejection', (x) => (x.preventDefault(), fail(x.reason)));
    for (const key of ['show', 'audio', 'data']) Object.assign(state[key], e.data.state[key]);
    const names = Object.keys(api);
    try {
      new Function(...names, '"use strict"; return (async () => {' + e.data.code + '\n})()')(...names.map((n) => api[n])).then(() => send({ started: handlers.length }), fail);
    } catch (x) {
      // Which line a mistake in the writing is on, browsers only tell the console.
      fail(x);
    }
    port.postMessage({ ready: true });
  };
}

addEventListener('message', function start(e) {
  if (e.source !== parent || !e.ports[0]) return;
  removeEventListener('message', start);
  const url = URL.createObjectURL(new Blob(['(' + scriptWorker + ')()'], { type: 'text/javascript' }));
  const worker = new Worker(url);
  worker.onerror = (x) => parent.postMessage({ failed: x.message || 'The script could not start.' }, '*');
  worker.postMessage(e.data, [e.ports[0]]);
});
parent.postMessage({ loaded: true }, '*');
