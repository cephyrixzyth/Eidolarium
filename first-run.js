// The first-run checklist, and the notes that point at one thing at a time
// (the walkthrough's stops are in walkthrough.js). Steps tick themselves off when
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

export function readProgress(storage, key = FIRST_RUN_KEY) {
  let d = null;
  try {
    d = JSON.parse(storage.getItem(key) || 'null');
  } catch {}
  if (!d || typeof d !== 'object') return null;
  const out = { open: d.open === true, done: (Array.isArray(d.done) ? d.done : []).filter((id) => STEPS.some((s) => s.id === id)) };
  // walk is there once the walkthrough was offered: where it stopped, or nothing.
  if (d.walk && typeof d.walk === 'object') out.walk = typeof d.walk.tour === 'string' && typeof d.walk.at === 'string' ? { tour: d.walk.tour, at: d.walk.at } : {};
  return out;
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
// the person can try the control while the note is open. scenes opens a window a
// step happens in: { name: { open(), close(), dialog() } }.
export function createGuide({ go, scenes = {} }) {
  const ring = el('div', { className: 'guide-ring', hidden: true });
  const note = el('div', { className: 'guide-note', id: 'guide-note', hidden: true, tabIndex: -1 });
  note.setAttribute('role', 'dialog');
  note.setAttribute('aria-labelledby', 'guide-title');
  note.setAttribute('aria-describedby', 'guide-say');
  document.body.append(ring, note);
  let steps = [], at = 0, timer = 0, back = null, run = 0, scene = '', onStep = null, onEnd = null;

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
  // Opens the window a step needs and closes the one before it.
  function setScene(name) {
    if (name === scene) return;
    const old = scene;
    scene = name;
    // A modal window hides everything outside it, so the note moves inside.
    if (!name) document.body.append(ring, note);
    if (old && scenes[old]?.dialog() !== scenes[name]?.dialog()) scenes[old]?.close();
    if (!name) return;
    scenes[name].open();
    scenes[name].dialog().append(ring, note);
  }
  const nextPart = () => steps.findIndex((s, i) => i > at && s.part !== steps[at].part);
  function draw() {
    const step = steps[at], many = steps.length > 1;
    const title = el('strong', { id: 'guide-title', textContent: step.title });
    const next = el('button', { type: 'button', className: 'primary', textContent: at < steps.length - 1 ? 'Next' : 'Done', onclick: () => move(1) });
    const skip = step.part ? nextPart() : -1;
    const target = document.querySelector(step.target);
    const hiddenNow = !shown(target);
    note.replaceChildren(
      ...(step.part ? [el('small', { className: 'guide-part', textContent: step.part })] : []),
      title,
      el('p', { id: 'guide-say', textContent: step.say }),
      ...(hiddenNow ? [el('p', { className: 'guide-hidden', textContent: 'It is hidden right now. Switch to the Full view, or show it from the Layout menu.' })] : []),
      el('div', { className: 'guide-foot' },
        el('small', { textContent: many ? at + 1 + ' of ' + steps.length : '' }),
        ...(many && at < steps.length - 1 ? [el('button', { type: 'button', className: 'text-button', textContent: 'End tour', onclick: () => stop() })] : []),
        ...(skip > 0 ? [el('button', { type: 'button', className: 'text-button', textContent: 'Skip part', title: 'Go on to ' + steps[skip].part, onclick: () => move(skip - at) })] : []),
        ...(many && at ? [el('button', { type: 'button', className: 'secondary', textContent: 'Back', onclick: () => move(-1) })] : []),
        next),
    );
    note.hidden = false;
    target?.scrollIntoView?.({ block: target.offsetHeight > innerHeight * 0.7 ? 'start' : 'center' });
    place();
    next.focus({ preventScroll: true });
  }
  // Goes d stops on. A stop of a tour that is not on show (the Simple view, a
  // panel put away) is passed over; a step asked for by itself says it is hidden.
  async function move(d) {
    const mine = ++run, was = at, way = d < 0 ? -1 : 1;
    let to = at + d;
    for (;;) {
      if (to >= steps.length) return stop(true);
      if (to < 0) {
        to = was;
        break;
      }
      await visit(steps[to]);
      if (mine !== run) return;
      if (steps.length === 1 || shown(document.querySelector(steps[to].target))) break;
      to += way;
    }
    if (to === was && d) {
      await visit(steps[to]);
      if (mine !== run) return;
    }
    at = to;
    onStep?.(steps[at]);
    draw();
  }
  async function visit(step) {
    if (!step.scene) setScene('');
    await go(step.page);
    if (step.scene && steps.includes(step)) setScene(step.scene);
  }
  function start(list, { from = 0, onStep: each = null, onEnd: end = null } = {}) {
    if (steps.length) stop();
    back = document.activeElement;
    steps = list;
    at = from;
    onStep = each;
    onEnd = end;
    clearInterval(timer);
    // Panels above the target open and close while the note is up.
    timer = setInterval(() => {
      // Its window was closed by hand: that ends the tour.
      if (scene && !scenes[scene].dialog().open) stop();
      else if (!note.hidden) place();
    }, 250);
    return move(0);
  }
  function stop(finished = false) {
    const ended = onEnd;
    run++;
    steps = [];
    onStep = onEnd = null;
    clearInterval(timer);
    ring.hidden = note.hidden = true;
    setScene('');
    if (back?.isConnected && shown(back)) back.focus({ preventScroll: true });
    back = null;
    ended?.(finished);
  }
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !steps.length) return;
    // Another window is open over the note: Escape is for that one.
    const open = document.querySelector('dialog[open]');
    if (open && !open.contains(note)) return;
    e.preventDefault();
    e.stopPropagation();
    stop();
  }, true);
  addEventListener('scroll', () => !note.hidden && place(), { capture: true, passive: true });
  addEventListener('resize', () => !note.hidden && place());
  return { start, stop, get running() { return steps.length > 0; } };
}

// host: where the strip sits on the Live stage. status() reports for stepsDone.
// key is where progress is kept: one for each person when the server has sign-in.
export function mountFirstRun({ host, storage = localStorage, key = FIRST_RUN_KEY, fresh, status, guide, openStart, openTour, notify }) {
  let progress = readProgress(storage, key) || { open: !!fresh, done: [] };
  const lists = new Set();
  const save = () => {
    try {
      storage.setItem(key, JSON.stringify(progress));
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
          el('button', { type: 'button', className: 'text-button', textContent: 'Take the tour', onclick: openTour }),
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
    // How far the walkthrough got; walkSeen once it was offered or taken.
    get walk() { return progress.walk || {}; },
    get walkSeen() { return !!progress.walk; },
    setWalk(walk) {
      progress = { ...progress, walk };
      save();
    },
    count: () => progress.done.length,
    watch(fn) {
      lists.add(fn);
      return () => lists.delete(fn);
    },
  };
}
