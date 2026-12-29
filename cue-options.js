// Per-cue timing panel: fade time and curve, transition, advance mode,
// pre-wait and operator notes. Folded away under a gear button on each row.
import { icon } from './icons.js';
import { readClockOrigin } from './show-clock.js';
import { ADVANCE, CURVES, TRANSITIONS } from './cue-timing.js';
import { GL_TRANSITION_NAMES } from './gl-transition-names.js';
import { MAX_SENDS, parseSendText, sendText } from './show-control.js';
import { pickCueTiming } from './clipboard.js';
import { cueOutputRows } from './output-cues.js';
import { SONG_ENDS } from './show-flow.js';
import { NEST_ENDS } from './nested-timelines.js';
import { GLIDES, placesOf } from './overlay-glide.js';

let ids = 0;
function field(labelText, control) {
  const label = document.createElement('label');
  label.className = 'cue-opt';
  const span = document.createElement('span');
  span.textContent = labelText;
  label.append(span, control);
  return label;
}
function select(options, value) {
  const s = document.createElement('select');
  for (const [v, l] of options) s.append(new Option(l, v));
  s.value = value;
  return s;
}

const customised = (cue) =>
  cue.fade !== undefined || cue.curve || cue.transition || cue.advance || cue.preWait || cue.notes || cue.sends || cue.keepLook || cue.jump !== undefined || cue.group || cue.skip || cue.song || cue.bpm || cue.sound || cue.nested || cue.from || cue.outputs || cue.glide;

