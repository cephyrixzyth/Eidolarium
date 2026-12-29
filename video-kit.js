// Plays a clip like a drum kit: the clip is cut into pieces, each on a pad, and the pads
// are hit by hand, from MIDI notes or by the step sequencer. The cuts are kept with the
// clip's settings (clip-layers.js), which also plays the pieces.

export const MAX_PIECES = 64;
export const PIECE_PLAYS = [
  ['once', 'Once, then clear'],
  ['freeze', 'Once, then hold the last frame'],
  ['loop', 'Over and over'],
  ['on', 'On into the next pieces'],
  ['held', 'While the pad is held'],
];
const SHORTEST = 0.04; // seconds
const round = (t) => Math.round(t * 1000) / 1000;

/** Places to cut, in order, none closer together than a frame or so. */
export function cleanCuts(raw) {
  const cuts = [];
  for (const t of (Array.isArray(raw) ? raw : []).filter((t) => Number.isFinite(t) && t >= 0 && t <= 86400).sort((a, b) => a - b))
    if (!cuts.length || t - cuts.at(-1) >= SHORTEST) cuts.push(round(t));
  return cuts.slice(0, MAX_PIECES);
}
/** A clip's kit as it is saved, or null when the clip has not been cut. */
export function cleanKit(raw) {
  const cuts = cleanCuts(raw?.cuts);
  if (!cuts.length) return null;
  return {
    cuts,
    play: PIECE_PLAYS.some(([id]) => id === raw.play) ? raw.play : 'once',
    midi: raw.midi === true,
    note: Number.isInteger(raw.note) && raw.note >= 0 && raw.note <= 127 ? raw.note : 36,
    channel: Number.isInteger(raw.channel) && raw.channel >= 0 && raw.channel <= 16 ? raw.channel : 0,
    loud: raw.loud === true,
  };
}

/** Piece `i` of a kit, in a clip that plays up to `end`. Null when there is none. */
export function pieceOf(kit, i, end) {
  const start = kit?.cuts[i];
  if (!(start < end)) return null;
  return { index: i, start, end: Math.min(end, kit.cuts[i + 1] ?? end), play: kit.play };
}
/** What a MIDI message plays on a kit: { index, down, loud }, or null. */
export function noteToPiece(kit, bytes) {
  const kind = bytes[0] & 0xf0;
  if (!kit?.midi || (kind !== 0x90 && kind !== 0x80) || (kit.channel && (bytes[0] & 15) + 1 !== kit.channel)) return null;
  const index = bytes[1] - kit.note;
  if (index < 0 || index >= kit.cuts.length) return null;
  return { index, down: kind === 0x90 && bytes[2] > 0, loud: bytes[2] / 127 };
}

export const evenCuts = (start, end, count) => Array.from({ length: count }, (_, i) => round(start + ((end - start) * i) / count));
/** A cut every `beats` beats at `bpm`. */
export function beatCuts(start, end, bpm, beats) {
  const step = (60 / bpm) * beats,
    n = Math.min(MAX_PIECES, Math.ceil((end - start - SHORTEST) / step));
  return Array.from({ length: Math.max(1, n) }, (_, i) => round(start + i * step));
}
/**
 * The strongest peaks of a curve ([time, value] pairs, in order), at least `gap` seconds
 * apart and clearly above the curve's average, with `start` as the first cut.
 */
export function peakCuts(curve, { start, end, count = 32, gap = 0.12, over = 1.5 }) {
  const inside = curve.filter(([t]) => t > start + gap && t < end - gap);
  const mean = inside.reduce((a, [, v]) => a + v, 0) / (inside.length || 1);
  const peaks = inside.filter(([, v], i) => v > mean * over && v > 0 && v >= (inside[i - 1]?.[1] ?? 0) && v > (inside[i + 1]?.[1] ?? 0));
  const kept = [];
  for (const [t] of peaks.sort((a, b) => b[1] - a[1])) {
    if (kept.length >= Math.min(count, MAX_PIECES) - 1) break;
    if (kept.every((k) => Math.abs(k - t) >= gap)) kept.push(t);
  }
  return cleanCuts([start, ...kept]);
}

