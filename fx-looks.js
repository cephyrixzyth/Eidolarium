// Effect looks: saved combinations of the master effects (Settings › Master
// effects), shown as cards with a preview of the current picture through each
// look. Click a card to apply it; the sliders stay live, so tweaks carry on
// from there. Starter looks ship with the app; your own are kept on this computer.
// The model half (FX_KEYS, lookOf, saveLook) is pure for unit tests.

import { createMasterFx } from './master-fx.js';

export const FX_KEYS = [
  'fx.mirror', 'fx.kaleido', 'fx.kaleidoSpin', 'fx.split', 'fx.splitAudio', 'fx.pixel', 'fx.trails',
  'fx.zoom', 'fx.crt', 'fx.vhs', 'fx.scope', 'fx.scopeSize', 'fx.scopeWidth', 'fx.scopeColor', 'fx.slice', 'fx.blocks', 'fx.glitchHit', 'fx.theme', 'fx.themeMix', 'fx.noteColours', 'fx.dome', 'fx.domeTilt', 'fx.domeTurn',
];
export const FX_OFF = {
  'fx.mirror': 'off', 'fx.kaleido': 0, 'fx.kaleidoSpin': 0.1, 'fx.split': 0, 'fx.splitAudio': 0, 'fx.pixel': 1,
  'fx.trails': 0, 'fx.zoom': 1, 'fx.crt': 0, 'fx.vhs': 0, 'fx.scope': 'off', 'fx.scopeSize': 0.3, 'fx.scopeWidth': 2, 'fx.scopeColor': '#ffffff', 'fx.slice': 0, 'fx.blocks': 0, 'fx.glitchHit': 0, 'fx.theme': 'off', 'fx.themeMix': 1, 'fx.noteColours': 'fifths', 'fx.dome': 'off', 'fx.domeTilt': 20, 'fx.domeTurn': 0,
};
const STARTER = [
  ['Clean', {}],
  ['Damaged tape', { 'fx.crt': 0.55, 'fx.vhs': 0.6, 'fx.split': 0.25, 'fx.slice': 0.18, 'fx.glitchHit': 0.5 }],
  ['Data rot', { 'fx.blocks': 0.45, 'fx.glitchHit': 0.6, 'fx.theme': 'acid', 'fx.themeMix': 0.6 }],
  ['Six-fold bloom', { 'fx.kaleido': 6, 'fx.kaleidoSpin': 0.25, 'fx.trails': 0.6 }],
  ['Ice mirror', { 'fx.mirror': 'quad', 'fx.theme': 'ice', 'fx.themeMix': 0.85, 'fx.zoom': 1.2 }],
  ['Ember trails', { 'fx.trails': 0.82, 'fx.theme': 'ember', 'fx.themeMix': 0.75 }],
  ['Arcade', { 'fx.pixel': 10, 'fx.crt': 0.8, 'fx.theme': 'ultraviolet', 'fx.themeMix': 0.5 }],
  ['Newsprint', { 'fx.theme': 'mono', 'fx.themeMix': 1, 'fx.pixel': 4, 'fx.slice': 0.08 }],
  ['Bass shake', { 'fx.splitAudio': 0.8, 'fx.glitchHit': 0.8, 'fx.zoom': 1.08 }],
  ['Sunset tunnel', { 'fx.kaleido': 3, 'fx.kaleidoSpin': -0.4, 'fx.theme': 'sunset', 'fx.themeMix': 0.9, 'fx.trails': 0.4 }],
];
export const STARTER_LOOKS = STARTER.map(([name, fx]) => ({ name, starter: true, fx: { ...FX_OFF, ...fx } }));
export const LOOK_LIMIT = 48;
const STORE_KEY = 'eidolarium.fx-looks.v1';

// The master effect values that make up a look (every key, so applying one is complete).
export function lookOf(values) {
  return Object.fromEntries(FX_KEYS.map((k) => [k, values[k] ?? FX_OFF[k]]));
}

// Adds or replaces a saved look by name, newest first, within LOOK_LIMIT.
export function saveLook(looks, name, values) {
  const clean = String(name || '').trim().slice(0, 48) || 'My look';
  const rest = looks.filter((l) => l.name !== clean);
  return [{ name: clean, fx: lookOf(values) }, ...rest].slice(0, LOOK_LIMIT);
}

