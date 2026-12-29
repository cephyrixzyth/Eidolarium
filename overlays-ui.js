// Live stage panel for the overlays (overlays.js): a list to switch each one on
// and off, and the settings of the one being edited.
import { BOARDS } from './flip-board.js';
import { SHADOWS, STYLED } from './letter-style.js';
import { FONTS, KINDS, MAX_IMAGES, MAX_IMAGE_CHARS, MAX_OVERLAYS, defaultOverlay, goodZone } from './overlays.js';
import { WALL_LAYOUTS, readDeed } from './guests.js';
import { COVER_STYLES } from './cover-art.js';
import { NOTE_COLOURS, NOTE_STYLES, readMidiFile } from './midi-notes.js';
import { DEED_HELP } from './stream-chat-ui.js';
import { BREATHS, BREATH_STYLES, BREATH_WORDS, stepsOf } from './breath-guide.js';
import { DRAW_STYLES, MAX_LIST, entriesOf, guestEntries } from './prize-draw.js';
import { MOVES } from './overlay-moves.js';
import { qrCode } from './qr.js';
import { keepLottie } from './lottie-lab.js';
import { ENDS } from './lottie-model.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const field = (label, input) => el('label', { className: 'cx-field' }, el('span', { textContent: label }), input);

/** An image file as a data URL small enough to travel in the show. */
export async function shrinkImage(file, largest = 1024) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => Promise.reject(new Error('This picture could not be read. Use PNG, JPEG, WebP or SVG.')));
    // An SVG has no pixels of its own: it is drawn at the largest size.
    const vector = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    const w0 = img.naturalWidth || 300,
      h0 = img.naturalHeight || 150;
    for (let size = largest; size >= 128; size = Math.round(size * 0.75)) {
      const scale = vector ? size / Math.max(w0, h0) : Math.min(1, size / Math.max(w0, h0));
      const c = el('canvas', { width: Math.max(1, Math.round(w0 * scale)), height: Math.max(1, Math.round(h0 * scale)) });
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/webp', 0.9);
      if (data.length <= MAX_IMAGE_CHARS) return data;
    }
    throw new Error('This picture is too large to keep in the show.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function mountOverlays({ host, getOverlays, change, notify = () => {}, links = () => [], hit = () => {}, spin = () => {}, guests = { raffle: () => null, open: () => false, ask: () => {} } }) {
  let editing = null;
  const winners = new Map(); // of the prize draws, since the studio was opened
  const kind = el('select', { id: 'overlay-kind', ariaLabel: 'Kind of overlay' });
  kind.append(...KINDS.map(([v, l]) => new Option(l, v)));
  const add = el('button', { type: 'button', className: 'secondary', id: 'overlay-add', textContent: 'Add' });
  const list = el('div', { className: 'seq-tracks', id: 'overlay-list' });
  host.append(
    el('section', { className: 'panel seq-panel', id: 'overlays-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Overlays' }), el('div', { className: 'seq-tools' }, kind, add)),
      el('p', { className: 'notes-empty', textContent: 'Text, clocks, tickers, logos, QR codes and score graphics over any look. {title}, {artist}, {scene}, {cue}, {show}, {bpm} and {time} are filled in.' }),
      list),
  );
  const set = (id, patch, redraw = true) => {
    change(getOverlays().map((o) => (o.id === id ? { ...o, ...patch } : o)));
    if (redraw) render();
  };
  add.onclick = () => {
    if (getOverlays().length >= MAX_OVERLAYS) return notify('A show holds ' + MAX_OVERLAYS + ' overlays.');
    const o = defaultOverlay(kind.value);
    if (o.kind === 'text') o.text = 'Text';
    if (o.kind === 'qr') o.text = links()[0] || 'https://';
    if (o.kind === 'lower') Object.assign(o, { title: '{artist}', subtitle: '{title}' });
    editing = o.id;
    change([...getOverlays(), o]);
    render();
  };

  function editor(o) {
    const box = el('div', { className: 'overlay-edit' });
    const text = (key, label, props = {}) => {
      const i = el(props.rows ? 'textarea' : 'input', { value: o[key] ?? '', ...props });
      // Typing shows at once; leaving the field tidies up.
      i.oninput = () => set(o.id, { [key]: i.value }, false);
      return field(label, i);
    };
    const number = (key, label, value, min, max, step, scale = 1) => {
      const i = el('input', { type: 'number', min, max, step, value: Math.round(value * scale * 100) / 100 });
      i.onchange = () => {
        if (!i.checkValidity() || i.value === '') return;
        // An outline or a glow that appears brings its colour with it.
        const appears = ['outline', 'glow'].includes(key) && !i.valueAsNumber !== !getOverlays().find((e) => e.id === o.id)?.[key];
        set(o.id, { [key]: i.valueAsNumber / scale }, appears);
      };
      return field(label, i);
    };
    const check = (key, label) => {
      const i = el('input', { type: 'checkbox', checked: !!o[key] });
      i.onchange = () => set(o.id, { [key]: i.checked });
      return field(label, i);
    };
    const colour = (key, label, value) => {
      const i = el('input', { type: 'color', value });
      i.oninput = () => set(o.id, { [key]: i.value }, false);
      return field(label, i);
    };
    const pick = (key, label, options, value) => {
      const s = el('select');
      s.append(...options.map(([v, l]) => new Option(l, v)));
      s.value = value;
      s.onchange = () => set(o.id, { [key]: s.value });
      return field(label, s);
    };
    box.append(text('name', 'Name', { type: 'text', maxLength: 40 }));
    if (o.kind === 'text') {
      box.append(text('text', 'Text, one line per row', { rows: 3, maxLength: 4000, className: 'overlay-text' }), check('ticker', 'Run as a ticker'));
      if (o.ticker) box.append(number('speed', 'Speed, % of the picture a second', o.speed ?? 0.15, 2, 200, 1, 100));
      else box.append(number('every', 'Next line every, s (0 shows all)', o.every || 0, 0, 3600, 1), check('shuffle', 'Mixed order'));
    }
    if (['text', 'clock', 'countdown'].includes(o.kind) && !o.ticker) box.append(pick('board', 'Shown on', BOARDS.filter(([v]) => v !== 'hands' || o.kind === 'clock'), o.board || ''));
    if (o.kind === 'clock') {
      const zone = el('input', { type: 'text', value: o.zone || '', placeholder: 'e.g. Asia/Tokyo', maxLength: 40 });
      zone.setAttribute('list', 'overlay-zones');
      zone.onchange = () => {
        if (zone.value.trim() && !goodZone(zone.value.trim())) return notify('Choose a place from the list, such as Asia/Tokyo.');
        set(o.id, { zone: zone.value.trim() || undefined });
      };
      const zones = el('datalist', { id: 'overlay-zones' });
      zones.append(...(Intl.supportedValuesOf?.('timeZone') || []).map((z) => new Option(z, z)));
      box.append(check('seconds', 'Seconds'), pick('hours', 'Hours', [['', 'As this computer shows them'], ['24', '24 hours'], ['12', '12 hours']], o.hours || ''), field('The time in (blank: here)', zone), zones);
      if (o.board === 'hands' && o.seconds) box.append(check('sweeps', 'The second hand glides'));
    }
    if (o.kind === 'countdown') {
      const daily = !o.until?.includes('T');
      const which = el('select');
      which.append(new Option('A time of day', 'time'), new Option('A date and time', 'date'));
      which.value = daily ? 'time' : 'date';
      which.onchange = () => {
        const d = new Date(Date.now() + 86400_000);
        set(o.id, { until: which.value === 'time' ? '20:00' : new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) });
      };
      const at = el('input', { type: daily ? 'time' : 'datetime-local', value: o.until?.length < 5 ? '0' + o.until : o.until || '20:00' });
      at.onchange = () => at.value && set(o.id, { until: at.value.slice(0, daily ? 5 : 16) }, false);
      box.append(field('Counts to', which), field('When', at), text('done', 'Then says', { type: 'text', maxLength: 200, placeholder: '0:00' }));
    }
    if (o.kind === 'image' || (o.kind === 'notes' && o.style === 'pictures')) {
      const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml,.svg', multiple: true });
      file.onchange = async () => {
        const images = [...(o.images || [])];
        try {
          for (const f of file.files) {
            if (images.length >= MAX_IMAGES) {
              notify('An overlay holds ' + MAX_IMAGES + ' pictures.');
              break;
            }
            images.push(await shrinkImage(f));
          }
        } catch (e) {
          notify(e.message);
        }
        set(o.id, { images });
      };
      box.append(field('Add pictures', file));
      if (o.kind === 'image' && (o.images || []).length > 1) box.append(number('every', 'Next picture every, s', o.every ?? 8, 1, 3600, 1));
      const shown = el('div', { className: 'overlay-images' });
      (o.images || []).forEach((src, i) => {
        const b = el('button', { type: 'button', className: 'secondary', title: 'Remove picture ' + (i + 1) }, el('img', { src, alt: '' }), ' Remove');
        b.onclick = () => set(o.id, { images: o.images.filter((_, k) => k !== i) });
        shown.append(b);
      });
      box.append(shown);
    }
    if (o.kind === 'animation') {
      const file = el('input', { type: 'file', accept: '.json,.lottie,application/json' });
      file.onchange = async () => {
        if (!file.files[0]) return;
        try {
          const kept = await keepLottie(file.files[0]);
          if (kept.missing || kept.expressions) notify(kept.missing ? 'Pictures that this animation keeps in other files are left out.' : 'This animation uses expressions, which are not carried out, so some parts may stand still.');
          set(o.id, { file: kept.file, colours: {}, words: {} });
        } catch (e) {
          notify(e.message);
        }
      };
      box.append(field('Animation (.json, .lottie)', file), pick('ends', 'At the end', Object.entries(ENDS), o.ends || 'loop'), number('speed', 'Speed %', o.speed ?? 1, 5, 400, 5, 100));
      if (!o.file) box.append(el('p', { className: 'notes-empty', textContent: 'Open an animation from After Effects or a Lottie library. Look at its licence before you show it.' }));
      (o.file?.colours || []).forEach((c, i) => {
        const input = el('input', { type: 'color', value: o.colours?.[c] || c });
        input.onchange = () => set(o.id, { colours: { ...o.colours, [c]: input.value } });
        box.append(field('Colour ' + (i + 1), input));
      });
      (o.file?.words || []).forEach((t, i) => {
        const input = el('input', { type: 'text', maxLength: 500, value: o.words?.[t] ?? t });
        input.onchange = () => set(o.id, { words: { ...o.words, [t]: input.value } });
        box.append(field('Words ' + (i + 1), input));
      });
    }
    if (o.kind === 'breath') {
      box.append(pick('pace', 'Pace', Object.entries(BREATHS).map(([k, [label]]) => [k, label]), o.pace), pick('style', 'Looks like', BREATH_STYLES, o.style));
      if (o.pace === 'own')
        ['In, s', 'Hold, s', 'Out, s', 'Hold after, s'].forEach((label, i) => {
          const s = el('input', { type: 'number', min: i % 2 ? 0 : 1, max: 30, step: 0.5, value: stepsOf(o)[i] });
          s.onchange = () => {
            if (!s.checkValidity() || s.value === '') return;
            const steps = [...stepsOf(getOverlays().find((e) => e.id === o.id) || o)];
            steps[i] = s.valueAsNumber;
            set(o.id, { steps }, false);
          };
          box.append(field(label, s));
        });
      BREATH_WORDS.forEach((word, i) => {
        if (!stepsOf(o)[i] || o.silent) return;
        const w = el('input', { type: 'text', maxLength: 40, value: (o.words || BREATH_WORDS)[i] });
        w.oninput = () => {
          const words = [...(getOverlays().find((e) => e.id === o.id)?.words || BREATH_WORDS)];
          words[i] = w.value;
          set(o.id, { words }, false);
        };
        box.append(field('Says: ' + word.toLowerCase() + (i === 3 ? ' after' : ''), w));
      });
      box.append(check('silent', 'No words'), check('counts', 'Count the seconds'));
    }
    if (o.kind === 'prize') {
      box.append(pick('style', 'Looks like', DRAW_STYLES, o.style), pick('from', 'Who takes part', [['', 'A list of names'], ['guests', 'Guests, from their phones']], o.from || ''));
      if (o.from === 'guests') {
        const raffle = guests.raffle(),
          can = guests.open();
        const prize = el('input', { type: 'text', maxLength: 120, placeholder: 'What can be won?', value: raffle?.text || '' });
        const open = el('button', { type: 'button', className: 'secondary', textContent: !raffle ? 'Let guests join' : raffle.open ? 'Close the list' : 'Open the list again', disabled: !can });
        open.onclick = () => guests.ask(!raffle ? { do: 'raffle', text: prize.value } : { do: 'raffle-open', open: !raffle.open });
        const away = el('button', { type: 'button', className: 'text-button', textContent: 'Empty the list', hidden: !raffle });
        away.onclick = () => guests.ask({ do: 'raffle-forget' });
        prize.disabled = !!raffle;
        box.append(field('Text on the phones', prize), el('div', { className: 'seq-tools' }, open, away), el('p', { className: 'notes-empty', textContent: can ? 'Guests join on the guest page and get a number. The names are what they typed, so look through them before you show them.' : 'Turn on the guest page in Settings first.' }), check('names', 'Show their names, not only numbers'));
        const people = el('ul', { className: 'draw-people' });
        for (const e of guestEntries(raffle, true).slice(-200).reverse()) {
          const out = el('button', { type: 'button', className: 'text-button', textContent: 'Remove', ariaLabel: 'Remove ' + e.name });
          out.onclick = () => guests.ask({ do: 'raffle-remove', number: e.guest });
          people.append(el('li', {}, el('span', { textContent: e.name + (raffle.won.includes(e.guest) ? ' (won)' : ''), dir: 'auto' }), out));
        }
        box.append(people);
      } else box.append(text('entries', 'Names or prizes, one per line', { rows: 6, maxLength: MAX_LIST, className: 'overlay-text', placeholder: 'Ada\nBen x 3 (three chances)' }));
      const then = el('input', { type: 'text', value: o.then || '', maxLength: 140, placeholder: 'does nothing' });
      then.onchange = () => {
        then.setCustomValidity(then.value.trim() && !readDeed(then.value) ? DEED_HELP : '');
        if (then.reportValidity()) set(o.id, { then: then.value.trim() || undefined }, false);
      };
      box.append(number('spins', 'Turns for, s', o.spins, 1, 60, 1), check('takeOut', 'Whoever wins leaves the list'));
      const confetti = el('input', { type: 'checkbox', checked: o.confetti !== false });
      confetti.onchange = () => set(o.id, { confetti: confetti.checked });
      box.append(field('Confetti for the winner', confetti), field('And then', then));
      if (o.gone?.length) {
        const back = el('button', { type: 'button', className: 'secondary', textContent: 'Put the winners back (' + o.gone.length + ')' });
        back.onclick = () => set(o.id, { gone: undefined });
        box.append(back);
      }
    }
    if (o.kind === 'qr') {
      const f = text('text', 'Link or text', { type: 'text', maxLength: 213 });
      const input = f.querySelector('input');
      const typed = input.oninput;
      input.oninput = () => {
        typed();
        let error = '';
        try {
          qrCode(input.value);
        } catch (e) {
          error = e.message;
        }
        input.setCustomValidity(error);
        input.reportValidity();
      };
      box.append(f);
      for (const link of links()) {
        const b = el('button', { type: 'button', className: 'text-button', textContent: 'Use ' + link });
        b.onclick = () => set(o.id, { text: link });
        box.append(b);
      }
    }
    if (o.kind === 'lower') box.append(text('title', 'Title', { type: 'text', maxLength: 120 }), text('subtitle', 'Subtitle', { type: 'text', maxLength: 160 }));
    if (o.kind === 'score') box.append(text('home', 'Home', { type: 'text', maxLength: 40 }), text('away', 'Away', { type: 'text', maxLength: 40 }));
    box.append(
      number('x', 'Across %', o.x, 0, 100, 0.5, 100),
      number('y', 'Down %', o.y, 0, 100, 0.5, 100),
      number('size', ['image', 'animation'].includes(o.kind) ? 'Width %' : 'Height %', o.size, 1, 100, 0.5, 100),
      number('opacity', 'Opacity %', o.opacity ?? 1, 0, 100, 1, 100),
      number('turned', 'Turned °', o.turned ?? 0, -180, 180, 1),
      number('fade', 'Fade, s', o.fade ?? 0.4, 0, 10, 0.1),
      pick('enter', 'Comes in', MOVES, o.enter || 'fade'),
      pick('leave', 'Goes out', MOVES, o.leave || 'fade'),
      number('stays', 'A hit shows it for, s', o.stays ?? 2, 0.2, 60, 0.1),
      check('thrown', 'Thrown by the Logo hit key'),
    );
    if (o.kind === 'image') box.append(check('burns', 'A hit burns it into MilkDrop presets'));
    if (['vote', 'wall', 'notes', 'chat', 'captions', 'karaoke'].includes(o.kind)) box.append(number('width', 'Width %', o.width ?? 0.9, 10, 100, 1, 100));
    if (o.kind === 'cover') {
      box.append(pick('style', 'Style', COVER_STYLES, o.style || 'square'), check('still', 'Stands still'));
      box.append(el('p', { className: 'notes-empty', textContent: 'The cover comes with the track in Now playing: from this computer’s media player, an audio file or Pioneer players.' }));
    }
    if (o.kind === 'captions') box.append(text('lang', 'Language (empty for as spoken)', { type: 'text', maxLength: 12, placeholder: 'nl' }), number('lines', 'Lines', o.lines ?? 2, 1, 6, 1), number('seconds', 'A line stays for, s (0 for always)', o.seconds ?? 6, 0, 60, 0.5));
    if (o.kind === 'karaoke') {
      const shown = (key, label) => {
        const c = el('input', { type: 'checkbox', checked: o[key] !== false });
        c.onchange = () => set(o.id, { [key]: c.checked });
        return field(label, c);
      };
      box.append(number('high', 'Height %', o.high ?? 0.85, 10, 100, 1, 100), colour('sung', 'Colour of what is sung', o.sung || '#ffd23f'), colour('sung2', 'Of the second voice', o.sung2 || '#6fd3ff'), shown('nextLine', 'The next line'), shown('notes', 'The notes'), shown('points', 'The points'), shown('queue', 'Who comes after the next singer'), shown('video', 'The song’s own video'), check('clear', 'See through the background of CD+G songs'));
      box.append(el('p', { className: 'notes-empty', textContent: 'The Karaoke panel holds the songs and the queue. Height % sets the size of the words.' }));
    }
    if (o.kind === 'chat') box.append(number('high', 'Height %', o.high ?? 0.6, 10, 100, 1, 100), number('seconds', 'Messages stay for, s (0 for always)', o.seconds ?? 30, 0, 600, 1), check('events', 'Only bits, points, Super Chats and subscriptions'));
    if (o.kind === 'keys') box.append(number('seconds', 'Shows for, s', o.seconds ?? 2, 0.5, 12, 0.5));
    if (o.kind === 'notes') {
      const live = el('input', { type: 'checkbox', checked: o.live !== false });
      live.onchange = () => set(o.id, { live: live.checked });
      const file = el('input', { type: 'file', accept: '.mid,.midi,audio/midi' });
      file.onchange = async () => {
        try {
          const f = file.files[0];
          if (f) set(o.id, { notes: readMidiFile(new Uint8Array(await f.arrayBuffer())), file: f.name.slice(0, 80), follow: o.follow || 'shown', style: ['rise'].includes(o.style) ? 'fall' : o.style });
        } catch (e) {
          notify(e.message);
        }
      };
      box.append(
        pick('style', 'Style', NOTE_STYLES, o.style || 'rise'), pick('colours', 'Colours', NOTE_COLOURS, o.colours || 'note'),
        number('low', 'Lowest note', o.low ?? 36, 0, 115, 1), number('high', 'Highest note', o.high ?? 96, 12, 127, 1),
        number('seconds', 'Seconds in view', o.seconds ?? 3, 0.5, 12, 0.5), check('labels', 'Note names'), field('What I play', live), field(o.notes ? 'Other MIDI file (now ' + o.file + ')' : 'MIDI file', file),
      );
      if (o.notes) {
        const drop = el('button', { type: 'button', className: 'text-button', textContent: 'Remove the file' });
        drop.onclick = () => set(o.id, { notes: undefined, file: undefined });
        box.append(pick('follow', 'The file starts', [['shown', 'When this is switched on'], ['song', 'With the song that plays']], o.follow || 'shown'), number('offset', 'File ahead by, s', o.offset || 0, -60, 60, 0.05), drop);
      }
    }
    if (o.kind === 'wall') {
      box.append(pick('layout', 'Layout', WALL_LAYOUTS, o.layout || 'grid'), pick('show', 'Show', [['all', 'Photos and messages'], ['photos', 'Photos'], ['messages', 'Messages']], o.show || 'all'), number('every', o.layout === 'row' ? 'Seconds for one card' : 'Next one every, s', o.every ?? 6, 1, 3600, 1));
      if ((o.layout || 'grid') === 'grid') box.append(number('count', 'Most at once', o.count ?? 12, 1, 40, 1));
    }
    if (o.kind === 'code') box.append(number('rows', 'Lines', o.rows ?? 18, 3, 40, 1));
    if (!['image', 'qr', 'cover'].includes(o.kind)) {
      const font = el('select');
      font.append(...FONTS.map(([v, l]) => new Option(l, v)));
      font.value = o.font || FONTS[0][0];
      font.onchange = () => set(o.id, { font: font.value }, false);
      const band = el('input', { type: 'checkbox', checked: !!o.back });
      band.onchange = () => set(o.id, { back: band.checked ? '#101418' : undefined });
      box.append(field('Typeface', font), check('light', 'Light weight'), colour('color', 'Colour', o.color || '#ffffff'), field('Band behind', band));
      if (o.back) box.append(colour('back', 'Band colour', o.back));
      if (STYLED.has(o.kind)) {
        // Changing one of these shows or hides the fields that belong to it.
        box.append(number('outline', 'Outline, % of the letters', o.outline ?? 0, 0, 30, 0.5, 100));
        if (o.outline) box.append(colour('outlineColor', 'Outline colour', o.outlineColor || '#000000'));
        box.append(number('glow', 'Glow %', o.glow ?? 0, 0, 100, 1, 100));
        if (o.glow) box.append(colour('glowColor', 'Glow colour', o.glowColor || '#ffffff'));
        box.append(pick('shadow', 'Shadow', SHADOWS, o.shadow || ''));
        if (o.shadow === 'drop')
          box.append(
            colour('shadowColor', 'Shadow colour', o.shadowColor || '#000000'),
            number('shadowAngle', 'Shadow falls towards °', o.shadowAngle ?? 45, -180, 180, 1),
            number('shadowAway', 'Shadow away, %', o.shadowAway ?? 0.08, 0, 100, 1, 100),
            number('shadowSoft', 'Shadow softness %', o.shadowSoft ?? 0.05, 0, 100, 1, 100)
          );
      }
    }
    return box;
  }
  function render() {
    const items = getOverlays();
    list.replaceChildren(
      ...items.flatMap((o, i) => {
        const on = el('button', { type: 'button', className: 'secondary', textContent: o.on ? 'On' : 'Off' });
        on.setAttribute('aria-pressed', String(o.on));
        on.setAttribute('aria-label', o.name + ' on screen');
        on.onclick = () => set(o.id, { on: !o.on });
        const throwIt = el('button', { type: 'button', className: 'secondary', textContent: 'Hit', title: 'Throw it on for a moment', ariaLabel: 'Hit ' + o.name });
        throwIt.onclick = () => hit(o.id);
        const edit = el('button', { type: 'button', className: 'secondary', textContent: editing === o.id ? 'Close' : 'Edit' });
        edit.setAttribute('aria-label', (editing === o.id ? 'Close ' : 'Edit ') + o.name);
        edit.setAttribute('aria-expanded', String(editing === o.id));
        edit.onclick = () => {
          editing = editing === o.id ? null : o.id;
          render();
        };
        const row = el('div', { className: 'seq-head' }, on, el('strong', { textContent: o.name }));
        if (o.kind === 'score')
          for (const [key, name] of [['homeScore', o.home || 'Home'], ['awayScore', o.away || 'Away']]) {
            const less = el('button', { type: 'button', className: 'secondary', textContent: '−', ariaLabel: name + ' one less' });
            const more = el('button', { type: 'button', className: 'secondary', textContent: '+', ariaLabel: name + ' one more' });
            less.onclick = () => set(o.id, { [key]: Math.max(0, (o[key] || 0) - 1) });
            more.onclick = () => set(o.id, { [key]: Math.min(999, (o[key] || 0) + 1) });
            row.append(el('span', { textContent: name + ' ' + (o[key] || 0) }), less, more);
          }
        if (o.kind === 'prize') {
          const turn = el('button', { type: 'button', className: 'secondary', textContent: 'Spin', ariaLabel: 'Spin ' + o.name });
          turn.onclick = () => spin(o.id);
          const left = entriesOf(o, guests.raffle()).length;
          row.append(turn, el('span', { textContent: (winners.has(o.id) ? winners.get(o.id) + ' won. ' : '') + left + (left === 1 ? ' entry' : ' entries'), role: 'status' }));
        }
        const up = el('button', { type: 'button', className: 'text-button', textContent: 'Behind', title: 'Move behind the one before it', disabled: !i });
        up.onclick = () => {
          const next = [...items];
          next.splice(i - 1, 0, next.splice(i, 1)[0]);
          change(next);
          render();
        };
        const remove = el('button', { type: 'button', className: 'text-button', textContent: 'Delete' });
        remove.setAttribute('aria-label', 'Delete ' + o.name);
        remove.onclick = () => {
          change(items.filter((x) => x.id !== o.id));
          render();
        };
        row.append(throwIt, edit, up, remove);
        return editing === o.id ? [row, editor(o)] : [row];
      }),
    );
  }
  render();
  let people = '',
    late = false;
  // Not while somebody types in the panel: the field would be gone.
  const soon = () => {
    late = list.contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
    if (!late) render();
  };
  list.addEventListener('focusout', () => late && setTimeout(soon));
  return {
    render,
    won(id, name) {
      winners.set(id, name);
      soon();
    },
    /** Guests joined or left the draw. */
    joined() {
      const next = JSON.stringify(guests.raffle() || null);
      if (next === people || !getOverlays().some((o) => o.kind === 'prize')) return;
      people = next;
      soon();
    },
  };
}
