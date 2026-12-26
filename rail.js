// The side menu and the theme picker in the top bar. The menu folds by group,
// shrinks to icons, hides, and opens as a drawer on a phone. Which look it has
// is the ui.rail setting; ui-boot.js applies it before the page is drawn.
import { THEMES, themeById, themePicture } from './themes.js';

export const GROUPS_KEY = 'eidolarium.rail-groups.v1';
// Whether the menu had its labels before it was hidden.
export const LAST_KEY = 'eidolarium.rail-last.v1';
const PHONE = '(max-width: 700px)';
const NARROW = '(max-width: 920px)';

/** The next look for the labels button and the hide button. `last` is the look before hiding. */
export function nextRail(mode, button, last = 'full') {
  if (button === 'hide') return mode === 'hidden' ? last : 'hidden';
  return mode === 'full' ? 'icons' : mode === 'icons' ? 'full' : last;
}

function closedGroups(storage) {
  try {
    const list = JSON.parse(storage.getItem(GROUPS_KEY));
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function mountRail({ settings, storage = localStorage }) {
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement, rail = $('rail'), main = $('main'), labels = $('rail-labels'), hide = $('rail-hide'), menu = $('rail-menu');
  const phone = matchMedia(PHONE), narrow = matchMedia(NARROW);
  const key = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
  let last = 'full';
  try {
    if (storage.getItem(LAST_KEY) === 'icons') last = 'icons';
  } catch {
    /* It comes back with its labels. */
  }

  // Groups that fold away. The open page stays on show in a folded group.
  const closed = closedGroups(storage);
  for (const group of rail.querySelectorAll('.rail-group')) {
    const button = group.querySelector('h2 button'), id = group.dataset.group;
    const show = () => {
      group.classList.toggle('closed', closed.has(id));
      button.setAttribute('aria-expanded', String(!closed.has(id)));
    };
    button.onclick = () => {
      if (!closed.delete(id)) closed.add(id);
      try {
        storage.setItem(GROUPS_KEY, JSON.stringify([...closed]));
      } catch {
        /* The menu still folds, until the page is loaded again. */
      }
      show();
    };
    show();
  }

  function sync() {
    const mode = settings.get('ui.rail');
    if (mode !== 'hidden' && mode !== last) {
      last = mode;
      try {
        storage.setItem(LAST_KEY, mode);
      } catch {
        /* Known until the page is loaded again. */
      }
    }
    root.dataset.rail = mode;
    const small = !phone.matches && (mode === 'icons' || narrow.matches);
    // Without its label a button is known by its tooltip.
    for (const item of rail.querySelectorAll('.rail-group > div > *')) {
      const name = item.querySelector('span')?.textContent;
      if (small && !item.title) item.title = item.dataset.tip = name;
      else if (!small && item.dataset.tip) {
        item.removeAttribute('title');
        delete item.dataset.tip;
      }
    }
    labels.hidden = mode === 'hidden' || narrow.matches;
    labels.setAttribute('aria-label', mode === 'full' ? 'Shrink the menu to icons' : 'Show the menu labels');
    labels.setAttribute('aria-expanded', String(mode === 'full'));
    labels.title = (mode === 'full' ? 'Icons only' : 'Show labels') + ' (' + key + '\\)';
    hide.setAttribute('aria-label', mode === 'hidden' ? 'Show the menu' : 'Hide the menu');
    hide.setAttribute('aria-expanded', String(mode !== 'hidden'));
    hide.title = (mode === 'hidden' ? 'Show the menu' : 'Hide the menu for more room') + ' (' + key + 'Shift+\\)';
    if (!phone.matches) drawer(false);
  }
  const press = (button) => settings.set('ui.rail', nextRail(settings.get('ui.rail'), button, last));
  labels.onclick = () => press('labels');
  hide.onclick = () => press('hide');
  addEventListener('keydown', (e) => {
    // The code, because Shift turns the backslash into another character.
    if (e.code !== 'Backslash' || !(e.ctrlKey || e.metaKey) || e.altKey || phone.matches) return;
    e.preventDefault();
    press(e.shiftKey ? 'hide' : 'labels');
  });

  // The drawer on a phone.
  function drawer(open, focus = false) {
    if (root.classList.contains('rail-open') === open) return;
    root.classList.toggle('rail-open', open);
    main.inert = open;
    menu.setAttribute('aria-expanded', String(open));
    if (open) (rail.querySelector('a[aria-current="page"]') || $('rail-close')).focus();
    else if (focus) menu.focus();
  }
  menu.onclick = () => drawer(true);
  $('rail-close').onclick = $('rail-scrim').onclick = () => drawer(false, true);
  rail.addEventListener('click', (e) => e.target.closest('a, .rail-group > div button') && drawer(false));
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !root.classList.contains('rail-open')) return;
    e.stopPropagation();
    drawer(false, true);
  }, true);

  // The theme picker. The same choice is in Settings › Interface.
  const open = $('theme-open'), list = $('theme-list');
  // Pressing a theme moves the focus to the list, not to the page behind it, which would close it.
  list.tabIndex = -1;
  for (const theme of THEMES) {
    const label = document.createElement('label'), radio = document.createElement('input'), picture = document.createElement('img'), text = document.createElement('span');
    Object.assign(radio, { type: 'radio', name: 'theme', value: theme.id });
    Object.assign(picture, { alt: '', loading: 'lazy', src: themePicture(theme.id), width: 64, height: 36 });
    text.append(Object.assign(document.createElement('strong'), { textContent: theme.name }), Object.assign(document.createElement('small'), { textContent: theme.about }));
    label.append(radio, picture, text);
    radio.onchange = () => settings.set('ui.theme', theme.id);
    list.append(label);
  }
  const showList = (on) => {
    list.hidden = !on;
    open.setAttribute('aria-expanded', String(on));
    if (on) list.querySelector('input:checked')?.focus();
  };
  open.onclick = () => showList(list.hidden);
  document.addEventListener('pointerdown', (e) => !list.hidden && !e.target.closest('.theme-menu') && showList(false));
  list.addEventListener('focusout', (e) => e.relatedTarget && !e.relatedTarget.closest('.theme-menu') && showList(false));
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' && e.key !== 'Enter') return;
    e.stopPropagation();
    showList(false);
    open.focus();
  });
  function syncTheme() {
    const theme = themeById(settings.get('ui.theme'));
    $('theme-name').textContent = theme.name;
    open.title = 'Theme: ' + theme.name;
    list.querySelector('input[value="' + theme.id + '"]').checked = true;
  }

  phone.addEventListener('change', sync);
  narrow.addEventListener('change', sync);
  settings.subscribe((keys) => {
    if (keys.some((k) => k === 'ui.rail' || k === 'ui.depth')) sync();
    if (keys.includes('ui.theme')) syncTheme();
  });
  sync();
  syncTheme();
}
