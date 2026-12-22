// The first-run checklist and the guided tour. Steps tick themselves off when
// the studio sees them done; progress is kept on this computer.
import { icon } from './icons.js';

export const FIRST_RUN_KEY = 'eidolarium.first-run.v1';

// page and target are where the step happens; say is shown beside it.
export const STEPS = [
  { id: 'audio', title: 'Pick what it listens to', page: 'stage', target: '#audio-source',
    say: 'Choose a microphone, a browser tab, this computer’s sound or a music file. The small meter moves when sound arrives.' },
  { id: 'output', title: 'Open an output', page: 'stage', target: '#open-output',
    say: 'This opens the picture in its own window. Drag it to the projector screen and double-click it for full screen.' },
  { id: 'align', title: 'Align a projector', page: 'mapping', target: '.mp-stage',
    say: 'Turn on the calibration grid, then drag the four corners until they meet the edges of your surface. A venue layout gives you a head start.' },
  { id: 'cues', title: 'Add three cues', page: 'cues', target: '#add-cue',
    say: 'Pick a look on the Live stage, then add it here. Three cues make a small show that runs by itself.' },
  { id: 'controller', title: 'Map a controller', page: 'stage', target: '#performance-midi', advanced: true,
    say: 'Connect a MIDI controller, press Learn beside a control and move a knob. No controller? Any fader here can follow the music instead.' },
];

export const TOUR = [
  { page: 'stage', target: '.monitor', title: 'The program', say: 'This is the picture your audience sees. Everything you do lands here first.' },
  { page: 'stage', target: '.library', title: 'Looks', say: 'Click a look to put it on the stage. It crossfades from the one before.' },
  { page: 'stage', target: '#parameters', title: 'Shape it', say: 'These sliders change the look while it plays. Right-click one to animate it or to tie it to the music.' },
  { page: 'stage', target: '.audio-block', title: 'Sound', say: 'Looks move with the sound you choose here. The internal pulse stands in until you do.' },
  { page: 'presets', target: '#presets-page', title: 'Preset library', say: 'More than four thousand looks to browse. The preview here is private until you send one to the stage.' },
  { page: 'cues', target: '#cues-page', title: 'Cue list', say: 'Put looks in order. Press Go to step through them, or let them run on their own times.' },
  { page: 'mapping', target: '.mp-stage', title: 'Projection', say: 'Drag the corners to fit the picture to a wall, a screen or a box. One output for each projector.' },
  { page: 'settings', target: '#settings-search', title: 'Settings', say: 'Everything about this computer is here. Type a word to find a setting.' },
  { page: 'stage', target: '#start-open', title: 'Start here again', say: 'Starter shows, venue layouts, this tour and your checklist are always under Start.' },
];

/** Which steps are done now, given what the studio reports. */
export function stepsDone({ audio, outputs = 0, projection, cues = 0, mappings = 0 } = {}) {
  const straight = (o) => o.corners.flat().every((v, i) => Math.abs(v - [0, 0, 1, 0, 1, 1, 0, 1][i]) < 1e-6);
  return {
    audio: !!audio && !['pulse', 'off', 'test'].includes(audio),
    output: outputs > 0,
    align: !!projection?.outputs.some((o) => !straight(o) || o.mesh || o.surfaces?.length || o.model),
    cues: cues >= 3,
    controller: mappings > 0,
  };
}

export function readProgress(storage) {
  let d = null;
  try {
    d = JSON.parse(storage.getItem(FIRST_RUN_KEY) || 'null');
  } catch {}
  if (!d || typeof d !== 'object') return null;
  return { open: d.open === true, done: (Array.isArray(d.done) ? d.done : []).filter((id) => STEPS.some((s) => s.id === id)) };
}

const el = (tag, props = {}, ...kids) => {
  const { dataset, ...rest } = props;
  const n = Object.assign(document.createElement(tag), rest);
  Object.assign(n.dataset, dataset);
  n.append(...kids);
  return n;
};
const shown = (node) => !!node && node.getClientRects().length > 0;

