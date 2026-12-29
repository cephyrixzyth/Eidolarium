// Step sequencer: tracks of 1-16 steps on the beat grid. A value track moves a
// control (intensity, hue, dimmer, strobe rate, ...) by its step values, held
// or glided; a trigger track fires an action (next cue, a clip, stop clips) on
// each lit step. Saved with the show; runs only while Run is on.
import { TARGETS, TARGET } from './performance-model.js';

export const MAX_TRACKS = 6;
export const MAX_STEPS = 16;
export const SEQ_DIVISIONS = [
  ['0.25', '1/16'],
  ['0.5', '1/8'],
  ['1', '1/4 (beat)'],
  ['2', '1/2'],
  ['4', '1 bar'],
];
export const SEQ_ACTIONS = [
  ['go', 'Next cue (Go)'],
  ['clip', 'Launch a clip'],
  ['piece', 'Play a piece of a clip'],
  ['stop-clips', 'Stop all clips'],
];
const ok = (list, v) => list.some(([x]) => x === v);
const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function defaultTrack(kind = 'value') {
  return kind === 'trigger'
    ? { kind, action: 'go', layer: 0, slot: 0, division: '4', length: 4, steps: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], on: true }
    : { kind, target: 'control.intensity', division: '1', length: 8, depth: 0.5, glide: false, steps: [1, 0.5, 0.75, 0.25, 1, 0.5, 0.75, 0], on: true };
}

export function validateSequencer(data) {
  const raw = data && typeof data === 'object' ? data : {};
  const tracks = (Array.isArray(raw.tracks) ? raw.tracks : []).slice(0, MAX_TRACKS).flatMap((t) => {
    if (!t || typeof t !== 'object') return [];
    const kind = t.kind === 'trigger' ? 'trigger' : 'value';
    const d = defaultTrack(kind);
    const steps = Array.from({ length: MAX_STEPS }, (_, i) => {
      const v = Array.isArray(t.steps) ? t.steps[i] : undefined;
      return kind === 'trigger' ? (v ? 1 : 0) : Math.round(num(v, 0, 1, 0) * 100) / 100;
    });
    const out = {
      kind,
      division: ok(SEQ_DIVISIONS, t.division) ? t.division : d.division,
      length: Math.round(num(t.length, 1, MAX_STEPS, d.length)),
      steps,
      on: t.on !== false,
    };
    if (kind === 'trigger') {
      out.action = ok(SEQ_ACTIONS, t.action) ? t.action : d.action;
      out.layer = Math.round(num(t.layer, 0, 31, 0));
      out.slot = Math.round(num(t.slot, 0, 31, 0));
      if (out.action === 'piece') out.piece = Math.round(num(t.piece, 0, 63, 0));
    } else {
      out.target = TARGET.has(t.target) ? t.target : d.target;
      out.depth = Math.round(num(t.depth, 0, 1, d.depth) * 100) / 100;
      out.glide = t.glide === true;
    }
    return [out];
  });
  return { running: false, tracks };
}

// Where a track is at `beats` (from the tempo clock): step index and the
// fraction through it.
export function stepAt(track, beats) {
  const per = Number(track.division);
  const pos = beats / per;
  const total = Math.floor(pos);
  const i = ((total % track.length) + track.length) % track.length;
  return { index: i, count: total, phase: pos - total };
}

// The bipolar offset a value track adds to its target now.
export function trackOffset(track, beats) {
  const t = TARGET.get(track.target);
  if (!t || !track.on) return 0;
  const { index, phase } = stepAt(track, beats);
  let v = track.steps[index];
  if (track.glide) {
    const next = track.steps[(index + 1) % track.length];
    v += (next - v) * phase;
  }
  return (v - 0.5) * track.depth * (t.max - t.min);
}

