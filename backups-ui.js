// Settings › Automatic backups. With sign-in on, an administrator sets up the
// backups of the whole server, which makes them by itself. Without sign-in the
// shows live in this browser, so this page hands them to the launcher when one is
// due (both in backups.py). A server without either has nowhere to keep them.
import { uiLocale } from './languages.js';
import { accountRequest } from './account-client.js';
import { formatBytes } from './storage-health.js';

const FIRST_LOOK = 3 * 60000;
const LOOK_EVERY = 5 * 60000;
const WAIT_FOR_SHOW = 86400; // seconds an open output may put a backup off

const when = (seconds) => new Date(seconds * 1000).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short' });
const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);

/** What one backup holds, in words. */
export function backupLine(b, kind) {
  const parts = kind === 'server' ? [count(b.people, 'person', 'people'), count(b.shows, 'show')] : [b.show || 'Studio session'];
  if (b.withClips) parts.push(count(b.clips, 'clip'));
  else parts.push('without clips');
  if (b.missing) parts.push(count(b.missing, 'clip') + ' could not be found');
  parts.push(formatBytes(b.bytes));
  if (b.why === 'hand') parts.push('made by hand');
  if (b.why === 'restore') parts.push('made before a backup was put back');
  return parts.join(' · ');
}

/** The lines above the list: what happened last, what comes next, and what to watch out for. */
export function backupStatus(info, now = new Date()) {
  const lines = [];
  if (info.busy === 'restore') lines.push('Putting a backup back…');
  else if (info.busy) lines.push('Making a backup…');
  if (info.error && !info.busy) lines.push('The last try failed: ' + info.error);
  const last = info.backups[0];
  if (!info.settings.on) lines.push('Automatic backups are off.' + (last ? ' The last one is from ' + when(last.at) + '.' : ''));
  else if (info.due && info.kind === 'computer') lines.push((last ? 'Last backup: ' + when(last.at) + '. ' : 'There is no backup yet. ') + 'The next one is made while the studio is open, once something has changed.');
  else lines.push((last ? 'Last backup: ' + when(last.at) + '. ' : 'There is no backup yet. ') + 'Next: ' + (info.due ? 'in a moment' : when(info.next)) + '.');
  const [h, m] = info.clock.split(':').map(Number);
  const apart = Math.abs(h * 60 + m - now.getHours() * 60 - now.getMinutes());
  if (info.settings.on && Math.min(apart, 1440 - apart) > 3) lines.push('The time above is by the server’s clock, which says ' + info.clock + '.');
  if (info.sameDisk) lines.push('They are on the same disk as the studio’s own data, so they do not help if that disk fails. To keep them on another one, start the studio with --backups and a folder, or set EIDOLARIUM_BACKUPS.');
  return lines;
}

export async function showDigest(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Hands the show to the launcher. Resolves with its answer, or null when nothing changed since the newest backup. */
export async function backUpStudio({ studio, info, post, why = 'schedule' }) {
  const show = studio.show();
  if (!show) return null;
  const rig = studio.rig();
  const digest = await showDigest(show.text + '\n' + JSON.stringify(rig) + '\n' + info.settings.clips);
  if (why !== 'hand' && info.backups[0]?.digest === digest) return null;
  const { blob, clips } = await studio.pack(show.text, info.settings.clips);
  const query = new URLSearchParams({ show: show.name || 'Studio session', digest, clips, why });
  const made = await post('save?' + query, blob);
  // Beside the show and not in it: people pass shows on, and a rig can hold a PIN.
  return post('rig?name=' + made.made, JSON.stringify(rig));
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(Boolean));
  return n;
};

