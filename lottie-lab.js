// Lottie animations as an engine of the Workshop: on the clock, on the beat or
// moved by the music, with other colours and words.
import { buildForm, element, withMotion } from './lab-form.js';
import { storeModel } from './media-assets.js';
import { readZip } from './show-package.js';
import { fileRow } from './vector-lab.js';
import { ENDS, FITS, LAYOUTS, LOTTIE_NAMES as NAMES, RUNS, createRun, describeLottie, lottieDefaults, lottieLimits as limits, lottieMotion, placeOf, readLottie, spotsOf, validateLottie } from './lottie-model.js';
import { createLottie, lottieFile } from './lottie-draw.js';

/** Stores an animation someone opened and returns what a scene or overlay keeps of it. */
export async function keepLottie(file) {
  const { doc, missing } = await readLottie(file, readZip),
    found = describeLottie(doc),
    stored = await storeModel(new File([JSON.stringify(doc)], file.name));
  return { file: { ...stored, ...found }, missing, expressions: found.expressions };
}

function editor(host, initial, edit) {
  const form = buildForm(host, initial, validateLottie, edit);
  const box = form.group('Animation');
  const note = element('p');
  note.className = 'hint';
  fileRow(form, box, 'Open a file (.json, .lottie)', '.json,.lottie,application/json', async (file) => {
    const kept = await keepLottie(file);
    note.dataset.more = [kept.missing ? 'Pictures it keeps in other files are left out.' : '', kept.expressions ? 'It uses expressions, which are not carried out, so some parts may stand still.' : ''].filter(Boolean).join(' ');
    return { file: kept.file, from: 0, to: 1, colours: {}, words: {} };
  });
  box.append(note);
  form.bindings.push((s) => (note.textContent = s.file ? s.file.name + ': ' + s.file.seconds.toFixed(1) + ' s, ' + s.file.w + ' × ' + s.file.h + '. ' + (note.dataset.more || '') : 'Open an animation from After Effects or a Lottie library. Look at its licence before you show it.'));
  const time = form.group('Timing');
  form.select(time, 'run', 'Runs with', RUNS);
  form.select(time, 'ends', 'At the end', ENDS);
  const rows = {};
  for (const key of ['speed', 'beats', 'at', 'from', 'to']) {
    form.range(time, key, NAMES[key], limits[key], key === 'speed' ? '×' : '');
    rows[key] = time.lastElementChild;
  }
  const ends = time.querySelector('[data-param=ends]').parentElement;
  const part = element('select');
  form.row(time, 'Part', part);
  const partRow = time.lastElementChild;
  part.onchange = () => {
    const p = form.get().file?.parts[Number(part.value)];
    form.change(p ? { from: p.from, to: p.to } : { from: 0, to: 1 });
  };
  form.bindings.push((s) => {
    rows.speed.hidden = !['clock', 'hit'].includes(s.run);
    rows.beats.hidden = s.run !== 'beat';
    rows.at.hidden = s.run !== 'hand';
    ends.hidden = !['clock', 'beat'].includes(s.run);
    const parts = s.file?.parts || [];
    partRow.hidden = !parts.length;
    part.replaceChildren(new Option('The whole animation', '-1'), ...parts.map((p, i) => new Option(p.name, i)));
    part.value = String(parts.findIndex((p) => Math.abs(p.from - s.from) < 0.0006 && Math.abs(p.to - s.to) < 0.0006));
  });
  const paint = form.group('Its colours');
  let seen = '';
  const words = form.group('Its words');
  form.bindings.push((s) => {
    const key = s.file?.hash || '';
    paint.hidden = !s.file?.colours.length;
    words.hidden = !s.file?.words.length;
    if (key === seen) return;
    seen = key;
    for (const b of [paint, words]) for (const n of [...b.children].slice(1)) n.remove();
    (s.file?.colours || []).forEach((c, i) => {
      const input = Object.assign(element('input'), { type: 'color', value: s.colours[c] || c });
      input.oninput = () => form.change({ colours: { ...form.get().colours, [c]: input.value } });
      form.row(paint, 'Colour ' + (i + 1), input);
    });
    (s.file?.words || []).forEach((t, i) => {
      const input = Object.assign(element('input'), { type: 'text', maxLength: 500, value: s.words[t] ?? t });
      input.oninput = () => form.change({ words: { ...form.get().words, [t]: input.value } });
      form.row(words, 'Words ' + (i + 1), input);
    });
  });
  const place = form.group('Place');
  form.select(place, 'fit', 'Shown', FITS);
  form.select(place, 'layout', 'How often', LAYOUTS);
  for (const key of ['copies', 'delay', 'size', 'x', 'y', 'turn', 'spin', 'response']) {
    form.range(place, key, NAMES[key], limits[key]);
    rows[key] = place.lastElementChild;
  }
  form.bindings.push((s) => {
    rows.copies.hidden = ['one', 'mirror'].includes(s.layout);
    rows.delay.hidden = s.layout === 'one';
  });
  form.sync();
  return () => form.dispose();
}

