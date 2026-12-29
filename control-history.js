// Undo for the controls themselves: every slider, switch and menu that you
// change by hand (scene controls, macros, master look and effects, settings,
// deck B, LFOs...). The cue list and projection keep their own histories.
// Changes made by MIDI, LFOs, OSC or the show are not recorded, only yours.
// Each step is labelled: "Undid: Saturation 1.4 → 1.0".

const TRACKED = 'input[type=range][id],input[type=checkbox][id],input[type=number][id],input[type=color][id],select[id]';

let userDepth = 0;
// Wrap a synthetic change made on the person's behalf (a typed value or reset
// from the slider menu) so it is recorded like a trusted one.
export function asUser(fn) {
  userDepth++;
  try {
    return fn();
  } finally {
    userDepth--;
  }
}

export const readValue = (el) => (el.type === 'checkbox' ? el.checked : el.value);
export function shownValue(el, doc = el.ownerDocument) {
  if (el.type === 'checkbox') return el.checked ? 'on' : 'off';
  if (el.tagName === 'SELECT') return el.selectedOptions[0]?.textContent.trim() || el.value;
  const out = doc.querySelector(`output[for="${CSS.escape(el.id)}"]`);
  return out?.textContent.trim() || el.getAttribute('aria-valuetext') || el.value;
}
export function labelOf(el) {
  const text = el.labels?.[0]?.textContent || el.getAttribute('aria-label') || el.title || el.id;
  // Drop a readout that sits inside the label ("Intensity 30%").
  const out = el.labels?.[0]?.querySelector('output')?.textContent || '';
  return (out ? text.replace(out, '') : text).replace(/\s+/g, ' ').trim().slice(0, 48);
}

// The list itself, separate from the page so it can be tested.
export function createHistoryList(limit = 100) {
  let done = [],
    undone = [];
  return {
    push(entry) {
      const last = done[done.length - 1];
      // Several quick changes to the same control within two seconds merge.
      if (last && last.id === entry.id && entry.at - last.at < 2000 && !entry.discrete) {
        last.to = entry.to;
        last.toText = entry.toText;
        last.at = entry.at;
      } else done.push(entry);
      if (done.length > limit) done = done.slice(-limit);
      undone = [];
    },
    undo() {
      const e = done.pop();
      if (e) undone.push(e);
      return e || null;
    },
    redo() {
      const e = undone.pop();
      if (e) done.push(e);
      return e || null;
    },
    dump: () => ({ done, undone }),
    adopt(kept) {
      const whole = (e) => e && [e.id, e.label, e.fromText, e.toText].every((v) => typeof v === 'string') && [e.from, e.to].every((v) => typeof v === 'string' || typeof v === 'boolean');
      const steps = (raw) => (Array.isArray(raw) ? raw : []).filter(whole).slice(-limit);
      if (done.length || undone.length) return false;
      done = steps(kept?.done);
      undone = steps(kept?.undone);
      return done.length + undone.length > 0;
    },
    get canUndo() {
      return done.length > 0;
    },
    get canRedo() {
      return undone.length > 0;
    },
    clear() {
      done = [];
      undone = [];
    },
  };
}

export function createControlHistory({
  doc = document,
  exclude = '#cues-page, #mapping-page, .perf-loops, [data-no-history]',
  notify = () => {},
  now = () => Date.now(),
} = {}) {
  const list = createHistoryList();
  const before = new WeakMap();
  let applying = false;
  const tracked = (el) => el?.matches?.(TRACKED) && !el.closest(exclude);
  const snap = (el) => {
    if (tracked(el) && !before.has(el)) before.set(el, { value: readValue(el), text: shownValue(el, doc) });
  };
  for (const type of ['pointerdown', 'focusin', 'keydown'])
    doc.addEventListener(type, (e) => snap(e.target.closest?.(TRACKED)), true);
  doc.addEventListener(
    'change',
    (e) => {
      const el = e.target;
      if (!tracked(el) || applying) return;
      const prior = before.get(el);
      const user = e.isTrusted || userDepth > 0;
      const current = { value: readValue(el), text: shownValue(el, doc) };
      before.set(el, current);
      if (!user || !prior || prior.value === current.value) return;
      list.push({
        id: el.id,
        label: labelOf(el),
        from: prior.value,
        to: current.value,
        fromText: prior.text,
        toText: current.text,
        at: now(),
        discrete: el.type === 'checkbox' || el.tagName === 'SELECT',
      });
    },
    true,
  );
  // Synthetic changes (MIDI, LFO, OSC) move the baseline without a step.
  doc.addEventListener(
    'input',
    (e) => {
      const el = e.target;
      if (!e.isTrusted && userDepth === 0 && tracked(el) && !applying && doc.activeElement !== el)
        before.set(el, { value: readValue(el), text: shownValue(el, doc) });
    },
    true,
  );
  function apply(entry, value, verb, text) {
    const el = doc.getElementById(entry.id);
    if (!el) {
      notify(verb + ': ' + entry.label + ' is not on this page any more.');
      return false;
    }
    applying = true;
    try {
      if (el.type === 'checkbox') el.checked = value;
      else el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      applying = false;
    }
    before.set(el, { value: readValue(el), text: shownValue(el, doc) });
    if (el.offsetParent) {
      el.scrollIntoView?.({ block: 'nearest' });
      el.classList.add('history-flash');
      setTimeout(() => el.classList.remove('history-flash'), 900);
    }
    notify(verb + ': ' + entry.label + ' ' + text);
    return true;
  }
  return {
    undo() {
      const e = list.undo();
      if (!e) return notify('Nothing to undo.'), false;
      return apply(e, e.from, 'Undid', e.toText + ' → ' + e.fromText);
    },
    redo() {
      const e = list.redo();
      if (!e) return notify('Nothing to redo.'), false;
      return apply(e, e.to, 'Redid', e.fromText + ' → ' + e.toText);
    },
    get canUndo() {
      return list.canUndo;
    },
    get canRedo() {
      return list.canRedo;
    },
    clear: list.clear,
    dump: list.dump,
    adopt: list.adopt,
  };
}