export async function mountBackups({ addPanel, account, bridge, notify, studio, request = accountRequest, ask = (q) => window.confirm(q) }) {
  const person = await account;
  if (person && !person.user.admin) return;
  const panel = (description) => addPanel({ id: 'backups', title: 'Automatic backups', description, before: 'storage' });
  if (person) {
    const { content } = panel('Copies of everybody’s accounts, saved shows, library and video clips, made by the server itself. Only administrators see this.');
    return mountPanel(content, {
      kind: 'server',
      read: () => request('backups'),
      send: (what, body) => request('backups/' + what, body),
    });
  }
  // The launcher is there or it is not: the bridge knows after its first look.
  const { content } = panel('');
  let hint = 0;
  const stop = bridge.subscribe(({ available }) => {
    if (!available) {
      hint ||= setTimeout(() => content.replaceChildren(el('p', { className: 'hint', textContent: 'Shows are kept in each browser here, so this server has nothing to back up. Turn on sign-in (--accounts, or EIDOLARIUM_ACCOUNTS=on in Docker) to keep shows on the server and have them backed up. Until then, use Export show with media.' })), 2000);
      return;
    }
    clearTimeout(hint);
    queueMicrotask(() => stop());
    content.replaceChildren(el('p', { className: 'hint', textContent: 'Copies of the show you are working on and the rig of this browser, in a folder on this computer. They are made while the studio is open.' }));
    mountComputer(content);
  });

  async function answer(r) {
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw new Error(data?.error || 'The launcher did not answer.');
    return data;
  }
  function mountComputer(host) {
    const get = (path) => fetch('/api/backups' + path, { cache: 'no-store', headers: { 'X-Eidolarium-Bridge': '1' } });
    const read = () => get('').then(answer);
    const post = (what, body) => bridge.post('/api/backups/' + what, body, body instanceof Blob ? 'application/zip' : 'application/json').then(answer);
    const file = async (name, rig) => {
      const r = await get('/file?name=' + name + (rig ? '&rig=1' : ''));
      return r.ok ? r.blob() : answer(r);
    };
    let making = false;
    async function make(why, info) {
      if (making) throw new Error('A backup is being made right now.');
      making = true;
      try {
        return await backUpStudio({ studio, info, post, why });
      } finally {
        making = false;
      }
    }
    const ui = mountPanel(host, {
      kind: 'computer',
      read,
      send: (what, body) => post(what, JSON.stringify(body)),
      async make(info) {
        const next = await make('hand', info);
        if (!next) throw new Error('There is nothing to back up yet. Change something in the show first.');
        return next;
      },
      openShow: async (b) => studio.open(await file(b.name)),
      openRig: async (b) => studio.importRig(await file(b.name, true)),
    });
    async function look() {
      if (bridge.lead === false) return; // Another tab is in charge.
      try {
        const info = await read();
        if (!info.due) return;
        if (studio.busy() && Date.now() / 1000 - info.next < WAIT_FOR_SHOW && info.backups.length) return;
        const next = await make('schedule', info);
        if (next) ui.show(next);
      } catch (e) {
        ui.trouble(e.message);
      }
    }
    setTimeout(look, FIRST_LOOK);
    setInterval(look, LOOK_EVERY);
  }

  function mountPanel(host, api) {
    let info = null,
      timer = 0,
      told = '',
      restoring = false;
    const list = el('div', { className: 'st-list' });
    const row = (label, help, ...field) => {
      const r = el('div', { className: 'st-row' }, el('div', { className: 'st-text' }, el('span', { className: 'st-label', textContent: label }), help && el('small', { textContent: help })), el('div', { className: 'st-field' }, ...field));
      r.dataset.search = (label + ' automatic backups ' + (help || '')).toLowerCase();
      field[0].setAttribute('aria-label', label);
      list.append(r);
    };
    const toggle = (id) => el('input', { type: 'checkbox', className: 'st-switch', id });
    const on = toggle('backups-on'),
      clips = toggle('backups-clips');
    const days = el('select', { id: 'backups-days' }, new Option('Every day', 1), new Option('Every week', 7), new Option('Every month', 30));
    const hour = el('select', { id: 'backups-hour' }, ...Array.from({ length: 24 }, (_, h) => new Option('at ' + String(h).padStart(2, '0') + ':00', h)));
    hour.setAttribute('aria-label', 'Time of day');
    const keep = el('input', { type: 'number', id: 'backups-keep', min: 1, max: 90, step: 1 });
    row('Make backups automatically', '', on);
    row('How often', api.kind === 'server' ? 'One that was missed is made when the server is back.' : 'One that was missed is made the next time the studio is open.', days, hour);
    row('How many to keep', 'Older ones are removed. Those made by hand are counted apart.', keep);
    row('Include video clips', api.kind === 'server' ? 'Each clip is kept once for all backups. On the same disk they take no extra room.' : 'Each backup then holds its own copy of the clips in the show.', clips);
    const status = el('div', { className: 'backup-status' });
    status.setAttribute('role', 'status');
    const now = el('button', { type: 'button', className: 'secondary', id: 'backups-now', textContent: 'Back up now' });
    const backups = el('ul', { className: 'account-list', id: 'backups-list' });
    const folder = el('p', { className: 'hint' });
    host.append(list, status, el('div', { className: 'ws-buttons' }, now), backups, folder);

    const button = (text, act, label) => {
      const b = el('button', { type: 'button', className: 'secondary', textContent: text, disabled: Boolean(info.busy) });
      b.setAttribute('aria-label', label);
      b.onclick = () => run(act);
      return b;
    };
    function show(next) {
      info = next;
      const s = info.settings;
      on.checked = s.on;
      clips.checked = s.clips;
      days.value = s.days;
      hour.value = s.hour;
      if (document.activeElement !== keep) keep.value = s.keep;
      const lines = backupStatus(info);
      if (status.textContent !== lines.join('')) status.replaceChildren(...lines.map((t) => el('p', { className: 'hint', textContent: t })));
      now.disabled = Boolean(info.busy);
      folder.textContent = 'Kept in ' + info.folder;
      backups.replaceChildren(
        ...info.backups.map((b) =>
          el(
            'li',
            {},
            el('span', { className: 'account-name', textContent: when(b.at) }),
            el('span', { className: 'account-meta', textContent: backupLine(b, api.kind) }),
            el('span', { className: 'account-actions' }, ...(api.kind === 'server' ? [button('Put back…', () => putBack(b), 'Put back the backup of ' + when(b.at))] : [button('Open the show', () => api.openShow(b), 'Open the show from ' + when(b.at)), button('Use its rig', () => useRig(b), 'Use the rig from ' + when(b.at))])),
          ),
        ),
      );
      clearTimeout(timer);
      if (info.busy) timer = setTimeout(refresh, 1000);
      else restoring = false;
    }
    function trouble(message) {
      if (told === message) return;
      told = message;
      notify('Automatic backup failed. ' + message);
    }
    async function refresh() {
      try {
        show(await api.read());
      } catch (e) {
        // Putting a backup back signs everybody out, this page too.
        if (e.status === 401) return location.assign('/login.html');
        if (restoring || info?.busy) timer = setTimeout(refresh, 2000);
        else status.replaceChildren(el('p', { className: 'hint', textContent: e.message }));
      }
    }
    async function run(act) {
      try {
        const next = await act();
        if (next?.settings) show(next);
      } catch (e) {
        notify(e.message);
        refresh();
      }
    }
    async function putBack(b) {
      if (!ask('Put back the backup of ' + when(b.at) + '? Accounts, passwords, saved shows and the library go back to how they were then, for everybody, and everybody has to sign in again. What is there now is backed up first.')) return null;
      const next = await api.send('restore', { name: b.name });
      restoring = true;
      return next;
    }
    async function useRig(b) {
      if (!ask('Use the rig from ' + when(b.at) + '? It replaces the settings, shortcuts, lights and controller mappings of this browser. Your show is not affected.')) return null;
      return api.openRig(b);
    }
    const set = (key, value) => run(() => api.send('settings', { [key]: value }));
    on.onchange = () => set('on', on.checked);
    clips.onchange = () => set('clips', clips.checked);
    days.onchange = () => set('days', Number(days.value));
    hour.onchange = () => set('hour', Number(hour.value));
    keep.onchange = () => {
      if (keep.value !== '' && keep.checkValidity()) return set('keep', keep.valueAsNumber);
      keep.value = info?.settings.keep ?? 7;
      notify('Keep from 1 to 90 backups.');
    };
    now.onclick = () => {
      now.disabled = true;
      return run(() => (api.make ? api.make(info) : api.send('make', {})));
    };
    refresh().then(() => info?.error && api.kind === 'server' && trouble(info.error + ' See Settings › Automatic backups.'));
    new IntersectionObserver((e) => e.at(-1).isIntersecting && refresh()).observe(host);
    return { show, refresh, trouble };
  }
}
