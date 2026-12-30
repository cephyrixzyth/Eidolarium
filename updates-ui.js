// Settings › Version: which version runs here, and the way to a newer one. The
// launcher does the work (updater.py). An update is put in place only when the
// launcher starts, so nothing here touches a show that is running.
import { uiLocale } from './languages.js';
import { formatBytes } from './storage-health.js';

const ELSEWHERE = {
  store: 'The Microsoft Store updates this copy.',
  player: 'This player stays as it was built.',
  git: 'This copy comes from Git. Update it with git pull.',
  docker: 'This copy runs in Docker. Update it by pulling the newest image.',
};
const AGAIN = 6 * 3600 * 1000;

/** What to show for one answer of /api/update: { lines, actions }. Actions: check, download, restart. */
export function updateView(u) {
  const lines = [],
    actions = [];
  lines.push(u.version ? 'This is version ' + u.version + '.' : 'This copy does not say which version it is.');
  if (u.wentBack) lines.push('Version ' + u.wentBack + ' did not start here, so the version before came back.');
  if (ELSEWHERE[u.kind]) lines.push(ELSEWHERE[u.kind]);
  if (u.off) lines.push('Looking for updates is turned off on this computer.');
  if (u.kind === 'store' || u.kind === 'player' || u.off) return { lines, actions };
  if (u.busy === 'check') lines.push('Looking for a new version…');
  else if (u.busy) lines.push('Downloading version ' + u.latest + (u.done ? ': ' + formatBytes(u.done) + (u.total ? ' of ' + formatBytes(u.total) : '') : '') + '…');
  else if (u.error) lines.push(u.error);
  if (u.busy) return { lines, actions };
  if (u.ready) {
    lines.push('Version ' + u.ready + ' is ready. It goes in the next time the studio starts.');
    actions.push('restart');
  } else if (u.newer) {
    lines.push('Version ' + u.latest + ' is out.');
    if (u.kind === 'portable') actions.push('download');
  } else if (u.checked && !u.error) lines.push('No newer version was found on ' + new Date(u.checked * 1000).toLocaleDateString(uiLocale()) + '.');
  actions.push('check');
  if (u.previous && u.kind === 'portable') lines.push('Version ' + u.previous + ' is kept. To go back, close the studio and run launch.py --undo-update.');
  return { lines, actions };
}

export function mountUpdates(host, { bridge, settings, notify, quiet, beforeReload, ask = (q) => window.confirm(q) }) {
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const text = el('div', { className: 'update-lines' }),
    row = el('div', { className: 'ws-buttons' }),
    news = el('a', { textContent: 'What is new', target: '_blank', rel: 'noopener' });
  text.setAttribute('role', 'status');
  const buttons = Object.fromEntries(
    [['download', 'Download the update'], ['restart', 'Restart with the update'], ['check', 'Look for updates']].map(([id, label]) => [id, el('button', { type: 'button', className: 'secondary', textContent: label, id: 'update-' + id })]),
  );
  row.append(...Object.values(buttons), news);
  host.append(text, row);
  let told = '',
    timer = 0;

  function show(u) {
    const { lines, actions } = updateView(u);
    // Written only when it changes, so a screen reader is not told twice.
    if (text.textContent !== lines.join('')) text.replaceChildren(...lines.map((t) => el('p', { className: 'hint', textContent: t })));
    for (const [id, b] of Object.entries(buttons)) b.hidden = !actions.includes(id);
    news.hidden = !u.page;
    if (u.page) news.href = u.page;
    clearTimeout(timer);
    if (u.busy) timer = setTimeout(refresh, 700);
  }
  const read = () => fetch('/api/update', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error())));
  async function refresh() {
    if (!bridge.available) {
      show({ version: '', kind: '', off: true });
      text.replaceChildren(el('p', { className: 'hint', textContent: 'This page can only update a studio that runs from launch.py on this computer. In Docker, pull the newest image.' }));
      return null;
    }
    try {
      const u = await read();
      show(u);
      return u;
    } catch {
      return null; // The launcher is closing or starting.
    }
  }
  async function send(what, more) {
    const r = await bridge.post('/api/update', JSON.stringify({ do: what, ...more }));
    const u = await r.json();
    if (!r.ok) throw new Error(u.error);
    return u;
  }
  const act = (what) => async () => {
    try {
      show(await send(what));
    } catch (e) {
      notify(e.message || 'The launcher did not answer.');
    }
  };
  buttons.check.onclick = act('check');
  buttons.download.onclick = act('download');
  buttons.restart.onclick = async () => {
    if (!ask('Restart the studio now? The picture and every output stop for a few seconds.')) return;
    buttons.restart.disabled = true;
    try {
      const before = await read();
      beforeReload();
      await send('restart');
      text.replaceChildren(el('p', { className: 'hint', textContent: 'Restarting…' }));
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const u = await read().catch(() => null);
        if (u && u.run !== before.run) return location.reload();
      }
      throw new Error('The launcher did not come back. Start it again.');
    } catch (e) {
      notify(e.message || 'The launcher did not answer.');
      buttons.restart.disabled = false;
    }
  };

  // Once a day at most (the launcher counts), and never a word during a show from a link.
  async function daily() {
    const mode = settings.get('updates.mode');
    if (mode === 'off' || !bridge.available || (quiet() && mode !== 'auto')) return;
    try {
      let u = await send('check', { quiet: true });
      if (mode === 'auto' && u.kind === 'portable' && u.newer && !u.ready && !u.skipped && !u.busy) u = await send('download');
      show(u);
      if (quiet() || mode === 'auto' || !u.newer || u.ready || u.skipped || told === u.latest) return;
      told = u.latest;
      notify('Eidolarium ' + u.latest + ' is out. See Settings › Version.');
    } catch {
      /* Asked again later. */
    }
  }
  settings.subscribe((keys) => keys.includes('updates.mode') && daily());
  setTimeout(daily, 15000);
  setInterval(daily, AGAIN);
  new IntersectionObserver((e) => e.at(-1).isIntersecting && refresh()).observe(host);
  return { refresh, daily };
}