// Returns tick(sequencer, beats) → { mods: Map, fire: [track] }. Trigger tracks
// fire once when the playhead enters a lit step.
export function createSequencerClock() {
  const last = new Map();
  return function tick(seq, beats) {
    const mods = new Map();
    const fire = [];
    if (!seq?.running || !Number.isFinite(beats)) {
      last.clear();
      return { mods, fire };
    }
    seq.tracks.forEach((track, i) => {
      if (!track.on) return;
      if (track.kind === 'value') {
        mods.set(track.target, (mods.get(track.target) || 0) + trackOffset(track, beats));
        return;
      }
      const { index, count } = stepAt(track, beats);
      const before = last.get(i);
      last.set(i, count);
      if (before !== undefined && before !== count && track.steps[index]) fire.push(track);
    });
    return { mods, fire };
  };
}

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function mountSequencer({ host, getSequencer, change, beats }) {
  const panel = el('section', 'panel seq-panel');
  panel.id = 'seq-panel';
  const title = el('div', 'panel-title');
  const tools = el('div', 'seq-tools');
  const runLabel = el('label', 'seq-run');
  const run = el('input');
  run.type = 'checkbox';
  run.id = 'seq-run';
  runLabel.append(run, ' Run');
  const addValue = el('button', 'secondary', 'Add control track');
  addValue.type = 'button';
  addValue.id = 'seq-add-value';
  const addTrigger = el('button', 'secondary', 'Add trigger track');
  addTrigger.type = 'button';
  addTrigger.id = 'seq-add-trigger';
  tools.append(runLabel, addValue, addTrigger);
  title.append(el('h2', null, 'Step sequencer'), tools);
  const hint = el(
    'p',
    'notes-empty',
    'Steps follow the tempo. A control track moves a control by its step heights; a trigger track fires its action on lit steps. Opening a show leaves it stopped.',
  );
  const list = el('div', 'seq-tracks');
  list.id = 'seq-tracks';
  panel.append(title, hint, list);
  host.append(panel);

  const save = (mutate) => {
    const next = structuredClone(getSequencer());
    mutate(next);
    const running = !!next.running;
    const clean = validateSequencer(next);
    clean.running = running;
    change(clean);
    render();
  };
  run.onchange = () => save((s) => (s.running = run.checked));
  addValue.onclick = () => save((s) => s.tracks.length < MAX_TRACKS && s.tracks.push(defaultTrack('value')));
  addTrigger.onclick = () => save((s) => s.tracks.length < MAX_TRACKS && s.tracks.push(defaultTrack('trigger')));

  let cells = [];
  function trackRow(track, i) {
    const row = el('div', 'seq-track');
    row.dataset.kind = track.kind;
    const head = el('div', 'seq-head');
    const on = el('input');
    on.type = 'checkbox';
    on.checked = track.on;
    on.setAttribute('aria-label', 'Track ' + (i + 1) + ' on');
    on.onchange = () => save((s) => (s.tracks[i].on = on.checked));
    const sel = (list, value, label, key) => {
      const s = el('select');
      s.setAttribute('aria-label', 'Track ' + (i + 1) + ' ' + label);
      s.append(...list.map(([v, l]) => new Option(l, v)));
      s.value = value;
      s.onchange = () => save((x) => (x.tracks[i][key] = s.value));
      return s;
    };
    head.append(on);
    if (track.kind === 'value') head.append(sel(TARGETS.map(([id, label]) => [id, label]), track.target, 'control', 'target'));
    else head.append(sel(SEQ_ACTIONS, track.action, 'action', 'action'));
    head.append(sel(SEQ_DIVISIONS, track.division, 'step length', 'division'));
    const length = el('input');
    Object.assign(length, { type: 'number', min: 1, max: MAX_STEPS, step: 1, value: track.length });
    length.setAttribute('aria-label', 'Track ' + (i + 1) + ' steps');
    length.title = 'Steps';
    length.onchange = () => save((x) => (x.tracks[i].length = length.valueAsNumber));
    head.append(length);
    if (track.kind === 'value') {
      const depth = el('input');
      Object.assign(depth, { type: 'range', min: 0, max: 1, step: 0.01, value: track.depth });
      depth.setAttribute('aria-label', 'Track ' + (i + 1) + ' depth');
      depth.title = 'Depth';
      depth.onchange = () => save((x) => (x.tracks[i].depth = depth.valueAsNumber));
      const glideLabel = el('label', 'seq-glide');
      const glide = el('input');
      glide.type = 'checkbox';
      glide.checked = track.glide;
      glide.onchange = () => save((x) => (x.tracks[i].glide = glide.checked));
      glideLabel.append(glide, ' Glide');
      head.append(depth, glideLabel);
    } else if (track.action === 'clip' || track.action === 'piece') {
      for (const [key, label] of [
        ['layer', 'layer'],
        ['slot', 'slot'],
        ...(track.action === 'piece' ? [['piece', 'piece']] : []),
      ]) {
        const n = el('input');
        Object.assign(n, { type: 'number', min: 1, max: key === 'piece' ? 64 : 32, step: 1, value: (track[key] ?? 0) + 1 });
        n.className = 'trigger-slot';
        n.title = label;
        n.setAttribute('aria-label', 'Track ' + (i + 1) + ' ' + label);
        n.onchange = () => save((x) => (x.tracks[i][key] = n.valueAsNumber - 1));
        head.append(n);
      }
    }
    const remove = el('button', 'icon-button', '×');
    remove.type = 'button';
    remove.title = 'Remove track ' + (i + 1);
    remove.setAttribute('aria-label', remove.title);
    remove.onclick = () => save((x) => x.tracks.splice(i, 1));
    head.append(remove);
    const grid = el('div', 'seq-steps');
    const rowCells = [];
    for (let k = 0; k < track.length; k++) {
      let cell;
      if (track.kind === 'trigger') {
        cell = el('button', 'seq-step');
        cell.type = 'button';
        cell.setAttribute('aria-pressed', String(!!track.steps[k]));
        cell.setAttribute('aria-label', 'Track ' + (i + 1) + ' step ' + (k + 1));
        cell.onclick = () => save((x) => (x.tracks[i].steps[k] = x.tracks[i].steps[k] ? 0 : 1));
      } else {
        cell = el('input', 'seq-step seq-value');
        Object.assign(cell, { type: 'range', min: 0, max: 1, step: 0.05, value: track.steps[k] });
        cell.setAttribute('aria-label', 'Track ' + (i + 1) + ' step ' + (k + 1));
        cell.onchange = () => save((x) => (x.tracks[i].steps[k] = cell.valueAsNumber));
      }
      grid.append(cell);
      rowCells.push(cell);
    }
    cells.push(rowCells);
    row.append(head, grid);
    return row;
  }
  function render() {
    const seq = getSequencer();
    run.checked = !!seq.running;
    panel.classList.toggle('running', !!seq.running);
    cells = [];
    list.replaceChildren(...seq.tracks.map(trackRow));
    addValue.disabled = addTrigger.disabled = seq.tracks.length >= MAX_TRACKS;
  }
  // Playhead: the current step of each track, at most 20 times a second.
  let lastPaint = 0;
  function paint(now) {
    if (now - lastPaint < 50 || panel.closest('.layout-collapsed, .layout-hidden')) return;
    lastPaint = now;
    const seq = getSequencer();
    const b = beats();
    seq.tracks.forEach((track, i) => {
      const at = seq.running && Number.isFinite(b) ? stepAt(track, b).index : -1;
      cells[i]?.forEach((c, k) => c.classList.toggle('now', k === at));
    });
  }
  render();
  return { render, paint };
}
