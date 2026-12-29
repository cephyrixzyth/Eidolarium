// Interface preferences that change the whole page: motion, contrast, scale,
// the graphics chip, the save status in the tab title, and named settings
// profiles. The pure parts are exported for tests.
import { ITEMS, defaults, sanitize } from './settings.js';

export const PROFILES_KEY = 'eidolarium.settings-profiles.v1';
export const MAX_PROFILES = 30;
const NAME_MAX = 40;

// Keys whose value differs from the default (hidden bookkeeping keys excluded).
export function changedKeys(values) {
  const base = defaults();
  return Object.keys(base).filter((k) => ITEMS.get(k).type !== 'hidden' && values[k] !== base[k]);
}

// 'auto' follows the operating system; 'on' and 'off' override it.
export function resolveMotion(pref, osReduce) {
  return pref === 'on' || (pref === 'auto' && !!osReduce);
}
export function resolveContrast(pref, osMore, forced) {
  if (pref === 'high') return 'high';
  if (pref === 'normal') return 'normal';
  return osMore || forced ? 'high' : 'normal';
}

const query = (q) => (typeof matchMedia === 'function' ? matchMedia(q) : null);

// Applies motion, contrast and scale to the document; follows OS changes live.
export function createUiPrefs(settings, root = globalThis.document?.documentElement) {
  const reduce = query('(prefers-reduced-motion: reduce)');
  const more = query('(prefers-contrast: more)');
  const forced = query('(forced-colors: active)');
  function apply() {
    if (!root) return;
    const v = settings.values();
    root.classList.toggle('reduce-motion', resolveMotion(v['ui.reduceMotion'], reduce?.matches));
    root.classList.toggle('high-contrast', resolveContrast(v['ui.contrast'], more?.matches, forced?.matches) === 'high');
    const scale = Number(v['ui.scale']) || 1;
    root.style.zoom = scale === 1 ? '' : String(scale);
    root.dataset.uiScale = String(scale);
    root.classList.toggle('simple-ui', v['ui.depth'] === 'simple');
    root.dataset.theme = v['ui.theme'];
    root.dataset.labels = v['ui.labels'];
    root.dataset.spacing = v['ui.spacing'];
  }
  for (const m of [reduce, more, forced]) m?.addEventListener?.('change', apply);
  settings.subscribe((keys) => {
    if (keys.some((k) => k === 'ui.reduceMotion' || k === 'ui.contrast' || k === 'ui.scale' || k === 'ui.depth' || k === 'ui.theme' || k === 'ui.labels' || k === 'ui.spacing')) apply();
  });
  apply();
  return { apply };
}

// The graphics chip a new WebGL context or WebGPU adapter asks for. The browser
// decides once per context, so a change takes effect after a reload.
export function powerPreference(values) {
  const p = values?.['output.gpu'];
  return p === 'high-performance' || p === 'low-power' ? p : null;
}
export function preferWebGpuPower(power, gpu = globalThis.navigator?.gpu) {
  if (!power || !gpu?.requestAdapter || gpu.requestAdapter.eidolariumPower) return;
  const original = gpu.requestAdapter.bind(gpu);
  const wrapped = (options) => original({ powerPreference: power, ...(options || {}) });
  wrapped.eidolariumPower = power;
  gpu.requestAdapter = wrapped;
}

// "• Show · Eidolarium" while edits wait to be saved; "Saving…" while a large
// show writes; a warning when the last save failed.
export function titleText(name, status, base = 'Eidolarium') {
  const show = (name || '').trim() || 'Studio session';
  if (status === 'pending') return '\u2022 ' + show + ' \u00b7 ' + base;
  if (status === 'saving') return 'Saving\u2026 ' + show + ' \u00b7 ' + base;
  if (status === 'failed') return '\u26a0 Not saved \u00b7 ' + show + ' \u00b7 ' + base;
  if (status === 'opening') return 'Opening\u2026 \u00b7 ' + base;
  return show + ' \u00b7 ' + base;
}
export function createTitleStatus({ name, enabled, doc = globalThis.document, base = 'Eidolarium' }) {
  let status = 'saved';
  const sync = () => {
    if (!doc) return;
    doc.title = enabled() ? titleText(name(), status) : base;
  };
  return {
    set(next) {
      status = next;
      sync();
    },
    get status() {
      return status;
    },
    sync,
  };
}

// Named settings snapshots kept on this computer.
export function cleanProfileName(name) {
  return String(name ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, NAME_MAX);
}
export function createProfiles(storage = globalThis.localStorage) {
  const read = () => {
    try {
      const data = JSON.parse(storage?.getItem(PROFILES_KEY) || 'null');
      if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
      const out = {};
      for (const [name, values] of Object.entries(data)) {
        const clean = cleanProfileName(name);
        if (clean && values && typeof values === 'object') out[clean] = values;
      }
      return out;
    } catch {
      return {};
    }
  };
  const write = (all) => {
    try {
      storage.setItem(PROFILES_KEY, JSON.stringify(all));
      return true;
    } catch {
      return false;
    }
  };
  return {
    names: () => Object.keys(read()).sort((a, b) => a.localeCompare(b)),
    get(name) {
      const values = read()[cleanProfileName(name)];
      return values ? sanitize(values) : null;
    },
    // Saves only the changed keys, so later default changes still reach a profile.
    save(name, values) {
      const clean = cleanProfileName(name);
      if (!clean) throw new Error('Give the profile a name.');
      const all = read();
      if (!(clean in all) && Object.keys(all).length >= MAX_PROFILES)
        throw new Error('Keep up to ' + MAX_PROFILES + ' profiles. Delete one first.');
      const v = sanitize(values);
      all[clean] = Object.fromEntries(changedKeys(v).map((k) => [k, v[k]]));
      if (!write(all)) throw new Error('Browser storage is full.');
      return clean;
    },
    remove(name) {
      const all = read();
      delete all[cleanProfileName(name)];
      write(all);
    },
  };
}