const prepare = async (s) => (s.file ? lottieFile(s.file) : null);
function player(canvas, initial, prepared) {
  const g = canvas.getContext('2d');
  let s = initial,
    arts = [],
    dressed = '',
    waiting = null;
  const run = createRun();
  // Copies that run later each need a player of their own; a dozen moments are plenty.
  const count = () => (s.layout === 'one' || !s.delay ? 1 : Math.min(12, s.layout === 'mirror' ? 2 : s.copies)),
    key = () => JSON.stringify([s.colours, s.words, count()]);
  function build() {
    dressed = key();
    // The old ones stay until the new ones have their pictures.
    for (const a of waiting || []) a.dispose();
    waiting = prepared ? Array.from({ length: count() }, () => createLottie(prepared, s)) : [];
    change();
  }
  function change() {
    if (!waiting?.every((a) => a.ready)) return;
    for (const a of arts) a.dispose();
    [arts, waiting] = [waiting, null];
  }
  build();
  return {
    setSettings(next, now) {
      const file = now !== prepared;
      s = next;
      prepared = now;
      if (file || key() !== dressed) build();
    },
    async seekOffline() {
      for (let i = 0; waiting && i < 200; i++) {
        change();
        if (waiting) await new Promise((r) => setTimeout(r, 25));
      }
    },
    render(t, controls, audio, animated = {}) {
      const { width: w, height: h } = canvas;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
      if (waiting) change();
      if (!s.file || !arts.length) return;
      const v = withMotion(s, lottieMotion, animated),
        passes = run.next(s, t * (0.4 + 1.2 * controls.motion), audio, s.file.seconds, v),
        wide = s.file.w / s.file.h,
        box = w / h,
        grow = v.size * (0.65 + 0.7 * controls.scale) * (1 + 0.5 * v.response * (audio?.bass || 0)),
        // Half the height of one copy that just fits, in halves of the picture.
        fit = s.fit === 'cover' ? Math.max(1, box / wide) : Math.min(1, box / wide);
      g.globalAlpha = Math.min(1, 0.61 + 0.6 * controls.intensity);
      g.filter = controls.hue ? 'hue-rotate(' + Math.round(controls.hue) + 'deg)' : 'none';
      spotsOf(s, box, wide).forEach((spot, i) => {
        const place = passes === null ? (s.run === 'level' ? run.level : v.at) : placeOf(passes - i * v.delay, s.run === 'hit' ? 'hold' : s.ends),
          at = Math.max(0, s.from) + place * (s.to - s.from),
          high = h * grow * (s.layout === 'one' ? fit : spot.size * (s.layout === 'mirror' ? fit * 2 : 1)),
          art = arts[v.delay ? i % arts.length : 0].at(at, Math.min(4096, high * wide), Math.min(4096, high));
        if (!art) return;
        g.setTransform(1, 0, 0, 1, w / 2 + (spot.x * h) / 2 + (v.x * w) / 2, h / 2 + (spot.y * h) / 2 + (v.y * h) / 2);
        g.rotate(((v.turn + spot.turn + s.spin * t) * Math.PI) / 180);
        if (spot.flip) g.scale(-1, 1);
        g.drawImage(art, (-high * wide) / 2, -high / 2, high * wide, high);
      });
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.filter = 'none';
      g.globalAlpha = 1;
    },
    dispose() {
      for (const a of [...arts, ...(waiting || [])]) a.dispose();
      waiting = null;
      arts = [];
    },
  };
}
export const lottieLab = { id: 'lottie', title: 'Vector animation (Lottie)', defaults: lottieDefaults, validate: validateLottie, motionTargets: lottieMotion, mountEditor: editor, createPlayer: player, prepare };
