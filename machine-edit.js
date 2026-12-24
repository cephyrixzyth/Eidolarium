// Editing the show of another computer that renders it (machine.py). The studio
// page there and the one here share a live show (live-show.js); one of them
// edits at a time. Files go over in parts and are picked up where they stopped,
// and a change that needs a file waits until the whole file is there.
import { createLiveShow } from './live-show.js';
import { mergeShow, same } from './show-merge.js';

export const PART = 2 * 1048576;
const RETRY_MS = [500, 1000, 2000, 5000, 10000];
const LONELY_MS = 60000;
const HEADERS = { 'X-Eidolarium-Bridge': '1' };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message, status) => Object.assign(new Error(message), { status });

/** Requests to one side: '/api/machine/' is this computer's launcher, '/api/machine-link/' the show machine. */
export function createSide(prefix, fetchImpl = (...a) => fetch(...a)) {
  async function ask(path, init, kind = 'json') {
    let response;
    try {
      response = await fetchImpl(prefix + path, { cache: 'no-store', ...init, headers: { ...HEADERS, ...init?.headers } });
    } catch {
      throw fail('The launcher on this computer does not answer.');
    }
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}));
      throw fail(error || 'The answer was ' + response.status + '.', response.status);
    }
    return response[kind]();
  }
  return {
    ask,
    send: (path, body, more) => ask(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...more }),
    have: (hash) => ask('clip-have?hash=' + hash),
    put: (hash, size, at, data) => ask('clip-put?hash=' + hash + '&size=' + size + '&at=' + at, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: data }),
    part: (hash, at, n) => ask('clip?hash=' + hash + '&at=' + at + '&n=' + n, {}, 'arrayBuffer'),
    file: (hash) => ask('clip?hash=' + hash, {}, 'blob'),
  };
}

const gone = (e) => [400, 404, 413].includes(e.status);
/**
 * Copies one file in parts to `target`, from where an earlier try stopped.
 * read(at, n) gives a part. Goes on after a lost connection for as long as alive().
 */
export async function copyFile({ hash, size, read, target, alive = () => true, onProgress = () => {}, pause = wait }) {
  let tries = 0,
    broken = 0;
  while (alive()) {
    try {
      let { done, at } = await target.have(hash);
      while (!done) {
        if (!alive()) return false;
        onProgress(at / size);
        const data = await read(at, Math.min(PART, size - at));
        ({ done, at } = await target.put(hash, size, at, data));
        tries = 0;
      }
      onProgress(1);
      return true;
    } catch (e) {
      if (gone(e) || (e.status === 422 && ++broken > 2)) throw e;
      await pause(RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
    }
  }
  return false;
}

/**
 * Keeps the files of a show on both computers.
 * here: this launcher. there: the show machine, or null on the machine itself.
 * record(hash): the stored { blob } or null. store(blob, hash): keeps one in this browser.
 */
export function createFileSync({ here, there, record, store, alive, onChange = () => {}, onError = () => {}, pause = wait }) {
  const target = there || here;
  const out = new Map(), // hash → { state: 'busy' | 'done' | 'missing' | 'refused', part }
    coming = new Map();
  function give(hash) {
    if (out.has(hash)) return out.get(hash);
    const item = { state: 'busy', part: 0 };
    out.set(hash, item);
    (async () => {
      const found = await record(hash);
      if (!found) item.state = 'missing';
      else {
        const { blob } = found;
        const read = (at, n) => blob.slice(at, at + n);
        const ok = await copyFile({ hash, size: blob.size, read, target, alive, pause, onProgress: (p) => ((item.part = p), onChange()) });
        if (ok) item.state = 'done';
        else out.delete(hash);
      }
    })()
      .catch((e) => {
        item.state = 'refused';
        onError('A file could not go to the show machine. ' + e.message);
      })
      .finally(onChange);
    return item;
  }
  /** Brings a file here, or null when the other computer does not have it. */
  function fetchFile(hash) {
    if (coming.has(hash)) return coming.get(hash).task;
    const item = { part: 0 };
    item.task = (async () => {
      const { done } = await here.have(hash);
      if (!done) {
        if (!there || !alive()) return null;
        const theirs = await there.have(hash);
        if (!theirs.done) return null;
        const ok = await copyFile({
          hash,
          size: theirs.size,
          read: (at, n) => there.part(hash, at, n),
          target: here,
          alive,
          pause,
          onProgress: (p) => ((item.part = p), onChange()),
        });
        if (!ok) return null;
      }
      return here.file(hash);
    })()
      .catch(() => null)
      .finally(() => {
        coming.delete(hash);
        onChange();
      });
    coming.set(hash, item);
    return item.task;
  }
  return {
    fetchFile,
    /** True while a file named in these hashes is still on its way out. */
    waiting: (hashes) => hashes.filter((h) => give(h).state === 'busy').length > 0,
    /** Brings every file here that this browser lacks. The machine may still be putting them out. */
    async bringAll(hashes) {
      let left = [...hashes];
      for (let i = 0; left.length && alive() && i < 60; i++) {
        const next = [];
        for (const hash of left) {
          if (!alive()) return;
          if (await record(hash)) continue;
          const blob = await fetchFile(hash);
          if (blob) await store(blob, hash).catch(() => {});
          else next.push(hash);
        }
        left = next;
        if (left.length) await pause(3000);
      }
    },
    progress() {
      const busy = [...out.values()].filter((i) => i.state === 'busy');
      const parts = [...busy, ...coming.values()];
      return { sending: busy.length, bringing: coming.size, part: parts.length ? parts.reduce((s, i) => s + i.part, 0) / parts.length : 1 };
    },
    forget: () => out.clear(),
  };
}

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
};

