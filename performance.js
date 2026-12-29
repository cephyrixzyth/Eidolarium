// Performance panel: eight macro knobs, up to sixteen LFOs, an A/B deck crossfader,
// strobe with a photosensitive flash limiter, and MIDI / keyboard Learn for
// any control in the studio that has an id.
import { watchMidiOut } from './sent-log.js';
import { icon } from './icons.js';
import { verdict as flashVerdict } from './flash-scan.js';
import { eventCode, ACTIONS, typingTarget, SLIDER_KEYS } from './settings.js';
import { decodeMidi } from './midi.js';
import { claimMidi, registerMidiOwner } from './midi-claims.js';
import { CURVE_MAX, cleanCurve, compileCurve } from './macro-curve.js';
import { OPENS_WITH, PAGE_LIMIT, canFollow, cleanPages, onLayer, onPage, pageFor, withoutPage } from './controller-pages.js';
import { LOOP_BARS, LOOP_COUNT, startLoop, recordMove, stepLoop, loopValue } from './data-looper.js';
import { MAX_MOOD_FADE, canMood, createMoodFades, movedValues } from './moods.js';
import { KNOBS, MOD_SOURCES, createEndless, finePair, isContinuous, isEndless, knobSteps, isShaped, cleanBinding, shapeInput, echoInput, createTakeover, sourceValue, createEdge } from './modulation.js';
import { LFO_LIMIT, PLAY_SOURCES } from './mod-names.js';
import {
  PERFORMANCE_KEY,
  TARGETS,
  TARGET,
  SHAPES,
  SYNCS,
  crossfadeLevel,
  sanitizePerformance,
  modulation,
  applyOffset,
  macroValue,
  strobeRate,
  createPhase,
  RUNS,
  LFO_COUNT,
  defaultLfo,
  strobeLit,
  createFlashGuard,
  createFlashMeter,
  frameCells,
  pictureStats,
  describeSource,
  takeSnapshot,
  DECK_DEFAULTS,
  isAudioShape,
  LFO_PRESETS,
  MACRO_PRESETS,
  lfoPreset,
  macroPreset,
  savePreset,
} from './performance-model.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
function range(id, min, max, step, label) {
  const r = el('input');
  Object.assign(r, { type: 'range', min, max, step, id });
  r.setAttribute('aria-label', label);
  return r;
}
function select(id, options, label) {
  const s = el('select');
  s.id = id;
  s.setAttribute('aria-label', label);
  for (const [v, l] of options) s.append(new Option(l, v));
  return s;
}
function btn(id, label, html, cls = 'secondary') {
  const b = el('button', cls);
  b.type = 'button';
  b.id = id;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = html;
  return b;
}
const paint = (input, fraction) => input.style.setProperty('--value', Math.round(fraction * 100) + '%');

const LEARNABLE =
  'input[type=range][id],input[type=checkbox][id],input[type=number][id],select[id],button[id]';
const NOT_LEARNABLE = '#learn-toggle,#learn-clear,.st-key,.ls-help,.perf-mappings,.perf-loops,.perf-preset,[type=file]';