export function cueOptionsEditor(cue, index, { showFade, onChange, count = () => 0, onSendTest = null, clipboard = null, onPaste = null, onFlow = () => {}, onSound = null, nested = null, scenes = () => [], overlays = () => [], onPlaces = () => {} }) {
  const panelId = 'cue-opts-' + ++ids;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button cue-opts-toggle';
  button.innerHTML = icon('gear');
  button.title = 'Cue ' + (index + 1) + ' timing, transition and notes';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', panelId);
  const panel = document.createElement('div');
  panel.className = 'cue-opts';
  panel.id = panelId;
  panel.hidden = true;
  button.classList.toggle('set', !!customised(cue));
  button.onclick = () => {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
  };

  const fade = document.createElement('input');
  fade.type = 'number';
  fade.min = 0;
  fade.max = 60;
  fade.step = 0.1;
  fade.placeholder = 'Show';
  fade.title = 'Empty uses the show crossfade (' + showFade() + ' s)';
  fade.value = cue.fade ?? '';
  fade.onchange = () => {
    const n = fade.value === '' ? undefined : Number(fade.value);
    if (n === undefined) delete cue.fade;
    else if (Number.isFinite(n) && n >= 0 && n <= 60) cue.fade = Math.round(n * 100) / 100;
    else fade.value = cue.fade ?? '';
    done();
  };
  const curve = select(CURVES, cue.curve || 'linear');
  const transition = select(TRANSITIONS, cue.transition || 'fade');
  // The 478 GL Transitions join the menu when it is first opened, so long cue lists stay light.
  const glGroup = document.createElement('optgroup');
  glGroup.label = 'GL Transitions (gl-transitions.com)';
  if (cue.transition?.startsWith('gl:')) {
    glGroup.append(new Option(cue.transition.slice(3), cue.transition));
    transition.append(glGroup);
    transition.value = cue.transition;
  }
  const fillGl = () => {
    if (glGroup.childElementCount > 1) return;
    const current = transition.value;
    glGroup.replaceChildren(
      ...GL_TRANSITION_NAMES.map(([name, description, author]) => {
        const o = new Option(name.replace(/([a-z])([A-Z])/g, '$1 $2'), 'gl:' + name);
        o.title = [description, author && 'by ' + author].filter(Boolean).join(' · ');
        return o;
      }),
    );
    if (!glGroup.parentNode) transition.append(glGroup);
    transition.value = current;
  };
  transition.addEventListener('pointerdown', fillGl);
  transition.addEventListener('focus', fillGl);
  transition.addEventListener('keydown', fillGl);
  const advance = select(ADVANCE, cue.advance || 'timer');
  const pre = document.createElement('input');
  pre.type = 'number';
  pre.min = 0;
  pre.max = 600;
  pre.step = 0.1;
  pre.value = cue.preWait || 0;
  const notes = document.createElement('textarea');
  notes.rows = 2;
  notes.maxLength = 500;
  notes.placeholder = 'Operator notes shown while this cue runs';
  notes.value = cue.notes || '';
  const pick = (el, key, def) => {
    el.onchange = () => {
      if (el.value === def) delete cue[key];
      else cue[key] = el.value;
      done();
    };
  };
  pick(curve, 'curve', 'linear');
  pick(transition, 'transition', 'fade');
  pick(advance, 'advance', 'timer');
  pre.onchange = () => {
    const n = Number(pre.value);
    if (Number.isFinite(n) && n > 0 && n <= 600) cue.preWait = Math.round(n * 100) / 100;
    else {
      delete cue.preWait;
      pre.value = 0;
    }
    done();
  };
  notes.onchange = () => {
    const t = notes.value.trim();
    if (t) cue.notes = t;
    else delete cue.notes;
    done();
  };
  function done() {
    button.classList.toggle('set', !!customised(cue));
    onChange();
  }
  const n = (el, unit) => {
    const wrap = document.createElement('span');
    wrap.className = 'cue-opt-unit';
    wrap.append(el, ' ' + unit);
    return wrap;
  };
  // Show control: where the show goes after this cue, trigger-only cues, and messages to send.
  const then = document.createElement('select');
  const fillThen = () => {
    const total = count();
    then.replaceChildren(new Option('The next cue', ''));
    for (let k = 0; k < total; k++) then.append(new Option('Jump to cue ' + (k + 1), String(k)));
    then.value = cue.jump !== undefined && cue.jump < total ? String(cue.jump) : '';
  };
  fillThen();
  then.addEventListener('pointerdown', fillThen);
  then.addEventListener('focus', fillThen);
  then.onchange = () => {
    if (then.value === '') delete cue.jump;
    else cue.jump = Number(then.value);
    syncTimes();
    done();
  };
  const number = (key, min, max, step, placeholder = '') => {
    const input = document.createElement('input');
    Object.assign(input, { type: 'number', min, max, step, placeholder, value: cue[key] ?? '' });
    input.onchange = () => {
      const v = Number(input.value);
      if (input.value === '') delete cue[key];
      else if (Number.isFinite(v) && v >= min && v <= max) cue[key] = step === 1 ? Math.round(v) : v;
      input.value = cue[key] ?? '';
      done();
    };
    return input;
  };
  // A jump can be taken a set number of times before the show moves on.
  const times = number('jumpTimes', 1, 999, 1, 'Always');
  times.title = 'Empty jumps every time. 3 jumps three times, then goes on to the next cue.';
  const timesField = field('Jump this often', times);
  const syncTimes = () => {
    if (cue.jump === undefined) delete cue.jumpTimes;
    timesField.hidden = cue.jump === undefined;
  };
  syncTimes();
  const plays = select([['', 'In its turn'], ...(index ? [['group', 'Together with the cue above']] : []), ['skip', 'Only when called']], cue.group && index ? 'group' : cue.skip ? 'skip' : '');
  plays.title = 'Together with the cue above: it sends its messages when that cue is taken, after its own pre-wait, and the look stays. Only when called: the list passes over it; use it for interludes, attract looks and extras you start by hand.';
  plays.onchange = () => {
    delete cue.group;
    delete cue.skip;
    if (plays.value) cue[plays.value] = true;
    done();
    onFlow();
  };
  const bpm = number('bpm', 20, 300, 0.1, 'Unchanged');
  bpm.title = 'Sets the tempo when this cue is taken';
  // Songs: a named stretch of the list that a note or its own timecode can start.
  const song = document.createElement('input');
  Object.assign(song, { type: 'text', maxLength: 72, value: cue.song || '', placeholder: 'Not the start of a song' });
  const songEnd = select(SONG_ENDS, cue.songEnd || 'next');
  pick(songEnd, 'songEnd', 'next');
  const songNote = number('songNote', 0, 127, 1, 'None');
  songNote.title = 'A MIDI note, 0 to 127 (middle C is 60), on any channel that starts this song';
  const songClock = document.createElement('input');
  Object.assign(songClock, { type: 'text', maxLength: 11, value: cue.songClock || '', placeholder: '01:00:00:00', spellcheck: false });
  songClock.title = 'With Follow timecode on, this song plays from this address';
  songClock.onchange = () => {
    const t = songClock.value.trim();
    try {
      if (t) cue.songClock = readClockOrigin(t);
      else delete cue.songClock;
      songClock.classList.remove('invalid');
      songClock.title = '';
      done();
    } catch (e) {
      songClock.classList.add('invalid');
      songClock.title = e.message;
    }
  };
  const songFields = [field('When the song ends', songEnd), field('Start on MIDI note', songNote), field('Start timecode', songClock)];
  const syncSong = () => songFields.forEach((f) => (f.hidden = !cue.song));
  syncSong();
  song.onchange = () => {
    const t = song.value.trim();
    if (t) cue.song = t;
    else for (const key of ['song', 'songEnd', 'songNote', 'songClock']) delete cue[key];
    syncSong();
    done();
    onFlow();
  };
  const keep = document.createElement('input');
  keep.type = 'checkbox';
  keep.checked = !!cue.keepLook;
  keep.onchange = () => {
    if (keep.checked) cue.keepLook = true;
    else delete cue.keepLook;
    done();
  };
  const sends = document.createElement('div');
  sends.className = 'cue-sends';
  const renderSends = () => {
    const list = cue.sends || [];
    const rows = list.map((s, k) => sendRow(sendText(s), k));
    if (list.length < MAX_SENDS) rows.push(sendRow('', list.length));
    sends.replaceChildren(...rows);
  };
  function sendRow(value, k) {
    const row = document.createElement('span');
    row.className = 'cue-send';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value;
    input.maxLength = 300;
    input.spellcheck = false;
    input.placeholder = '/osc/address 1  ·  note 1 60 127  ·  https://…';
    input.setAttribute('aria-label', 'Cue ' + (index + 1) + ' send ' + (k + 1));
    input.onchange = () => {
      const list = [...(cue.sends || [])];
      try {
        const parsed = parseSendText(input.value);
        if (parsed) list[k] = parsed;
        else list.splice(k, 1);
        input.classList.remove('invalid');
        input.title = '';
      } catch (e) {
        input.classList.add('invalid');
        input.title = e.message;
        return;
      }
      if (list.length) cue.sends = list.filter(Boolean);
      else delete cue.sends;
      renderSends();
      done();
    };
    row.append(input);
    if (value && onSendTest) {
      const test = document.createElement('button');
      test.type = 'button';
      test.className = 'text-button';
      test.textContent = 'Test';
      test.title = 'Send it now';
      test.onclick = () => onSendTest(cue.sends?.[k]);
      row.append(test);
    }
    return row;
  }
  renderSends();
  // A timeline of cues that plays inside this one.
  const inner = select([['', 'Its own look']], '');
  inner.setAttribute('aria-label', 'Cue ' + (index + 1) + ': what it plays');
  const fillInner = () => {
    inner.replaceChildren(new Option('Its own look', ''), ...(nested?.list() || []).map((t) => new Option('Timeline: ' + t.name, t.id)));
    inner.value = cue.nested?.id || '';
  };
  fillInner();
  inner.addEventListener('pointerdown', fillInner);
  inner.onchange = () => {
    try {
      nested.choose(cue, inner.value);
    } catch (e) {
      inner.value = cue.nested?.id || '';
      inner.title = e.message;
    }
  };
  // A video, a composition or a timeline can start part of the way in.
  const from = number('from', 0, 36000, 0.01, 'Its start');
  from.title = 'How far into the video, composition or timeline this cue starts';
  const nestedFields = [field('Shows', inner)];
  if (cue.nested) {
    const end = select(NEST_ENDS, cue.nested.end || 'loop');
    end.title = 'When the hold time of this cue is longer than its timeline';
    end.onchange = () => {
      cue.nested = { id: cue.nested.id, ...(end.value === 'hold' && { end: 'hold' }) };
      done();
      onFlow();
    };
    const row = document.createElement('span');
    row.className = 'cue-nested-tools';
    const mk = (text, title, run) => {
      const b = document.createElement('button');
      Object.assign(b, { type: 'button', className: 'text-button', textContent: text, title, onclick: run });
      b.setAttribute('aria-label', 'Cue ' + (index + 1) + ': ' + text.toLowerCase());
      row.append(b);
    };
    mk('Play it once through', 'Sets the hold time to the length of the timeline', () => {
      cue.seconds = Math.min(3600, nested.about(cue)?.length || cue.seconds);
      done();
      onFlow();
    });
    mk('Unpack into the list', 'Puts its cues here in place of this one', () => nested.unpack(index));
    nestedFields.push(field('After its last cue', end), field('Timeline', row));
  }
  // A sound file that plays with the cue.
  const soundBox = document.createElement('div');
  soundBox.className = 'cue-sound';
  const renderSound = () => {
    const s = cue.sound;
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'text-button';
    pick.textContent = s ? 'Change' : 'Choose a file';
    pick.setAttribute('aria-label', 'Cue ' + (index + 1) + (s ? ': change the sound' : ': choose a sound file'));
    const file = document.createElement('input');
    Object.assign(file, { type: 'file', accept: 'audio/*', hidden: true, className: 'cue-sound-file' });
    pick.onclick = () => file.click();
    file.onchange = async () => {
      if (!file.files[0]) return;
      pick.disabled = true;
      const asset = await onSound?.(file.files[0]);
      if (asset) {
        cue.sound = { ...cue.sound, from: undefined, hash: asset.hash, name: asset.name, duration: asset.duration };
        done();
      }
      renderSound();
    };
    if (!s) return soundBox.replaceChildren(pick, file);
    const name = document.createElement('span');
    name.textContent = s.name + ' (' + Math.floor(s.duration / 60) + ':' + String(Math.floor(s.duration % 60)).padStart(2, '0') + ')';
    const num = (label, key, def, max, step, scale = 1) => {
      const input = document.createElement('input');
      Object.assign(input, { type: 'number', min: 0, max, step, value: Math.round((s[key] ?? def) * scale * 100) / 100 });
      input.onchange = () => {
        const v = Math.min(max, Math.max(0, Number(input.value) || 0)) / scale;
        if (v === def) delete s[key];
        else s[key] = v;
        input.value = Math.round(v * scale * 100) / 100;
        done();
      };
      const wrap = document.createElement('label');
      wrap.append(label + ' ', input);
      return wrap;
    };
    const check = (label, key) => {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!s[key];
      input.onchange = () => {
        if (input.checked) s[key] = true;
        else delete s[key];
        done();
      };
      const wrap = document.createElement('label');
      wrap.append(input, ' ' + label);
      return wrap;
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'text-button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Cue ' + (index + 1) + ': remove the sound');
    remove.onclick = () => {
      delete cue.sound;
      renderSound();
      done();
    };
    soundBox.replaceChildren(name, pick, file, remove, num('Level %', 'level', 1, 200, 1, 100), num('Start at s', 'from', 0, Math.floor(s.duration), 0.1), num('Fade in s', 'fadeIn', 0, 60, 0.1),
      num('Fade out s', 'fadeOut', 0.5, 60, 0.1), check('Repeat', 'loop'), check('Play on under the next cues', 'carry'));
  };
  renderSound();
  // Where the overlays stand in this cue; they glide there when it is taken.
  const placesBox = document.createElement('div');
  placesBox.className = 'cue-sound cue-places';
  const renderPlaces = () => {
    const g = cue.glide;
    const button = (text, act, title = '') => {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'text-button', textContent: text, title });
      b.setAttribute('aria-label', 'Cue ' + (index + 1) + ': ' + text.toLowerCase());
      b.onclick = act;
      return b;
    };
    const keep = button(g ? 'Keep them as they are now' : 'Keep the overlays as they are now', () => {
      if (!overlays().length) return onPlaces(null);
      cue.glide = { ...cue.glide, places: placesOf(overlays()) };
      renderPlaces();
      done();
    }, 'Place, size, colour, opacity, and which ones are on');
    if (!g) return placesBox.replaceChildren(keep);
    const seconds = Object.assign(document.createElement('input'), { type: 'number', min: 0, max: 60, step: 0.1, value: g.seconds ?? '', placeholder: 'Fade', title: 'Empty takes as long as the fade of the cue' });
    seconds.onchange = () => {
      const v = Number(seconds.value);
      if (seconds.value === '' || !Number.isFinite(v)) delete g.seconds;
      else g.seconds = Math.min(60, Math.max(0, v));
      seconds.value = g.seconds ?? '';
      done();
    };
    const ease = select(Object.entries(GLIDES), g.ease || 'smooth');
    ease.onchange = () => {
      if (ease.value === 'smooth') delete g.ease;
      else g.ease = ease.value;
      done();
    };
    const wrap = (label, control) => {
      const l = document.createElement('label');
      l.append(label + ' ', control);
      return l;
    };
    const n = Object.keys(g.places).length;
    placesBox.replaceChildren(
      Object.assign(document.createElement('span'), { textContent: n + (n === 1 ? ' overlay' : ' overlays') + ' kept' }),
      keep,
      button('Try it', () => onPlaces(cue)),
      button('Let go', () => {
        delete cue.glide;
        renderPlaces();
        done();
      }),
      wrap('Takes s', seconds),
      wrap('Moves', ease),
    );
  };
  renderPlaces();
  const placesField = document.createElement('div');
  placesField.className = 'cue-opt cue-places-field';
  placesField.append(Object.assign(document.createElement('span'), { textContent: 'Overlays glide to' }), placesBox);
  // A div, not a label: a click between the rows must not open the first one.
  const outputsField = document.createElement('div');
  outputsField.className = 'cue-opt';
  outputsField.append(
    Object.assign(document.createElement('span'), { textContent: 'Single outputs', title: 'These projectors and screens show something else than the program in this cue. The others follow the program.' }),
    cueOutputRows(cue, { scenes, onChange: done, label: 'Cue ' + (index + 1) + ' ' }),
  );
  panel.append(
    field('Fade time', n(fade, 's')),
    field('Fade curve', curve),
    field('Transition', transition),
    field('Moves on', advance),
    field('Pre-wait', n(pre, 's')),
    field('Notes', notes),
    field('Look starts at', n(from, 's')),
    ...(nested ? nestedFields : []),
    field('Plays', plays),
    field('Then', then),
    timesField,
    field('Tempo', n(bpm, 'BPM')),
    field('Starts the song', song),
    ...songFields,
    field('Trigger only', Object.assign(document.createElement('span'), { className: 'cue-opt-unit' })),
    field('Send on take', sends),
    field('Sound', soundBox),
    placesField,
    outputsField,
  );
  const trig = panel.querySelectorAll('.cue-opt-unit');
  trig[trig.length - 1].append(keep, ' Keep the current look (only send)');
  // Copy this cue's timing (length, fade, curve, transition, advance, pre-wait)
  // and paste it onto this cue or every cue.
  if (clipboard && onPaste) {
    const row = document.createElement('div');
    row.className = 'cue-copy';
    const mk = (text, title) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'text-button';
      b.textContent = text;
      b.title = title;
      row.append(b);
      return b;
    };
    const copy = mk('Copy timing', 'Copy this cue\'s length, fade, curve, transition, advance and pre-wait');
    const paste = mk('Paste timing', 'Give this cue the copied timing');
    const all = mk('Paste to all cues', 'Give every cue the copied timing');
    copy.dataset.copy = 'cue-timing';
    paste.dataset.paste = 'cue-timing';
    all.dataset.pasteAll = 'cue-timing';
    const sync = () => (paste.disabled = all.disabled = !clipboard.has('cue-timing'));
    sync();
    copy.onclick = () => {
      clipboard.copy('cue-timing', pickCueTiming(cue));
      sync();
      onPaste(null, 'Copied the timing of cue ' + (index + 1) + '.');
    };
    paste.onclick = () => onPaste([index]);
    all.onclick = () => onPaste('all');
    panel.append(row);
  }
  return { button, panel };
}
