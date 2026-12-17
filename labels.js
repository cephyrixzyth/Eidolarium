// Colour labels and in-place rename for cues, clips and clip layers.
// Right-click (or Shift+F10 / the context-menu key) on a labelled thing opens
// a small menu with its name and colour; a double-click on a layer name opens
// the same menu. The colours are the ones scene cards use.
import { COLORS } from './scene-marks.js';

export const LABEL_COLORS = COLORS;

export const validLabelColor = (c) => typeof c === 'string' && COLORS.some(([v]) => v && v === c);

// Sets a valid colour on `to`, or removes the colour.
export function applyLabelColor(to, color) {
  if (validLabelColor(color)) to.color = color;
  else delete to.color;
  return to;
}

// A cleaned name: trimmed, at most `max` characters, or '' when empty.
export function cleanLabelName(text, max) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

let menuEl = null;
const KEEP_MENU = 'textarea, select, input[type=range], input[type=number]';

// Opens the label menu at (x, y).
// opts: { title, name?, maxName, placeholder, color, onApply({ name, color }) }.
// Without `name` (undefined) the menu shows only the colours.
export function openLabelMenu(x, y, opts, doc = document) {
  closeLabelMenu();
  const menu = doc.createElement('div');
  menu.className = 'label-menu';
  menu.id = 'label-menu';
  menu.setAttribute('role', 'dialog');
  menu.setAttribute('aria-label', opts.title);
  const title = doc.createElement('strong');
  title.textContent = opts.title;
  menu.append(title);
  let name = null;
  if (opts.name !== undefined) {
    name = doc.createElement('input');
    name.type = 'text';
    name.id = 'label-menu-name';
    name.maxLength = opts.maxName || 72;
    name.value = opts.name;
    name.placeholder = opts.placeholder || '';
    name.setAttribute('aria-label', 'Name');
    menu.append(name);
  }
  let color = validLabelColor(opts.color) ? opts.color : '';
  const swatches = doc.createElement('div');
  swatches.className = 'label-swatches';
  swatches.setAttribute('role', 'radiogroup');
  swatches.setAttribute('aria-label', 'Colour label');
  const buttons = COLORS.map(([value, text]) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'label-swatch';
    b.dataset.color = value;
    b.title = text;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', text);
    b.onclick = () => {
      color = value;
      sync();
      apply();
    };
    return b;
  });
  const sync = () => buttons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.color === color)));
  sync();
  swatches.append(...buttons);
  menu.append(swatches);
  const apply = () => {
    const out = { color };
    if (name) out.name = cleanLabelName(name.value, name.maxLength);
    opts.onApply(out);
  };
  if (name) {
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        apply();
        closeLabelMenu();
      }
    });
    name.addEventListener('change', apply);
  }
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeLabelMenu();
    }
  });
  doc.body.append(menu);
  const vw = doc.documentElement.clientWidth,
    vh = doc.documentElement.clientHeight;
  menu.style.left = Math.max(4, Math.min(x, vw - menu.offsetWidth - 4)) + 'px';
  menu.style.top = Math.max(4, Math.min(y, vh - menu.offsetHeight - 4)) + 'px';
  menuEl = menu;
  const outside = (e) => {
    if (!menu.contains(e.target)) closeLabelMenu();
  };
  menu._outside = outside;
  doc.addEventListener('pointerdown', outside, true);
  (name || buttons.find((b) => b.dataset.color === color) || buttons[0]).focus();
  name?.select();
  return menu;
}

export function closeLabelMenu() {
  if (!menuEl) return;
  menuEl.ownerDocument.removeEventListener('pointerdown', menuEl._outside, true);
  menuEl.remove();
  menuEl = null;
}

// Wires right-click and the keyboard context-menu key on `el` to open the menu.
export function labelTarget(el, getOpts) {
  el.addEventListener('contextmenu', (e) => {
    // Sliders, number fields and menus keep their own right-click.
    if (e.target.closest?.(KEEP_MENU) || el.ownerDocument.documentElement.classList.contains('learning')) return;
    e.preventDefault();
    e.stopPropagation();
    const r = el.getBoundingClientRect();
    // A keyboard-opened menu has no pointer position: place it under the element.
    const x = e.clientX || r.left,
      y = e.clientY || r.bottom;
    openLabelMenu(x, y, getOpts(), el.ownerDocument);
  });
}
