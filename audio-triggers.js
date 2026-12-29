// Audio threshold triggers: when a band or drum crosses a level, take the next
// cue, launch a clip or stop the clips, then wait a hold-off before firing
// again. Drops, section changes and build-ups come from music-structure.js. Saved with the show; nothing fires until the panel is armed.

export const TRIGGER_SOURCES = [
  ['kick', 'Kick'],
  ['snare', 'Snare'],
  ['hat', 'Hat'],
  ['bass', 'Bass'],
  ['mid', 'Mid'],
  ['treble', 'Treble'],
  ['level', 'Overall level'],
  ['hit', 'Any hit'],
  ['drop', 'Drop'],
  ['section', 'Section change'],
  ['song', 'New song after a pause'],
  ['build', 'Build-up'],
  ['drums', 'Drums (estimate or stem)'],
  ['bassline', 'Bass line (estimate or stem)'],
  ['voice', 'Voice and lead (estimate or stem)'],
  ['guitar', 'Guitar (stem only)'],
  ['piano', 'Piano (stem only)'],
  ['rest', 'Everything else (stem only)'],
];
export const TRIGGER_ACTIONS = [
  ['go', 'Next cue (Go)'],
  ['look', 'New look, chosen like autopilot'],
  ['clip', 'Launch a clip'],
  ['piece', 'Play a piece of a clip'],
  ['stop-clips', 'Stop all clips'],
];
export const MAX_TRIGGERS = 16;
const ok = (list, v) => list.some(([x]) => x === v);
const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function defaultTrigger() {
  return { source: 'kick', threshold: 0.6, holdOff: 2, action: 'go', layer: 0, slot: 0, on: true };
}

export function validateTriggers(data) {
  const raw = data && typeof data === 'object' ? data : {};
  const list = Array.isArray(raw.list) ? raw.list : [];
  return {
    armed: false, // never armed on open: a show must not start firing by itself
    list: list.slice(0, MAX_TRIGGERS).flatMap((t) => {
      if (!t || typeof t !== 'object') return [];
      const d = defaultTrigger();
      return [
        {
          source: ok(TRIGGER_SOURCES, t.source) ? t.source : d.source,
          threshold: Math.round(num(t.threshold, 0.05, 1, d.threshold) * 100) / 100,
          holdOff: Math.round(num(t.holdOff, 0.1, 600, d.holdOff) * 10) / 10,
          action: ok(TRIGGER_ACTIONS, t.action) ? t.action : d.action,
          layer: Math.round(num(t.layer, 0, 31, 0)),
          slot: Math.round(num(t.slot, 0, 31, 0)),
          ...(t.action === 'piece' && { piece: Math.round(num(t.piece, 0, 63, 0)) }),
          on: t.on !== false,
        },
      ];
    }),
  };
}

// Returns check(audio, seconds) → the triggers that fire now. A trigger fires
// on the rising edge through its threshold, at most once per hold-off.
export function createTriggerWatch() {
  const prev = new Map();
  const last = new Map();
  return function check(triggers, audio, now) {
    const fired = [];
    if (!triggers?.armed || !audio) return fired;
    triggers.list.forEach((t, i) => {
      const v = Number(audio[t.source]) || 0;
      const before = prev.get(i) ?? 0;
      prev.set(i, v);
      if (!t.on || before >= t.threshold || v < t.threshold) return;
      if (now - (last.get(i) ?? -Infinity) < t.holdOff) return;
      last.set(i, now);
      fired.push(t);
    });
    return fired;
  };
}

/**
 * Hears a new song: the music was there for a while, went quiet for a moment
 * and starts again. Quiet is measured against the music itself, so the hum of a
 * record player or a room does not hide the pause. Returns 1 for a short while.
 */