/** How hard the sound of a file strikes over time, as [time, strength] pairs. */
export async function soundCurve(blob) {
  const { decodeSong } = await import('./music-video.js'),
    { trackFeatures } = await import('./track-analysis.js');
  const sound = await decodeSong(blob).catch(() => {
    throw new Error('This clip has no sound that can be read. Cut it another way.');
  });
  const { onset, step, offset } = trackFeatures(sound.getChannelData(0), sound.sampleRate);
  // A cut lands just before its hit.
  return Array.from(onset, (v, i) => [Math.max(0, i * step + offset - 0.02), v]);
}
/** How much the picture changes over time, as [time, change] pairs. Looks at up to three minutes. */
export async function pictureCurve(blob, { onProgress = () => {} } = {}) {
  const { openClip, seekVideo } = await import('./media-assets.js');
  const clip = openClip(blob);
  try {
    await clip.ready;
    const { video } = clip;
    const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 18 }),
      ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    const length = Math.min(180, video.duration || 0),
      step = Math.max(1 / 12, length / 720),
      curve = [];
    let before = null;
    for (let t = 0; t < length; t += step) {
      await seekVideo(video, t);
      ctx.drawImage(video, 0, 0, 32, 18);
      const { data } = ctx.getImageData(0, 0, 32, 18);
      let change = 0;
      if (before) for (let i = 0; i < data.length; i += 4) change += Math.abs(data[i] - before[i]) + Math.abs(data[i + 1] - before[i + 1]) + Math.abs(data[i + 2] - before[i + 2]);
      curve.push([t, change]);
      before = data;
      onProgress(t / length);
    }
    return curve;
  } finally {
    clip.dispose();
  }
}

// ── In the clip's settings ──
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'clip-field' }, el('span', { textContent: label }), input);
const KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyZ', 'KeyX', 'KeyC', 'KeyV'];

/**
 * The part of a clip's settings that cuts it and holds the pads. `hit(i, loud)` and
 * `release(i)` play them; `now()` is the place in the clip while it plays, or null.
 */
