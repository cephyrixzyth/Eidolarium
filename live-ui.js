// What you see of the others while a show is edited together: who is in it and
// where, an outline around the control each person is on, their pointer over the
// projection map, and parts of the show one person holds for themselves.
import { AREAS, createLiveShow } from './live-show.js';
import { codeShare } from './code-share.js';

const POINTER_MS = 120;
const MIDI_MS = 30;

// Names a control so another studio finds the same one: by its id, by its label
// inside the nearest thing with an id, or as the n-th of its kind in there.
export function spotOf(node, doc = document) {
  if (!node || node === doc.body || node.nodeType !== 1) return null;
  if (node.id && !/^cue-opts-/.test(node.id)) return { id: node.id };
  const home = node.parentElement?.closest('[id]:not([id^="cue-opts-"])');
  if (!home) return null;
  const label = node.getAttribute('aria-label');
  const tag = node.localName;
  const alike = [...home.querySelectorAll(tag)].filter((n) => !label || n.getAttribute('aria-label') === label);
  const list = home.dataset?.timeline; // Which cue list is open here (nested timelines).
  return { in: home.id, ...(list && { list }), tag, ...(label && { label: label.slice(0, 120) }), n: alike.indexOf(node) };
}
export function findSpot(spot, doc = document) {
  if (!spot || typeof spot !== 'object') return null;
  if (typeof spot.id === 'string') return doc.getElementById(spot.id);
  const home = typeof spot.in === 'string' && doc.getElementById(spot.in);
  if (!home || (home.dataset?.timeline || '') !== (spot.list || '') || typeof spot.tag !== 'string' || !/^[a-z][a-z0-9-]*$/.test(spot.tag)) return null;
  return [...home.querySelectorAll(spot.tag)].filter((n) => !spot.label || n.getAttribute('aria-label') === spot.label)[spot.n] || null;
}

/** Redraws part of the page and gives the focus, the caret and unfinished typing back. */
export function keepFocus(run, { find = (spot) => findSpot(spot), spot = spotOf(document.activeElement) } = {}) {
  const was = document.activeElement;
  const text = was?.matches?.('input, textarea') ? { value: was.value, changed: was.value !== was.defaultValue } : null;
  let caret = null;
  try {
    caret = text && was.selectionStart !== null ? [was.selectionStart, was.selectionEnd] : null;
  } catch {}
  const typing = text && was.dataset.typing === '1';
  run();
  if (!was || was === document.body || was.isConnected) return;
  const now = find(spot);
  if (!now) return;
  now.focus({ preventScroll: true });
  if (typing) {
    now.value = text.value;
    now.dataset.typing = '1';
  }
  try {
    if (caret) now.setSelectionRange(...caret);
  } catch {}
}
// Marks a field while it holds typing that no 'change' event has taken yet.
function watchTyping(doc) {
  doc.addEventListener('input', (e) => e.target.dataset && (e.target.dataset.typing = '1'), true);
  for (const type of ['change', 'blur']) doc.addEventListener(type, (e) => e.target.dataset && delete e.target.dataset.typing, true);
}

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
};
const initials = (name) => name.slice(0, 2).toUpperCase();
const PAGE_NAMES = { stage: 'Live stage', presets: 'Preset library', workshop: 'Scene workshop', editor: 'Preset editor', cues: 'Cue list', mapping: 'Projection', venue: 'Plan', settings: 'Settings' };

/**
 * studio: { show, open, take } as for createLiveShow. playMidi(bytes) plays a
 * controller message as if it had come in here.
 */
