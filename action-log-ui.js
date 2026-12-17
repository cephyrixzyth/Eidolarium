// Settings › Action log: the recent actions as text, export, replay and clear.
import { toJsonLines, fromJsonLines, lineText } from './action-log.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function mountActionLog(host, { log, download, notify }) {
  const view = el('pre', 'action-log-view');
  view.id = 'action-log-view';
  view.tabIndex = 0;
  view.setAttribute('aria-label', 'Recent actions');
  const count = el('span', 'action-log-count');
  count.id = 'action-log-count';
  const exportBtn = el('button', 'secondary', 'Export log');
  exportBtn.id = 'action-log-export';
  const replayBtn = el('button', 'secondary', 'Replay a log…');
  replayBtn.id = 'action-log-replay';
  const stopBtn = el('button', 'secondary', 'Stop replay');
  stopBtn.id = 'action-log-stop';
  stopBtn.hidden = true;
  const clearBtn = el('button', 'text-button', 'Clear');
  clearBtn.id = 'action-log-clear';
  const speed = el('select');
  speed.id = 'action-log-speed';
  speed.setAttribute('aria-label', 'Replay speed');
  for (const [v, l] of [['1', 'Real time'], ['2', '2× faster'], ['8', '8× faster'], ['1000', 'As fast as possible']]) speed.append(new Option(l, v));
  const file = el('input');
  Object.assign(file, { type: 'file', accept: '.jsonl,.json,.txt', hidden: true });
  file.dataset.noLog = '';
  for (const b of [exportBtn, replayBtn, stopBtn, clearBtn]) b.type = 'button';
  const status = el('p', 'st-description');
  status.id = 'action-log-status';
  status.setAttribute('role', 'status');
  const row = el('div', 'action-log-tools');
  row.dataset.noLog = '';
  row.append(count, exportBtn, replayBtn, speed, stopBtn, clearBtn, file);
  host.append(row, view, status);

  function render() {
    const all = log.entries();
    count.textContent = all.length + (all.length === 1 ? ' action' : ' actions');
    const recent = all.slice(-60);
    view.textContent = recent.length ? recent.map((e) => lineText(e, all[0].t)).join('\n') : 'Nothing yet. Presses and control changes you make appear here.';
    view.scrollTop = view.scrollHeight;
  }
  let pending = 0;
  log.onChange(() => {
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(render);
  });
  render();

  exportBtn.onclick = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    download(new Blob([toJsonLines(log.entries())], { type: 'application/x-ndjson' }), 'Prism Stage actions ' + stamp + '.jsonl');
  };
  clearBtn.onclick = () => {
    log.clear();
    notify('Action log cleared.');
  };
  replayBtn.onclick = () => file.click();
  stopBtn.onclick = () => log.stopReplay();
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    try {
      if (f.size > 5_000_000) throw new Error('That file is too large for an action log.');
      const list = fromJsonLines(await f.text());
      if (!list.length) throw new Error('The file has no actions.');
      stopBtn.hidden = false;
      replayBtn.disabled = true;
      status.textContent = 'Replaying ' + list.length + ' actions…';
      const result = await log.replay(list, {
        speed: Number(speed.value) || 1,
        onStep: (i, e, ok) => (status.textContent = (ok ? '' : 'Skipped (not on this page): ') + lineText(e, list[0].t) + '  ·  ' + (i + 1) + ' of ' + list.length),
      });
      const missed = [...new Set(result.missing)];
      status.textContent = (result.done ? 'Replay finished.' : 'Replay stopped.') + (missed.length ? ' Not found here: ' + missed.slice(0, 6).join(', ') + (missed.length > 6 ? '…' : '') : '');
    } catch (e) {
      status.textContent = '';
      notify('Could not replay that log. ' + e.message);
    } finally {
      stopBtn.hidden = true;
      replayBtn.disabled = false;
    }
  };
}
