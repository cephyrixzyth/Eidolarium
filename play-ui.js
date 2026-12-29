// The Play by hand panel on the Live stage: the pad, the instruments, their
// controls and the loops. The playing itself is in play.js.
import { icon } from './icons.js';
import { INSTRUMENTS, INSTRUMENT_KEYS, MAX_OWN, cleanValues, instrumentOf, keyPlace, playItems } from './play-model.js';
import { MAX_LOOPS } from './play-loops.js';
import { typingTarget } from './settings.js';

const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
const SPAN = 60; // of a hold that is a tap, in thousandths of the pad
// The controls in the groups they are shown in.
const GROUPS = [
  ['The look', ['look', 'length', 'size', 'count', 'spread', 'speed', 'wobble', 'hue', 'hueSpread', 'colours', 'ink'], true],
  ['How it answers your hand', ['attack', 'release', 'weight', 'throw', 'path', 'roam', 'music'], true],
  ['What happens to it afterwards', ['driftX', 'driftY', 'zoom', 'twist', 'turn', 'edge', 'copies', 'mirror', 'blend', 'opacity']],
  ['Picture tools', ['settle', 'jelly']],
  ['Your hand also moves', ['across', 'up', 'reach', 'letGo', 'back']],
];

export function mountPlay({ host, play, get, change, settings, targets, getFrame, notify, connectMidi }) {
  const items = new Map(playItems(targets).map((i) => [i.key.slice(5), i])),
    inputs = new Map();
  const button = (id, text, title, cls = 'secondary') => {
    const b = el('button', { type: 'button', id, className: cls, textContent: text, title });
    return b;
  };
  const toggle = (id, text, title) => {
    const b = button(id, text, title);
    b.setAttribute('aria-pressed', 'false');
    return b;
  };
  const shown = (i, v) => (i.unit === '%' ? Math.round(v * 100) + '%' : i.min === -1 ? Math.round(v * 100) : Math.round(v * 100) / 100) + (i.unit === '%' ? '' : i.unit);
  function control(key) {
    const i = items.get(key),
      id = 'play-' + key;
    let input;
    if (i.type === 'select') {
      input = el('select', { id });
      input.append(...i.options.map(([v, l]) => new Option(l, v)));
      input.onchange = () => settings.set(i.key, input.value);
    } else if (i.type === 'bool') {
      input = el('input', { type: 'checkbox', id });
      input.onchange = () => settings.set(i.key, input.checked);
      inputs.set(key, { i, input });
      return el('label', { className: 'st-check', title: i.help || '' }, input, ' ' + i.label);
    } else {
      input = el('input', { type: 'range', id, min: i.min, max: i.max, step: i.step });
      input.dataset.default = i.default;
      input.oninput = () => settings.set(i.key, Number(input.value));
    }
    const out = i.type === 'range' && el('output');
    if (out) out.htmlFor = id;
    inputs.set(key, { i, input, out });
    return el('label', { className: 'play-field', title: i.help || '' }, el('span', {}, i.label, ...(out ? [out] : [])), input);
  }
  function syncControls(keys = [...inputs.keys()]) {
    for (const key of keys) {
      const c = inputs.get(key);
      if (!c) continue;
      const v = settings.get(c.i.key);
      if (c.i.type === 'bool') c.input.checked = v;
      else c.input.value = v;
      if (c.out) {
        c.out.textContent = key === 'length' && v >= 0.995 ? 'stays' : shown(c.i, v);
        c.input.style.setProperty('--value', ((v - c.i.min) / (c.i.max - c.i.min)) * 100 + '%');
      }
    }
  }

  const on = el('input', { type: 'checkbox', id: 'play-on' }),
    wipe = button('play-clear', 'Clear', 'Wipe what was played. Emitters go on.');
  // ── The pad ──
  const pad = el('canvas', { className: 'play-pad', id: 'play-pad', width: 640, height: 360 });
  pad.setAttribute('role', 'img');
  pad.setAttribute('aria-label', 'Play here with a mouse, pen or your fingers. With Play from the keyboard on, the letter keys play too.');
  const pin = toggle('play-pin', 'Keep them playing', 'Each touch leaves an emitter that plays by itself. Drag one to move it, tap it to take it away.'),
    keys = toggle('play-keys', 'Play from the keyboard', 'The three rows of letters play the picture as they lie on the keyboard. 1 to 0 choose an instrument, Space holds. Esc ends it.'),
    hold = toggle('play-hold', 'Hold', 'What you play goes on after you let go, until you press this again.'),
    large = toggle('play-large', 'Large pad', 'Fill the window with the pad. Esc brings the studio back.'),
    unpin = button('play-unpin', 'Remove all emitters', 'Takes every emitter away', 'text-button');
  const box = el('div', { className: 'play-stage' }, pad, el('div', { className: 'play-row' }, pin, keys, hold, large, unpin));
  // ── Loops ──
  const record = toggle('play-record', 'Record a loop', 'Play something, then press again: it repeats, as long as it was. It does not wait for the beat.'),
    loopList = el('div', { className: 'play-loops' });
  loopList.setAttribute('role', 'group');
  loopList.setAttribute('aria-label', 'Loops');
  box.append(el('div', { className: 'play-row' }, record, loopList), control('loopSpeed'));

  // ── Instruments ──
  const cards = el('div', { className: 'play-instruments' }),
    name = el('input', { type: 'text', id: 'play-name', maxLength: 40, placeholder: 'Name' }),
    save = button('play-save', 'Save', 'Keep these controls as an instrument, saved with the show');
  cards.setAttribute('role', 'group');
  cards.setAttribute('aria-label', 'Instruments');
  name.setAttribute('aria-label', 'Name of the instrument');
  const all = () => [...INSTRUMENTS, ...get().instruments];
  const same = (a, b) => INSTRUMENT_KEYS.every((k) => a[k] === b[k]);
  function choose(index) {
    const it = all()[index];
    if (!it) return false;
    for (const [k, v] of Object.entries(it.values)) settings.set('play.' + k, v);
    return true;
  }
  let cardsFor = '';
  function syncCards() {
    const list = all(),
      now = instrumentOf(settings.values()),
      key = list.map((i) => i.name).join('\n');
    if (key !== cardsFor) {
      cardsFor = key;
      cards.replaceChildren(
        ...list.map((it, index) => {
          const b = button('play-instrument-' + (index + 1), it.name, index < 10 ? 'Key ' + ((index + 1) % 10) + ' while the keyboard plays' : '');
          b.onclick = () => choose(index);
          if (index < INSTRUMENTS.length) return b;
          const drop = el('button', { type: 'button', className: 'icon-button', innerHTML: icon('trash'), title: 'Remove ' + it.name });
          drop.setAttribute('aria-label', 'Remove ' + it.name);
          drop.onclick = () => {
            change({ instruments: get().instruments.filter((o) => o.name !== it.name) });
            syncCards();
          };
          return el('span', { className: 'play-own' }, b, drop);
        }),
      );
    }
    list.forEach((it, i) => cards.querySelector('#play-instrument-' + (i + 1))?.setAttribute('aria-pressed', String(same(it.values, now))));
  }
  save.onclick = () => {
    const text = name.value.trim();
    if (!text) return name.focus();
    if (INSTRUMENTS.some((i) => i.name === text)) return notify('That name is taken by an instrument that comes with the studio.');
    const rest = get().instruments.filter((i) => i.name !== text);
    if (rest.length >= MAX_OWN) return notify('A show keeps ' + MAX_OWN + ' instruments. Remove one first.');
    change({ instruments: [...rest, { name: text, values: cleanValues(instrumentOf(settings.values())) }] });
    name.value = '';
    syncCards();
    notify('Saved the instrument ' + text + ' with the show.');
  };
  const midi = control('midi');
  const fields = GROUPS.map(([title, list, open]) => el('details', { className: 'play-group', open: !!open }, el('summary', { textContent: title }), el('div', { className: 'play-fields' }, ...list.map(control))));
  const body = el('div', { className: 'play-body' }, box, el('div', { className: 'play-side' }, cards, el('div', { className: 'play-row' }, name, save), ...fields, midi));
  host.append(
    el(
      'section',
      { className: 'panel seq-panel play-panel', id: 'play-panel' },
      el('div', { className: 'panel-title' }, el('h2', { textContent: 'Play by hand' }), el('div', { className: 'seq-tools' }, el('label', { className: 'st-check' }, on, ' Play over the program'), wipe)),
      el('p', { className: 'hint', textContent: 'Touch, drag, hold and let go: the picture answers your hand, not the beat. Play with several fingers, the letter keys, MIDI notes or a tablet.' }),
      body,
    ),
  );

  on.onchange = () => play.arm(on.checked);
  wipe.onclick = () => play.clear();
  unpin.onclick = () => {
    play.clearEmitters();
    sync();
  };
  hold.onclick = () => play.sustain(!play.voices.sustained);
  record.onclick = () => {
    if (!play.loops.recording && play.loops.full) return notify('There is room for ' + MAX_LOOPS + ' loops. Remove one first.');
    play.record();
  };
  let pinning = false,
    keyed = false;
  pin.onclick = () => {
    pinning = !pinning;
    sync();
  };
  function setKeys(value) {
    keyed = value;
    if (!value) play.letGo('key');
    sync();
  }
  keys.onclick = () => {
    setKeys(!keyed);
    keys.blur();
  };
  function setLarge(value) {
    box.classList.toggle('large', value);
    large.setAttribute('aria-pressed', String(value));
    large.textContent = value ? 'Close' : 'Large pad';
  }
  large.onclick = () => setLarge(!box.classList.contains('large'));

  // ── Hands ──
  const down = new Map(); // pointer -> { key, emitter, from, fresh, far }
  const place = (e) => {
    const r = pad.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  const force = (e) => (e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5);
  pad.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || document.documentElement.classList.contains('learning')) return;
    e.preventDefault();
    pad.setPointerCapture(e.pointerId);
    const [x, y] = place(e);
    if (pinning) {
      const old = play.emitterAt(x, y),
        key = old || play.addEmitter(x, y, force(e));
      if (!key) return notify('That is as many emitters as fit. Tap one to take it away.');
      down.set(e.pointerId, { key, emitter: true, fresh: !old, from: [x, y], far: false });
      return sync();
    }
    const key = 'pad' + e.pointerId;
    down.set(e.pointerId, { key });
    play.down(key, x, y, force(e));
  });
  pad.addEventListener('pointermove', (e) => {
    const d = down.get(e.pointerId);
    if (!d) return;
    // The browser gathers a quick hand's places into one event a frame.
    if (!d.emitter) {
      const all = e.getCoalescedEvents?.() || [];
      for (const one of all.length ? all : [e]) play.move(d.key, ...place(one), force(one));
      return;
    }
    const [x, y] = place(e);
    d.far ||= Math.hypot(x - d.from[0], y - d.from[1]) * 1000 > SPAN / 4;
    if (d.far) play.moveEmitter(d.key, x, y);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    pad.addEventListener(type, (e) => {
      const d = down.get(e.pointerId);
      if (!d) return;
      down.delete(e.pointerId);
      if (!d.emitter) return play.up(d.key);
      if (d.far) play.moveEmitter(d.key, ...place(e), true);
      else if (!d.fresh && type === 'pointerup') play.removeEmitter(d.key);
      sync();
    });

  // ── The letter keys ── They come before the studio's shortcuts, while this is on.
  const pressed = new Set();
  const isOn = () => keyed && get().armed;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && box.classList.contains('large')) {
        e.preventDefault();
        e.stopPropagation();
        return setLarge(false);
      }
      if (!isOn() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typingTarget(e.target)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        return setKeys(false);
      }
      const digit = /^Digit(\d)$/.exec(e.code);
      if (!digit && e.code !== 'Space' && !keyPlace(e.code)) return;
      e.preventDefault();
      if (e.repeat) return;
      if (digit) return choose((Number(digit[1]) + 9) % 10);
      pressed.add(e.code);
      play.key(e.code, true);
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (e) => {
      if (!pressed.delete(e.code)) return;
      e.preventDefault(); // Space would press a focused button
      play.key(e.code, false);
    },
    true,
  );
  window.addEventListener('blur', () => {
    if (pressed.size) {
      pressed.clear();
      play.letGo('key');
      play.sustain(false);
    }
  });

  function syncLoops() {
    record.setAttribute('aria-pressed', String(play.loops.recording));
    record.textContent = play.loops.recording ? 'Close the loop' : 'Record a loop';
    hold.setAttribute('aria-pressed', String(play.voices.sustained));
    loopList.replaceChildren(
      ...play.loops.list.map((l, i) => {
        const seconds = Math.round(l.length / 100) / 10,
          b = el('button', { type: 'button', className: 'secondary play-loop', textContent: i + 1 + ' · ' + seconds + ' s', title: (l.on ? 'Stop' : 'Start') + ' loop ' + (i + 1) }),
          drop = el('button', { type: 'button', className: 'icon-button', innerHTML: icon('trash'), title: 'Remove loop ' + (i + 1) });
        b.dataset.loop = l.id;
        b.setAttribute('aria-pressed', String(l.on));
        drop.setAttribute('aria-label', 'Remove loop ' + (i + 1));
        b.onclick = () => play.toggleLoop(l.id);
        drop.onclick = () => play.removeLoop(l.id);
        return el('span', { className: 'play-own' }, b, drop);
      }),
    );
  }
  function sync() {
    const armed = get().armed;
    on.checked = armed;
    body.hidden = !armed;
    if (!armed) {
      setLarge(false);
      if (keyed) return setKeys(false);
    }
    pin.setAttribute('aria-pressed', String(pinning));
    keys.setAttribute('aria-pressed', String(keyed));
    unpin.hidden = !play.emitters;
    syncControls();
    syncCards();
    syncLoops();
  }
  let cardTimer = 0;
  settings.subscribe((changed) => {
    const mine = changed.filter((k) => k.startsWith('play.'));
    if (!mine.length) return;
    syncControls(mine.map((k) => k.slice(5)));
    if (mine.includes('play.midi') && settings.get('play.midi') !== 'off') connectMidi();
    cardTimer ||= setTimeout(() => {
      cardTimer = 0;
      syncCards();
    }, 120);
  });
  sync();

  const ctx = pad.getContext('2d', { alpha: false });
  return {
    sync,
    syncLoops,
    choose,
    names: () => all().map((i) => i.name),
    /** The place of the instrument the controls are set to, or -1. */
    chosen() {
      const now = instrumentOf(settings.values());
      return all().findIndex((i) => same(i.values, now));
    },
    /** The program under your hand, with the emitters marked, while the pad is in view. */
    frame() {
      if (body.hidden || !pad.offsetParent) return;
      const f = getFrame(),
        wide = Math.min(1600, Math.max(320, Math.round(pad.clientWidth * Math.min(2, devicePixelRatio || 1)))),
        high = Math.round((wide * f.height) / f.width);
      if (pad.width !== wide || pad.height !== high) Object.assign(pad, { width: wide, height: high });
      ctx.drawImage(f, 0, 0, wide, high);
      const r = wide / 90;
      for (const v of play.voices.list) {
        if (!v.pinned || v.released) continue;
        ctx.beginPath();
        ctx.arc(v.x * wide, v.y * high, r, 0, 7);
        ctx.lineWidth = r / 2.5;
        ctx.strokeStyle = '#000';
        ctx.stroke();
        ctx.lineWidth = r / 5;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
      for (const l of play.loops.list) loopList.querySelector('[data-loop="' + l.id + '"]')?.style.setProperty('--at', Math.round((l.on ? l.at : 0) * 100) + '%');
    },
  };
}