// Points at one thing on the page at a time. It does not block the page, so
// the person can try the control while the note is open.
export function createGuide({ go }) {
  const ring = el('div', { className: 'guide-ring', hidden: true });
  const note = el('div', { className: 'guide-note', id: 'guide-note', hidden: true, tabIndex: -1 });
  note.setAttribute('role', 'dialog');
  note.setAttribute('aria-labelledby', 'guide-title');
  document.body.append(ring, note);
  let steps = [], at = 0, timer = 0, back = null, run = 0;

  function place() {
    const step = steps[at];
    const target = step && document.querySelector(step.target);
    const zoom = Number(document.documentElement.dataset.uiScale) || 1;
    if (!shown(target)) {
      ring.hidden = true;
      note.style.left = Math.max(8, (innerWidth - note.offsetWidth * zoom) / 2) / zoom + 'px';
      note.style.top = Math.max(8, (innerHeight - note.offsetHeight * zoom) / 2) / zoom + 'px';
      return;
    }
    const r = target.getBoundingClientRect(), n = note.getBoundingClientRect();
    const top = Math.max(4, r.top - 5), left = Math.max(4, r.left - 5);
    const bottom = Math.min(innerHeight - 4, r.bottom + 5), right = Math.min(innerWidth - 4, r.right + 5);
    ring.hidden = bottom <= top;
    Object.assign(ring.style, { left: left / zoom + 'px', top: top / zoom + 'px', width: (right - left) / zoom + 'px', height: (bottom - top) / zoom + 'px' });
    // Below, above, beside, or over the lower part of something very large.
    let x = Math.min(Math.max(8, left), innerWidth - n.width - 8), y;
    if (bottom + n.height + 12 < innerHeight) y = bottom + 10;
    else if (top - n.height - 12 > 0) y = top - n.height - 10;
    else {
      y = Math.min(Math.max(8, top), innerHeight - n.height - 40);
      if (right + n.width + 12 < innerWidth) x = right + 10;
      else if (left - n.width - 12 > 0) x = left - n.width - 10;
      else {
        // Inside it, in the middle at the foot, clear of its corners.
        x = left + Math.max(0, (right - left - n.width) / 2);
        y = Math.max(8, bottom - n.height - 14);
      }
    }
    note.style.left = x / zoom + 'px';
    note.style.top = y / zoom + 'px';
  }
  function draw() {
    const step = steps[at], many = steps.length > 1;
    const title = el('strong', { id: 'guide-title', textContent: step.title });
    const next = el('button', { type: 'button', className: 'primary', textContent: at < steps.length - 1 ? 'Next' : 'Done', onclick: () => (at < steps.length - 1 ? move(1) : stop()) });
    const target = document.querySelector(step.target);
    const hiddenNow = !shown(target);
    note.replaceChildren(
      title,
      el('p', { textContent: step.say }),
      ...(hiddenNow ? [el('p', { className: 'guide-hidden', textContent: 'It is hidden right now. Switch to the Full view, or show it from the Layout menu.' })] : []),
      el('div', { className: 'guide-foot' },
        el('small', { textContent: many ? at + 1 + ' of ' + steps.length : '' }),
        ...(many && at ? [el('button', { type: 'button', className: 'secondary', textContent: 'Back', onclick: () => move(-1) })] : []),
        ...(many && at < steps.length - 1 ? [el('button', { type: 'button', className: 'text-button', textContent: 'End tour', onclick: stop })] : []),
        next),
    );
    note.hidden = false;
    target?.scrollIntoView?.({ block: target.offsetHeight > innerHeight * 0.7 ? 'start' : 'center' });
    place();
    next.focus({ preventScroll: true });
  }
  async function move(d) {
    at += d;
    const mine = ++run;
    await go(steps[at].page);
    if (mine === run && steps.length) draw();
  }
  function start(list) {
    if (!steps.length) back = document.activeElement;
    steps = list;
    at = 0;
    clearInterval(timer);
    // Panels above the target open and close while the note is up.
    timer = setInterval(place, 250);
    return move(0);
  }
  function stop() {
    run++;
    steps = [];
    clearInterval(timer);
    ring.hidden = note.hidden = true;
    if (back?.isConnected && shown(back)) back.focus({ preventScroll: true });
    back = null;
  }
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !steps.length || document.querySelector('dialog[open]')) return;
    e.preventDefault();
    e.stopPropagation();
    stop();
  }, true);
  addEventListener('scroll', () => steps.length && place(), { capture: true, passive: true });
  addEventListener('resize', () => steps.length && place());
  return { start, stop, get running() { return steps.length > 0; } };
}

// host: where the strip sits on the Live stage. status() reports for stepsDone.
export function mountFirstRun({ host, storage = localStorage, fresh, status, guide, openStart, notify }) {
  let progress = readProgress(storage) || { open: !!fresh, done: [] };
  const lists = new Set();
  const save = () => {
    try {
      storage.setItem(FIRST_RUN_KEY, JSON.stringify(progress));
    } catch {}
  };
  function sync() {
    const now = stepsDone(status());
    const done = STEPS.filter((s) => progress.done.includes(s.id) || now[s.id]).map((s) => s.id);
    if (done.length === progress.done.length) return;
    progress = { ...progress, done };
    save();
    render();
    if (progress.open && done.length === STEPS.length) notify('That was the whole checklist. You are ready to run a show.');
  }
  const start = (id) => guide.start([STEPS.find((s) => s.id === id)]);
  function list(before = () => {}) {
    const ol = el('ol', { className: 'first-steps' });
    ol.append(...STEPS.map((s) => {
      const done = progress.done.includes(s.id);
      const b = el('button', { type: 'button', dataset: { step: s.id }, onclick: () => (before(), start(s.id)) }, el('span', { className: 'first-mark', innerHTML: done ? icon('check') : '' }), el('span', { textContent: s.title }));
      b.setAttribute('aria-label', s.title + (done ? ' (done)' : ' (to do)'));
      return el('li', { dataset: { done: String(done) } }, b);
    }));
    return ol;
  }
  function render() {
    host.hidden = !progress.open;
    if (progress.open) {
      host.replaceChildren(
        el('div', { className: 'first-head' },
          el('strong', { textContent: 'Getting started' }),
          el('small', { id: 'first-progress', textContent: progress.done.length + ' of ' + STEPS.length + ' done' }),
          el('button', { type: 'button', className: 'secondary', textContent: 'Open a starter show…', onclick: openStart }),
          el('button', { type: 'button', className: 'text-button', textContent: 'Take the tour', onclick: () => guide.start(TOUR) }),
          el('button', { type: 'button', className: 'text-button', id: 'first-hide', textContent: 'Hide', title: 'Hide this checklist. It stays available under Start.', onclick: () => setOpen(false) })),
        list());
    } else host.replaceChildren();
    for (const refresh of lists) refresh();
  }
  function setOpen(open) {
    progress = { ...progress, open };
    save();
    render();
  }
  // Checked while someone can see it, not on every frame.
  setInterval(() => {
    if (!document.hidden && progress.done.length < STEPS.length && (progress.open || lists.size)) sync();
  }, 1500);
  sync();
  render();
  return {
    list, setOpen, sync,
    get open() { return progress.open; },
    count: () => progress.done.length,
    watch(fn) {
      lists.add(fn);
      return () => lists.delete(fn);
    },
  };
}