export function readLooks(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage?.getItem(STORE_KEY) || '[]');
    return Array.isArray(list)
      ? list.filter((l) => l && typeof l.name === 'string' && l.fx && typeof l.fx === 'object').map((l) => ({ name: l.name.slice(0, 48), fx: lookOf(l.fx) })).slice(0, LOOK_LIMIT)
      : [];
  } catch {
    return [];
  }
}
function writeLooks(looks) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(looks));
  } catch {
    /* storage full or blocked: the look still applies this session */
  }
}

// Pulse: a look comes in for the first half of every period (in beats).
export const PULSE_RATES = [
  ['1', 'Every beat'],
  ['2', 'Every 2 beats'],
  ['4', 'Every bar (4 beats)'],
  ['8', 'Every 2 bars'],
];
export function pulseOn(beats, period) {
  if (!Number.isFinite(beats) || !(period > 0)) return false;
  return ((beats % period) + period) % period < period / 2;
}

// The Live stage panel.
export function mountFxLooks(host, { settings, program, notify, getAudio = () => null, getBeats = () => NaN }) {
  const box = document.createElement('details');
  box.className = 'fx-looks';
  box.id = 'fx-looks';
  box.innerHTML = `<summary>Effect looks</summary><div class="fx-looks-body">
<p class="fx-looks-hint">Each card shows the current picture through that look. Click one to apply it, then tweak the sliders under Settings › Master effects.</p>
<div class="fx-looks-tools"><input type="text" id="fx-look-name" maxlength="48" placeholder="Name" aria-label="Name for the saved look"><button type="button" class="secondary" id="fx-look-save">Save current effects</button><button type="button" class="secondary" id="fx-look-refresh">Refresh previews</button><button type="button" class="secondary" id="fx-look-off">All effects off</button></div>
<div class="fx-looks-tools fx-pulse-tools"><label>Pulse <select id="fx-pulse-look" aria-label="Look to pulse or hold"></select></label><select id="fx-pulse-rate" aria-label="Pulse rate"></select><button type="button" class="secondary" id="fx-pulse" aria-pressed="false">Pulse</button><button type="button" class="secondary" id="fx-hold" title="Hold to show the look, release to go back">Hold</button></div>
<div class="fx-looks-grid" id="fx-looks-grid"></div></div>`;
  host.append(box);
  const grid = box.querySelector('#fx-looks-grid');
  let mine = readLooks();
  // Pulse and Hold lay a look over the current effects for a moment without saving it.
  const pulseLook = box.querySelector('#fx-pulse-look'),
    pulseRate = box.querySelector('#fx-pulse-rate'),
    pulseBtn = box.querySelector('#fx-pulse'),
    holdBtn = box.querySelector('#fx-hold');
  pulseRate.append(...PULSE_RATES.map(([v, t]) => new Option(t, v)));
  pulseRate.value = '4';
  let pulsing = false,
    holding = false;
  const chosen = () => [...STARTER_LOOKS, ...mine][Number(pulseLook.value)] || null;
  function fillPulseLooks() {
    const keep = pulseLook.value;
    pulseLook.replaceChildren(...[...STARTER_LOOKS, ...mine].map((l, i) => new Option(l.name, String(i))));
    pulseLook.value = keep && Number(keep) < pulseLook.options.length ? keep : '1';
  }
  fillPulseLooks();
  pulseBtn.onclick = () => {
    pulsing = !pulsing;
    pulseBtn.setAttribute('aria-pressed', String(pulsing));
    if (pulsing) notify('Pulsing ' + (chosen()?.name || 'the look') + ' ' + pulseRate.selectedOptions[0].text.toLowerCase() + '.');
  };
  holdBtn.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    holdBtn.setPointerCapture?.(e.pointerId);
    holding = true;
    holdBtn.classList.add('held');
  });
  const release = () => {
    holding = false;
    holdBtn.classList.remove('held');
  };
  holdBtn.addEventListener('pointerup', release);
  holdBtn.addEventListener('pointercancel', release);
  holdBtn.addEventListener('keydown', (e) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      holding = true;
      holdBtn.classList.add('held');
    }
  });
  holdBtn.addEventListener('keyup', release);
  // One offscreen effect pass renders every preview from a small copy of the program.
  const still = document.createElement('canvas');
  let previewValues = { ...FX_OFF };
  const previewFx = createMasterFx({ program: still, values: () => previewValues, invalidate: () => {} });
  const thumbs = new Map();
  function snapshot() {
    const w = 192,
      h = Math.max(1, Math.round((192 * program.height) / Math.max(1, program.width)));
    const base = document.createElement('canvas');
    base.width = w;
    base.height = h;
    base.getContext('2d').drawImage(program, 0, 0, w, h);
    return base;
  }
  function renderThumbs() {
    if (!program.width) return;
    const base = snapshot();
    still.width = base.width;
    still.height = base.height;
    const ctx = still.getContext('2d');
    for (const look of [...STARTER_LOOKS, ...mine]) {
      ctx.drawImage(base, 0, 0);
      // Pixel sizes are in program pixels, so shrink them with the preview.
      const pixel = Math.max(1, (look.fx['fx.pixel'] * base.width) / Math.max(1, program.width));
      previewValues = { ...settings.values(), ...look.fx, 'fx.pixel': pixel, 'fx.trails': 0, 'text.fade': 0 };
      previewFx.apply(false, 0, { ...(getAudio() || {}), hit: 0.6, bass: 0.6 });
      thumbs.set(look, still.toDataURL('image/jpeg', 0.7));
    }
  }
  function applyLook(look) {
    for (const [k, v] of Object.entries(look.fx)) settings.set(k, v);
    notify('Effect look: ' + look.name + '.');
    render();
  }
  function current() {
    const v = settings.values();
    const now = JSON.stringify(lookOf(v));
    return [...STARTER_LOOKS, ...mine].find((l) => JSON.stringify(l.fx) === now) || null;
  }
  function render() {
    const active = current();
    grid.replaceChildren(
      ...[...STARTER_LOOKS, ...mine].map((look, i) => {
        const card = document.createElement('div');
        card.className = 'fx-look';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'fx-look-card';
        b.id = 'fx-look-' + (i + 1);
        b.setAttribute('aria-pressed', String(look === active));
        b.title = 'Apply ' + look.name;
        const src = thumbs.get(look);
        if (src) {
          const img = document.createElement('img');
          img.alt = '';
          img.src = src;
          b.append(img);
        }
        const label = document.createElement('span');
        label.textContent = look.name;
        b.append(label);
        b.onclick = () => applyLook(look);
        card.append(b);
        if (!look.starter) {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'fx-look-remove';
          remove.textContent = '×';
          remove.title = 'Remove ' + look.name;
          remove.setAttribute('aria-label', 'Remove ' + look.name);
          remove.onclick = () => {
            mine = mine.filter((l) => l !== look);
            writeLooks(mine);
            fillPulseLooks();
            render();
          };
          card.append(remove);
        }
        return card;
      }),
    );
  }
  box.querySelector('#fx-look-save').onclick = () => {
    const field = box.querySelector('#fx-look-name');
    mine = saveLook(mine, field.value || 'My look ' + (mine.length + 1), settings.values());
    field.value = '';
    writeLooks(mine);
    fillPulseLooks();
    renderThumbs();
    render();
    notify('Saved effect look ' + mine[0].name + '.');
  };
  box.querySelector('#fx-look-refresh').onclick = () => {
    renderThumbs();
    render();
  };
  box.querySelector('#fx-look-off').onclick = () => applyLook({ name: 'Clean', fx: FX_OFF });
  box.addEventListener('toggle', () => {
    if (!box.open) return;
    renderThumbs();
    render();
  });
  settings.subscribe((keys) => {
    if (box.open && keys.some((k) => k.startsWith('fx.'))) render();
  });
  render();
  return { render, apply: applyLook,
    /** The look's values while it is held or on the pulse, else null (performance.js extraValues). */
    overrides() {
      if (!holding && !pulsing) return null;
      const look = chosen();
      if (!look) return null;
      if (holding || pulseOn(getBeats(), Number(pulseRate.value))) return look.fx;
      return null;
    },
    get looks() {
    return [...STARTER_LOOKS, ...mine];
  } };
}
