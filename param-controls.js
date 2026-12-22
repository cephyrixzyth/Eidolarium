// One set of rules for every slider in the studio, added to the existing
// <input type=range> elements rather than replacing them:
// - right-click (or Shift+F10 / the context-menu key) opens a menu: reset to
//   default, type a value (sums allowed), random, Learn a MIDI knob or key, lock, and
//   the mappings already driving it, each removable;
// - Shift-drag moves a tenth as far, from where the thumb is (no jump);
// - Shift+arrow keys step ten times; middle-click resets; on a focused slider
//   D resets to default, R picks a random value and L locks or unlocks;
// - a value bubble follows the thumb while dragging;
// - aria-valuetext carries the shown value with its unit;
// - controls driven by a mapping get a coloured edge (data-driven), and in Learn
//   mode a tag names each binding, with clashes in red.
import { evaluateNumber } from './number-math.js';
import { asUser } from './control-history.js';

const SLIDER = 'input[type=range]';
const sourceKind = (source) =>
  source.startsWith('key:')
    ? 'key'
    : source.startsWith('lfo:')
      ? 'lfo'
      : source.startsWith('beat:')
        ? 'beat'
        : source.startsWith('audio:')
          ? 'audio'
          : 'midi';

// Pure helpers, exported for tests.
export function stepValue(input, direction, big) {
  const min = Number(input.min || 0),
    max = Number(input.max || 100),
    step = Number(input.step) || (max - min) / 100;
  return clampTo(Number(input.value) + direction * step * (big ? 10 : 1), min, max, Number(input.step) || 0);
}
// A random value on the slider's own step grid.
export function randomValue(input, random = Math.random) {
  const min = Number(input.min || 0),
    max = Number(input.max || 100);
  return clampTo(min + random() * (max - min), min, max, Number(input.step) || 0);
}
export function clampTo(value, min, max, step) {
  const snapped = step > 0 ? Math.round((value - min) / step) * step + min : value;
  // Trim float noise such as 0.30000000000000004.
  return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
}
export function fineDrag(start, dx, width, min, max, fine = 0.1) {
  return Math.min(max, Math.max(min, start + (dx / Math.max(1, width)) * (max - min) * fine));
}
// The text a screen reader should hear: the visible readout if there is one.
export function valueText(input, doc = input.ownerDocument) {
  const out = input.id && doc.querySelector(`output[for="${CSS.escape(input.id)}"]`);
  const shown = out ? out.textContent.trim() : '';
  if (shown) return shown;
  return input.value + (input.dataset.unit ? ' ' + input.dataset.unit : '');
}
// Bindings by target id; a knob or key bound to more than one control is a clash.
export function bindingMap(bindings, describe = (s) => s) {
  const bySource = new Map();
  for (const b of bindings) {
    if (['lfo', 'beat', 'audio'].includes(sourceKind(b.source))) continue;
    bySource.set(b.source, (bySource.get(b.source) || 0) + 1);
  }
  const map = new Map();
  for (const b of bindings) {
    const list = map.get(b.target) || [];
    list.push({ binding: b, kind: sourceKind(b.source), text: describe(b.source), clash: (bySource.get(b.source) || 0) > 1 });
    map.set(b.target, list);
  }
  return map;
}