export function createSongWatch({ pause = 0.9, song = 20 } = {}) {
  let loud = 0,
    played = 0,
    quietFrom = null,
    before = null,
    firedAt = -Infinity;
  return function hear(level, now) {
    const dt = before === null ? 0 : Math.min(0.25, Math.max(0, now - before));
    before = now;
    loud = Math.max(level, loud * Math.exp(-dt / 25));
    const quiet = level < Math.max(0.012, loud * 0.08);
    if (quiet) quietFrom ??= now;
    else {
      if (quietFrom !== null && now - quietFrom >= pause && played >= song) {
        firedAt = now;
        played = 0;
      }
      quietFrom = null;
      played += dt;
    }
    return now - firedAt < 0.4 ? 1 : 0;
  };
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// The panel. getTriggers()/change(next) read and save the show's triggers;
// level(source) is the live value for the meters.
export function mountTriggers({ host, getTriggers, change, level }) {
  const panel = el('section', 'panel triggers-panel');
  panel.id = 'triggers-panel';
  const title = el('div', 'panel-title');
  const tools = el('div', 'triggers-tools');
  const armLabel = el('label', 'triggers-arm');
  const arm = el('input');
  arm.type = 'checkbox';
  arm.id = 'triggers-armed';
  armLabel.append(arm, ' Armed');
  const add = el('button', 'secondary', 'Add trigger');
  add.type = 'button';
  add.id = 'triggers-add';
  tools.append(armLabel, add);
  title.append(el('h2', null, 'Audio triggers'), tools);
  const hint = el('p', 'notes-empty', 'Fire the next cue or a clip when a drum or band crosses a level. Arm the panel to start; opening a show always leaves it disarmed.');
  const list = el('div', 'triggers-list');
  list.id = 'triggers-list';
  panel.append(title, hint, list);
  host.append(panel);

  const save = (mutate) => {
    const next = structuredClone(getTriggers());
    mutate(next);
    const armed = !!next.armed;
    const clean = validateTriggers(next);
    clean.armed = armed;
    change(clean);
    render();
  };
  arm.onchange = () => save((t) => (t.armed = arm.checked));
  add.onclick = () => save((t) => t.list.length < MAX_TRIGGERS && t.list.push(defaultTrigger()));

  const meters = [];
  function row(t, i) {
    const r = el('div', 'trigger-row');
    r.dataset.index = i;
    const on = el('input');
    on.type = 'checkbox';
    on.checked = t.on;
    on.setAttribute('aria-label', 'Trigger ' + (i + 1) + ' on');
    on.onchange = () => save((x) => (x.list[i].on = on.checked));
    const sel = (list, value, label, key) => {
      const s = el('select');
      s.setAttribute('aria-label', 'Trigger ' + (i + 1) + ' ' + label);
      s.append(...list.map(([v, l]) => new Option(l, v)));
      s.value = value;
      s.onchange = () => save((x) => (x.list[i][key] = s.value));
      return s;
    };
    const source = sel(TRIGGER_SOURCES, t.source, 'source', 'source');
    const threshold = el('input');
    Object.assign(threshold, { type: 'range', min: 0.05, max: 1, step: 0.01, value: t.threshold });
    threshold.setAttribute('aria-label', 'Trigger ' + (i + 1) + ' threshold');
    threshold.onchange = () => save((x) => (x.list[i].threshold = threshold.valueAsNumber));
    const meter = el('meter');
    meter.min = 0;
    meter.max = 1;
    meter.setAttribute('aria-hidden', 'true');
    meters.push([meter, t.source]);
    const hold = el('input');
    Object.assign(hold, { type: 'number', min: 0.1, max: 600, step: 0.1, value: t.holdOff });
    hold.setAttribute('aria-label', 'Trigger ' + (i + 1) + ' hold-off in seconds');
    hold.onchange = () => save((x) => (x.list[i].holdOff = hold.valueAsNumber));
    const action = sel(TRIGGER_ACTIONS, t.action, 'action', 'action');
    const slotNum = (key, label) => {
      const n = el('input');
      Object.assign(n, { type: 'number', min: 1, max: key === 'piece' ? 64 : 32, step: 1, value: (t[key] ?? 0) + 1 });
      n.className = 'trigger-slot';
      n.title = label;
      n.setAttribute('aria-label', 'Trigger ' + (i + 1) + ' ' + label);
      n.hidden = t.action !== 'piece' && (key === 'piece' || t.action !== 'clip');
      n.onchange = () => save((x) => (x.list[i][key] = n.valueAsNumber - 1));
      return n;
    };
    const remove = el('button', 'icon-button', '×');
    remove.type = 'button';
    remove.title = 'Remove trigger ' + (i + 1);
    remove.setAttribute('aria-label', remove.title);
    remove.onclick = () => save((x) => x.list.splice(i, 1));
    const holdLabel = el('span', 'cue-opt-unit');
    holdLabel.append(hold, ' s');
    r.append(on, source, threshold, meter, holdLabel, action, slotNum('layer', 'layer'), slotNum('slot', 'slot'), slotNum('piece', 'piece'), remove);
    return r;
  }
  function render() {
    const t = getTriggers();
    arm.checked = !!t.armed;
    panel.classList.toggle('armed', !!t.armed);
    meters.length = 0;
    list.replaceChildren(...t.list.map(row));
    add.disabled = t.list.length >= MAX_TRIGGERS;
  }
  // Live meters, at most 10 times a second.
  let lastPaint = 0;
  function paint(now) {
    if (now - lastPaint < 100 || panel.closest('.layout-collapsed, .layout-hidden')) return;
    lastPaint = now;
    for (const [m, src] of meters) m.value = Math.min(1, Number(level(src)) || 0);
  }
  // A row flashes when it fires.
  function flash(t) {
    const i = getTriggers().list.indexOf(t);
    const r = list.querySelector('[data-index="' + i + '"]');
    if (!r) return;
    r.classList.remove('fired');
    void r.offsetWidth;
    r.classList.add('fired');
  }
  render();
  return { render, paint, flash };
}