export function createPerformance({
  settings,
  program,
  badgeHost = null,
  flashScans = null,
  host,
  notify,
  invalidate,
  catalog,
  makeDeck,
  takeScene,
  currentScene,
  currentControls = () => ({}),
  setControl,
  sceneName,
  beatInfo = null,
  getData = () => null,
  extraMods = null,
  // Whole-value overrides for this frame (an effect look pulsed on the beat).
  extraValues = null,
  // Control-source priorities (control-priority.js): may this source move this control now?
  claim = () => true,
  // The clip layer chosen in the clip grid, counted from 1; 0 without one.
  chosenLayer = () => 0,
  // The Play by hand panel (play.js): the notes struck so far, and MIDI that nothing here uses.
  struck = () => 0,
  playMidi = () => false,
  storage = globalThis.localStorage,
}) {
  let store;
  try {
    store = sanitizePerformance(JSON.parse(storage?.getItem(PERFORMANCE_KEY) || 'null'));
  } catch {
    store = sanitizePerformance(null);
  }
  let saveTimer = 0;
  // Throttled rather than debounced: a control driven every frame still gets saved.
  function save() {
    if (!saveTimer) saveTimer = setTimeout(flush, 300);
  }
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    try {
      storage?.setItem(PERFORMANCE_KEY, JSON.stringify(store));
    } catch {
      /* Performance state is a convenience; playback continues without it. */
    }
  }
  const disposers = [];
  const on = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    disposers.push(() => target.removeEventListener(type, fn, opts));
  };

  // ── Presets ── A menu per LFO and per macro: built-in settings, the
  // operator's saved ones, Save current settings, and Remove for saved ones.
  const presetMenus = { lfo: new Set(), macro: new Set() };
  function presetMenu(kind, id, label, onApply, current) {
    const menu = el('select', 'perf-preset');
    menu.id = id;
    menu.setAttribute('aria-label', label);
    const fill = () => {
      const saved = store.presets[kind];
      const group = (name, items) => {
        const g = el('optgroup');
        g.label = name;
        for (const [v, l] of items) g.append(new Option(l, v));
        return g;
      };
      menu.replaceChildren(
        new Option('Presets…', ''),
        group('Built in', (kind === 'lfo' ? LFO_PRESETS : MACRO_PRESETS).map(([v, l]) => [v, l])),
      );
      if (saved.length) menu.append(group('Saved', saved.map((p) => ['saved:' + p.name, p.name])));
      menu.append(new Option('Save current settings as a preset', '__save'));
      if (saved.length) menu.append(group('Remove saved', saved.map((p) => ['remove:' + p.name, 'Remove ' + p.name])));
      menu.value = '';
    };
    presetMenus[kind].add(fill);
    fill();
    menu.addEventListener('change', () => {
      const v = menu.value;
      menu.value = '';
      if (!v) return;
      if (v === '__save') {
        const { presets, name } = savePreset(store.presets, kind, current());
        store.presets = presets;
        notify?.('Saved preset ' + name + '.');
      } else if (v.startsWith('remove:')) {
        store.presets = { ...store.presets, [kind]: store.presets[kind].filter((p) => p.name !== v.slice(7)) };
      } else {
        const preset = kind === 'lfo' ? lfoPreset(v, store.presets) : macroPreset(v, store.presets);
        if (preset) onApply(preset);
        save();
        return;
      }
      save();
      for (const f of presetMenus[kind]) f();
    });
    return { menu, dispose: () => presetMenus[kind].delete(fill) };
  }

  // ── Per-frame modulation ──────────────────────────────────────────────
  const lfoPhases = [],
    played = { notes: 0, levels: [], struck: [] };
  let mods = new Map(),
    merged = settings.values(),
    controlMods = false,
    settingMods = false,
    laid = {}; // what the moods make of their controls in this frame
  const fades = createMoodFades();
  const bpm = () => settings.values()['tempo.bpm'];
  // The latest audio analysis frame, for LFOs that follow the music.
  let heard = null,
    contAge = 0;
  function tick(now) {
    Object.assign(played, { notes: struck(), beats: beatInfo?.()?.beats, beatsPerBar: settings.values()['tempo.beatsPerBar'] || 4, data: getData() });
    mods = modulation(store.lfos, now / 1000, bpm(), heard, lfoPhases, played);
    // Other modulation sources (the step sequencer) add their offsets.
    const more = extraMods?.(now);
    if (more) for (const [id, offset] of more) mods.set(id, (mods.get(id) || 0) + offset);
    // Moods hold their controls at other values; movement goes on around those.
    const base = settings.values();
    if (fades.tick(now, store.moods)) invalidate();
    laid = fades.over(store.moods, (id) => (id.startsWith('control.') ? currentControls()[id.slice(8)] : base[id]));
    controlMods = settingMods = false;
    for (const id of Object.keys(laid)) {
      if (id.startsWith('control.')) controlMods = true;
      else settingMods = true;
    }
    for (const id of mods.keys()) {
      if (id.startsWith('control.')) controlMods = true;
      else if (!id.startsWith('perf.')) settingMods = true;
    }
    if (settingMods) {
      merged = { ...base, ...laid };
      for (const [id, offset] of mods)
        if (!id.startsWith('control.') && !id.startsWith('perf.')) merged[id] = applyOffset(id, merged[id], offset);
    } else merged = base;
    const over = extraValues?.(now);
    if (over) {
      merged = { ...merged, ...over };
      settingMods = true;
      invalidate();
    }
    stepAuto(now);
    if (now - contAge > 33) {
      contAge = now;
      driveContinuous(now);
    }
    if (mods.size || strobeOn || holding || autoXfade) invalidate();
    if (now - meterAge > 60) {
      meterAge = now;
      drawMeters(now);
      if (now - lightsAge > 200) {
        lightsAge = now;
        syncLights();
      }
    }
  }
  // Without settings modulation, read straight through so edits show immediately.
  const values = () => (settingMods ? merged : settings.values());
  function controls(base) {
    if (!controlMods) return null;
    const out = { ...base };
    for (const [id, v] of Object.entries(laid)) if (id.startsWith('control.')) out[id.slice(8)] = v;
    for (const [id, offset] of mods)
      if (id.startsWith('control.')) {
        const key = id.slice(8);
        out[key] = applyOffset(id, out[key], offset);
      }
    return out;
  }

  // ── Panel ──────────────────────────────────────────────────────────────
  const panel = el('section', 'panel perf-panel');
  panel.id = 'perf-panel';
  const title = el('div', 'panel-title');
  const h2 = el('h2');
  h2.innerHTML = icon('controls') + 'Performance';
  const learnBtn = btn('learn-toggle', 'Learn: link any control to a MIDI knob, pad or key', 'Learn');
  learnBtn.setAttribute('aria-pressed', 'false');
  title.append(h2, learnBtn);
  const grid = el('div', 'perf-grid');
  panel.append(title, grid);
  host.append(panel);

  // Macros
  const macroCard = el('div', 'perf-card perf-macros');
  macroCard.append(el('h3', null, 'Macros'));
  const knobs = el('div', 'perf-knobs');
  const macroInputs = store.macros.map((m, i) => {
    const box = el('label', 'perf-knob');
    const r = range('macro-' + (i + 1), 0, 1, 0.005, m.name);
    r.setAttribute('orient', 'vertical');
    const name = el('span', null, m.name);
    const out = el('output');
    box.append(out, r, name);
    knobs.append(box);
    r.addEventListener('input', () => setMacro(i, r.valueAsNumber));
    return { r, name, out, box };
  });
  const assign = el('details', 'perf-assign');
  assign.append(el('summary', null, 'Assign macros'));
  const assignBody = el('div', 'perf-assign-body');
  assign.append(assignBody);
  const gesture = el('details', 'perf-xy-group');
  gesture.append(el('summary', null, 'XY macro pad'));
  const pad = el('div', 'perf-xy');
  pad.id = 'macro-xy';
  pad.tabIndex = 0;
  pad.setAttribute('role', 'group');
  pad.setAttribute('aria-label', 'XY macro pad. Use arrow keys or drag to move macros 1 and 2.');
  const dot = el('span', 'perf-xy-dot');
  dot.setAttribute('aria-hidden', 'true');
  pad.append(dot);
  gesture.append(pad, el('p', 'perf-hint', 'Drag or use the arrow keys. Horizontal moves macro 1 and vertical moves macro 2.'));
  macroCard.append(knobs, gesture, assign);
  function movePad(event) {
    const bounds = pad.getBoundingClientRect();
    setMacro(0, (event.clientX - bounds.left) / bounds.width);
    setMacro(1, 1 - (event.clientY - bounds.top) / bounds.height);
  }
  pad.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pad.focus();
    pad.setPointerCapture(event.pointerId);
    movePad(event);
  });
  pad.addEventListener('pointermove', (event) => {
    if (pad.hasPointerCapture(event.pointerId)) movePad(event);
  });
  const arrows = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowDown: [1, -1], ArrowUp: [1, 1] };
  pad.addEventListener('keydown', (event) => {
    const step = arrows[event.key];
    if (!Array.isArray(step) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    const [index, direction] = step;
    setMacro(index, store.macros[index].value + direction * (event.shiftKey ? 0.1 : 0.02));
  });
  grid.append(macroCard);
  const targetOptions = [['', 'Nothing'], ...TARGETS.map(([id, label]) => [id, label])];
  let assignMenus = [];
  function renderAssign() {
    for (const m of assignMenus) m.dispose();
    assignMenus = [];
    const rows = store.macros.map((m, i) => {
      const row = el('div', 'perf-assign-row');
      const name = el('input');
      Object.assign(name, { type: 'text', maxLength: 24, value: m.name, id: 'macro-' + (i + 1) + '-name' });
      name.setAttribute('aria-label', 'Macro ' + (i + 1) + ' name');
      name.onchange = () => {
        m.name = name.value.trim() || 'Macro ' + (i + 1);
        name.value = m.name;
        syncMacro(i);
        save();
      };
      const preset = presetMenu(
        'macro',
        'macro-' + (i + 1) + '-preset',
        'Macro ' + (i + 1) + ' presets',
        (p) => {
          m.name = p.name;
          m.targets = p.targets.slice(0, 4);
          renderAssign();
          syncMacro(i);
        },
        () => ({ name: m.name, targets: m.targets }),
      );
      assignMenus.push(preset);
      row.append(name, preset.menu);
      for (let t = 0; t < 4; t++) {
        const slot = m.targets[t] || { target: '', lo: 0, hi: 1 };
        const target = select('macro-' + (i + 1) + '-target-' + (t + 1), targetOptions, 'Macro ' + (i + 1) + ' target ' + (t + 1));
        target.value = slot.target;
        const lo = el('input'),
          hi = el('input'),
          curve = el('input');
        Object.assign(curve, {
          type: 'text',
          maxLength: CURVE_MAX,
          value: slot.curve || '',
          placeholder: 'x',
          spellcheck: false,
          className: 'perf-curve',
          title: 'Response curve in x (0 to 1), for example x*x, 1 - x, step(x, 0.5) or sin(x * pi). Empty is a straight line.',
        });
        curve.setAttribute('aria-label', 'Macro ' + (i + 1) + ' target ' + (t + 1) + ' curve');
        for (const [f, v, label] of [[lo, slot.lo, 'from'], [hi, slot.hi, 'to']]) {
          Object.assign(f, { type: 'number', min: 0, max: 100, step: 1, value: Math.round(v * 100) });
          f.setAttribute('aria-label', 'Macro ' + (i + 1) + ' target ' + (t + 1) + ' ' + label + ' percent');
        }
        const commit = () => {
          const list = [...m.targets];
          const text = curve.value.trim();
          if (text && text !== 'x') {
            try {
              compileCurve(text);
            } catch (error) {
              curve.setCustomValidity(error.message);
              curve.reportValidity();
              notify?.('Macro curve: ' + error.message);
              return;
            }
          }
          curve.setCustomValidity('');
          if (!target.value) list.splice(t, 1);
          else
            list[t] = {
              target: target.value,
              lo: Math.min(1, Math.max(0, (lo.valueAsNumber || 0) / 100)),
              hi: Math.min(1, Math.max(0, (Number.isFinite(hi.valueAsNumber) ? hi.valueAsNumber : 100) / 100)),
              ...(cleanCurve(text) ? { curve: cleanCurve(text) } : {}),
            };
          m.targets = list.filter(Boolean);
          save();
          renderAssign();
          syncMacro(i);
        };
        target.onchange = lo.onchange = hi.onchange = curve.onchange = commit;
        const group = el('span', 'perf-assign-target');
        group.append(target, lo, el('span', null, '→'), hi, el('span', null, '%'), curve);
        row.append(group);
        if (!m.targets[t]) break;
      }
      return row;
    });
    assignBody.replaceChildren(
      el(
        'p',
        'perf-hint',
        'Each macro can drive four targets. Set the range it sweeps as a percentage of the target, or start from a preset. The last box is an optional response curve in x: x*x eases in, 1 - x reverses, step(x, 0.5) switches half way.',
      ),
      ...rows,
    );
  }
  function applyMacro(m) {
    for (const t of m.targets) {
      const value = macroValue(t, m.value);
      if (t.target.startsWith('control.')) setControl(t.target.slice(8), value);
      else if (t.target === 'perf.crossfader') setCrossfader(value);
      else settings.set(t.target, value);
    }
  }
  function syncMacro(i) {
    const m = store.macros[i],
      { r, name, out, box } = macroInputs[i];
    r.value = m.value;
    paint(r, m.value);
    name.textContent = m.name;
    r.setAttribute('aria-label', m.name);
    out.textContent = Math.round(m.value * 100);
    box.title = m.targets.length
      ? m.name + ' → ' + m.targets.map((t) => TARGET.get(t.target).label).join(', ')
      : m.name + ' (not assigned: open Assign macros)';
    box.classList.toggle('unassigned', !m.targets.length);
    if (i === 0) dot.style.left = Math.round(m.value * 1000) / 10 + '%';
    if (i === 1) dot.style.bottom = Math.round(m.value * 1000) / 10 + '%';
  }
  function setMacro(i, value) {
    const m = store.macros[i];
    if (!m || !Number.isFinite(value)) return false;
    m.value = Math.min(1, Math.max(0, value));
    applyMacro(m);
    syncMacro(i);
    invalidate();
    save();
    return true;
  }

  // A/B decks
  const abCard = el('div', 'perf-card perf-ab');
  abCard.append(el('h3', null, 'A/B decks'));
  const deckA = el('div', 'perf-deck');
  const aName = el('strong');
  deckA.append(el('span', null, 'A · live'), aName);
  const deckB = el('div', 'perf-deck');
  const bSelect = select('deck-b', [['', 'Choose a scene…']], 'Deck B scene');
  deckB.append(el('span', null, 'B · cued'), bSelect);
  const fader = range('crossfader', 0, 1, 0.005, 'A/B crossfader');
  fader.className = 'perf-fader';
  const abButtons = el('div', 'perf-row');
  const autoBtn = btn('xfade-auto', 'Auto crossfade to the other deck', 'Auto');
  const takeBtn = btn('xfade-take', 'Take deck B live and reset the fader', 'Take B');
  const cueLive = btn('xfade-copy', 'Load the live scene into deck B', 'A → B');
  const previewBtn = btn('deck-b-preview-toggle', 'Show deck B in a preview monitor before it goes live', 'Preview');
  abButtons.append(autoBtn, takeBtn, cueLive, previewBtn);
  // A small monitor of the cued deck, so a look can be checked before it is faded up.
  const previewB = el('canvas', 'perf-preview');
  previewB.id = 'deck-b-preview';
  previewB.setAttribute('role', 'img');
  previewB.setAttribute('aria-label', 'Deck B preview');
  // Deck B's own controls, so the cued look can be shaped before it goes live.
  const bControls = el('div', 'perf-deck-controls');
  const bInputs = {};
  for (const [key, label] of [['intensity', 'Intensity'], ['scale', 'Scale'], ['motion', 'Motion'], ['hue', 'Hue']]) {
    const box = el('label', 'perf-mini');
    const r = range('deck-b-' + key, 0, 1, 0.01, 'Deck B ' + label.toLowerCase());
    box.append(el('span', null, label), r);
    r.addEventListener('input', () => {
      store.controlsB[key] = r.valueAsNumber;
      paint(r, r.valueAsNumber);
      if (bDeck) bDeck.controls = { ...store.controlsB };
      save();
      invalidate();
    });
    r.dataset.reset = 'dblclick';
    r.addEventListener('dblclick', () => {
      store.controlsB[key] = DECK_DEFAULTS[key];
      syncBControls();
      if (bDeck) bDeck.controls = { ...store.controlsB };
      save();
    });
    bInputs[key] = r;
    bControls.append(box);
  }
  function syncBControls() {
    for (const [key, r] of Object.entries(bInputs)) {
      r.value = store.controlsB[key];
      paint(r, store.controlsB[key]);
    }
  }
  const faderRow = el('div', 'perf-xfade');
  faderRow.append(el('span', null, 'A'), fader, el('span', null, 'B'));
  abCard.append(deckA, faderRow, deckB, previewB, bControls, abButtons);
  on(previewBtn, 'click', () => {
    store.previewB = !store.previewB;
    syncAB();
    save();
    invalidate();
  });
  grid.append(abCard);
  function fillScenes() {
    const keep = store.sceneB;
    const list = catalog();
    bSelect.replaceChildren(
      new Option('Choose a scene…', ''),
      ...list.map((s) => new Option(s.name + ' · ' + s.family, s.id)),
    );
    if (keep && !list.some((s) => s.id === keep)) bSelect.append(new Option(sceneName(keep) || keep, keep));
    bSelect.value = keep;
  }
  on(bSelect, 'focus', fillScenes);
  on(bSelect, 'pointerdown', fillScenes);
  on(bSelect, 'change', () => {
    store.sceneB = bSelect.value;
    syncAB();
    disposeB();
    save();
    invalidate();
  });
  on(fader, 'input', () => {
    autoXfade = null;
    setCrossfader(fader.valueAsNumber);
  });
  on(autoBtn, 'click', () => {
    if (!store.sceneB) return notify('Choose a scene for deck B first.');
    const from = store.crossfader;
    autoXfade = { from, to: from < 0.5 ? 1 : 0, start: performance.now(), seconds: settings.get('xfade.seconds') };
  });
  on(takeBtn, 'click', takeB);
  on(cueLive, 'click', () => {
    store.sceneB = currentScene();
    fillScenes();
    disposeB();
    save();
  });
  let bDeck = null,
    bLost = -Infinity,
    bIdle = 0,
    autoXfade = null,
    warnedB = false;
  function setCrossfader(x) {
    store.crossfader = Math.min(1, Math.max(0, x));
    if (store.crossfader > 0 && !store.sceneB && !warnedB) {
      warnedB = true;
      notify('Choose a scene for deck B to crossfade into.');
    }
    syncAB();
    save();
    invalidate();
  }
  function stepAuto(now) {
    if (!autoXfade) return;
    const p = autoXfade.seconds ? Math.min(1, (now - autoXfade.start) / (autoXfade.seconds * 1000)) : 1;
    store.crossfader = autoXfade.from + (autoXfade.to - autoXfade.from) * p;
    syncAB();
    if (p >= 1) {
      const then = autoXfade.then;
      autoXfade = null;
      save();
      if (then === 'take') promoteB();
    }
  }
  // Take B finishes the crossfade first, then hands the running deck B to the
  // program, so the look carries on without a cut or a restart.
  function takeB() {
    if (!store.sceneB) return notify('Choose a scene for deck B first.');
    const x = store.crossfader;
    const seconds = settings.get('xfade.seconds') * (1 - x);
    if (x < 0.999 && seconds > 0.05) {
      autoXfade = { from: x, to: 1, start: performance.now(), seconds, then: 'take' };
      invalidate();
      return;
    }
    promoteB();
  }
  function promoteB() {
    const next = store.sceneB,
      previous = currentScene(),
      previousControls = currentControls(),
      controls = { ...store.controlsB };
    let deck = bDeck;
    bDeck = null;
    try {
      takeScene(next, deck, controls);
    } catch (e) {
      deck?.dispose();
      return notify(e.message);
    }
    store.sceneB = previous;
    store.controlsB = { ...DECK_DEFAULTS, ...previousControls };
    autoXfade = null;
    fillScenes();
    syncBControls();
    setCrossfader(0);
  }
  function disposeB() {
    bDeck?.dispose();
    bDeck = null;
  }
  function syncAB() {
    fader.value = store.crossfader;
    paint(fader, store.crossfader);
    const name = sceneName(currentScene());
    if (aName.textContent !== name) aName.textContent = name;
    autoBtn.setAttribute('aria-pressed', String(!!autoXfade));
    previewBtn.setAttribute('aria-pressed', String(store.previewB));
    previewB.hidden = !(store.previewB && store.sceneB);
  }
  // Draws deck B over the program at the crossfader level (plus any LFO on it),
  // and into the preview monitor while that is on. A blacked-out program still
  // updates the preview, so the next look can be checked in the dark.
  let previewAge = 0;
  function compositeB(time, audio, frozen, now, black = false) {
    const x = black ? 0 : applyOffset('perf.crossfader', store.crossfader, mods.get('perf.crossfader') || 0);
    const previewing = store.previewB && !!store.sceneB && !previewB.hidden;
    if ((x <= 0 && !previewing) || !store.sceneB) {
      if (bDeck && now - bIdle > 3000) disposeB();
      return;
    }
    bIdle = now;
    if (bDeck && (bDeck.canvas.width !== program.width || bDeck.canvas.height !== program.height)) disposeB();
    // The browser took its graphics away: build it again, at most once a second.
    if (bDeck?.glOwner?.lost && now - bLost > 1000) {
      bLost = now;
      disposeB();
    }
    if (!bDeck) {
      try {
        bDeck = makeDeck(store.sceneB, store.controlsB);
      } catch (e) {
        store.sceneB = '';
        fillScenes();
        notify('Deck B could not load that scene. ' + e.message);
        return;
      }
    }
    if (!frozen) bDeck.render(time, audio);
    if (previewing && now - previewAge > 40) {
      previewAge = now;
      const w = previewB.clientWidth || 320,
        h = Math.round((w * program.height) / program.width);
      if (previewB.width !== w || previewB.height !== h) Object.assign(previewB, { width: w, height: h });
      previewB.getContext('2d').drawImage(bDeck.canvas, 0, 0, w, h);
    }
    const level = crossfadeLevel(x, settings.get('xfade.curve'), settings.get('xfade.deadZone'));
    if (level <= 0) return;
    const ctx = program.getContext('2d');
    ctx.save();
    ctx.globalAlpha = level;
    ctx.globalCompositeOperation = settings.get('xfade.blend') || 'source-over';
    ctx.drawImage(bDeck.canvas, 0, 0, program.width, program.height);
    ctx.restore();
  }

  // LFOs
  const lfoCard = el('div', 'perf-card perf-lfos');
  const lfoHead = el('div', 'perf-row'),
    lfoAdd = btn('lfo-add', 'Add an LFO, up to ' + LFO_LIMIT, 'Add an LFO', 'text-button'),
    lfoLess = btn('lfo-remove', 'Remove the last LFO', 'Remove the last', 'text-button');
  lfoHead.append(el('h3', null, 'LFOs'), lfoAdd, lfoLess);
  lfoCard.append(lfoHead);
  const byOptions = () => [['', 'All of it, always'], ...MOD_SOURCES.filter(([id]) => !id.startsWith('lfo:') || Number(id.slice(4)) <= store.lfos.length)];
  function lfoRow(lfo, i) {
    const n = i + 1;
    const row = el('div', 'perf-lfo');
    const enable = el('input');
    Object.assign(enable, { type: 'checkbox', id: 'lfo-' + n + '-on', checked: lfo.on });
    enable.setAttribute('aria-label', 'LFO ' + n + ' on');
    const target = select('lfo-' + n + '-target', TARGETS.map(([id, label]) => [id, label]), 'LFO ' + n + ' target');
    const shape = select('lfo-' + n + '-shape', SHAPES, 'LFO ' + n + ' shape');
    const sync = select('lfo-' + n + '-sync', SYNCS, 'LFO ' + n + ' timing');
    const rate = range('lfo-' + n + '-rate', 0.01, 4, 0.01, 'LFO ' + n + ' rate in hertz');
    const depth = range('lfo-' + n + '-depth', 0, 1, 0.01, 'LFO ' + n + ' depth');
    const meter = el('canvas', 'perf-lfo-meter');
    meter.width = 48;
    meter.height = 16;
    const rateOut = el('output');
    const head = el('div', 'perf-row');
    const body = el('div', 'perf-row perf-lfo-body');
    const rateBox = el('label', 'perf-param'),
      depthBox = el('label', 'perf-param');
    rateBox.append(el('span', null, 'Rate'), rate, rateOut);
    depthBox.append(el('span', null, 'Depth'), depth);
    const { menu: preset, dispose } = presetMenu(
      'lfo',
      'lfo-' + n + '-preset',
      'LFO ' + n + ' presets',
      (settings) => {
        for (const k of ['phase', 'run', 'by']) delete lfo[k];
        Object.assign(lfo, settings);
        syncLfo(i);
        invalidate();
      },
      () => ({ ...lfo }),
    );
    const run = select('lfo-' + n + '-run', RUNS, 'LFO ' + n + ' runs'),
      by = select('lfo-' + n + '-by', byOptions(), 'What sets how much of LFO ' + n + ' is used'),
      phase = range('lfo-' + n + '-phase', 0, 1, 0.01, 'LFO ' + n + ' start point');
    const more = el('details', 'perf-lfo-more'),
      moreRow = el('div', 'perf-row perf-lfo-body'),
      byBox = el('label', 'perf-param'),
      phaseBox = el('label', 'perf-param');
    byBox.append(el('span', null, 'Depth follows'), by);
    phaseBox.append(el('span', null, 'Starts at'), phase);
    moreRow.append(run, phaseBox, byBox);
    more.append(el('summary', null, 'More'), moreRow);
    more.open = !!(lfo.run || lfo.by || lfo.phase);
    head.append(enable, el('span', 'perf-lfo-name', 'LFO ' + n), target, preset, meter);
    body.append(shape, sync, rateBox, depthBox);
    row.append(head, body, more);
    lfoCard.append(row);
    const commit = () => {
      Object.assign(lfo, {
        on: enable.checked,
        target: target.value,
        shape: shape.value,
        sync: sync.value,
        rate: rate.valueAsNumber,
        depth: depth.valueAsNumber,
      });
      // Kept only when they say something, so shows and rigs read as before.
      for (const [k, v] of [['phase', phase.valueAsNumber], ['run', run.value === 'free' ? '' : run.value], ['by', by.value]])
        if (v) lfo[k] = v;
        else delete lfo[k];
      syncLfo(i);
      save();
      invalidate();
    };
    for (const c of [enable, target, shape, sync, run, by]) c.addEventListener('change', commit);
    for (const c of [rate, depth, phase]) c.addEventListener('input', commit);
    return { enable, target, shape, sync, rate, depth, run, by, phase, rateOut, meter, row, dispose };
  }
  const lfoRows = store.lfos.map(lfoRow);
  grid.append(lfoCard);
  function fitLfos(count) {
    while (store.lfos.length < count) {
      store.lfos.push(defaultLfo());
      lfoRows.push(lfoRow(store.lfos.at(-1), store.lfos.length - 1));
    }
    while (store.lfos.length > count) {
      const gone = lfoRows.pop();
      store.lfos.pop();
      gone.dispose();
      gone.row.remove();
      played.levels.length = played.struck.length = store.lfos.length;
    }
    store.lfos.forEach((_, i) => {
      lfoRows[i].by.replaceChildren(...byOptions().map(([v, l]) => new Option(l, v)));
      syncLfo(i);
    });
  }
  on(lfoAdd, 'click', () => {
    if (store.lfos.length >= LFO_LIMIT) return;
    fitLfos(store.lfos.length + 1);
    save();
    lfoRows.at(-1).enable.focus();
  });
  on(lfoLess, 'click', () => {
    if (store.lfos.length <= LFO_COUNT) return;
    fitLfos(store.lfos.length - 1);
    save();
    invalidate();
  });
  function syncLfo(i) {
    const lfo = store.lfos[i],
      r = lfoRows[i];
    r.enable.checked = lfo.on;
    r.target.value = lfo.target;
    r.shape.value = lfo.shape;
    r.sync.value = lfo.sync;
    r.rate.value = lfo.rate;
    r.depth.value = lfo.depth;
    paint(r.rate, lfo.rate / 4);
    paint(r.depth, lfo.depth);
    const audio = isAudioShape(lfo.shape);
    r.rate.disabled = audio || lfo.sync !== '0';
    r.sync.disabled = r.run.disabled = r.phase.disabled = audio;
    r.run.value = lfo.run || 'free';
    r.by.value = lfo.by || '';
    r.phase.value = lfo.phase || 0;
    paint(r.phase, lfo.phase || 0);
    lfoAdd.disabled = store.lfos.length >= LFO_LIMIT;
    lfoLess.disabled = store.lfos.length <= LFO_COUNT;
    r.rateOut.textContent = audio ? (lfo.shape.startsWith('follow-') ? (/^follow-(picture|motion)$/.test(lfo.shape) ? 'picture' : lfo.shape.startsWith('follow-play') ? 'hand' : lfo.shape === 'follow-breath' ? 'breath' : 'phone') : 'audio') : lfo.sync === '0' ? lfo.rate.toFixed(2) + ' Hz' : 'synced';
    r.row.classList.toggle('active', lfo.on);
  }
  let meterAge = 0,
    lightsAge = 0;
  function drawMeters(now) {
    store.lfos.forEach((lfo, i) => {
      const ctx = lfoRows[i].meter.getContext('2d');
      ctx.clearRect(0, 0, 48, 16);
      if (!lfo.on) return;
      const t = TARGET.get(lfo.target);
      const offset = mods.get(lfo.target) || 0,
        span = t.max - t.min || 1;
      // Audio offsets only push up, so their meter runs from the left edge.
      const x = isAudioShape(lfo.shape)
        ? 4 + Math.min(1, Math.max(0, offset / span)) * 40
        : 24 + Math.max(-1, Math.min(1, offset / (span / 2))) * 22;
      const theme = getComputedStyle(document.documentElement);
      ctx.fillStyle = theme.getPropertyValue('--line') || '#41473e';
      ctx.fillRect(2, 7, 44, 2);
      ctx.fillStyle = theme.getPropertyValue('--accent') || '#e8ba7c';
      ctx.fillRect(Math.round(x) - 2, 3, 4, 10);
    });
  }

  // Strobe
  const strobeCard = el('div', 'perf-card perf-strobe');
  strobeCard.append(el('h3', null, 'Strobe'));
  const strobeBtn = btn('strobe-toggle', 'Strobe on or off', 'Strobe');
  const holdBtn = btn('strobe-hold', 'Strobe while held', 'Hold');
  holdBtn.dataset.momentary = 'true';
  const strobeRateInput = range('strobe-rate', 0.5, 20, 0.5, 'Strobe rate');
  const rateOut = el('output');
  const style = select('strobe-style', [['white', 'White'], ['black', 'Black gaps'], ['color', 'Colour'], ['invert', 'Invert']], 'Strobe style');
  const limiter = el('p', 'perf-hint');
  const row1 = el('div', 'perf-row');
  row1.append(strobeBtn, holdBtn, style);
  const row2 = el('div', 'perf-row');
  row2.append(el('span', null, 'Rate'), strobeRateInput, rateOut);
  // Flash check: measures the running scene for 10 seconds, before softening.
  const checkBtn = el('button', 'secondary', 'Check scene for flashes');
  checkBtn.type = 'button';
  checkBtn.id = 'flash-check';
  checkBtn.title = 'Measures the program for 10 seconds and marks the scene in the library if it flashes more than allowed';
  const checkOut = el('p', 'perf-hint');
  checkOut.id = 'flash-check-result';
  checkOut.setAttribute('role', 'status');
  checkBtn.onclick = async () => {
    const id = currentScene();
    checkBtn.disabled = true;
    checkBtn.textContent = 'Checking for 10 s…';
    try {
      const r = await scanProgram(10);
      flashScans?.set('scene:' + id, r);
      const text = (sceneName(id) || 'This scene') + ': ' + flashVerdict(r, values()['safety.maxFlashes']);
      checkOut.textContent = text;
      notify(text);
    } finally {
      checkBtn.disabled = false;
      checkBtn.textContent = 'Check scene for flashes';
    }
  };
  const row3 = el('div', 'perf-row');
  row3.append(checkBtn);
  strobeCard.append(row1, row2, limiter, row3, checkOut);
  grid.append(strobeCard);
  let strobeOn = false,
    holding = false;
  on(strobeBtn, 'click', () => setStrobe(!strobeOn));
  const hold = (down) => {
    holding = down;
    syncStrobe();
    invalidate();
  };
  on(holdBtn, 'pointerdown', (e) => {
    if (document.documentElement.classList.contains('learning')) return;
    holdBtn.setPointerCapture?.(e.pointerId);
    hold(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) on(holdBtn, type, () => hold(false));
  on(holdBtn, 'keydown', (e) => {
    if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat) hold(true);
  });
  on(holdBtn, 'keyup', () => hold(false));
  on(holdBtn, 'blur', () => holding && hold(false));
  on(strobeRateInput, 'input', () => settings.set('strobe.rate', strobeRateInput.valueAsNumber));
  on(style, 'change', () => settings.set('strobe.mode', style.value));
  function setStrobe(value) {
    strobeOn = value;
    syncStrobe();
    invalidate();
  }
  function syncStrobe() {
    const v = settings.values();
    strobeBtn.setAttribute('aria-pressed', String(strobeOn));
    holdBtn.setAttribute('aria-pressed', String(holding));
    strobeRateInput.value = v['strobe.rate'];
    paint(strobeRateInput, (v['strobe.rate'] - 0.5) / 19.5);
    style.value = v['strobe.mode'];
    const hz = strobeRate(v, v['tempo.bpm']);
    rateOut.textContent = (Math.round(hz * 10) / 10) + ' Hz';
    limiter.textContent = v['safety.limiter']
      ? 'Flash limiter on · at most ' + v['safety.maxFlashes'] + ' flashes per second, including flashing areas and red. An aid, not a guarantee.'
      : 'Flash limiter is off. Fast strobes can trigger seizures in people with photosensitive epilepsy.';
    limiter.classList.toggle('warn', !v['safety.limiter']);
  }
  const strobePhase = createPhase();
  function strobe(now) {
    const v = values(),
      phase = strobePhase(now / 1000, strobeRate(v, v['tempo.bpm']));
    if (!strobeOn && !holding) return;
    if (!strobeLit(phase, 1, v['strobe.duty'])) return;
    const ctx = program.getContext('2d');
    ctx.save();
    const mode = v['strobe.mode'];
    if (mode === 'invert') {
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#fff';
    } else ctx.fillStyle = mode === 'black' ? '#000' : mode === 'color' ? v['strobe.color'] : '#fff';
    ctx.fillRect(0, 0, program.width, program.height);
    ctx.restore();
  }

  // Flash limiter: samples the finished frame and blends toward the last shown
  // frame when a brightness swing would exceed the allowed flash rate.
  const guard = createFlashGuard();
  const probe = document.createElement('canvas');
  probe.width = 32;
  probe.height = 18;
  // The browser scales on the graphics card and reads back only 32 × 18 pixels. Left
  // unset, willReadFrequently lets Chrome take this canvas off the card after a few
  // reads, and each one then fetches the whole program: 50 ms instead of 5 at 3840 × 1080.
  const probeCtx = probe.getContext('2d', { willReadFrequently: false });
  const held = document.createElement('canvas');
  const heldCtx = held.getContext('2d', { alpha: false });
  let limited = 0;
  // 32 x 18 cells: enough to see a flashing quarter of the picture and red.
  // Reading back is slow, so one picture is read once, however many checks look at it.
  let read = null;
  function cells() {
    if (read) return read;
    probeCtx.drawImage(program, 0, 0, 32, 18);
    return (read = frameCells(probeCtx.getImageData(0, 0, 32, 18).data));
  }
  let lastProbe = -Infinity,
    heldFresh = false;
  // A flash check measures the program as it is, before any softening.
  let scan = null;
  function scanProgram(seconds = 10) {
    if (scan) return scan.promise;
    const meter = createFlashMeter({ threshold: values()['safety.threshold'] });
    let resolve;
    const promise = new Promise((r) => (resolve = r));
    const mine = { meter, until: performance.now() + seconds * 1000, resolve, promise };
    scan = mine;
    // A paused studio draws no frames: finish on time anyway.
    setTimeout(() => {
      if (scan !== mine) return;
      scan = null;
      resolve(meter.result(values()['safety.maxFlashes']));
    }, seconds * 1000 + 1500);
    return promise;
  }
  // Picture follow: LFOs and bindings can follow the program's brightness or
  // motion. Sampled about 15 times a second, only while something uses it.
  let lookAt = -Infinity,
    lastLum = null,
    seen = null;
  const usesPicture = () =>
    store.lfos.some((l) => l.on && /^follow-(picture|motion)$/.test(l.shape)) ||
    store.lfos.some((l) => l.on && (l.by === 'audio:picture' || l.by === 'audio:motion')) ||
    store.bindings?.some((b) => b.source === 'audio:picture' || b.source === 'audio:motion');
  function lookAtPicture(black, now) {
    if (now - lookAt < 66) return;
    lookAt = now;
    if (!usesPicture()) {
      lastLum = seen = null;
      return;
    }
    const lum = black ? new Float32Array(32 * 18) : cells().lum;
    seen = pictureStats(lum, lastLum);
    lastLum = lum;
    heard = { ...(heard || {}), ...seen };
  }
  // Phone sensors (tilt, compass, touch pad), 0..1, held at their last value.
  let phone = null;
  const SENSOR_NAMES = new Set(['tiltX', 'tiltY', 'compass', 'padX', 'padY', ...PLAY_SOURCES.map(([k]) => k)]);
  function sense(values) {
    const next = { ...(phone || {}) };
    for (const [k, v] of Object.entries(values || {}))
      if (SENSOR_NAMES.has(k) && typeof v === 'number' && Number.isFinite(v)) next[k] = Math.min(1, Math.max(0, v));
    phone = next;
    heard = { ...(heard || {}), ...phone };
  }
  function limit(black, now) {
    read = null;
    lookAtPicture(black, now);
    const v = values();
    if (scan) {
      if (!black) scan.meter.add(cells(), now);
      if (now >= scan.until) {
        const done = scan;
        scan = null;
        done.resolve(done.meter.result(v['safety.maxFlashes']));
      }
    }
    if (!v['safety.limiter']) return;
    const { width, height } = program;
    if (held.width !== width || held.height !== height) {
      held.width = width;
      held.height = height;
      heldFresh = false;
      guard.reset();
    }
    if (black) {
      // Blackout is never softened: the screen goes dark at once.
      guard.dark();
      heldCtx.fillStyle = '#000';
      heldCtx.fillRect(0, 0, width, height);
      heldFresh = true;
      return;
    }
    const max = v['safety.maxFlashes'];
    const armed = strobeOn || holding || guard.armed(now, max);
    // Reading pixels back stalls the graphics pipeline, so sample at about 30 Hz
    // until flashing starts, then every frame. 30 Hz still sees every swing of a
    // flash pattern fast enough to matter (3 per second).
    if (!armed && now - lastProbe < 32) return;
    lastProbe = now;
    const k = guard.check(cells(), now, { maxFlashes: max, threshold: v['safety.threshold'] });
    const ctx = program.getContext('2d');
    if (k < 1 && heldFresh) {
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.drawImage(held, 0, 0);
      ctx.restore();
      showBadge(guard.lastKind);
      if (now - limited > 4000) {
        limited = now;
        limitNote.hidden = false;
        setTimeout(() => (limitNote.hidden = true), 2500);
      }
    }
    // The full-frame copy is only needed while the limiter may engage.
    if (armed || k < 1) {
      heldCtx.drawImage(program, 0, 0);
      heldFresh = true;
    } else heldFresh = false;
  }
  const limitNote = el('p', 'perf-hint perf-limiting', 'Flash limiter is softening rapid flashes.');
  limitNote.hidden = true;
  strobeCard.append(limitNote);
  // On the program monitor while the limiter is acting, with the kind of flash.
  const badge = el('span', 'flash-badge');
  badge.id = 'flash-badge';
  badge.setAttribute('role', 'status');
  badge.hidden = true;
  badgeHost?.append(badge);
  let badgeTimer = 0;
  const KIND_TEXT = { general: 'bright flashes', area: 'flashing area', red: 'red flashes' };
  function showBadge(kind) {
    badge.textContent = 'Flash limiter: ' + (KIND_TEXT[kind] || 'flashes');
    badge.dataset.kind = kind || '';
    badge.hidden = false;
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => (badge.hidden = true), 1500);
  }

  // ── Snapshots ─────────────────────────────────────────────────────────
  // Eight slots that store and recall macro positions, LFO switches, the
  // crossfader and deck B. Press Store, then a slot; press a slot to recall it.
  const snapCard = el('div', 'perf-card perf-snapshots');
  const snapHead = el('div', 'perf-row');
  snapHead.append(el('h3', null, 'Snapshots'));
  const storeBtn = btn('snap-store', 'Store the current performance in the next slot you press', 'Store');
  storeBtn.setAttribute('aria-pressed', 'false');
  snapHead.append(storeBtn);
  const snapRow = el('div', 'perf-snap-row');
  let storing = false;
  const snapButtons = store.snapshots.map((_, i) => {
    const b = btn('snap-' + (i + 1), 'Snapshot ' + (i + 1), String(i + 1));
    b.addEventListener('click', () => (storing ? storeSnapshot(i) : recallSnapshot(i)));
    snapRow.append(b);
    return b;
  });
  snapCard.append(snapHead, snapRow, el('p', 'perf-hint', 'Store, then press a slot. Press a slot to recall it.'));
  grid.append(snapCard);
  on(storeBtn, 'click', () => {
    storing = !storing;
    syncSnapshots();
  });
  function storeSnapshot(i) {
    store.snapshots[i] = takeSnapshot(store, 'Snapshot ' + (i + 1));
    storing = false;
    save();
    syncSnapshots();
    notify('Stored snapshot ' + (i + 1) + '.');
  }
  function recallSnapshot(i) {
    const snap = store.snapshots[i];
    if (!snap) return notify('Snapshot ' + (i + 1) + ' is empty. Press Store, then this slot.');
    store.macros.forEach((m, k) => {
      m.value = snap.macros[k];
      applyMacro(m);
      syncMacro(k);
    });
    store.lfos.forEach((l, k) => {
      // One added since the snapshot was taken stays as it is.
      if (snap.lfos[k]) Object.assign(l, snap.lfos[k]);
      syncLfo(k);
    });
    if (snap.sceneB !== store.sceneB) {
      store.sceneB = snap.sceneB;
      disposeB();
      fillScenes();
    }
    store.controlsB = { ...snap.controlsB };
    if (bDeck) bDeck.controls = { ...store.controlsB };
    syncBControls();
    autoXfade = null;
    setCrossfader(snap.crossfader);
    syncSnapshots(i);
    notify('Recalled snapshot ' + (i + 1) + '.');
  }
  let lastRecalled = -1;
  function syncSnapshots(recalled) {
    if (recalled !== undefined) lastRecalled = recalled;
    storeBtn.setAttribute('aria-pressed', String(storing));
    snapCard.classList.toggle('storing', storing);
    snapButtons.forEach((b, i) => {
      const filled = !!store.snapshots[i];
      b.classList.toggle('filled', filled);
      b.setAttribute('aria-pressed', String(i === lastRecalled));
      b.title = (storing ? 'Store in slot ' : filled ? 'Recall snapshot ' : 'Empty slot ') + (i + 1);
    });
  }

  // ── Moods ──────────────────────────────────────────────────────────
  // Record, move some controls, then press a slot: the slot keeps what moved and
  // the controls go back. Pressing a slot lays its values over whatever runs.
  const overCard = el('div', 'perf-card perf-moods');
  const overHead = el('div', 'perf-row');
  const recordBtn = btn('mood-record', 'Record the controls you move next into a mood', 'Record');
  recordBtn.setAttribute('aria-pressed', 'false');
  overHead.append(el('h3', null, 'Moods'), recordBtn);
  const overRow = el('div', 'perf-snap-row');
  const overHint = el('p', 'perf-hint');
  const overDetails = el('div', 'perf-mood-details');
  let recording = null, // the control values from before, and the scene they belong to
    shownMood = -1;
  const overButtons = store.moods.map((_, i) => {
    const b = btn('mood-' + (i + 1), 'Mood ' + (i + 1), String(i + 1));
    b.addEventListener('click', () => (recording ? keepMood(i) : toggleMood(i)));
    overRow.append(b);
    return b;
  });
  overCard.append(overHead, overRow, overHint, overDetails);
  grid.append(overCard);
  function controlValues() {
    const live = currentControls(),
      set = settings.values();
    return Object.fromEntries(TARGETS.filter(([id]) => canMood(id)).map(([id]) => [id, id.startsWith('control.') ? live[id.slice(8)] : set[id]]));
  }
  // Ends a recording: the controls go back, and what was moved is returned.
  function endRecording() {
    const { before, scene } = recording;
    recording = null;
    const moved = movedValues(before, controlValues());
    // Another scene brought its own controls: those were not moved by hand.
    if (scene !== currentScene()) for (const id of Object.keys(moved)) if (id.startsWith('control.')) delete moved[id];
    for (const id of Object.keys(moved)) {
      if (id.startsWith('control.')) setControl(id.slice(8), before[id]);
      else settings.set(id, before[id]);
    }
    return moved;
  }
  on(recordBtn, 'click', () => {
    if (recording) {
      endRecording();
      notify('Stopped recording. The controls are back where they were.');
    } else {
      recording = { before: controlValues(), scene: currentScene() };
      notify('Recording a mood. Move the controls you want in it, then press a slot.');
    }
    syncMoods();
  });
  function keepMood(i) {
    const values = endRecording();
    if (!Object.keys(values).length) notify('No control was moved, so nothing was recorded.');
    else {
      const old = store.moods[i];
      store.moods[i] = { name: old?.name || 'Mood ' + (i + 1), fade: old?.fade ?? 1, values };
      // On at once, so the picture stays as it was while recording.
      fades.set(i, true, { now: true });
      shownMood = i;
      save();
      notify('Recorded ' + store.moods[i].name + '. Press ' + (i + 1) + ' to take it off.');
    }
    syncMoods();
    invalidate();
  }
  const passing = new Map();
  /** Lays a mood over the cue for some seconds, by its number or its name. */
  function passMood(which, seconds) {
    const i = /^\d$/.test(which) ? which - 1 : store.moods.findIndex((o) => o?.name.toLowerCase() === which.toLowerCase());
    if (!store.moods[i]) return 'There is no mood ' + which + '.';
    clearTimeout(passing.get(i));
    // One that was laid over by hand stays.
    if (!fades.on[i] || passing.has(i))
      passing.set(i, setTimeout(() => {
        passing.delete(i);
        fades.set(i, false);
        syncMoods();
        invalidate();
      }, seconds * 1000));
    fades.set(i, true);
    syncMoods();
    invalidate();
    return '';
  }
  function toggleMood(i) {
    if (!store.moods[i]) return notify('Mood ' + (i + 1) + ' is empty. Press Record, move some controls, then press this slot.');
    clearTimeout(passing.get(i));
    passing.delete(i);
    fades.set(i, !fades.on[i]);
    shownMood = i;
    syncMoods();
    invalidate();
  }
  function syncMoods() {
    recordBtn.setAttribute('aria-pressed', String(!!recording));
    overCard.classList.toggle('storing', !!recording);
    overHint.textContent = recording
      ? 'Move the controls you want, then press a slot. Press Record again to stop without keeping it.'
      : 'Lays other control values over the running cue and takes them off again. The cue is not changed.';
    overButtons.forEach((b, i) => {
      const o = store.moods[i];
      b.classList.toggle('filled', !!o);
      b.setAttribute('aria-pressed', String(!!o && fades.on[i]));
      b.title = recording ? 'Keep in slot ' + (i + 1) : o ? (fades.on[i] ? 'Take off ' : 'Lay over ') + o.name : 'Empty slot ' + (i + 1);
    });
    const o = store.moods[shownMood];
    overDetails.hidden = !o || !!recording;
    if (overDetails.hidden) return overDetails.replaceChildren();
    const slot = shownMood;
    const name = el('input');
    Object.assign(name, { type: 'text', id: 'mood-name', maxLength: 24, value: o.name });
    name.setAttribute('aria-label', 'Mood name');
    name.onchange = () => {
      o.name = name.value.trim() || 'Mood ' + (slot + 1);
      save();
      syncMoods();
    };
    const fade = el('input');
    Object.assign(fade, { type: 'number', id: 'mood-fade', min: 0, max: MAX_MOOD_FADE, step: 0.1, value: o.fade });
    fade.onchange = () => {
      if (Number.isFinite(fade.valueAsNumber)) o.fade = Math.min(MAX_MOOD_FADE, Math.max(0, fade.valueAsNumber));
      save();
      syncMoods();
    };
    const fadeLabel = el('label', null, 'Fade s ');
    fadeLabel.append(fade);
    const clear = btn('mood-clear', 'Empty this slot', 'Clear', 'text-button');
    clear.onclick = () => {
      store.moods[slot] = null;
      fades.set(slot, false);
      save();
      syncMoods();
      invalidate();
    };
    const row = el('div', 'perf-row');
    row.append(name, fadeLabel, clear);
    const list = Object.entries(o.values).map(([id, v]) => TARGET.get(id).label + ' ' + Math.round(v * 100) / 100);
    overDetails.replaceChildren(row, el('p', 'perf-hint', list.join(' · ')));
  }

  // ── Learn ──────────────────────────────────────────────────────────────
  const mapCard = el('div', 'perf-card perf-mappings');
  const mapHead = el('div', 'perf-row');
  mapHead.append(el('h3', null, 'Mappings'));
  const clearBtn = btn('learn-clear', 'Remove every Learn mapping', 'Clear all', 'text-button');
  mapHead.append(clearBtn);
  const mapList = el('ul');
  const mapHint = el(
    'p',
    'perf-hint',
    'Press Learn, click any button, slider, switch or menu in the studio (including Settings), then move a MIDI control or press a key. Press Learn again or Esc to finish.',
  );
  // Link an audio band, LFO or the beat to any control: pick the source, then click the control.
  const linkRow = el('div', 'perf-row perf-link');
  const linkPick = el('select');
  linkPick.id = 'mod-source';
  linkPick.setAttribute('aria-label', 'Source to link');
  for (const [id, label] of MOD_SOURCES) linkPick.append(new Option(label, id));
  // Live data sources come and go with the show.
  const dataGroup = el('optgroup');
  dataGroup.label = 'Live data';
  function setDataNames(names) {
    const was = linkPick.value;
    dataGroup.replaceChildren(...names.map((n) => new Option(n, 'data:' + n)));
    if (names.length) linkPick.append(dataGroup);
    else dataGroup.remove();
    linkPick.value = was;
    if (!linkPick.value) linkPick.selectedIndex = 0;
  }
  // Pages: the same knobs for another set of controls (controller-pages.js).
  const pageRow = el('div', 'perf-row perf-pages'),
    pageButtons = el('div', 'perf-page-buttons'),
    pageAdd = btn('map-page-add', 'Add a page, so the same knobs and pads can drive other controls', 'Add a page', 'text-button'),
    pageEdit = el('div', 'perf-page-edit');
  pageButtons.setAttribute('role', 'group');
  pageButtons.setAttribute('aria-label', 'Controller pages');
  pageRow.append(el('span', null, 'Pages'), pageButtons, pageAdd, pageEdit);
  const linkBtn = btn('mod-link', 'Link this source to a control: click the control next', 'Link to a control…', 'text-button');
  linkRow.append(el('span', null, 'Drive a control from'), linkPick, linkBtn);
  mapCard.append(mapHead, mapHint, pageRow, linkRow, mapList);
  grid.append(mapCard);
  // Data Looper card: pick a length, press Record, then grab any slider and move it.
  const loopCard = el('div', 'perf-card perf-loops');
  const loopHead = el('div', 'perf-row');
  loopHead.append(el('h3', null, 'Data Looper'));
  const loopBars = el('select');
  loopBars.id = 'loop-bars';
  loopBars.setAttribute('aria-label', 'Loop length');
  for (const n of LOOP_BARS) loopBars.append(new Option(n + (n > 1 ? ' bars' : ' bar'), String(n)));
  loopBars.value = '2';
  const loopRec = btn('loop-record', 'Record a slider move and loop it on the bar', 'Record a move', 'text-button');
  loopRec.setAttribute('aria-pressed', 'false');
  loopHead.append(loopBars, loopRec);
  const loopHint = el('p', 'perf-hint', 'Press Record a move, then grab any slider in the studio and move it. The move repeats every loop, locked to the bar. Grab the slider again to stop its loop.');
  const loopList = el('ul');
  loopCard.append(loopHead, loopHint, loopList);
  grid.append(loopCard);
  let loopArmed = false;
  function armLoop(value) {
    loopArmed = value;
    loopRec.setAttribute('aria-pressed', String(value));
    loopRec.textContent = value ? 'Grab a slider…' : 'Record a move';
  }
  function renderLoops() {
    loopList.replaceChildren(
      ...store.loops.map((loop) => {
        const li = el('li', 'perf-map-row');
        const state = loop.state === 'recording' ? 'recording…' : loop.state === 'playing' ? 'looping' : 'stopped';
        const toggle = el('button', 'text-button', loop.state === 'playing' ? 'Stop' : 'Play');
        toggle.type = 'button';
        toggle.disabled = loop.state === 'recording';
        toggle.onclick = () => {
          loop.state = loop.state === 'playing' ? 'stopped' : 'playing';
          save();
          renderLoops();
        };
        const remove = el('button', 'icon-button');
        remove.type = 'button';
        remove.innerHTML = icon('trash');
        remove.title = remove.ariaLabel = 'Remove loop';
        remove.onclick = () => {
          store.loops = store.loops.filter((x) => x !== loop);
          save();
          renderLoops();
        };
        li.append(
          el('code', null, loop.bars + (loop.bars > 1 ? ' bars' : ' bar')),
          el('span', null, labelFor(loop.target) + ' · ' + state),
          toggle,
          remove,
        );
        return li;
      }),
    );
    loopCard.classList.toggle('empty', !store.loops.length);
  }
  on(loopRec, 'click', () => armLoop(!loopArmed));
  on(
    document,
    'pointerdown',
    (e) => {
      const node = e.target?.closest?.('input[type=range][id]');
      if (!node || node.closest('.perf-loops') || learning) return;
      if (loopArmed) {
        armLoop(false);
        store.loops = store.loops.filter((l) => l.target !== node.id);
        if (store.loops.length >= LOOP_COUNT) store.loops.shift();
        store.loops.push(startLoop(node.id, Number(loopBars.value), beatsNow(performance.now()), settings.values()['tempo.beatsPerBar'] || 4, positionOf(node)));
        save();
        renderLoops();
        notify('Recording ' + labelFor(node.id) + ' for ' + loopBars.selectedOptions[0].textContent + '. Move it now.');
        return;
      }
      // Grabbing a looping slider takes it back.
      const loop = store.loops.find((l) => l.target === node.id && l.state === 'playing');
      if (loop) {
        loop.state = 'stopped';
        save();
        renderLoops();
      }
    },
    true,
  );
  on(
    document,
    'input',
    (e) => {
      if (!e.isTrusted) return;
      const loop = store.loops.find((l) => l.state === 'recording' && l.target === e.target?.id);
      if (!loop) return;
      if (!recordMove(loop, beatsNow(performance.now()), positionOf(e.target))) {
        save();
        renderLoops();
      }
    },
    true,
  );
  let learning = false,
    pending = null,
    midi = null;
  const ccDown = new Map();
  const takeover = createTakeover(),
    edge = createEdge();
  // A continuous source (audio band, LFO, beat) waiting for a control to be clicked.
  let linkSource = '';
  const momentary = new Map([['strobe-hold', hold]]);
  function labelFor(target) {
    const node = document.getElementById(target);
    if (!node) return target + ' (not on this page)';
    const text =
      node.getAttribute('aria-label') ||
      node.labels?.[0]?.textContent ||
      node.title ||
      node.textContent ||
      target;
    return text.replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  // The per-mapping shaping: from–to range, invert, a response curve, pickup.
  function shapeEditor(b) {
    const box = el('div', 'perf-map-shape');
    const update = (patch) => {
      const i = store.bindings.indexOf(b);
      if (i < 0) return;
      const next = cleanBinding({ ...b, ...patch });
      for (const k of ['lo', 'hi', 'invert', 'curve', 'takeover', 'knob', 'turn', 'follow']) delete b[k];
      Object.assign(b, next);
      store.bindings[i] = b;
      takeover.release(b.source + '>' + b.target);
      save();
      const toggle = box.previousElementSibling?.querySelector('.perf-shape-toggle');
      if (toggle) toggle.textContent = isShaped(b) ? 'Shaped' : 'Shape';
    };
    const percent = (label, key, d) => {
      const input = el('input');
      input.type = 'number';
      input.min = 0;
      input.max = 100;
      input.step = 1;
      input.value = Math.round((b[key] ?? d) * 100);
      input.setAttribute('aria-label', label + ' (%)');
      input.onchange = () => update({ [key]: Math.min(100, Math.max(0, Number(input.value) || 0)) / 100 });
      const wrap = el('label', null, label + ' ');
      wrap.append(input, document.createTextNode('%'));
      return wrap;
    };
    const check = (label, on, set) => {
      const input = el('input');
      input.type = 'checkbox';
      input.checked = on;
      input.onchange = () => set(input.checked);
      const wrap = el('label');
      wrap.append(input, document.createTextNode(' ' + label));
      return wrap;
    };
    const curve = el('input');
    curve.type = 'text';
    curve.maxLength = CURVE_MAX;
    curve.placeholder = 'x';
    curve.value = b.curve || '';
    curve.setAttribute('aria-label', 'Response curve in x');
    curve.title = 'An expression in x from 0 to 1: x*x eases in, 1 - x reverses, step(x, 0.5) makes a switch.';
    curve.onchange = () => {
      try {
        if (curve.value.trim()) compileCurve(curve.value);
        curve.classList.remove('invalid');
        update({ curve: curve.value });
      } catch (e) {
        curve.classList.add('invalid');
        notify('Curve: ' + e.message);
      }
    };
    const curveWrap = el('label', null, 'Curve ');
    curveWrap.append(curve);
    box.append(percent('From', 'lo', 0), percent('To', 'hi', 1), check('Invert', !!b.invert, (v) => update({ invert: v })), curveWrap);
    if (canFollow(b.target)) box.append(check('Follow the chosen clip layer', !!b.follow, (v) => update({ follow: v })));
    if (b.source.startsWith('cc:')) {
      const pick = check('Pick up (no jump)', b.takeover === 'pickup', (v) => update({ takeover: v ? 'pickup' : 'jump' }));
      const knob = el('select', 'perf-knob');
      knob.setAttribute('aria-label', 'Knob type');
      knob.title = 'What the knob sends. The MIDI monitor shows it: an endless knob repeats 1 or 65 one way and 127, 65 or 63 the other.';
      const fine = Number(b.source.split(':')[2]) < 32;
      knob.append(...KNOBS.filter(([id]) => id !== 'fine' || fine).map(([id, label]) => new Option(label, id)));
      knob.value = b.knob || '';
      const turn = el('input');
      Object.assign(turn, { type: 'number', min: 0.1, max: 25, step: 0.1, value: b.turn ?? 1 });
      turn.setAttribute('aria-label', 'Each click moves the control by (%)');
      turn.onchange = () => update({ turn: Number(turn.value) || 1 });
      const knobWrap = el('label', null, 'Knob '),
        turnWrap = el('label', null, 'Each click ');
      knobWrap.append(knob);
      turnWrap.append(turn, document.createTextNode('%'));
      // Endless knobs have no position of their own: nothing to pick up, and no curve.
      const fit = () => {
        turnWrap.hidden = !isEndless(b);
        pick.hidden = curveWrap.hidden = isEndless(b);
      };
      knob.onchange = () => {
        update({ knob: knob.value });
        fit();
      };
      fit();
      box.append(pick, knobWrap, turnWrap);
    }
    return box;
  }
  const bindingListeners = new Set();
  // ── Controller pages ──
  const paged = () => store.pages.length > 0;
  const live = () => (paged() ? onPage(store.bindings, store.page) : store.bindings);
  // The control a mapping moves now: the one it was learned on, or the same one of the chosen clip layer.
  const targetOf = (b) => document.getElementById(b.follow && chosenLayer() ? onLayer(b.target, chosenLayer()) : b.target);
  // A knob stands where the last page left it, so on another page or layer it waits until it meets the control.
  const waits = (b) => b.takeover === 'pickup' || b.page || b.follow;
  function setPage(n) {
    if (!store.pages[n - 1] || n === store.page) return;
    letGo((b) => b.page === store.page);
    store.page = n;
    for (const b of store.bindings) takeover.release(b.source + '>' + b.target);
    save();
    renderMappings();
    syncLights();
  }
  function layerChosen() {
    for (const b of store.bindings) if (b.follow) takeover.release(b.source + '>' + b.target);
    if (store.bindings.some((b) => b.follow)) syncLights();
  }
  on(pageAdd, 'click', () => {
    // The first two pages come together: what is mapped already becomes the first.
    if (!paged()) {
      store.pages = cleanPages([{}, {}]);
      for (const b of store.bindings) if (!isContinuous(b.source)) b.page = 1;
      store.page = 1;
    } else if (store.pages.length < PAGE_LIMIT) store.pages = cleanPages([...store.pages, {}]);
    save();
    setPage(store.pages.length);
  });
  on(window, 'hashchange', () => {
    const n = pageFor(store.pages, location.hash.slice(1).split(/[/?]/)[0], store.page);
    if (n) setPage(n);
  });
  function renderPages() {
    pageButtons.replaceChildren(
      ...store.pages.map((p, i) => {
        const b = btn('map-page-' + (i + 1), 'Controller page ' + (i + 1) + ': ' + p.name, '', 'secondary perf-map-page');
        b.textContent = p.name;
        b.setAttribute('aria-pressed', String(store.page === i + 1));
        b.onclick = () => setPage(i + 1);
        return b;
      }),
    );
    pageAdd.hidden = store.pages.length >= PAGE_LIMIT;
    pageEdit.hidden = !paged();
    if (!paged()) return pageEdit.replaceChildren();
    const page = store.pages[store.page - 1],
      name = el('input'),
      opens = el('select'),
      remove = el('button', 'text-button', 'Remove page');
    Object.assign(name, { type: 'text', maxLength: 24, value: page.name, ariaLabel: 'Name of this controller page' });
    name.onchange = () => {
      page.name = name.value.trim() || 'Page ' + store.page;
      save();
      renderPages();
    };
    opens.append(...OPENS_WITH.map(([id, label]) => new Option(label, id)));
    opens.value = page.with;
    opens.setAttribute('aria-label', 'Studio page that brings up this controller page');
    opens.onchange = () => {
      page.with = opens.value;
      save();
    };
    remove.type = 'button';
    remove.onclick = () => {
      Object.assign(store, withoutPage(store.pages, store.bindings, store.page));
      // One page alone is no page.
      if (store.pages.length < 2) {
        store.pages = [];
        store.bindings = store.bindings.map((b) => cleanBinding({ ...b, page: 0 })).filter((b, i, all) => isContinuous(b.source) || all.findIndex((o) => o.source === b.source) === i);
      }
      store.page = Math.max(1, Math.min(store.page, store.pages.length));
      save();
      renderMappings();
    };
    const opensLabel = el('label', null, 'comes up with ');
    opensLabel.append(opens);
    pageEdit.replaceChildren(name, opensLabel, remove);
  }
  // Whether a mapping counts on one page or on all.
  function pagePick(b) {
    const pick = el('select', 'perf-map-where');
    pick.append(new Option('This page', '1'), new Option('Every page', '0'));
    pick.value = b.page ? '1' : '0';
    pick.setAttribute('aria-label', 'Pages for ' + describeSource(b.source));
    pick.onchange = () => {
      if (pick.value === '1') b.page = store.page;
      else {
        delete b.page;
        if (!isContinuous(b.source)) store.bindings = store.bindings.filter((x) => x === b || x.page || x.source !== b.source);
      }
      save();
      renderMappings();
    };
    return pick;
  }
  function renderMappings() {
    renderPages();
    mapList.replaceChildren(
      ...live().map((b) => {
        const li = el('li');
        const remove = el('button', 'icon-button');
        remove.type = 'button';
        remove.innerHTML = icon('trash');
        remove.title = remove.ariaLabel = 'Remove mapping';
        remove.onclick = () => {
          store.bindings = store.bindings.filter((x) => x !== b);
          save();
          renderMappings();
        };
        const shape = el('button', 'text-button perf-shape-toggle', isShaped(b) ? 'Shaped' : 'Shape');
        shape.type = 'button';
        shape.title = 'Range, invert, curve and pickup for this mapping';
        shape.setAttribute('aria-expanded', 'false');
        const body = shapeEditor(b);
        body.hidden = true;
        shape.onclick = () => {
          body.hidden = !body.hidden;
          shape.setAttribute('aria-expanded', String(!body.hidden));
        };
        const row = el('div', 'perf-map-row');
        row.append(el('code', null, describeSource(b.source)), el('span', null, labelFor(b.target)), ...(paged() ? [pagePick(b)] : []), shape, remove);
        li.append(row, body);
        return li;
      }),
    );
    mapCard.classList.toggle('empty', !store.bindings.length);
    for (const fn of bindingListeners) fn(live());
  }
  on(clearBtn, 'click', () => {
    store.bindings = [];
    save();
    renderMappings();
  });
  function setLearning(value) {
    learning = value;
    linkSource = '';
    document.documentElement.classList.toggle('learning', value);
    learnBtn.setAttribute('aria-pressed', String(value));
    learnBtn.textContent = value ? 'Done' : 'Learn';
    setPending(null);
    if (value) {
      connectMidi(true);
      notify('Learn: click a control, then move a MIDI knob or press a key.');
    }
  }
  function setPending(node) {
    pending?.classList.remove('learn-pending');
    pending = node;
    node?.classList.add('learn-pending');
  }
  on(learnBtn, 'click', () => setLearning(!learning));
  on(linkBtn, 'click', () => {
    if (!learning) setLearning(true);
    linkSource = linkPick.value;
    notify('Click the control that ' + describeSource(linkSource) + ' should drive.');
  });
  const learnable = (node) => {
    const hit = node?.closest?.(LEARNABLE);
    return hit && (!hit.closest(NOT_LEARNABLE) || hit.matches('.perf-map-page')) ? hit : null;
  };
  const block = (e) => {
    if (!learning) return;
    const hit = learnable(e.target);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type !== 'pointerdown') return;
    setPending(hit);
    if (linkSource) bind(linkSource);
  };
  for (const type of ['pointerdown', 'mousedown', 'click']) on(document, type, block, true);
  function bind(source) {
    if (!pending) return;
    const target = pending.id;
    // A knob or key drives one control; an audio band, LFO or beat can drive many.
    // The buttons that change the page work on every page.
    const page = paged() && !isContinuous(source) && !target.startsWith('map-page-') ? store.page : 0;
    store.bindings = store.bindings.filter((b) =>
      isContinuous(source) ? !(b.source === source && b.target === target) : b.source !== source || (b.page || 0) !== page,
    );
    store.bindings.push({ source, target, ...(page && { page }) });
    linkSource = '';
    save();
    renderMappings();
    let extra = '';
    if (!source.startsWith('key:') && !isContinuous(source)) {
      const removed = claimMidi(source, 'learn');
      if (removed.length) extra = ' It no longer drives ' + removed.join(', ') + '.';
    }
    if (source.startsWith('key:')) {
      const code = source.slice(4);
      const clash = ACTIONS.find(([id]) => settings.get('keys.' + id) === code);
      if (clash) extra = ' It now replaces the “' + clash[1] + '” shortcut.';
    }
    notify(describeSource(source) + ' → ' + labelFor(target) + '.' + extra);
    setPending(null);
  }
  function emit(node) {
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }
  // m: { kind: 'cc' | 'note' | 'key', value 0..127, exact 0..1 (14-bit knobs), pressed, rising }
  // b: the binding, for its range, invert, curve and pickup.
  function drive(node, m, b = {}) {
    if (node.disabled) return;
    if (m.kind === 'cc' && isEndless(b) && node.tagName !== 'BUTTON') return turnBy(node, knobSteps(b.knob, m.value), b);
    const x = m.exact ?? m.value / 127;
    const hold = momentary.get(node.id);
    if (hold) {
      if (m.kind !== 'cc' || m.rising || !m.pressed) hold(m.pressed);
      return;
    }
    if (node.tagName === 'BUTTON') {
      if (m.kind === 'cc' ? m.rising : m.pressed) node.click();
      return;
    }
    if (node.tagName === 'SELECT') {
      const n = node.options.length;
      if (!n) return;
      let index;
      if (m.kind === 'cc') index = Math.round(shapeInput(b, x) * (n - 1));
      else if (m.pressed) index = (node.selectedIndex + 1) % n;
      else return;
      if (!claim(m.kind === 'key' ? 'studio' : 'midi', node.id)) return;
      node.selectedIndex = index;
      emit(node);
      return;
    }
    if (node.type === 'checkbox') {
      if (m.kind === 'cc') {
        if (node.checked !== m.pressed) node.click();
      } else if (m.pressed) node.click();
      return;
    }
    const min = Number(node.min || 0),
      max = Number(node.max || 1);
    let value;
    if (m.kind === 'cc') {
      const position = shapeInput(b, x);
      if (waits(b)) {
        const current = max > min ? (Number(node.value) - min) / (max - min) : 0;
        if (!takeover.accept(b.source + '>' + b.target, position, current)) return;
      }
      value = min + (max - min) * position;
    } else if (!m.pressed) return;
    else if (m.kind === 'note') value = Number(node.value) >= max ? min : max;
    else {
      value = Number(node.value) + (max - min) / 10;
      if (value > max + 1e-9) value = min;
    }
    if (!claim(m.kind === 'key' ? 'studio' : 'midi', node.id)) return;
    node.value = value;
    emit(node);
  }
  const endless = createEndless();
  // An endless knob: moves a control from where it is, a menu by one choice, a switch on or off.
  function turnBy(node, steps, b) {
    if (!steps) return;
    const up = b.invert ? steps < 0 : steps > 0;
    if (node.type === 'checkbox') {
      if (node.checked !== up) node.click();
      return;
    }
    if (!claim('midi', node.id)) return;
    if (node.tagName === 'SELECT') {
      const to = Math.min(node.options.length - 1, Math.max(0, node.selectedIndex + (up ? 1 : -1)));
      if (to === node.selectedIndex) return;
      node.selectedIndex = to;
    } else {
      const min = Number(node.min || 0),
        max = Number(node.max || 1);
      if (!(max > min)) return;
      const key = b.source + '>' + b.target,
        place = () => (Number(node.value) - min) / (max - min);
      node.value = min + (max - min) * endless.turn(key, b, steps, place());
      endless.landed(key, place());
    }
    emit(node);
  }
  // Audio bands, LFOs and the beat drive their controls about 30 times a second.
  function beatsNow(now) {
    const info = beatInfo?.();
    return Number.isFinite(info?.beats) ? info.beats : ((now / 1000) * bpm()) / 60;
  }
  function driveContinuous(now) {
    if (store.loops.length) driveLoops(now);
    let ctx = null;
    for (const b of live()) {
      if (!isContinuous(b.source)) continue;
      const node = targetOf(b);
      if (!node || node.disabled) continue;
      if (!ctx) {
        const info = beatInfo?.();
        ctx = {
          audio: heard,
          data: getData(),
          lfos: store.lfos,
          levels: played.levels,
          seconds: now / 1000,
          bpm: bpm(),
          beats: info?.beats,
          beatsPerBar: settings.values()['tempo.beatsPerBar'] || 4,
        };
      }
      const x = sourceValue(b.source, ctx);
      const key = b.source + '>' + b.target;
      if (node.tagName === 'BUTTON') {
        if (edge(key, b.invert ? 1 - x : x)) node.click();
        continue;
      }
      if (node.type === 'checkbox') {
        const on = shapeInput(b, x) > 0.5;
        if (node.checked !== on) node.click();
        continue;
      }
      if (node.tagName === 'SELECT') {
        const n = node.options.length;
        const i = Math.round(shapeInput(b, x) * (n - 1));
        if (n && node.selectedIndex !== i) {
          node.selectedIndex = i;
          emit(node);
        }
        continue;
      }
      const min = Number(node.min || 0),
        max = Number(node.max || 1),
        step = Number(node.step) || (max - min) / 1000;
      const value = min + (max - min) * shapeInput(b, x);
      if (Math.abs(Number(node.value) - value) < step / 2) continue;
      node.value = value;
      emit(node);
    }
  }
  // ── Data Looper ───────────────────────────────────────────────────────
  function rangeOf(node) {
    const min = Number(node.min || 0),
      max = Number(node.max || 1);
    return [min, max];
  }
  function positionOf(node) {
    const [min, max] = rangeOf(node);
    return max > min ? (Number(node.value) - min) / (max - min) : 0;
  }
  function driveLoops(now) {
    const beats = beatsNow(now);
    let changed = false;
    for (const loop of store.loops) {
      if (loop.state === 'recording') {
        if (stepLoop(loop, beats) === 'playing') {
          changed = true;
          notify('Loop recorded: ' + labelFor(loop.target) + ' now repeats every ' + loop.bars + (loop.bars > 1 ? ' bars.' : ' bar.'));
        }
        continue;
      }
      if (loop.state !== 'playing') continue;
      const node = document.getElementById(loop.target);
      if (!node || node.disabled) continue;
      const x = loopValue(loop, beats);
      if (x === null) continue;
      const [min, max] = rangeOf(node);
      const value = min + (max - min) * x;
      const step = Number(node.step) || (max - min) / 1000;
      if (Math.abs(Number(node.value) - value) < step / 2) continue;
      node.value = value;
      emit(node);
    }
    if (changed) {
      save();
      renderLoops();
    }
  }
  function dispatch(source, m) {
    let hit = false;
    for (const b of live()) {
      if (b.source !== source) continue;
      const node = targetOf(b);
      if (node) {
        drive(node, m, b);
        hit = true;
      }
    }
    return hit;
  }
  // ── Controller lights ─────────────────────────────────────────────────
  // Buttons and switches mapped to pads light the pad while they are on. Only
  // controllers that have sent us something are written to (matched by name).
  const talking = new Set(),
    lit = new Map();
  function controllerState(node) {
    if (!node) return null;
    if (node.type === 'checkbox') return node.checked;
    const pressed = node.getAttribute('aria-pressed');
    return pressed === null ? null : pressed === 'true';
  }
  function syncLights() {
    if (!midi || !talking.size || !v_feedback()) return;
    const outputs = [...midi.outputs.values()].filter((o) => talking.has(o.name));
    if (!outputs.length) return;
    const inUse = live();
    for (const b of inUse) {
      if (b.source.startsWith('key:') || isContinuous(b.source)) continue;
      const node = targetOf(b);
      // Controller echo: knobs with LED rings and motor faders follow the control.
      if (b.source.startsWith('cc:') && node && (node.type === 'range' || node.type === 'number')) {
        const min = Number(node.min || 0),
          max = Number(node.max || 1);
        const fine = b.knob === 'fine',
          full = fine ? 16383 : 127;
        const cc = Math.round(echoInput(b, max > min ? (Number(node.value) - min) / (max - min) : 0) * full);
        if (lit.get(b.source) === cc) continue;
        lit.set(b.source, cc);
        const [, channel, address] = b.source.split(':');
        for (const out of outputs) {
          try {
            const status = 0xb0 | (Number(channel) - 1);
            out.send([status, Number(address), fine ? cc >> 7 : cc]);
            if (fine) out.send([status, Number(address) + 32, cc & 127]);
          } catch {}
        }
        continue;
      }
      const on = controllerState(node);
      if (on === null || lit.get(b.source) === on) continue;
      lit.set(b.source, on);
      const [kind, channel, address] = b.source.split(':');
      const status = (kind === 'note' ? 0x90 : 0xb0) | (Number(channel) - 1);
      for (const out of outputs) {
        try {
          out.send([status, Number(address), on ? 127 : 0]);
        } catch {}
      }
    }
    // Pads that mean nothing on this page go dark.
    for (const [source, on] of lit) {
      if (inUse.some((b) => b.source === source)) continue;
      lit.delete(source);
      const [kind, channel, address] = source.split(':');
      if (kind !== 'note' || on !== true) continue;
      for (const out of outputs) {
        try {
          out.send([0x90 | (Number(channel) - 1), Number(address), 0]);
        } catch {}
      }
    }
  }
  // 14-bit knobs send two messages: the coarse half, then the fine half.
  const coarse = new Map(),
    fineHalf = new Map();
  const isFine = (source) => live().some((b) => b.source === source && b.knob === 'fine');
  const v_feedback = () => settings.get('midi.feedback') !== false;
  function onMidi(event) {
    if (event.currentTarget?.name) talking.add(event.currentTarget.name);
    const m = decodeMidi(event.data && [...event.data]);
    if (m?.kind === 'reset') {
      playMidi(event.data);
      return letGo((b) => !b.source.startsWith('key:'));
    }
    if (!m) return playMidi(event.data); // the pitch wheel and pressure
    let source = m.kind + ':' + m.channel + ':' + m.address;
    // The fine half of a 14-bit knob belongs to the knob, never to a control of its own.
    const pair = finePair(source);
    if (pair && isFine(pair)) {
      fineHalf.set(pair, m.value);
      if (!coarse.has(pair)) return;
      source = pair;
      Object.assign(m, { address: m.address - 32, value: coarse.get(pair) });
      m.pressed = m.value >= 64;
    }
    if (learning && pending) {
      if (m.kind === 'note' && !m.pressed) return;
      return bind(source);
    }
    if (m.kind === 'cc') {
      const was = ccDown.get(source) || false;
      ccDown.set(source, m.pressed);
      m.rising = m.pressed && !was;
      if (isFine(source)) {
        coarse.set(source, m.value);
        m.exact = (m.value * 128 + (fineHalf.get(source) || 0)) / 16383;
      }
    }
    if (!dispatch(source, m)) playMidi(event.data);
  }
  let asking = false;
  async function connectMidi(prompt) {
    if (midi || asking || typeof navigator.requestMIDIAccess !== 'function') return;
    asking = true;
    try {
      if (!prompt) {
        const state = await navigator.permissions?.query({ name: 'midi' });
        if (state?.state !== 'granted') return;
      }
      midi = watchMidiOut(await navigator.requestMIDIAccess());
      const attach = () => {
        for (const input of midi.inputs.values()) input.addEventListener('midimessage', onMidi);
      };
      attach();
      midi.addEventListener('statechange', (e) => {
        attach();
        // Unplugged while a pad was held: its release never comes.
        if (e.port?.type === 'input' && e.port.state === 'disconnected') {
          letGo((b) => !b.source.startsWith('key:'));
          for (let ch = 0; ch < 16; ch++) playMidi([0xb0 | ch, 123, 0]);
        }
      });
    } catch {
      if (prompt) notify('MIDI is unavailable, so Learn will use keys only.');
    } finally {
      asking = false;
    }
  }
  const keysDown = new Set();
  // Ends what is held through these mappings.
  function letGo(which) {
    for (const b of store.bindings) if (which(b)) momentary.get(b.target)?.(false);
  }
  // The key-up goes to whatever window comes to the front.
  on(window, 'blur', () => {
    if (keysDown.size) letGo((b) => b.source.startsWith('key:'));
    keysDown.clear();
  });
  on(
    window,
    'keydown',
    (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (learning) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          return setLearning(false);
        }
        if (!pending || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        return bind('key:' + eventCode(e));
      }
      if (e.repeat || typingTarget(e.target)) return;
      if (e.target?.closest?.('input[type=range]') && SLIDER_KEYS.has(e.code)) return;
      const code = eventCode(e);
      const source = 'key:' + code;
      if (!live().some((b) => b.source === source)) return;
      e.preventDefault();
      keysDown.add(e.code);
      dispatch(source, { kind: 'key', value: 127, pressed: true });
    },
    true,
  );
  on(
    window,
    'keyup',
    (e) => {
      if (!keysDown.delete(e.code)) return;
      for (const source of ['key:' + e.code, 'key:Shift+' + e.code])
        for (const b of store.bindings)
          if (b.source === source && momentary.has(b.target)) momentary.get(b.target)(false);
    },
    true,
  );
  if (store.bindings.some((b) => !b.source.startsWith('key:')) || settings.get('play.midi') !== 'off') connectMidi(false);
  disposers.push(
    registerMidiOwner('learn', {
      has: (source) => store.bindings.some((b) => b.source === source),
      forget(source) {
        const gone = store.bindings.filter((b) => b.source === source);
        if (!gone.length) return '';
        store.bindings = store.bindings.filter((b) => b.source !== source);
        save();
        renderMappings();
        return gone.map((b) => labelFor(b.target)).join(', ');
      },
    }),
  );

  function sync() {
    store.macros.forEach((_, i) => syncMacro(i));
    store.lfos.forEach((_, i) => syncLfo(i));
    syncAB();
    syncBControls();
    syncStrobe();
    syncSnapshots();
    syncMoods();
  }
  disposers.push(
    settings.subscribe((keys) => {
      if (keys.some((k) => k.startsWith('strobe.') || k.startsWith('safety.') || k === 'tempo.bpm')) syncStrobe();
    }),
  );
  renderAssign();
  fillScenes();
  renderMappings();
  renderLoops();
  sync();

  return {
    values,
    controls,
    tick,
    sense,
    setDataNames,
    hear(audio) {
      heard = seen || phone ? { ...audio, ...seen, ...phone } : audio;
    },
    // After the program composite and before the master look.
    composite(time, audio, black, frozen, now) {
      if (black) return compositeB(time, audio, frozen, now, true);
      compositeB(time, audio, frozen, now);
      strobe(now);
    },
    // After the master look: the last step before the frame leaves the studio.
    limit,
    // Measures flashes in the live program for a few seconds (flash-scan.js).
    scanProgram,
    sync: syncAB,
    handlers: {
      strobe: () => setStrobe(!strobeOn),
      xfadeAuto: () => autoBtn.click(),
      swapAB: takeB,
      learn: () => setLearning(!learning),
      knobPage: () => (paged() ? setPage((store.page % store.pages.length) + 1) : notify('There is one set of mappings. Add a page under Performance, Mappings.')),
    },
    layerChosen,
    // For playing from MIDI notes: asks the browser for MIDI if it has to.
    connectMidi: () => connectMidi(true),
    get learning() {
      return learning;
    },
    // For the shared control menu and badges (param-controls.js).
    bindings: () => store.bindings,
    describeSource,
    learnFor(node) {
      if (!learnable(node)) return false;
      setLearning(true);
      setPending(node);
      return true;
    },
    unbind(binding) {
      momentary.get(binding.target)?.(false);
      store.bindings = store.bindings.filter((b) => b !== binding);
      save();
      renderMappings();
    },
    onBindings(fn) {
      bindingListeners.add(fn);
      fn(live());
      return () => bindingListeners.delete(fn);
    },
    // Remote control (OSC, REST, phone): the same paths the knobs use.
    setMacro,
    passMood,
    applyTarget(target, value) {
      const t = TARGET.get(target);
      if (!t) return false;
      const x = Math.min(t.max, Math.max(t.min, value));
      if (target.startsWith('control.')) setControl(target.slice(8), x);
      else if (target === 'perf.crossfader') setCrossfader(x);
      else settings.set(target, x);
      return true;
    },
    macros: () => store.macros.map((m) => ({ name: m.name, value: m.value })),
    crossfader: () => store.crossfader,
    // Deck B's own canvas while it is loaded, for the multiview.
    deckB: () => (bDeck && store.sceneB ? { canvas: bDeck.canvas, scene: store.sceneB } : null),
    strobing: () => strobeOn,
    dispose() {
      flush();
      for (const t of passing.values()) clearTimeout(t);
      disposeB();
      midi?.inputs.forEach((input) => input.removeEventListener('midimessage', onMidi));
      for (const d of disposers) d();
      panel.remove();
    },
  };
}
