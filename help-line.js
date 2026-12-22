// The help line at the foot of the studio, the help card shown while Alt is
// held over a control, F1, and the ? buttons that open the manual.
import { controlHelp, helpText, topic, topicFor } from './help-topics.js';

const CONTROL = 'button, a[href], input, select, textarea, summary, canvas[tabindex], [role="slider"], [role="button"], [role="separator"], [role="option"]';

function nameOf(el) {
  const label = el.getAttribute('aria-label');
  if (label) return label;
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ');
  if (el.labels?.length) {
    // The label's own words, without the options and values inside it.
    const copy = el.labels[0].cloneNode(true);
    for (const x of copy.querySelectorAll('select, input, textarea, output, small, canvas')) x.remove();
    if (copy.textContent.trim()) return copy.textContent;
  }
  if (/^(BUTTON|A|SUMMARY)$/.test(el.tagName)) return el.textContent.trim().slice(0, 90);
  return el.placeholder || '';
}

/** One line about a control: its name, what it does and its shortcut. */
export function describe(el, { settingHelp = () => '', shortcut = () => '' } = {}) {
  const key = shortcut(el);
  const text = helpText(nameOf(el), el.title, el.dataset.help, controlHelp(el), settingHelp(el));
  const disabled = el.disabled ? ' (not available right now)' : '';
  return text && text + disabled + (key && !text.includes('(' + key + ')') ? ' (' + key + ')' : '');
}

/** The ? button for a panel's title bar. */
export function helpButton(title, target) {
  const a = document.createElement('a');
  a.className = 'icon-button panel-help';
  a.textContent = '?';
  a.target = '_blank';
  a.rel = 'noopener';
  a.href = (typeof target === 'string' ? topic(...target.split('/')) : topicFor(target)).url;
  a.title = 'Open the manual at ' + title;
  a.setAttribute('aria-label', 'Manual: ' + title);
  return a;
}

export function mountHelpLine({ settings, settingHelp, shortcut }) {
  const line = document.createElement('div');
  line.id = 'help-line';
  line.className = 'help-line';
  // Decoration for the eye: a screen reader already reads the control itself.
  line.setAttribute('aria-hidden', 'true');
  document.body.append(line);

  const card = document.createElement('div');
  card.id = 'help-card';
  card.className = 'help-card';
  card.setAttribute('role', 'tooltip');
  card.hidden = true;
  document.body.append(card);

  const idle = 'Point at a control to see what it does. Hold Alt for more, or press F1 to open the manual there.';
  let current = null, x = 0, y = 0;
  const find = (target) => target?.closest?.(CONTROL) || null;
  const on = () => settings.get('ui.helpLine');
  function show(target) {
    current = target?.nodeType === 1 ? target : null;
    if (!on()) return;
    const el = find(current);
    const text = (el && describe(el, { settingHelp, shortcut })) || idle;
    if (line.textContent !== text) line.textContent = text;
  }
  function sync() {
    line.hidden = !on();
    document.documentElement.classList.toggle('with-help-line', !!on());
    if (on()) show(current);
  }
  settings.subscribe((keys) => {
    if (keys.includes('ui.helpLine')) sync();
  });

  function openCard() {
    const el = find(current) || current;
    if (!el || card.contains(el)) return false;
    const where = topicFor(el);
    const text = document.createElement('p');
    text.textContent = describe(el, { settingHelp, shortcut }) || 'This part of the studio is described in the manual.';
    const link = document.createElement('a');
    link.href = where.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Open the manual' + (where.heading ? ': ' + where.heading : '');
    card.replaceChildren(text, link);
    // A modal dialog hides everything outside it, so the card moves inside.
    const host = el.closest('dialog[open]') || document.body;
    if (card.parentElement !== host) host.append(card);
    card.hidden = false;
    const zoom = Number(document.documentElement.dataset.uiScale) || 1;
    const box = card.getBoundingClientRect();
    card.style.left = Math.max(8, Math.min(innerWidth - box.width - 8, x + 4)) / zoom + 'px';
    card.style.top = Math.max(8, y + box.height + 20 > innerHeight ? y - box.height - 4 : y + 4) / zoom + 'px';
    return true;
  }
  const closeCard = () => (card.hidden = true);

  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    x = e.clientX;
    y = e.clientY;
    if (e.target === current) return;
    if (card.contains(e.target)) return;
    show(e.target);
    if (!card.hidden) {
      // Leaving the control closes the card, unless Alt is still held.
      if (e.altKey) openCard();
      else closeCard();
    }
  }, { passive: true });
  addEventListener('focusin', (e) => {
    if (!card.contains(e.target)) show(e.target);
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'F1') {
      e.preventDefault();
      window.open(topicFor(current || document.body).url, '_blank', 'noopener');
    } else if (e.key === 'Alt' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.shiftKey && on()) {
      // Holding on a moment keeps Alt+Tab and Alt shortcuts from flashing a card.
      clearTimeout(wait);
      wait = setTimeout(openCard, 350);
    } else {
      clearTimeout(wait);
      if (e.key === 'Escape' && !card.hidden) {
        e.stopPropagation();
        closeCard();
      }
    }
  }, true);
  addEventListener('keyup', (e) => {
    if (e.key !== 'Alt') return;
    clearTimeout(wait);
    // Without this, letting go of Alt puts the focus in the browser's own menu.
    if (!card.hidden) e.preventDefault();
  }, true);
  addEventListener('blur', () => {
    clearTimeout(wait);
    closeCard();
  });
  addEventListener('pointerdown', (e) => {
    if (!card.contains(e.target)) closeCard();
  }, true);
  let wait = 0;
  sync();
  return { describe: (el) => describe(el, { settingHelp, shortcut }) };
}
