// The effects list in the clip inspector: one list for the clip, one for its layer.
import { readCube } from './clip-fx-more.js';
import { CLIP_FX, FX_BLENDS, FX_GROUPS, FX_MOVES, MAX_CLIP_FX, MAX_MASK_IMAGE, cleanClipFx } from './clip-fx.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
// A mask picture made small enough to live in the show file.
async function maskData(file) {
  const bitmap = await createImageBitmap(file);
  try {
    for (let side = 960; side >= 240; side /= 2) {
      const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const c = el('canvas');
      c.width = Math.max(1, Math.round(bitmap.width * k));
      c.height = Math.max(1, Math.round(bitmap.height * k));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(bitmap, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/jpeg', 0.85);
      if (url.length <= MAX_MASK_IMAGE) return url;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('That picture is too large for a mask.');
}

// A colour table as the picture its effect reads: a .cube file, or such a picture itself.
async function lutData(file) {
  const c = el('canvas');
  c.width = 1024;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (/\.cube$/i.test(file.name)) ctx.putImageData(new ImageData(readCube(await file.text()), 1024, 32), 0, 0);
  else {
    const bitmap = await createImageBitmap(file);
    if (bitmap.width !== 1024 || bitmap.height !== 32) throw new Error('Choose a .cube file, or a picture of 1024 x 32 with 32 slices.');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
  }
  const url = c.toDataURL('image/png');
  if (url.length > MAX_MASK_IMAGE) throw new Error('That colour table is too detailed to keep in the show.');
  return url;
}

// id starts every control's id; onChange gets the whole new list.
export function fxList({ id, title, list = [], onChange, notify = () => {} }) {
  const box = el('details', 'clip-fx');
  box.id = id;
  box.open = list.length > 0;
  const count = list.filter((f) => !f.off).length;
  box.append(el('summary', null, title + (list.length ? ' (' + count + ' of ' + list.length + ' on)' : '')));
  const edit = (change) => {
    const next = structuredClone(list);
    change(next);
    onChange(cleanClipFx(next));
  };
  const control = (label, input) => {
    const l = el('label', 'clip-field');
    l.append(el('span', null, label), input);
    return l;
  };
  const range = (attributes, name) => {
    const n = el('input');
    Object.assign(n, { type: 'range', ...attributes });
    n.setAttribute('aria-label', name);
    n.title = String(attributes.value);
    return n;
  };
  list.forEach((fx, i) => {
    const kind = CLIP_FX[fx.type];
    const base = id + '-' + (i + 1);
    const name = kind.label + ' ' + (i + 1);
    const row = el('fieldset', 'clip-fx-row');
    row.dataset.type = fx.type;
    const head = el('div', 'clip-fx-head');
    const on = el('input');
    Object.assign(on, { type: 'checkbox', id: base + '-on', checked: !fx.off });
    on.onchange = () => edit((l) => (l[i].off = !on.checked));
    const title = el('label', null, kind.label);
    title.htmlFor = on.id;
    const button = (text, label, run, disabled) => {
      const b = el('button', 'icon-button', text);
      b.type = 'button';
      b.title = b.ariaLabel = label;
      b.disabled = disabled;
      b.onclick = run;
      return b;
    };
    head.append(
      on,
      title,
      button('↑', 'Move ' + name + ' earlier', () => edit((l) => l.splice(i - 1, 0, l.splice(i, 1)[0])), i === 0),
      button('↓', 'Move ' + name + ' later', () => edit((l) => l.splice(i + 1, 0, l.splice(i, 1)[0])), i === list.length - 1),
      button('×', 'Remove ' + name, () => edit((l) => l.splice(i, 1)), false),
    );
    const settings = el('div', 'clip-inspector-grid');
    for (const [key, p] of Object.entries(kind.params)) {
      const at = base + '-' + key;
      if (p.toggle || p.colour) {
        const n = el('input');
        Object.assign(n, { type: p.toggle ? 'checkbox' : 'color', id: at });
        if (p.toggle) n.checked = fx[key] ?? p.value;
        else n.value = fx[key] ?? p.value;
        n.onchange = () => edit((l) => (l[i][key] = p.toggle ? n.checked : n.value));
        settings.append(control(p.label, n));
        continue;
      }
      if (p.choices) {
        const n = el('select');
        n.id = at;
        n.append(...p.choices.map(([v, label]) => new Option(label, v)));
        n.value = fx[key] ?? p.value;
        n.onchange = () => edit((l) => (l[i][key] = n.value));
        settings.append(control(p.label, n));
        continue;
      }
      const move = fx.anim?.[key];
      const cell = el('span', 'clip-fx-setting');
      const toggleMove = el('button', 'text-button', move ? 'Hold' : 'Move');
      toggleMove.type = 'button';
      toggleMove.id = at + '-move';
      toggleMove.setAttribute('aria-label', (move ? 'Hold ' : 'Move ') + name + ' ' + p.label);
      toggleMove.onclick = () =>
        edit((l) => {
          const anim = (l[i].anim ||= {});
          if (move) {
            l[i][key] = move.from;
            delete anim[key];
          } else anim[key] = { from: Math.max(0, p.min), to: p.max, seconds: 4, mode: 'loop' };
        });
      const slider = (value, label, set, suffix = '') => {
        const n = range({ min: p.min, max: p.max, step: p.step, value, id: at + suffix }, name + ' ' + label);
        n.onchange = () => edit((l) => set(l[i], Number(n.value)));
        return n;
      };
      if (move) {
        const seconds = el('input');
        Object.assign(seconds, { type: 'number', min: 0.05, max: 3600, step: 0.1, value: Math.round(move.seconds * 100) / 100, id: at + '-seconds' });
        seconds.setAttribute('aria-label', name + ' ' + p.label + ' seconds');
        seconds.onchange = () => edit((l) => (l[i].anim[key].seconds = Number(seconds.value)));
        const mode = el('select');
        mode.id = at + '-mode';
        mode.setAttribute('aria-label', name + ' ' + p.label + ' movement');
        mode.append(...FX_MOVES.map(([v, label]) => new Option(label, v)));
        mode.value = move.mode;
        mode.onchange = () => edit((l) => (l[i].anim[key].mode = mode.value));
        cell.append(
          slider(move.from, p.label + ' from', (f, v) => (f.anim[key].from = v), '-from'),
          slider(move.to, p.label + ' to', (f, v) => (f.anim[key].to = v), '-to'),
          seconds,
          mode,
        );
      } else cell.append(slider(fx[key] ?? p.value, p.label, (f, v) => (f[key] = v)));
      cell.append(toggleMove);
      settings.append(control(p.label, cell));
    }
    if (kind.image || kind.lut) {
      const pick = el('input');
      Object.assign(pick, { type: 'file', accept: kind.lut ? '.cube,.png' : 'image/*', id: base + '-image' });
      pick.onchange = async () => {
        try {
          const image = await (kind.lut ? lutData : maskData)(pick.files[0]);
          edit((l) => (l[i].image = image));
        } catch (e) {
          notify(kind.label + ': ' + e.message);
        }
      };
      settings.append(control(kind.lut ? (fx.image ? 'Change table' : 'Table (.cube)') : fx.image ? 'Change picture' : 'Picture', pick));
    }
    if (fx.type !== 'transform') {
      const mix = range({ min: 0, max: 1, step: 0.01, value: fx.mix ?? 1, id: base + '-mix' }, name + ' amount');
      mix.onchange = () => edit((l) => (l[i].mix = Number(mix.value)));
      const blend = el('select');
      blend.id = base + '-blend';
      blend.append(...FX_BLENDS.map(([v, label]) => new Option(label, v)));
      blend.value = fx.blend || 'normal';
      blend.onchange = () => edit((l) => (l[i].blend = blend.value));
      settings.append(control('Mix', mix), control('Mix as', blend));
    }
    row.append(head, settings);
    box.append(row);
  });
  const add = el('select');
  add.id = id + '-add';
  add.setAttribute('aria-label', 'Add an effect: ' + title);
  add.append(
    new Option('Add an effect…', ''),
    ...FX_GROUPS.map(([label, types]) => {
      const group = el('optgroup');
      group.label = label;
      group.append(...types.map((type) => new Option(CLIP_FX[type].label, type)));
      return group;
    }),
  );
  add.disabled = list.length >= MAX_CLIP_FX;
  add.onchange = () => add.value && edit((l) => l.push({ type: add.value }));
  box.append(add);
  return box;
}
