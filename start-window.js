// The Start window: carry on with a recent show, or begin from a starter, an
// example, a blank show or a venue layout.
import { icon } from './icons.js';
import { STEPS, TOUR } from './first-run.js';
import { EXAMPLES, STARTERS, recentShows } from './starter-shows.js';
import { VENUE_TEMPLATES, templateSketch } from './venue-templates.js';

const el = (tag, props = {}, ...kids) => {
  const { dataset, ...rest } = props;
  const n = Object.assign(document.createElement(tag), rest);
  Object.assign(n.dataset, dataset);
  n.append(...kids);
  return n;
};
const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};

// One small frame for each output, with its surfaces drawn in it.
function sketch(id) {
  const outputs = templateSketch(id);
  const cols = Math.min(outputs.length, outputs.length > 3 ? 3 : outputs.length), rows = Math.ceil(outputs.length / cols);
  const w = 32, h = 18, gap = 3;
  const art = svg('svg', { viewBox: `0 0 ${cols * (w + gap) + gap} ${rows * (h + gap) + gap}`, class: 'start-sketch', 'aria-hidden': 'true' });
  outputs.forEach((shapes, i) => {
    const x = gap + (i % cols) * (w + gap), y = gap + Math.floor(i / cols) * (h + gap);
    art.append(svg('rect', { x, y, width: w, height: h, rx: 1 }));
    for (const s of shapes) art.append(svg('polygon', { points: s.map(([u, v]) => (x + u * w).toFixed(2) + ',' + (y + v * h).toFixed(2)).join(' ') }));
  });
  return art;
}

// actions: { library, blank, starter(id), example(id), recent(id), venue(id), openFile, restorePrevious }
// Each returns true (or a promise of it) when the window can close.
export function mountStartWindow({ settings, revisions, showName, hasPrevious, actions, firstRun, guide, notify }) {
  const dialog = el('dialog', { id: 'start-window', className: 'start-window' });
  dialog.setAttribute('aria-labelledby', 'start-title');
  document.body.append(dialog);
  let busy = false;
  const when = (at) => new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  async function run(card, work) {
    if (busy) return;
    busy = true;
    card.setAttribute('aria-busy', 'true');
    try {
      if ((await work()) !== false) dialog.close();
    } catch (e) {
      notify(e.message);
    } finally {
      busy = false;
      card.removeAttribute('aria-busy');
    }
  }
  function card(name, detail, art, work, dataset) {
    const b = el('button', { type: 'button', className: 'start-card', dataset }, art, el('strong', { textContent: name }), el('small', { textContent: detail }));
    b.onclick = () => run(b, work);
    return b;
  }
  const section = (id, title, note, ...kids) => {
    const s = el('section', { id: 'start-' + id }, el('h3', { textContent: title }), ...(note ? [el('p', { textContent: note })] : []), ...kids);
    return s;
  };
  function starterArt(look) {
    // The same picture sheets as the preset library: eight looks to a row.
    const n = Number(look.slice(-3)) - 1, bank = look.slice(0, -4), rows = bank === 'kinetic-studies' ? 4 : 16;
    const art = el('span', { className: 'start-art' });
    Object.assign(art.style, {
      backgroundImage: 'url("preset-thumbs/' + bank + '.webp")',
      backgroundSize: '800% ' + rows * 100 + '%',
      backgroundPosition: ((n % 8) / 7) * 100 + '% ' + (Math.floor(n / 8) / (rows - 1)) * 100 + '%',
    });
    return art;
  }
  function exampleArt(id) {
    const art = el('span', { className: 'start-art' });
    art.style.backgroundImage = 'url("examples/' + id + '.webp")';
    return art;
  }

  function render() {
    const close = el('button', { type: 'button', className: 'icon-button', textContent: '×', title: 'Close', onclick: () => dialog.close() });
    close.setAttribute('aria-label', 'Close the Start window');
    const quick = el('div', { className: 'start-quick' });
    const action = (label, name, work, id) => {
      const b = el('button', { type: 'button', className: 'secondary', id, innerHTML: icon(name) }, ' ' + label);
      b.onclick = () => run(b, work);
      quick.append(b);
    };
    action('Blank show', 'plus', actions.blank, 'start-blank');
    action('Shared library…', 'import', actions.library, 'start-library');
    action('Open a show file…', 'folder', actions.openFile, 'start-file');
    if (hasPrevious()) action('Restore previous', 'reset', actions.restorePrevious, 'start-previous');
    action('Start the tour', 'play', () => void queueMicrotask(() => guide.start(TOUR)), 'start-tour');

    const recents = recentShows(revisions.list(), showName());
    const recent = el('ul', { className: 'start-recent' });
    recent.append(...recents.map((r) => {
      const b = el('button', { type: 'button' }, el('strong', { textContent: r.name }), el('small', { textContent: when(r.at) }));
      b.onclick = () => run(b, () => actions.recent(r.id));
      return el('li', {}, b);
    }));
    const grid = (...cards) => el('div', { className: 'start-grid' }, ...cards);
    const steps = firstRun.list(() => dialog.close());
    const pin = el('button', { type: 'button', className: 'text-button', textContent: firstRun.open ? 'Hide it on the Live stage' : 'Show it on the Live stage', onclick: () => (firstRun.setOpen(!firstRun.open), render()) });

    const always = el('input', { type: 'checkbox', id: 'start-always', checked: settings.get('startup.window') === 'always' });
    always.onchange = () => settings.set('startup.window', always.checked ? 'always' : 'never');

    const top = dialog.scrollTop;
    dialog.replaceChildren(
      el('div', { className: 'rev-head' }, el('h2', { id: 'start-title', textContent: 'Start' }), close),
      quick,
      ...(recents.length ? [section('recents', 'Recent shows', '', recent)] : []),
      section('starters', 'Starter shows', 'These open playing. Your projector set-up stays as it is.', grid(...STARTERS.map((s) => card(s.name, s.detail, starterArt(s.looks[0][0]), () => actions.starter(s.id), { starter: s.id })))),
      section('examples', 'Example shows', 'Finished shows with their own projector set-up.', grid(...EXAMPLES.map(([id, name, detail]) => card(name, detail, exampleArt(id), () => actions.example(id), { example: id })))),
      section('venues', 'Venue layouts', 'Surfaces to drag into place on the Projection page. This replaces the current mapping; Undo there brings it back.', grid(...VENUE_TEMPLATES.map((t) => card(t.name, t.detail, sketch(t.id), () => actions.venue(t.id), { venue: t.id })))),
      section('checklist', 'Getting started', firstRun.count() + ' of ' + STEPS.length + ' done', steps, pin),
      el('label', { className: 'start-always' }, always, ' Show this window when the studio opens'),
    );
    dialog.scrollTop = top;
  }
  let unwatch = null;
  function open(part) {
    firstRun.sync();
    render();
    if (!dialog.open) dialog.showModal();
    unwatch ??= firstRun.watch(() => dialog.open && render());
    const at = part && dialog.querySelector('#start-' + part);
    if (at) {
      at.scrollIntoView();
      at.querySelector('button')?.focus({ preventScroll: true });
    } else dialog.querySelector('.start-quick button').focus();
  }
  dialog.addEventListener('close', () => {
    unwatch?.();
    unwatch = null;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  return { open, close: () => dialog.close() };
}
