// Pop-out panels: move a panel (cue list, clip layers, performance, looks,
// notes) into its own browser window, for a second screen. The panel itself
// moves, so it stays live and in sync with no copy to keep up to date; closing
// the window (or "Bring back") puts it back where it was. Needs pop-ups allowed
// for the studio's address.

const popped = new Map(); // panel element -> { win, placeholder }

// Code that looks panels up by id (document.getElementById) still finds a panel
// that sits in a pop-out window.
let patched = false;
function patchLookups(doc) {
  if (patched) return;
  patched = true;
  const own = doc.getElementById.bind(doc);
  doc.getElementById = (id) => {
    const found = own(id);
    if (found) return found;
    for (const { win } of popped.values()) {
      const el = win.closed ? null : win.document.getElementById(id);
      if (el) return el;
    }
    return null;
  };
}

// Copies stylesheets, theme, label and spacing choice, classes and CSS variables (accent, zoom) across.
function syncLook(from, to) {
  to.documentElement.className = from.documentElement.className;
  to.documentElement.style.cssText = from.documentElement.style.cssText;
  const { uiScale = '1', theme, labels, spacing } = from.documentElement.dataset;
  Object.assign(to.documentElement.dataset, { uiScale, ...(theme && { theme }), ...(labels && { labels }), ...(spacing && { spacing }) });
}
function copyStyles(from, to) {
  for (const s of from.querySelectorAll('link[rel="stylesheet"], style')) {
    const copy = to.createElement(s.tagName);
    if (s.tagName === 'LINK') {
      copy.rel = 'stylesheet';
      copy.href = s.href;
    } else copy.textContent = s.textContent;
    to.head.append(copy);
  }
}

export const isPoppedOut = (el) => popped.has(el);

// Moves `el` into a new window. Returns the window, or throws when the
// browser blocks it.
export function popOut(el, { title, width = 900, height = 640, doc = document, onChange = () => {} } = {}) {
  if (popped.has(el)) {
    popped.get(el).win.focus();
    return popped.get(el).win;
  }
  const view = doc.defaultView;
  const win = view.open('', 'eidolarium-pop-' + (el.id || 'panel'), 'popup,width=' + width + ',height=' + height);
  if (!win) throw new Error('The browser blocked the new window. Allow pop-ups for this address and try again.');
  patchLookups(doc);
  const pd = win.document;
  pd.open();
  pd.write('<!doctype html><html><head><meta charset="utf-8"><title></title></head><body class="popout-body"></body></html>');
  pd.close();
  pd.title = title + ' · Eidolarium';
  copyStyles(doc, pd);
  syncLook(doc, pd);
  const watch = new MutationObserver(() => syncLook(doc, pd));
  watch.observe(doc.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-ui-scale', 'data-theme', 'data-labels', 'data-spacing'] });

  const placeholder = doc.createElement('div');
  placeholder.className = 'popout-placeholder';
  const text = doc.createElement('span');
  text.textContent = title + ' is in its own window.';
  const back = doc.createElement('button');
  back.type = 'button';
  back.className = 'secondary';
  back.textContent = 'Bring back';
  back.onclick = () => bringBack(el);
  const focus = doc.createElement('button');
  focus.type = 'button';
  focus.className = 'secondary';
  focus.textContent = 'Show window';
  focus.onclick = () => win.focus();
  placeholder.append(text, focus, back);
  el.before(placeholder);
  const main = pd.createElement('main');
  main.className = 'popout-main';
  pd.body.append(main);
  main.append(el);
  const entry = { win, placeholder, watch, onChange };
  popped.set(el, entry);
  // Closing the window brings the panel home; closing the studio closes the window.
  win.addEventListener('pagehide', () => bringBack(el));
  const closeAll = () => win.close();
  view.addEventListener('pagehide', closeAll);
  entry.closeAll = closeAll;
  onChange(true);
  return win;
}

export function bringBack(el) {
  const entry = popped.get(el);
  if (!entry) return;
  popped.delete(el);
  entry.watch.disconnect();
  entry.placeholder.ownerDocument.defaultView.removeEventListener('pagehide', entry.closeAll);
  entry.placeholder.replaceWith(el);
  if (!entry.win.closed) entry.win.close();
  entry.onChange(false);
}
