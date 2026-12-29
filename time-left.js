// The Time left panel: how long the running cue, the video of the scene, every clip
// layer and every sound still go on, large enough to read from across the room.

/** Seconds left of a run { time, start, end, rate, backward }, or null when it has no end. */
export function leftOf({ time, start = 0, end, rate = 1, backward = false }) {
  if (!Number.isFinite(end) || end <= start) return null;
  return Math.max(0, backward ? time - start : end - time) / (rate > 0 ? rate : 1);
}
/** 1:02:03, 2:03, or 9.4 near the end. */
export function clockText(seconds) {
  if (seconds < 10) return (Math.ceil(seconds * 10 - 1e-6) / 10).toFixed(1);
  const s = Math.ceil(seconds - 1e-6),
    two = (n) => String(n).padStart(2, '0');
  return s >= 3600 ? Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60) : Math.floor(s / 60) + ':' + two(s % 60);
}
const THEN = { loop: 'then again', pingpong: 'then back', hold: 'then it waits', next: 'then the next', stop: '' };
/** What a row shows: { text, part (0 to 1 done), near, then }. */
export function rowOf(run, warn = 10) {
  const left = leftOf(run);
  if (left === null) return { text: '–', part: 0, near: false, then: 'no end' };
  const part = Math.min(1, Math.max(0, (run.time - run.start) / (run.end - run.start)));
  return { text: clockText(left), part, near: left <= warn && run.ends !== 'loop' && run.ends !== 'pingpong', then: run.held ? 'standing still' : THEN[run.ends] ?? '' };
}

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
/** Whether anybody can see the panel: not folded, hidden or on another page. */
export const inSight = (panel) => panel.checkVisibility?.() !== false && !panel.closest('.layout-collapsed, .layout-hidden') && !panel.ownerDocument.hidden;

export function mountTimeLeft(host, { rows }) {
  const none = el('p', { className: 'notes-empty', textContent: 'Nothing with an end is running. Take a cue, or start a clip.' }),
    list = el('ul', { className: 'time-left-list' });
  const panel = el('section', { className: 'panel seq-panel', id: 'time-left-panel' }, el('div', { className: 'panel-title' }, el('h2', { textContent: 'Time left' })), none, list);
  host.append(panel);
  const drawn = new Map();
  function row(id) {
    if (!drawn.has(id)) {
      const kind = el('span', { className: 'time-left-kind' }),
        name = el('span', { className: 'time-left-name', dir: 'auto' }),
        time = el('strong'),
        then = el('small'),
        bar = el('progress', { max: 1 });
      drawn.set(id, { n: el('li', {}, kind, name, time, then, bar), kind, name, time, then, bar });
    }
    return drawn.get(id);
  }
  const say = (node, text) => node.textContent !== text && (node.textContent = text);
  function draw() {
    if (!inSight(panel)) return;
    const runs = rows();
    none.hidden = runs.length > 0;
    const nodes = runs.map((run) => {
      const r = row(run.id),
        { text, part, near, then } = rowOf(run);
      say(r.kind, run.kind);
      say(r.name, run.name || '');
      say(r.time, text);
      say(r.then, then);
      r.bar.value = part;
      r.bar.setAttribute('aria-label', run.kind + ' ' + (run.name || ''));
      r.n.classList.toggle('near', near);
      return r.n;
    });
    if (nodes.length !== list.children.length || nodes.some((n, i) => list.children[i] !== n)) list.replaceChildren(...nodes);
    for (const id of drawn.keys()) if (!runs.some((r) => r.id === id)) drawn.delete(id);
  }
  draw();
  const timer = setInterval(draw, 100);
  return { draw, dispose: () => clearInterval(timer) };
}
