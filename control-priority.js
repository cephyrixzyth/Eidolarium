// Control-source priorities: when two sources move the same control, the one
// higher in the chosen order keeps it until it has been still for the hold time.
// Sources: studio (mouse, keys, touch on this page), midi, osc, desk (a lighting
// desk or tracker, ranked just after OSC), remote (phone),
// api (REST and the MCP server). Modulation (audio, LFOs) is not a source.

export const SOURCE_LABELS = Object.freeze({
  studio: 'Studio',
  midi: 'MIDI',
  osc: 'OSC',
  desk: 'Lighting desk',
  remote: 'Phone',
  api: 'REST/MCP',
});
export const PRIORITY_ORDERS = Object.freeze({
  off: [],
  'studio-midi': ['studio', 'midi', 'osc', 'desk', 'remote', 'api'],
  'studio-osc': ['studio', 'osc', 'desk', 'midi', 'remote', 'api'],
  'show-control': ['osc', 'desk', 'api', 'studio', 'midi', 'remote'],
  'phone-first': ['remote', 'studio', 'midi', 'osc', 'desk', 'api'],
});
export const PRIORITY_OPTIONS = [
  ['off', 'Off: the last change wins'],
  ['studio-midi', 'Studio, MIDI, OSC, phone, REST/MCP'],
  ['studio-osc', 'Studio, OSC, MIDI, phone, REST/MCP'],
  ['show-control', 'OSC, REST/MCP, studio, MIDI, phone (show control in charge)'],
  ['phone-first', 'Phone, studio, MIDI, OSC, REST/MCP'],
];

/** One name per control, whichever path moved it: 'control.intensity', 'macro.1', 'perf.crossfader', 'look.dimmer'. */
export function controlKey(idOrTarget) {
  const id = String(idOrTarget ?? '');
  let m = /^macro-(\d+)$/.exec(id);
  if (m) return 'macro.' + m[1];
  m = /^param-([a-z]+)$/i.exec(id);
  if (m) return 'control.' + m[1];
  m = /^play-([a-z]+)$/i.exec(id);
  if (m) return 'play.' + m[1];
  m = /^setting-([a-z0-9]+)-(.+)$/i.exec(id);
  if (m) return m[1] + '.' + m[2];
  if (id === 'xfade' || id === 'perf-xfade' || id === 'crossfader') return 'perf.crossfader';
  return id;
}

export function createArbiter({ order = () => [], holdSeconds = () => 2, now = () => performance.now(), onChange = () => {} } = {}) {
  const owners = new Map(); // key -> { source, at }
  let lastHeld = null;
  const rank = (list, source) => {
    const i = list.indexOf(source);
    return i < 0 ? list.length : i;
  };
  return {
    /** True when `source` may write `key` now; records it as the owner. */
    claim(source, key) {
      const list = order();
      if (!list.length || !key) return true;
      const t = now(),
        hold = Math.max(0, Number(holdSeconds()) || 0) * 1000,
        owner = owners.get(key);
      if (owner && owner.source !== source && t - owner.at < hold && rank(list, owner.source) < rank(list, source)) {
        lastHeld = { key, source, owner: owner.source, at: t };
        onChange();
        return false;
      }
      const changedOwner = owner?.source !== source;
      owners.set(key, { source, at: t });
      if (owners.size > 200) owners.delete(owners.keys().next().value);
      if (changedOwner) onChange();
      return true;
    },
    /** The operator's own hands always win, and become the owner. */
    take(source, key) {
      if (!order().length || !key) return;
      const changedOwner = owners.get(key)?.source !== source;
      owners.set(key, { source, at: now() });
      if (owners.size > 200) owners.delete(owners.keys().next().value);
      if (changedOwner) onChange();
    },
    /** Controls held right now, newest first: [{ key, source, left }]. */
    held() {
      const t = now(),
        hold = Math.max(0, Number(holdSeconds()) || 0) * 1000;
      return [...owners]
        .filter(([, o]) => t - o.at < hold)
        .map(([key, o]) => ({ key, source: o.source, left: (hold - (t - o.at)) / 1000 }))
        .sort((a, b) => b.left - a.left);
    },
    get lastHeld() {
      return lastHeld;
    },
    reset() {
      owners.clear();
      lastHeld = null;
      onChange();
    },
  };
}

/** Owner badge: the controls held right now and the last refused change. */
export function mountOwnerBadge(host, { arbiter, label = (key) => key, enabled = () => true, now = () => performance.now() }) {
  const doc = host.ownerDocument;
  const badge = doc.createElement('p');
  badge.id = 'control-owner';
  badge.className = 'control-owner';
  badge.setAttribute('aria-live', 'off');
  badge.hidden = true;
  host.append(badge);
  let timer = 0;
  const paint = () => {
    timer = 0;
    const held = enabled() ? arbiter.held() : [];
    const refused = arbiter.lastHeld;
    const recent = refused && now() - refused.at < 3000;
    badge.hidden = !held.length && !recent;
    if (badge.hidden) return;
    const parts = held.slice(0, 3).map((h) => label(h.key) + ': ' + SOURCE_LABELS[h.source]);
    badge.textContent =
      (parts.length ? 'Held · ' + parts.join(' · ') : '') +
      (recent ? (parts.length ? '. ' : '') + SOURCE_LABELS[refused.source] + ' change to ' + label(refused.key) + ' ignored (' + SOURCE_LABELS[refused.owner] + ' has it).' : '');
    timer = setTimeout(paint, 250);
  };
  return {
    refresh() {
      if (!timer) paint();
    },
    dispose() {
      clearTimeout(timer);
      badge.remove();
    },
  };
}
