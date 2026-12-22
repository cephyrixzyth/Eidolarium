// The small editor for one parameter's animation (param-animation.js), opened
// from a slider's menu or the ∿ button beside a scene parameter.
import { ANIM_EASES, ANIM_MODES, ANIM_PRESETS, ANIM_STARTS, ANIM_UNITS, animId, animSettings, cleanAnimation } from './param-animation.js';

export const ANIM_PRESETS_KEY = 'eidolarium.animation-presets.v1';
const LIMIT = 24;
const percent = (v) => Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
export function readAnimPresets(storage) {
  try {
    const list = JSON.parse(storage.getItem(ANIM_PRESETS_KEY) || '[]');
    return (Array.isArray(list) ? list : [])
      .filter((p) => p && typeof p.name === 'string' && p.name.trim())
      .slice(0, LIMIT)
      .map((p) => ({ name: p.name.trim().slice(0, 40), settings: animSettings(p.settings) }));
  } catch {
    return [];
  }
}

export function createAnimationEditor({ find, save, remove, play, notify = () => {}, storage = localStorage }) {
  let box = null,
    anchor = null;
  function close(focus = true) {
    if (!box) return;
    const doc = box.ownerDocument;
    doc.removeEventListener('pointerdown', outside, true);
    box.remove();
    box = null;
    if (focus && anchor?.isConnected) anchor.focus();
    anchor = null;
  }
  const outside = (e) => {
    if (box && !box.contains(e.target)) close(false);
  };
  /** target: { scene, key, axis, label, at, anchor }. at is where the slider stands, 0..1. */
  function open(target) {
    close(false);
    anchor = target.anchor;
    const doc = anchor.ownerDocument;
    const el = (tag, cls, text) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text;
      return n;
    };
    const id = animId(target);
    const existing = find(id);
    const start = existing || cleanAnimation({ ...target, from: percent((target.at || 0) - 0.25), to: percent((target.at || 0) + 0.25) });
    if (!start) return notify('This control cannot be animated.');
    let current = { ...start };
    const mine = el('div', 'pc-menu anim-editor');
    box = mine;
    box.id = 'animation-editor';
    box.dataset.noHistory = 'true';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Animate ' + target.label);
    box.append(el('div', 'pc-menu-title', 'Animate ' + target.label));
    const fields = {};
    const push = () => {
      const next = cleanAnimation({ ...current, on: true });
      current = next;
      save(next);
      sync();
    };
    const row = (label, ...nodes) => {
      const r = el('label', 'anim-row');
      r.append(el('span', null, label), ...nodes);
      box.append(r);
      return r;
    };
    const select = (name, list, label) => {
      const s = el('select');
      s.id = 'anim-' + name;
      for (const [v, l] of list) {
        const o = el('option', null, l);
        o.value = v;
        s.append(o);
      }
      s.setAttribute('aria-label', label);
      s.onchange = () => {
        current[name] = s.value;
        push();
      };
      return (fields[name] = s);
    };
    const number = (name, label, min, max, step, scale = 1) => {
      const n = el('input');
      Object.assign(n, { type: 'number', min, max, step, id: 'anim-' + name });
      n.setAttribute('aria-label', label);
      n.dataset.scale = scale;
      n.onchange = () => {
        if (Number.isFinite(n.valueAsNumber)) current[name] = n.valueAsNumber / scale;
        push();
      };
      return (fields[name] = n);
    };
    // Presets
    const preset = el('select');
    preset.id = 'anim-preset';
    preset.setAttribute('aria-label', 'Animation preset');
    const fillPresets = () => {
      const option = (value, text) => {
        const o = el('option', null, text);
        o.value = value;
        return o;
      };
      const group = (label, items) => {
        const g = el('optgroup');
        g.label = label;
        g.append(...items);
        return g;
      };
      const own = readAnimPresets(storage);
      preset.replaceChildren(
        option('', 'Presets…'),
        group('Built in', ANIM_PRESETS.map(([v, l]) => option(v, l))),
        ...(own.length ? [group('Saved', own.map((p, i) => option('own:' + i, p.name)))] : []),
        option('save', 'Save these settings as a preset'),
        ...(own.length ? [group('Remove saved', own.map((p, i) => option('remove:' + i, 'Remove ' + p.name)))] : []),
      );
    };
    fillPresets();
    preset.onchange = () => {
      const v = preset.value;
      const own = readAnimPresets(storage);
      preset.value = '';
      const keep = (list) => {
        try {
          storage.setItem(ANIM_PRESETS_KEY, JSON.stringify(list.slice(0, LIMIT)));
        } catch {
          notify('The preset could not be saved in this browser.');
        }
        fillPresets();
      };
      if (v === 'save') {
        const word = (list, x) => list.find(([k]) => k === x)[1];
        const base = word(ANIM_MODES, current.mode) + ' ' + current.duration + ' ' + current.unit + ', ' + word(ANIM_EASES, current.ease).toLowerCase();
        let name = base,
          n = 2;
        while (own.some((p) => p.name === name)) name = base + ' ' + n++;
        keep([{ name, settings: animSettings(current) }, ...own]);
        notify('Saved animation preset ' + name + '.');
      } else if (v.startsWith('remove:')) keep(own.filter((_, i) => i !== Number(v.slice(7))));
      else {
        const settings = v.startsWith('own:') ? own[Number(v.slice(4))]?.settings : ANIM_PRESETS.find(([p]) => p === v)?.[2];
        if (!settings) return;
        Object.assign(current, settings);
        push();
      }
    };
    box.append(preset);
    row('Plays', select('mode', ANIM_MODES, 'How it plays'), select('ease', ANIM_EASES, 'Movement'));
    row('One pass', number('duration', 'Length of one pass', 0.1, 3600, 'any'), select('unit', ANIM_UNITS, 'Length in'));
    row('Range', number('from', 'From, percent', 0, 100, 1, 100), el('span', null, 'to'), number('to', 'To, percent', 0, 100, 1, 100), el('span', null, '%'));
    row('Starts', select('start', ANIM_STARTS, 'What starts it'));
    const lock = el('input');
    lock.type = 'checkbox';
    lock.id = 'anim-lock';
    lock.onchange = () => {
      current.lock = lock.checked;
      push();
    };
    const lockRow = row('Lock to the beat', lock);
    lockRow.title = 'The position follows the beat count itself, so it turns over exactly on the beat and stays with every other locked animation.';
    const buttons = el('div', 'anim-buttons');
    const button = (label, name, run) => {
      const b = el('button', 'secondary', label);
      b.type = 'button';
      b.id = 'anim-' + name;
      b.onclick = run;
      return b;
    };
    buttons.append(
      button('Play now', 'play', () => {
        push();
        play(id);
      }),
      button('Remove', 'remove', () => {
        remove(id);
        close();
      }),
      button('Close', 'close', () => close()),
    );
    box.append(buttons);
    function sync() {
      for (const [name, f] of Object.entries(fields))
        f.value = f.type === 'number' ? Math.round(current[name] * Number(f.dataset.scale) * 100) / 100 : current[name];
      lock.checked = current.lock;
      lockRow.hidden = current.unit !== 'beats' || current.mode === 'once';
    }
    sync();
    doc.body.append(box);
    // Keep the editor's own keys away from the studio's shortcuts.
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
      e.stopPropagation();
    });
    const r = anchor.getBoundingClientRect(),
      vw = doc.documentElement.clientWidth,
      vh = doc.documentElement.clientHeight;
    box.style.left = Math.max(4, Math.min(r.left, vw - box.offsetWidth - 4)) + 'px';
    box.style.top = Math.max(4, Math.min(r.bottom + 4, vh - box.offsetHeight - 4)) + 'px';
    if (!existing) push();
    fields.mode.focus();
    // Opened by a pointer press: listen from the next one.
    setTimeout(() => box === mine && doc.addEventListener('pointerdown', outside, true));
  }
  return { open, close };
}
