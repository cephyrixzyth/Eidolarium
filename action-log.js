// Action log: every button press and control change you make in the studio,
// as one JSON line each, so a session can be read back as text, exported, and
// replayed on another computer. Only your own actions are logged (MIDI, LFOs,
// OSC and the show itself are not), and text fields, passwords and anything
// marked [data-no-log] are left out.
export const ACTION_LOG_KEY = 'prism-stage.action-log.v1';
export const MAX_ENTRIES = 2000;
const SKIP = 'textarea, [data-no-log], [data-no-log] *, #account-page *, .account *';
// Typed text is never logged (input.type covers inputs with no type attribute).
const TEXT_TYPES = new Set(['text', 'search', 'password', 'email', 'url', 'tel', 'file']);

// A control's own name: its label for inputs and menus (never their option
// text), the button's text for buttons.
const describe = (el) => {
  const field = el.matches?.('input, select');
  const name =
    el.getAttribute?.('aria-label') ||
    (field ? el.labels?.[0]?.textContent || el.title : el.title || el.textContent) ||
    el.id;
  return String(name).trim().replace(/\s+/g, ' ').slice(0, 60);
};

// Serialises entries one per line: diffable, and readable in any text editor.
export function toJsonLines(entries) {
  return entries.map((e) => JSON.stringify(e)).join('\n') + (entries.length ? '\n' : '');
}
export function fromJsonLines(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      throw new Error('Line ' + (out.length + 1) + ' is not valid JSON.');
    }
    if (!e || typeof e.id !== 'string' || !/^[A-Za-z][\w:.-]{0,120}$/.test(e.id) || !['click', 'set'].includes(e.do) || !Number.isFinite(e.t))
      throw new Error('Line ' + (out.length + 1) + ' is not an action.');
    out.push({ t: e.t, do: e.do, id: e.id, ...(e.do === 'set' ? { value: e.value } : {}), ...(e.label ? { label: String(e.label).slice(0, 60) } : {}) });
  }
  return out;
}
// One line of text for the log view.
export function lineText(e, start = 0) {
  const s = Math.max(0, (e.t - start) / 1000);
  const clock = String(Math.floor(s / 60)).padStart(2, '0') + ':' + (s % 60).toFixed(1).padStart(4, '0');
  return clock + '  ' + (e.do === 'click' ? 'press ' : 'set   ') + (e.label || e.id) + (e.do === 'set' ? ' = ' + e.value : '');
}

export function createActionLog({ doc = globalThis.document, storage = globalThis.localStorage, now = () => Date.now() } = {}) {
  let entries = [];
  try {
    const saved = JSON.parse(storage?.getItem(ACTION_LOG_KEY) || '[]');
    if (Array.isArray(saved)) entries = saved.slice(-MAX_ENTRIES);
  } catch {
    /* start empty */
  }
  let replaying = false,
    saveTimer = 0;
  const listeners = new Set();
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        storage?.setItem(ACTION_LOG_KEY, JSON.stringify(entries));
      } catch {
        /* the log still works for this session */
      }
    }, 500);
  };
  function add(entry) {
    const last = entries[entries.length - 1];
    // A slider dragged in one go is one line: the latest value replaces the last.
    if (entry.do === 'set' && last?.do === 'set' && last.id === entry.id && entry.t - last.t < 1500) entries[entries.length - 1] = entry;
    else entries.push(entry);
    if (entries.length > MAX_ENTRIES) entries = entries.slice(-MAX_ENTRIES);
    save();
    for (const fn of listeners) fn(entry);
  }
  const loggable = (el) => el?.id && !TEXT_TYPES.has(el.type) && !el.closest(SKIP) && !el.matches(SKIP) && !replaying;
  if (doc) {
    doc.addEventListener(
      'click',
      (e) => {
        if (!e.isTrusted) return;
        const el = e.target.closest?.('button[id], [role=button][id], a[id][href^="#"]');
        if (loggable(el)) add({ t: now(), do: 'click', id: el.id, label: describe(el) });
      },
      true,
    );
    doc.addEventListener(
      'change',
      (e) => {
        if (!e.isTrusted) return;
        const el = e.target;
        if (!el?.matches?.('input, select') || !loggable(el)) return;
        add({ t: now(), do: 'set', id: el.id, value: el.type === 'checkbox' ? el.checked : el.value, label: describe(el) });
      },
      true,
    );
  }
  let stop = null;
  return {
    entries: () => entries.slice(),
    clear() {
      entries = [];
      save();
      for (const fn of listeners) fn(null);
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get replaying() {
      return replaying;
    },
    // Plays a list back with its original timing (speed > 1 is faster). Each
    // step presses the button or sets the control with that id; missing ones
    // are reported and skipped.
    replay(list, { speed = 1, onStep = () => {}, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
      if (replaying) return Promise.reject(new Error('A replay is already running.'));
      replaying = true;
      let cancelled = false;
      stop = () => (cancelled = true);
      const missing = [];
      return (async () => {
        try {
          for (let i = 0; i < list.length && !cancelled; i++) {
            const e = list[i];
            if (i) await wait(Math.min(60000, Math.max(0, (e.t - list[i - 1].t) / speed)));
            if (cancelled) break;
            const el = doc.getElementById(e.id);
            if (!el) {
              missing.push(e.id);
              onStep(i, e, false);
              continue;
            }
            if (e.do === 'click') el.click();
            else {
              if (el.type === 'checkbox') el.checked = !!e.value;
              else el.value = e.value;
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            }
            onStep(i, e, true);
          }
          return { done: !cancelled, missing };
        } finally {
          replaying = false;
          stop = null;
        }
      })();
    },
    stopReplay() {
      stop?.();
    },
  };
}