export function enhanceControls({ doc = document, perf = () => null, notify = () => {}, animate = null } = {}) {
  // Changes made here are the person's own, so the control history records them.
  const emit = (input) =>
    asUser(() => {
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  const setValue = (input, v) => {
    const step = Number(input.step) || 0;
    input.value = String(clampTo(v, Number(input.min || 0), Number(input.max || 100), step === 0 ? 0 : step));
    emit(input);
    describe(input);
  };
  const hasDefault = (input) => input.dataset.default !== undefined || input.dataset.reset === 'dblclick';
  function toggleLock(input) {
    if (locked(input)) delete input.dataset.locked;
    else input.dataset.locked = 'true';
    input.setAttribute('aria-readonly', String(locked(input)));
  }
  function reset(input) {
    if (input.dataset.default !== undefined) setValue(input, Number(input.dataset.default));
    else if (input.dataset.reset === 'dblclick')
      asUser(() => {
        input.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    else return false;
    describe(input);
    return true;
  }
  function describe(input) {
    input.setAttribute('aria-valuetext', valueText(input, doc));
  }
  const locked = (input) => input.dataset.locked === 'true';

  // ── Pointer: fine drag, middle-click reset, value bubble ─────────────
  const bubble = doc.createElement('div');
  bubble.className = 'pc-bubble';
  bubble.hidden = true;
  bubble.setAttribute('aria-hidden', 'true');
  doc.body.append(bubble);
  function showBubble(input) {
    const r = input.getBoundingClientRect(),
      min = Number(input.min || 0),
      max = Number(input.max || 100),
      t = max > min ? (Number(input.value) - min) / (max - min) : 0;
    bubble.textContent = valueText(input, doc);
    bubble.style.left = r.left + t * r.width + 'px';
    bubble.style.top = r.top - 6 + 'px';
    bubble.hidden = false;
  }
  let drag = null;
  doc.addEventListener(
    'pointerdown',
    (e) => {
      const input = e.target.closest?.(SLIDER);
      if (!input || doc.documentElement.classList.contains('learning')) return;
      if (locked(input)) {
        e.preventDefault();
        notify('This control is locked. Right-click it to unlock.');
        return;
      }
      if (e.button === 1) {
        e.preventDefault();
        reset(input);
        return;
      }
      if (e.button !== 0) return;
      if (e.shiftKey) {
        // Fine, relative drag: the value moves from where it is, a tenth as far.
        e.preventDefault();
        input.focus();
        drag = { input, x: e.clientX, start: Number(input.value), width: input.getBoundingClientRect().width, id: e.pointerId };
        input.setPointerCapture?.(e.pointerId);
      } else drag = { input, native: true };
      showBubble(input);
    },
    true,
  );
  doc.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.native) {
      const { input } = drag;
      const v = fineDrag(drag.start, e.clientX - drag.x, drag.width, Number(input.min || 0), Number(input.max || 100));
      input.value = String(v);
      emit(input);
    }
    describe(drag.input);
    showBubble(drag.input);
  });
  const endDrag = () => {
    if (!drag) return;
    describe(drag.input);
    drag = null;
    bubble.hidden = true;
  };
  doc.addEventListener('pointerup', endDrag);
  doc.addEventListener('pointercancel', endDrag);
  doc.addEventListener('auxclick', (e) => {
    if (e.button === 1 && e.target.closest?.(SLIDER)) e.preventDefault();
  });

  // ── Keyboard: Shift+arrows step ten, locked controls ignore keys ─────
  const KEYS = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 };
  doc.addEventListener(
    'keydown',
    (e) => {
      const input = e.target.closest?.(SLIDER);
      if (!input) return;
      if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
        e.preventDefault();
        const r = input.getBoundingClientRect();
        openMenu(input, r.left, r.bottom);
        return;
      }
      // Control hotkeys on a focused slider: D default, R random, L lock.
      const hotkey = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.length === 1 ? e.key.toLowerCase() : '';
      if (hotkey === 'l') {
        e.preventDefault();
        e.stopPropagation();
        toggleLock(input);
        notify(locked(input) ? 'Locked. Press L again to unlock.' : 'Unlocked.');
        return;
      }
      if (hotkey === 'd' || hotkey === 'r') {
        e.preventDefault();
        e.stopPropagation();
        if (locked(input)) return notify('This control is locked. Press L to unlock it.');
        if (hotkey === 'd' && !reset(input)) notify('This control has no default.');
        if (hotkey === 'r') setValue(input, randomValue(input));
        return;
      }
      if (!(e.key in KEYS)) {
        if (e.key === 'Home' || e.key === 'End') setTimeout(() => describe(input));
        return;
      }
      if (locked(input)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.shiftKey || Math.abs(KEYS[e.key]) === 10) {
        e.preventDefault();
        e.stopPropagation();
        setValue(input, stepValue(input, Math.sign(KEYS[e.key]), true));
      } else setTimeout(() => describe(input));
    },
    true,
  );
  doc.addEventListener('input', (e) => {
    if (e.target.matches?.(SLIDER)) describe(e.target);
  });

  // ── Context menu ─────────────────────────────────────────────────────
  const menu = doc.createElement('div');
  menu.className = 'pc-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  doc.body.append(menu);
  let menuFor = null;
  function closeMenu(focusBack = true) {
    if (menu.hidden) return;
    menu.hidden = true;
    menu.replaceChildren();
    if (focusBack) menuFor?.focus();
    menuFor = null;
  }
  function item(label, run, { disabled = false, className = '' } = {}) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.textContent = label;
    b.disabled = disabled;
    if (className) b.className = className;
    b.onclick = () => run(b);
    return b;
  }
  function openMenu(input, x, y) {
    closeMenu(false);
    menuFor = input;
    const min = Number(input.min || 0),
      max = Number(input.max || 100);
    const title = doc.createElement('div');
    title.className = 'pc-menu-title';
    title.textContent = (input.labels?.[0]?.textContent || input.getAttribute('aria-label') || input.title || 'Control')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 48);
    // Typed value: a sum, or *2, /2, +-10 on the current value.
    const typed = doc.createElement('input');
    typed.className = 'pc-menu-value';
    typed.inputMode = 'decimal';
    typed.value = input.value;
    typed.setAttribute('aria-label', 'Type a value from ' + min + ' to ' + max);
    typed.title = 'Type a value or a sum (40+10, *2, /2). Enter sets it.';
    typed.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const v = evaluateNumber(typed.value, Number(input.value));
      if (v === null) return notify('Type a number or a sum such as 40+10.');
      if (locked(input)) return notify('Unlock the control first.');
      setValue(input, v);
      closeMenu();
    };
    const items = [
      item('Reset to default (D)', () => {
        reset(input);
        closeMenu();
      }, { disabled: !hasDefault(input) || locked(input) }),
      item('Learn a MIDI control or key', () => {
        closeMenu(false);
        if (!perf()?.learnFor(input)) notify('This control cannot be learned.');
        else notify('Move a MIDI knob or press a key for ' + title.textContent + '.');
      }, { disabled: !input.id || !perf() }),
      ...(animate?.can(input)
        ? [
            item('Animate…', () => {
              closeMenu(false);
              animate.open(input);
            }),
          ]
        : []),
      item('Random value (R)', () => {
        setValue(input, randomValue(input));
        closeMenu();
      }, { disabled: locked(input) }),
      item(locked(input) ? 'Unlock (L)' : 'Lock against stray clicks (L)', () => {
        toggleLock(input);
        closeMenu();
      }),
    ];
    const bound = input.id ? bindingMap(perf()?.bindings() || [], perf()?.describeSource).get(input.id) || [] : [];
    for (const { binding, text, clash } of bound)
      items.push(
        item('Remove ' + text + (clash ? ' (also drives another control)' : ''), () => {
          perf()?.unbind(binding);
          closeMenu();
        }, { className: clash ? 'pc-clash' : '' }),
      );
    menu.replaceChildren(title, typed, ...items);
    menu.hidden = false;
    const w = menu.offsetWidth,
      h = menu.offsetHeight,
      vw = doc.documentElement.clientWidth,
      vh = doc.documentElement.clientHeight;
    menu.style.left = Math.max(4, Math.min(x, vw - w - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, vh - h - 4)) + 'px';
    typed.focus();
    typed.select();
  }
  doc.addEventListener('contextmenu', (e) => {
    const input = e.target.closest?.(SLIDER);
    if (!input || doc.documentElement.classList.contains('learning')) return;
    e.preventDefault();
    openMenu(input, e.clientX, e.clientY);
  });
  doc.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target)) closeMenu(false);
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const all = [...menu.querySelectorAll('input,button:not(:disabled)')],
        i = all.indexOf(doc.activeElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
      e.preventDefault();
    }
  });

  // ── Driven badges and Learn tags ─────────────────────────────────────
  const tags = doc.createElement('div');
  tags.className = 'pc-tags';
  tags.setAttribute('aria-hidden', 'true');
  doc.body.append(tags);
  let map = new Map();
  function paintDriven() {
    for (const node of doc.querySelectorAll('[data-driven]'))
      if (!map.has(node.id)) {
        delete node.dataset.driven;
        delete node.dataset.binding;
        node.title = node.dataset.title || '';
        delete node.dataset.title;
      }
    for (const [id, list] of map) {
      const node = doc.getElementById(id);
      if (!node) continue;
      node.dataset.driven = list[0].kind;
      node.dataset.binding = list.map((b) => b.text).join(', ');
      if (node.dataset.title === undefined) node.dataset.title = node.title;
      node.title = (node.dataset.title ? node.dataset.title + ' · ' : '') + 'Driven by ' + node.dataset.binding;
    }
    placeTags();
  }
  function placeTags() {
    if (!doc.documentElement.classList.contains('learning')) {
      if (tags.childElementCount) tags.replaceChildren();
      return;
    }
    const next = [];
    for (const [id, list] of map) {
      const node = doc.getElementById(id);
      if (!node || !node.offsetParent) continue;
      const r = node.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) continue;
      const tag = doc.createElement('span');
      tag.className = 'pc-tag';
      tag.dataset.kind = list[0].kind;
      if (list.some((b) => b.clash)) tag.dataset.clash = 'true';
      tag.textContent = list.map((b) => b.text).join(', ');
      tag.style.left = r.left + 'px';
      tag.style.top = r.top - 14 + 'px';
      next.push(tag);
    }
    tags.replaceChildren(...next);
  }
  let attached = false;
  function attach() {
    const p = perf();
    if (!p || attached) return;
    attached = true;
    p.onBindings((bindings) => {
      map = bindingMap(bindings, p.describeSource);
      paintDriven();
    });
  }
  new MutationObserver(placeTags).observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
  addEventListener('scroll', () => placeTags(), { passive: true, capture: true });
  addEventListener('resize', () => placeTags());
  return { attach, refresh: paintDriven, openMenu, reset };
}