export function kitPanel({ kit, start, end, bpm, open, blob, hit, release, now, change, notify, onToggle }) {
  const box = el('details', { className: 'clip-kit', id: 'clip-kit', open });
  box.ontoggle = () => onToggle(box.open);
  box.append(el('summary', { textContent: 'Play in pieces' + (kit ? ' (' + kit.cuts.length + ')' : '') }));
  const set = (patch) => change(cleanKit({ ...kit, ...patch }));
  const cutTo = (cuts) => set({ cuts: cleanCuts(cuts) });
  const pick = (id, label, list, value, onPick) => {
    const s = el('select', { id }, ...list.map(([v, name]) => new Option(name, v)));
    s.value = value;
    if (onPick) s.onchange = () => onPick(s.value);
    return field(label, s);
  };
  const how = pick('clip-kit-how', 'Cut', [['8', 'Into 8 equal pieces'], ['4', 'Into 4'], ['16', 'Into 16'], ['32', 'Into 32'], ['beat', 'On every beat'], ['half', 'On every half beat'], ['bar', 'Every four beats'], ['sound', 'Where the sound strikes'], ['picture', 'Where the picture changes']], '8');
  const cut = el('button', { type: 'button', className: 'secondary', textContent: 'Cut', id: 'clip-kit-cut' });
  cut.onclick = async () => {
    const way = how.querySelector('select').value;
    if (Number(way)) return cutTo(evenCuts(start, end, Number(way)));
    if (way === 'beat' || way === 'half' || way === 'bar') return cutTo(beatCuts(start, end, bpm(), { beat: 1, half: 0.5, bar: 4 }[way]));
    cut.disabled = true;
    try {
      const file = await blob();
      const curve = way === 'sound' ? await soundCurve(file) : await pictureCurve(file, { onProgress: (p) => (cut.textContent = 'Looking… ' + Math.round(p * 100) + '%') });
      const cuts = peakCuts(curve, { start, end, ...(way === 'picture' && { over: 4, gap: 0.3 }) });
      if (cuts.length < 2) notify('No clear places to cut were found. Cut it another way, or by hand.');
      else return cutTo(cuts);
    } catch (e) {
      notify('Could not cut the clip. ' + e.message);
    }
    cut.disabled = false;
    cut.textContent = 'Cut';
  };
  const here = el('button', { type: 'button', className: 'secondary', textContent: 'Cut here', id: 'clip-kit-here', title: 'Adds a cut at the place that is playing' });
  here.onclick = () => {
    const t = now();
    if (t === null) return notify('Play the clip first. Each press then adds a cut where it is.');
    cutTo([...(kit?.cuts || [start]), t]);
  };
  const tools = el('div', { className: 'clip-inspector-marks' }, how, cut, here);
  box.append(tools);
  if (!kit) return { box, paint() {} };

  tools.append(el('button', { type: 'button', className: 'text-button', textContent: 'Remove all cuts', id: 'clip-kit-clear', onclick: () => change(null) }));
  const midi = el('input', { type: 'checkbox', checked: kit.midi, id: 'clip-kit-midi' });
  midi.onchange = () => set({ midi: midi.checked });
  const loud = el('input', { type: 'checkbox', checked: kit.loud, id: 'clip-kit-loud' });
  loud.onchange = () => set({ loud: loud.checked });
  const number = (id, value, min, max, key) => {
    const n = el('input', { type: 'number', id, min, max, step: 1, value });
    n.onchange = () => n.checkValidity() && set({ [key]: n.valueAsNumber });
    return n;
  };
  box.append(
    el('div', { className: 'clip-inspector-grid' },
      pick('clip-kit-play', 'A pad plays its piece', PIECE_PLAYS, kit.play, (play) => set({ play })),
      field('Play from MIDI notes', midi), field('First note', number('clip-kit-note', kit.note, 0, 127, 'note')), field('Channel (0 for all)', number('clip-kit-channel', kit.channel, 0, 16, 'channel')),
      field('Soft notes are faint', loud)),
  );
  const pads = kit.cuts.map((t, i) => {
    const b = el('button', { type: 'button', className: 'secondary clip-pad', textContent: String(i + 1), id: 'clip-pad-' + (i + 1), title: 'Piece ' + (i + 1) + ', from ' + t.toFixed(2) + ' s. Right-click joins it to the piece before.' });
    b.onpointerdown = (e) => {
      if (e.button) return;
      hit(i, 1);
      const view = b.ownerDocument.defaultView,
        up = () => {
          view.removeEventListener('pointerup', up, true);
          view.removeEventListener('pointercancel', up, true);
          release(i);
        };
      view.addEventListener('pointerup', up, true);
      view.addEventListener('pointercancel', up, true);
    };
    // Learned MIDI pads and screen readers click without a pointer.
    b.onclick = (e) => {
      if (e.detail) return;
      hit(i, 1);
      if (kit.play === 'held') setTimeout(() => release(i), 250);
    };
    b.oncontextmenu = (e) => {
      e.preventDefault();
      if (i) cutTo(kit.cuts.filter((_, k) => k !== i));
    };
    return b;
  });
  const row = el('div', { className: 'clip-pads', role: 'group', ariaLabel: 'Pads' }, ...pads);
  // While a pad has the focus, the keys around it play the first sixteen.
  row.onkeydown = (e) => {
    const i = KEYS.indexOf(e.code);
    if (i < 0 || !pads[i] || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) hit(i, 1);
  };
  row.onkeyup = (e) => {
    const i = KEYS.indexOf(e.code);
    if (i >= 0 && pads[i]) release(i);
  };
  box.append(row, el('p', { className: 'clip-field-note', textContent: 'Click a pad once, then play the first sixteen with 1 to 4, Q to R, A to F and Z to V. Right-click a pad to join it to the one before. The step sequencer can play pieces too.' }));
  return {
    box,
    paint(index) {
      pads.forEach((b, i) => b.classList.toggle('playing', i === index));
    },
  };
}