export function mountLive({ request, studio, user, notify, announce = () => {}, playMidi = () => {}, onLeave = () => {} }) {
  let pressed = false,
    place = { page: '' },
    sentPlace = '',
    placeTimer = 0,
    takesMidi = false,
    status = '',
    before = new Map(), // client → name, to tell who came and went
    painter = 0;
  const midiWaiting = new Map();

  const live = createLiveShow({
    request,
    studio: { ...studio, busy: () => pressed },
    on: {
      people(state) {
        const now = new Map(state.members.filter((m) => m.client !== live.client).map((m) => [m.client, m.name]));
        const names = (map, other) => [...map].filter(([client]) => !other.has(client)).map(([, name]) => name);
        const came = names(now, before),
          left = names(before, now);
        if (came.length) announce(came.join(', ') + ' joined the show.');
        if (left.length) announce(left.join(', ') + ' left the show.');
        before = now;
        codeShare.attach({ texts: live.texts, write: live.writeText, edit: state.edit });
        render();
      },
      status(text) {
        status = text;
        if (text) notify(text);
        render();
      },
      say({ data, from }) {
        if (takesMidi && from !== live.client && Array.isArray(data.midi) && data.midi.length <= 3 && data.midi.every((b) => Number.isInteger(b) && b >= 0 && b < 256)) playMidi(data.midi);
      },
      notice: notify,
      code: () => codeShare.changed(),
      ended(reason) {
        codeShare.attach(null);
        before = new Map();
        status = '';
        stop();
        if (reason) notify(reason + ' You are no longer editing together. The show here is your own copy now.');
        onLeave(reason);
      },
    },
  });

  // ── The people in the bar at the top ──
  const chips = el('span', { className: 'live-chips' });
  const button = el('button', { id: 'live-people', type: 'button', className: 'live-people', hidden: true, title: 'People editing this show' }, chips);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'live-panel');
  const panel = el('section', { id: 'live-panel', className: 'live-panel', hidden: true });
  panel.setAttribute('aria-label', 'Editing together');
  const layer = el('div', { id: 'live-layer', className: 'live-layer' });
  layer.setAttribute('aria-hidden', 'true');
  document.querySelector('.mast-tools')?.prepend(button, panel);
  document.body.append(layer);
  const setOpen = (open) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  button.onclick = () => setOpen(panel.hidden);
  document.addEventListener('pointerdown', (e) => !panel.hidden && !e.target.closest('#live-panel, #live-people') && setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    setOpen(false);
    button.focus();
  });

  function render() {
    button.hidden = !live.active;
    if (!live.active) return setOpen(false);
    const { members, locks, edit, own, name, owner, trouble } = live.people;
    chips.replaceChildren(
      ...members.slice(0, 5).map((m) => {
        const chip = el('span', { className: 'live-chip', textContent: initials(m.name) });
        chip.style.setProperty('--who', m.color);
        return chip;
      }),
    );
    if (members.length > 5) chips.append('+' + (members.length - 5));
    button.classList.toggle('waiting', !!status);
    button.setAttribute('aria-label', members.length + (members.length === 1 ? ' person' : ' people') + ' editing this show');

    const list = el('ul', { className: 'live-list' });
    for (const m of members) {
      const me = m.client === live.client;
      const chip = el('span', { className: 'live-chip', textContent: initials(m.name) });
      chip.style.setProperty('--who', m.color);
      const go = !me && m.at?.page && PAGE_NAMES[m.at.page] ? el('button', { type: 'button', textContent: 'Go there' }) : null;
      if (go)
        go.onclick = () => {
          location.hash = '#' + m.at.page;
          setTimeout(() => findSpot(m.at.focus)?.scrollIntoView({ block: 'center' }), 100);
        };
      list.append(el('li', {}, chip, el('span', {}, m.name + (me ? ' (you)' : ''), el('small', { textContent: me ? '' : PAGE_NAMES[m.at?.page] || '' })), go));
    }
    const holds = el('fieldset', { className: 'live-holds' }, el('legend', { textContent: 'Keep a part to yourself' }));
    for (const [area, label] of AREAS) {
      const holder = locks[area],
        who = members.find((m) => m.client === holder);
      const box = el('input', { type: 'checkbox', checked: holder === live.client, disabled: !!holder && holder !== live.client });
      box.dataset.area = area;
      box.onchange = async () => {
        try {
          await live.hold(area, box.checked);
        } catch (e) {
          notify(e.message);
          render();
        }
      };
      const free = holder && holder !== live.client && own ? el('button', { type: 'button', textContent: 'Free it' }) : null;
      if (free) free.onclick = () => live.hold(area, false).catch((e) => notify(e.message));
      holds.append(el('div', {}, el('label', {}, box, ' ' + label), holder && holder !== live.client ? el('small', { textContent: 'held by ' + (who?.name || 'somebody') }) : null, free));
    }
    const midi = el('input', { type: 'checkbox', id: 'live-midi', checked: takesMidi });
    midi.onchange = () => {
      takesMidi = midi.checked;
      sendPlace();
    };
    const leave = el('button', { type: 'button', id: 'live-leave', textContent: 'Stop editing together' });
    leave.onclick = async () => {
      setOpen(false);
      await live.leave();
      notify('You left. The show here is your own copy now; the others go on.');
    };
    keepFocus(() =>
      panel.replaceChildren(
        el('h2', { textContent: name || 'This show' }),
        el('p', { className: 'live-note', textContent: status || trouble || (edit ? (own ? 'Your show. ' : owner + '’s show. ') + 'Every change is saved on the server as you go.' : owner + ' shared this show with you to look at.') }),
        list,
        edit ? holds : null,
        el('label', { className: 'live-midi' }, midi, ' Let the others’ MIDI controllers play here'),
        leave,
      ),
    );
    for (const child of [...panel.childNodes]) if (child.nodeType === 3) child.remove();
    paint();
  }

  // ── Where everybody is ──
  function paint() {
    const seen = new Set();
    const page = location.hash.slice(1) || 'stage';
    for (const m of live.active ? live.people.members : []) {
      if (m.client === live.client || m.at?.page !== page) continue;
      const on = findSpot(m.at.focus),
        over = m.at.over && findSpot(m.at.over);
      for (const [kind, target] of [['box', on], ['arrow', over]]) {
        const r = target?.getClientRects().length ? target.getBoundingClientRect() : null;
        if (!r) continue;
        const key = m.client + kind;
        seen.add(key);
        let mark = layer.querySelector('[data-key="' + CSS.escape(key) + '"]');
        if (!mark) {
          mark = el('div', { className: 'live-' + kind }, el('span', { textContent: m.name }));
          mark.dataset.key = key;
          layer.append(mark);
        }
        mark.style.setProperty('--who', m.color);
        if (kind === 'box') Object.assign(mark.style, { left: r.left - 3 + 'px', top: r.top - 3 + 'px', width: r.width + 6 + 'px', height: r.height + 6 + 'px' });
        else Object.assign(mark.style, { left: r.left + r.width * m.at.x + 'px', top: r.top + r.height * m.at.y + 'px' });
      }
    }
    for (const mark of [...layer.children]) if (!seen.has(mark.dataset.key)) mark.remove();
  }
  function sendPlace() {
    if (!live.active || placeTimer) return;
    placeTimer = setTimeout(() => {
      placeTimer = 0;
      const at = { ...place, page: location.hash.slice(1) || 'stage', ...(takesMidi && { midi: true }) };
      const text = JSON.stringify(at);
      if (text === sentPlace) return;
      sentPlace = text;
      live.place(at);
    }, POINTER_MS);
  }
  const inOwnUi = (node) => node?.closest?.('#live-panel, #live-people, .account-dialog');
  document.addEventListener('focusin', (e) => {
    if (inOwnUi(e.target)) return;
    place = { ...place, focus: spotOf(e.target) };
    sendPlace();
  });
  document.addEventListener('focusout', () => {
    const { focus: _, ...rest } = place;
    place = rest;
    sendPlace();
  });
  // Pointers show over pictures: the projection map, the plan, the timeline.
  document.addEventListener(
    'pointermove',
    (e) => {
      if (!live.active) return;
      const canvas = e.target.closest?.('canvas, svg:not(button svg), .mp-stage');
      if (canvas) {
        const r = canvas.getBoundingClientRect();
        const round = (v) => Math.round(v * 1000) / 1000;
        place = { ...place, over: spotOf(canvas), x: round((e.clientX - r.left) / r.width), y: round((e.clientY - r.top) / r.height) };
      } else if (place.over) {
        const { over: _, x: __, y: ___, ...rest } = place;
        place = rest;
      } else return;
      sendPlace();
    },
    { passive: true },
  );
  document.addEventListener('pointerdown', () => (pressed = true), true);
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => (pressed = false), true);
  window.addEventListener('blur', () => (pressed = false));
  window.addEventListener('hashchange', () => {
    sendPlace();
    paint();
  });
  window.addEventListener('pagehide', () => live.goodbye());
  watchTyping(document);

  function begin() {
    clearInterval(painter);
    painter = setInterval(paint, 150);
    sentPlace = '';
    sendPlace();
    render();
  }
  function stop() {
    clearInterval(painter);
    layer.replaceChildren();
    render();
  }

  return {
    get joining() {
      return live.joining;
    },
    get active() {
      return live.active;
    },
    get show() {
      return live.show;
    },
    user,
    changed: live.changed,
    leave: live.leave,
    async start(id) {
      const joined = await live.start(id);
      if (joined) begin();
      return joined;
    },
    /** A controller message that came in here, for those who let it play at theirs. */
    heardMidi(bytes) {
      if (!live.active || bytes[0] >= 0xf0 || !live.people.members.some((m) => m.client !== live.client && m.at?.midi)) return;
      // A fader sends more than anybody can see; the last value in every moment is enough.
      const key = bytes[0] + ':' + (bytes[0] >> 4 === 11 ? bytes[1] : 'n' + bytes[1] + bytes[2]);
      const first = !midiWaiting.has(key);
      midiWaiting.set(key, [...bytes].slice(0, 3));
      if (!first) return;
      setTimeout(() => {
        const last = midiWaiting.get(key);
        midiWaiting.delete(key);
        live.say({ midi: last });
      }, MIDI_MS);
    },
  };
}