/**
 * studio: { show(), take(show, cueNow, before), open(show), keep(): keeps the show here
 *   for Restore previous, saved: whether this page saves its show, hashes(text), record(hash),
 *   store(blob, hash), cueIndex(), checkpoint(name), mayConnect(): '' or why not }.
 */
export function createMachineEdit({ settings, bridge, studio, notify, announce = () => {} }) {
  const here = createSide('/api/machine/'),
    there = createSide('/api/machine-link/');
  let live = null,
    files = null,
    side = null,
    mode = '', // 'machine' or 'editor' while connected
    about = { kept: true, editor: '' },
    name = '',
    trouble = '',
    state = null,
    picture = '',
    looking = 0,
    lonelySince = 0,
    lastEditor = '',
    connecting = false,
    settingsHost = null,
    pressed = false;
  document.addEventListener('pointerdown', () => (pressed = true), true);
  for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, () => (pressed = false), true);

  const editing = () => Boolean(live?.active && live.people.edit);
  const nameOf = (client) => live?.people.members.find((m) => m.client === client)?.name || '';

  async function request(path, body, { keepalive } = {}) {
    const op = path.replace(/^live\//, '');
    if (op === 'join') {
      const answer = await side.send('join', mode === 'machine' ? { ...body, text: JSON.stringify(studio.show()), kept: studio.saved } : { ...body, claim: true });
      about = { ...about, ...answer };
      return answer;
    }
    const answer = body ? await side.send(op, body, keepalive ? { keepalive } : {}) : await side.ask(op);
    if (op.startsWith('wait')) about = { ...about, kept: answer.kept ?? about.kept, editor: answer.editor ?? about.editor };
    return answer;
  }

  async function begin(as, options) {
    mode = as;
    side = as === 'machine' ? here : there;
    trouble = '';
    lastEditor = '';
    lonelySince = Date.now();
    const alive = () => Boolean(mode);
    files = createFileSync({
      here,
      there: as === 'machine' ? null : there,
      record: studio.record,
      store: studio.store,
      alive,
      onChange: paint,
      onError: notify,
    });
    live = createLiveShow({
      request,
      keepWhenLost: as === 'editor',
      watching: 'Your change was undone: ' + (as === 'machine' ? 'this show is being edited from another computer. Press “Edit here” first.' : 'you are only watching. Press “Take over editing” first.'),
      studio: {
        show: studio.show,
        take: studio.take,
        busy: () => pressed,
        uploading: (text) => files.waiting([...studio.hashes(text)]),
        async open(show) {
          if (as === 'editor') return studio.open(show);
          // The machine's own show came back, or a newer one that was edited while this page was away.
          for (let i = 0; i < 50; i++) {
            const own = studio.show();
            const next = { ...show, ...Object.fromEntries(['scene', 'controls', 'network', 'resolution'].filter((k) => own[k] !== undefined).map((k) => [k, own[k]])) };
            if (same(next, own) || (await studio.take(next, mergeShow(own, own, next).cueNow, own))) return true;
            await wait(100);
          }
          return false;
        },
      },
      on: {
        people() {
          const editor = about.editor;
          if (editor !== lastEditor) {
            const who = nameOf(editor);
            if (as === 'machine' && editor && editor !== live.client) {
              void studio.checkpoint('Before ' + who + ' edited');
              notify(who + ' is editing this show from another computer.');
            } else if (as === 'editor' && lastEditor === live.client) notify((who || 'The show machine') + ' took over editing. You are watching now.');
            lastEditor = editor;
          }
          if (live.people.members.length > 1) lonelySince = Date.now();
          paint();
        },
        status(text) {
          trouble = text && (as === 'editor' ? 'No answer from the show machine. Go on: your changes are kept here and sent when it is back.' : text);
          if (trouble && as === 'editor') notify(trouble);
          paint();
        },
        say() {},
        notice: notify,
        code() {},
        ended(reason) {
          finish();
          if (reason && as === 'editor') notify(reason + ' You are no longer connected to the show machine. The show here is your own copy, with everything you changed.');
        },
      },
    });
    const started = await live.start(1, options);
    if (as === 'editor' && started) {
      const hashes = studio.hashes(JSON.stringify(studio.show()));
      void files.bringAll(hashes);
    } else if (as === 'machine' && started) files.waiting([...studio.hashes(JSON.stringify(studio.show()))]); // Puts them out for the other computer.
    return started;
  }
  function finish() {
    mode = '';
    state = null;
    if (picture) URL.revokeObjectURL(picture);
    picture = '';
    paint();
  }

  /** On the laptop: opens the machine's show here, or puts the one here on the machine. */
  async function connect({ push = false, keepProjection = true } = {}) {
    if (connecting || mode) return false;
    const why = studio.mayConnect();
    if (why) return notify(why), false;
    connecting = true;
    paint();
    try {
      const options = push && {
        push: async (answer) => {
          if (!answer.edit) throw new Error((nameOf(answer.editor) || answer.members.find((m) => m.client === answer.editor)?.name || 'Somebody') + ' is editing the show there. Connect first, then take over.');
          if (!keepProjection || !answer.doc.show.projection) return true;
          await studio.keep();
          const own = studio.show();
          const next = { ...own, projection: answer.doc.show.projection };
          return studio.take(next, (i) => i, own);
        },
      };
      if (!(await begin('editor', options || undefined))) return finish(), false;
      name = live.people.owner || 'the show machine';
      announce('Connected to ' + name + '.');
      notify(
        push
          ? 'Your show is on ' + name + ' now. Every change you make goes there.'
          : editing()
            ? 'You are editing the show on ' + name + '. Every change goes there.'
            : (nameOf(about.editor) || 'Somebody') + ' is editing the show on ' + name + '. You are watching, and can take over.',
      );
      return true;
    } catch (e) {
      finish();
      notify('Could not connect to the show machine. ' + e.message);
      return false;
    } finally {
      connecting = false;
      paint();
    }
  }
  async function claim() {
    const other = about.editor && about.editor !== live.client ? nameOf(about.editor) : '';
    if (other && !confirm(other + ' is editing this show. Take over? They are told, and keep a copy of what they had not sent yet.')) return;
    try {
      await side.send('claim', { client: live.client, force: true });
    } catch (e) {
      notify(e.message);
    }
  }
  async function disconnect() {
    if (!mode) return;
    await live.leave();
    finish();
  }
  const command = (body) => there.send('command', body).then(look, (e) => notify(e.message));

  // ── What the show machine is doing, for the laptop ──
  async function look() {
    if (mode !== 'editor' || looking || document.hidden) return;
    looking = 1;
    try {
      state = await there.ask('state');
      if (!panel.hidden) {
        const blob = await there.ask('preview', {}, 'blob');
        if (blob.size && mode) {
          if (picture) URL.revokeObjectURL(picture);
          picture = URL.createObjectURL(blob);
        }
      }
    } catch {}
    looking = 0;
    paintState();
  }
  const timer = setInterval(() => {
    if (mode === 'editor') void look();
    // Nobody edits any more: the machine stops keeping its show ready for others.
    if (mode === 'machine' && live.active && Date.now() - lonelySince > LONELY_MS) void disconnect();
  }, 1000);

  // ── In the bar at the top ──
  const dot = el('span', { className: 'machine-dot' }),
    label = el('span');
  const button = el('button', { id: 'machine-open', type: 'button', className: 'live-people machine-chip', hidden: true }, dot, label);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'machine-panel');
  const panel = el('section', { id: 'machine-panel', className: 'live-panel', hidden: true });
  panel.setAttribute('aria-label', 'Show machine');
  const title = el('h2'),
    note = el('p', { className: 'live-note' }),
    sync = el('p', { className: 'live-note' }),
    image = el('img', { className: 'machine-preview', alt: 'What the show machine shows', hidden: true }),
    now = el('p', { id: 'machine-now' });
  const act = (text, run, id = '') => {
    const b = el('button', { type: 'button', textContent: text, id });
    b.onclick = run;
    return b;
  };
  const go = act('Go', () => command({ type: 'action', id: 'nextCue' }), 'machine-go'),
    back = act('Back', () => command({ type: 'action', id: 'prevCue' })),
    mine = act('Take my cue there', () => command({ type: 'cue', index: studio.cueIndex() }), 'machine-cue'),
    play = act('Pause', () => command({ type: 'action', id: 'togglePlay' })),
    dark = act('Blackout', () => command({ type: 'action', id: 'blackout' }), 'machine-blackout');
  const controls = el('div', { className: 'machine-buttons' }, back, go, mine, play, dark);
  const take = act('Take over editing', claim, 'machine-claim'),
    leave = act('Disconnect', () => disconnect().then(() => notify('Disconnected. The show here is your own copy now.')), 'machine-leave');
  panel.append(title, note, sync, image, now, controls, el('div', { className: 'machine-buttons' }, take, leave));
  document.querySelector('.mast-tools')?.prepend(button, panel);
  const setOpen = (open) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) void look();
  };
  button.onclick = () => setOpen(panel.hidden);
  document.addEventListener('pointerdown', (e) => !panel.hidden && !e.target.closest('#machine-panel, #machine-open') && setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    setOpen(false);
    button.focus();
  });

  function paintState() {
    const show = mode === 'editor' && state;
    controls.hidden = now.hidden = !show;
    image.hidden = !(show && picture);
    if (picture && image.src !== picture) image.src = picture;
    if (!show) return;
    const cue = Number.isInteger(state.cueIndex) && state.cueIndex >= 0 ? 'Cue ' + (state.cueIndex + 1) + ' · ' : '';
    now.textContent = cue + (state.scene || '') + (state.blackout ? ' · blackout' : state.playing ? '' : ' · paused');
    play.textContent = state.playing ? 'Pause' : 'Play';
    dark.setAttribute('aria-pressed', String(Boolean(state.blackout)));
    mine.disabled = studio.cueIndex() < 0;
  }
  function paint() {
    const on = Boolean(mode && live?.active);
    // The machine says nothing while it is alone with its show.
    const others = on ? live.people.members.filter((m) => m.client !== live.client) : [];
    button.hidden = !(mode === 'editor' ? on : others.length);
    if (button.hidden) setOpen(false);
    else {
      const editor = about.editor === live.client ? '' : nameOf(about.editor);
      button.classList.toggle('waiting', Boolean(trouble));
      dot.dataset.state = trouble ? 'lost' : editing() ? 'edit' : 'watch';
      label.textContent = mode === 'editor' ? (editing() ? 'Editing ' : 'Watching ') + live.people.owner : editor ? 'Edited from ' + editor : 'Watched from ' + others[0].name;
      title.textContent = mode === 'editor' ? live.people.owner : 'This show machine';
      note.textContent =
        trouble ||
        (mode === 'editor'
          ? (editing() ? 'You are editing the show there. Each change arrives a moment later.' : (editor || 'Nobody') + ' is editing. You see the changes.') +
            (about.kept ? '' : ' That computer opened its show from a file or a link, so changes last only until it is closed. Export the show here to keep them.')
          : editor
            ? editor + ' is editing this show. Changes made here are undone until you take over.'
            : 'You can edit the show here.');
      const { sending, bringing, part } = files.progress();
      sync.hidden = !sending && !bringing;
      sync.textContent = [sending && 'Sending ' + sending + (sending === 1 ? ' file' : ' files'), bringing && 'Fetching ' + bringing + (bringing === 1 ? ' file' : ' files')].filter(Boolean).join(', ') + ' · ' + Math.floor(part * 100) + '%';
      take.hidden = editing();
      take.textContent = mode === 'machine' ? 'Edit here' : 'Take over editing';
      leave.hidden = mode === 'machine';
      paintState();
    }
    paintSettings();
  }

  // ── In Settings ──
  function paintSettings() {
    if (!settingsHost?.isConnected) return;
    const role = settings.get('machine.role');
    const { text, open, push, keep, stop } = settingsHost.parts;
    const ready = bridge.available && settings.get('machine.address') && settings.get('machine.pin');
    const on = mode === 'editor' && live?.active;
    open.hidden = push.hidden = keep.parentElement.hidden = role !== 'editor' || on;
    stop.hidden = !on;
    open.disabled = push.disabled = !ready || connecting;
    const remote = bridge.available ? bridge.status().info?.remote : null;
    text.textContent = !bridge.available
      ? 'Needs launch.py.'
      : role === 'off'
        ? 'Choose what this computer is above.'
        : role === 'machine'
          ? bridge.status().info?.remoteSignIn === 'account'
            ? 'Sign-in is on here. Save the show in My shows and edit it together instead.'
            : remote?.enabled
              ? 'Ready. The address and the PIN are under Connection status.'
              : 'Turn on Phone and tablet remote, and set a Remote PIN.'
          : connecting
            ? 'Connecting…'
            : on
              ? label.textContent + '.'
              : ready
                ? ''
                : 'Enter the address and the PIN of the show machine above.';
  }
  const offBridge = bridge.subscribe(() => paintSettings());
  const offSettings = settings.subscribe((keys) => {
    if (!keys.some((k) => k.startsWith('machine.') || k === 'bridge.remoteEnabled')) return;
    if (keys.some((k) => k.startsWith('machine.')) && mode && settings.get('machine.role') !== mode) void disconnect();
    paintSettings();
  });
  window.addEventListener('pagehide', () => live?.goodbye());

  return {
    get connected() {
      return mode === 'editor' && Boolean(live?.active);
    },
    get editing() {
      return mode === 'editor' && editing();
    },
    get machineName() {
      return live?.people.owner || 'the show machine';
    },
    changed: () => mode && live?.changed(),
    connect,
    disconnect,
    /** The launcher says that somebody wants to edit the show here. */
    opened() {
      if (settings.get('machine.role') !== 'machine' || mode) return '';
      begin('machine')
        .then((ok) => ok || finish())
        .catch((e) => {
          finish();
          notify('Another computer could not open the show here. ' + e.message);
        });
      return '';
    },
    findFile: (hash) => (files && mode ? files.fetchFile(hash) : bridge.available ? here.file(hash).catch(() => null) : null),
    mount(content) {
      const text = el('p', { className: 'hint' }),
        open = act('Open its show here', () => connect(), 'machine-connect'),
        push = act('Put the show open here on it', () => {
          if (confirm('Replace the show on the show machine with “' + (studio.show().name || 'this show') + '”? It changes there as soon as all videos have arrived. The show there is kept under Revisions.'))
            void connect({ push: true, keepProjection: keep.checked });
        }, 'machine-push'),
        keep = el('input', { type: 'checkbox', checked: true }),
        stop = act('Disconnect', disconnect);
      for (const b of [open, push, stop]) b.className = 'secondary';
      content.append(text, el('div', { className: 'ws-buttons' }, open, push, stop), el('label', { className: 'machine-keep' }, keep, ' When putting a show there, keep the projector set-up it has'));
      settingsHost = content;
      settingsHost.parts = { text, open, push, keep, stop };
      paintSettings();
    },
    dispose() {
      clearInterval(timer);
      offBridge();
      offSettings();
      void disconnect();
    },
  };
}
