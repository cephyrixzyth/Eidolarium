// The page editor of the projection study: an A4 page on its side that shows what
// the PDF will hold, with pictures, text, tables and images to move and size.
import { automaticPages, canLook, EDGE, FILL_INS, hasTable, holdBox, layPage, newItem, PAGE_HIGH, PAGE_WIDE, ROOM_TABLES, ROOM_VIEWS, snapBox, STUDY_LIMITS } from './venue-study.js';

const POINT = 25.4 / 72;
const svg = (tag, attrs, ...kids) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};
const NAMES = { picture: 'Picture', text: 'Text', table: 'Table', image: 'Image' };
// A logo or photo small enough to travel with the show.
async function readImage(file) {
  const image = new Image(), url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    const wide = image.naturalWidth || 800, high = image.naturalHeight || 600, c = document.createElement('canvas');
    for (let most = 1600; most >= 200; most *= 0.7) {
      const k = Math.min(1, most / Math.max(wide, high));
      [c.width, c.height] = [Math.max(1, Math.round(wide * k)), Math.max(1, Math.round(high * k))];
      c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
      const clear = c.toDataURL('image/png');
      if (clear.length <= STUDY_LIMITS.image) return { src: clear, aspect: c.width / c.height };
      const ctx = c.getContext('2d');
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      const photo = c.toDataURL('image/jpeg', 0.85);
      if (photo.length <= STUDY_LIMITS.image) return { src: photo, aspect: c.width / c.height };
    }
  } catch {
    throw new Error('That file is not a picture this browser can read.');
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new Error('That picture is too large.');
}

/**
 * plan: { study(), facts(), seen(), modes, edit(change of the study), step(back),
 * steps() → [undo, redo], picture(view, mode, names) → a data URL, stamp() that
 * changes with the room, make(), closed(), notify }. ui: the Plan page's own fields.
 */
export function mountStudyEditor(plan, { el, button, choose, field, tick, number }) {
  const dialog = el('dialog', { id: 'study-editor', className: 'study-editor venue' });
  dialog.setAttribute('aria-labelledby', 'study-editor-title');
  document.body.append(dialog);
  let at = 0, chosen = -1, drag = null, stamp = '', working = false;
  const pictures = new Map();
  const undo = button('Undo', () => plan.step(true), { id: 'study-undo' }), redo = button('Redo', () => plan.step(false), { id: 'study-redo' }), list = el('ol', { className: 'paper-list' }), side = el('div', { className: 'venue-inspector', id: 'study-inspector' });
  const sheet = svg('svg', { viewBox: `0 0 ${PAGE_WIDE} ${PAGE_HIGH}`, class: 'paper-sheet', id: 'study-sheet', role: 'group', 'aria-label': 'The page' });
  const imageFile = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true, id: 'study-image-file' });
  const adder = el('select', { id: 'study-add-page' });
  adder.setAttribute('aria-label', 'Add a page');
  const status = el('p', { className: 'plan-legend', id: 'study-status', role: 'status' });
  const addItem = (kind) => button(NAMES[kind], () => (kind === 'image' ? imageFile.click() : place(kind)), { id: 'study-add-' + kind });
  dialog.append(
    el('div', { className: 'venue-bar' }, el('h2', { id: 'study-editor-title', textContent: 'Pages of the study' }), undo, redo, el('span', { className: 'venue-gap' }), el('span', { textContent: 'Add' }), ...Object.keys(NAMES).map(addItem), imageFile, el('span', { className: 'venue-gap' }),
      button('Make the study (PDF)', () => plan.make(), { id: 'study-make' }), button('Back to the automatic pages', () => {
        plan.edit((s) => void (s.custom = null));
        dialog.close();
        plan.notify('The study makes its own pages again. Undo on the Plan page brings yours back.');
      }, { id: 'study-automatic' }), button('Close', () => dialog.close(), { id: 'study-close' })),
    el('div', { className: 'paper-main' }, el('aside', { className: 'venue-side' }, adder, list), el('div', { className: 'paper-desk' }, sheet, status, el('p', { className: 'plan-legend', textContent: 'Drag to move, drag the corner to size. Arrow keys move by 1 mm, with Shift by a tenth; Alt while dragging leaves the guides out. Delete removes.' })), el('aside', { className: 'venue-side venue-right' }, side)),
  );
  dialog.addEventListener('close', () => plan.closed());

  const pages = () => plan.study().custom || [], page = () => pages()[at];
  const change = (work) => plan.edit((s) => work(s.custom));
  const alter = (patch, index = chosen) => change((all) => void Object.assign(all[at].items[index], patch));
  const lay = (p = page()) => layPage(p, plan.facts(), at + 1, pages().length);

  function place(kind, more = {}) {
    const p = page();
    if (!p) return plan.notify('Add a page first.');
    if (p.items.length >= STUDY_LIMITS.items) return plan.notify('A page holds up to ' + STUDY_LIMITS.items + ' items.');
    const item = newItem(kind, p, lay(p).boxes, more);
    chosen = p.items.length;
    change((all) => void all[at].items.push(item));
  }
  imageFile.onchange = async () => {
    const file = imageFile.files[0];
    imageFile.value = '';
    if (!file) return;
    if (pages().flatMap((p) => p.items).filter((i) => i.kind === 'image').length >= STUDY_LIMITS.images) return plan.notify('A study holds up to ' + STUDY_LIMITS.images + ' images.');
    try {
      place('image', await readImage(file));
    } catch (e) {
      plan.notify(e.message);
    }
  };
  adder.onchange = () => {
    const what = adder.value;
    adder.value = '';
    const more = what === 'empty' ? [{ title: 'New page', items: [] }] : automaticPages({ ...plan.study(), pages: [what] }, plan.seen());
    if (!more.length) return plan.notify(what === 'notes' ? 'Write your own text on the Plan page first, or add an empty page and put text on it.' : 'There is nothing in the plan for that page.');
    if (pages().length + more.length > STUDY_LIMITS.pages) return plan.notify('A study holds up to ' + STUDY_LIMITS.pages + ' pages.');
    const where = pages().length ? at + 1 : 0;
    change((all) => void all.splice(where, 0, ...more));
    go(where);
  };
  function go(to, item = -1) {
    at = Math.max(0, Math.min(pages().length - 1, to));
    chosen = item;
    redraw();
  }

  // ---- The page ----
  function paint() {
    const p = drag ? drag.page : page(), focus = dialog.contains(document.activeElement) && document.activeElement.closest?.('[data-item]')?.dataset.item;
    if (!p) return sheet.replaceChildren(svg('text', { x: PAGE_WIDE / 2, y: 100, 'font-size': 8, 'text-anchor': 'middle', fill: '#555' }, 'No pages yet. Add one on the left.'));
    const l = lay(p), facts = plan.facts(), foot = [facts.title.project, facts.title.client].filter(Boolean).join('  |  ');
    const words = (t) => svg('text', { x: t.x, y: t.y, 'font-size': (t.size || 9) * POINT, 'font-weight': t.bold ? 700 : undefined, fill: t.shade ? '#666' : '#1a1a1a' }, t.text);
    sheet.replaceChildren(
      svg('rect', { width: PAGE_WIDE, height: PAGE_HIGH, fill: '#fff' }), words({ x: EDGE, y: 18, size: l.big ? 26 : 16, bold: true, text: l.title }),
      ...(l.bare ? [] : [svg('line', { x1: EDGE, x2: PAGE_WIDE - EDGE, y1: PAGE_HIGH - 13, y2: PAGE_HIGH - 13, stroke: '#bbb', 'stroke-width': 0.2 }), words({ x: EDGE, y: PAGE_HIGH - 8, size: 8, shade: 1, text: foot }), words({ x: PAGE_WIDE - 30, y: PAGE_HIGH - 8, size: 8, shade: 1, text: 'Page ' + (at + 1) + ' of ' + pages().length })]),
      ...p.items.map((item, i) => {
        const b = l.boxes[i], pic = l.pictures.find((x) => x.item === i), g = svg('g', { tabindex: 0, role: 'button', 'data-item': i, class: 'paper-item' + (i === chosen ? ' picked' : '') + (b.lost ? ' lost' : ''), 'aria-label': nameOf(item) + (i === chosen ? ', selected' : '') });
        if (pic) {
          const href = pic.src || pictures.get(keyOf(pic));
          g.append(href ? svg('image', { href, x: b.x, y: b.y, width: b.w, height: b.h, preserveAspectRatio: 'none' }) : svg('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: '#ddd' }));
          if (pic.caption) g.append(words({ x: b.x, y: b.y - 1.5, size: 8, shade: 1, text: pic.caption }));
        }
        if (b.lost) g.append(svg('rect', { x: b.x, y: b.y, width: b.w, height: b.h, fill: '#f6e3e0' }), words({ x: b.x + 2, y: b.y + 5, size: 9, text: 'No longer in the plan' }));
        g.append(...l.text.filter((t) => t.item === i).map(words), svg('rect', { class: 'paper-box', x: b.x, y: b.y, width: b.w, height: b.h }));
        if (i === chosen) g.append(svg('rect', { class: 'paper-grip', x: b.x + b.w - 2, y: b.y + b.h - 2, width: 4, height: 4 }));
        return g;
      }),
      ...(drag?.lines || []).map(([way, v]) => svg('line', { class: 'paper-guide', ...(way === 'x' ? { x1: v, x2: v, y1: 0, y2: PAGE_HIGH } : { x1: 0, x2: PAGE_WIDE, y1: v, y2: v }) })),
    );
    if (focus !== undefined && focus !== false) sheet.querySelector(`[data-item="${focus}"]`)?.focus();
    fetchPictures(l.pictures);
  }
  const keyOf = (p) => [p.view, p.mode, p.names].join('|');
  // The room is drawn for one picture at a time, between other work.
  async function fetchPictures(wanted) {
    if (working) return;
    working = true;
    try {
      for (const p of wanted) {
        const key = keyOf(p);
        if (p.src || pictures.has(key)) continue;
        await new Promise((r) => setTimeout(r));
        const url = dialog.open && plan.picture(p.view, p.mode, p.names);
        if (!url) return;
        pictures.set(key, url);
        working = false;
        return paint();
      }
    } finally {
      working = false;
    }
  }
  function nameOf(item) {
    const what = item.view ?? item.of, known = [...ROOM_VIEWS, ...ROOM_TABLES].find(([id]) => id === what)?.[1] || plan.facts().objects.find((o) => o.id === what)?.name;
    return item.kind === 'text' ? 'Text: ' + (item.text.trim().slice(0, 30) || 'empty') : NAMES[item.kind] + (known ? ': ' + known : '');
  }
  const spot = (e) => {
    const box = sheet.getBoundingClientRect();
    return [((e.clientX - box.x) / box.width) * PAGE_WIDE, ((e.clientY - box.y) / box.height) * PAGE_HIGH];
  };
  sheet.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const g = e.target.closest('[data-item]'), index = g ? +g.dataset.item : -1;
    if (index !== chosen) {
      chosen = index;
      drawSide();
    }
    if (index < 0) return paint();
    e.preventDefault();
    const start = spot(e), size = e.target.classList.contains('paper-grip'), p = structuredClone(page()), item = p.items[index], from = { ...item }, boxes = lay(p).boxes;
    let moved = false;
    drag = { page: p, lines: [] };
    sheet.setPointerCapture(e.pointerId);
    const move = (m) => {
      const [dx, dy] = spot(m).map((v, k) => v - start[k]);
      if (!moved && Math.hypot(dx, dy) < 0.7) return;
      moved = true;
      if (size) Object.assign(item, holdBox({ ...from, w: from.w + dx }));
      else {
        const free = { ...boxes[index], x: from.x + dx, y: from.y + dy }, held = m.altKey ? { ...free, lines: [] } : snapBox(free, boxes.filter((b, i) => i !== index && !b.lost));
        drag.lines = held.lines;
        Object.assign(item, holdBox({ ...from, x: held.x, y: held.y }));
      }
      paint();
    };
    const stop = () => {
      for (const [name, f] of [['pointermove', move], ['pointerup', stop], ['pointercancel', stop]]) sheet.removeEventListener(name, f);
      drag = null;
      if (moved) alter({ x: item.x, y: item.y, w: item.w }, index);
      else paint();
      sheet.querySelector(`[data-item="${index}"]`)?.focus();
    };
    for (const [name, f] of [['pointermove', move], ['pointerup', stop], ['pointercancel', stop]]) sheet.addEventListener(name, f);
    paint();
  });
  sheet.addEventListener('focusin', (e) => {
    const g = e.target.closest('[data-item]');
    if (!g || drag || +g.dataset.item === chosen) return;
    chosen = +g.dataset.item;
    drawSide();
    paint();
  });
  dialog.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName), item = page()?.items[chosen];
    if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key)) {
      if (typing) return;
      plan.step(!(e.key.toLowerCase() === 'y' || e.shiftKey));
    } else if (e.key === 'Escape' && chosen >= 0 && !typing) {
      chosen = -1;
      drawSide();
      paint();
    } else {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!item || !e.target.closest('[data-item]')) return void e.stopPropagation();
      if (e.key === 'Delete' || e.key === 'Backspace') removeItem();
      else if (way) alter(holdBox({ x: item.x + way[0] * (e.shiftKey ? 0.1 : 1), y: item.y + way[1] * (e.shiftKey ? 0.1 : 1), w: item.w }));
      else return void e.stopPropagation();
    }
    e.preventDefault();
    e.stopPropagation();
  });

  // ---- Lists and fields ----
  function removeItem() {
    const index = chosen;
    chosen = -1;
    change((all) => void all[at].items.splice(index, 1));
  }
  function drawList() {
    const all = pages(), full = (p, i) => layPage(p, plan.facts(), i + 1, all.length).title || 'No title';
    list.replaceChildren(...all.map((p, i) => el('li', {}, button(full(p, i), () => go(i), { className: 'venue-item' + (i === at ? ' active' : ''), ariaCurrent: i === at ? 'page' : null }))));
    adder.replaceChildren(new Option('Add a page…', ''), new Option('Empty page', 'empty'), ...plan.kinds.map(([id, text]) => new Option(text, id)));
  }
  function drawSide() {
    const p = page(), item = p?.items[chosen], active = side.contains(document.activeElement) ? document.activeElement.id : '';
    side.replaceChildren(...(item ? itemFields(item) : p ? pageFields(p) : [el('p', { className: 'plan-legend', textContent: 'The study has no pages.' })]));
    if (active) side.querySelector('#' + CSS.escape(active))?.focus();
  }
  const line = (text, value, write, id, most = 120) => {
    const input = el('input', { value, maxLength: most, id, onchange: () => write(input.value) });
    return field(text, input);
  };
  const legend = (text) => el('p', { className: 'plan-legend', textContent: text });
  function pageFields(p) {
    const swap = (by) => {
      change((all) => void all.splice(at + by, 0, ...all.splice(at, 1)));
      go(at + by);
    };
    return [
      el('h2', { textContent: 'Page ' + (at + 1) }), line('Title', p.title, (title) => change((all) => void (all[at].title = title)), 'study-page-title'),
      tick('Large title', p.big, (on) => change((all) => void (all[at].big = on)), 'study-page-big'), tick('Line and page number at the foot', !p.bare, (on) => change((all) => void (all[at].bare = !on)), 'study-page-foot'),
      el('div', { className: 'plan-row' }, button('Up', () => swap(-1), { id: 'study-page-up', disabled: !at }), button('Down', () => swap(1), { id: 'study-page-down', disabled: at === pages().length - 1 }), button('Duplicate', () => {
        if (pages().length >= STUDY_LIMITS.pages) return plan.notify('A study holds up to ' + STUDY_LIMITS.pages + ' pages.');
        change((all) => void all.splice(at + 1, 0, structuredClone(all[at])));
        go(at + 1);
      }, { id: 'study-page-copy' }), button('Remove the page', () => {
        change((all) => void all.splice(at, 1));
        go(at);
      }, { id: 'study-page-remove' })),
      legend('In titles and text, ' + FILL_INS.map((n) => '{' + n + '}').join(', ') + ' are filled in from the title block. {name} is the first projector, person, camera or wall shown on the page.'),
    ];
  }
  function itemFields(item) {
    const { objects } = plan.facts(), size = (key, text, low, high) => number({ text, unit: 'mm', low, high, step: 1, get: () => item[key], set: (v) => alter(holdBox({ ...item, [key]: v })), id: 'study-' + key });
    const ends = (all, value) => (all.some(([id]) => id === value) ? all : [[value, 'No longer in the plan'], ...all]);
    const own = {
      picture: () => [
        field('View', choose(ends([...ROOM_VIEWS, ...objects.filter(canLook).map((o) => [o.id, o.name])], item.view), item.view, (view) => alter({ view }), { id: 'study-view' })), field('Shows', choose(plan.modes, item.mode, (mode) => alter({ mode }), { id: 'study-mode' })),
        line('Caption', item.caption, (caption) => alter({ caption }), 'study-caption'), tick('Names in the picture', item.names !== false, (names) => alter({ names }), 'study-names'),
      ],
      text() {
        const words = el('textarea', { rows: 8, maxLength: STUDY_LIMITS.text, value: item.text, id: 'study-text', onchange: () => alter({ text: words.value }) });
        words.setAttribute('aria-label', 'Text');
        return [words, number({ text: 'Letter size', unit: 'pt', low: 5, high: 72, step: 1, get: () => item.size, set: (v) => alter({ size: v }), id: 'study-size' }), tick('Bold', item.bold, (bold) => alter({ bold }), 'study-bold')];
      },
      table: () => [field('Figures of', choose(ends([...ROOM_TABLES, ...objects.filter(hasTable).map((o) => [o.id, o.name])], item.of), item.of, (of) => alter({ of }), { id: 'study-of' }))],
      image: () => [legend('The picture is kept in the show.')],
    }[item.kind]();
    const order = (to) => {
      const from = chosen;
      chosen = to;
      change((all) => void all[at].items.splice(to, 0, ...all[at].items.splice(from, 1)));
    }, last = page().items.length - 1;
    return [
      el('h2', { textContent: NAMES[item.kind] }), ...own, size('x', 'From the left', 0, PAGE_WIDE - 5), size('y', 'From the top', 0, PAGE_HIGH - 5), size('w', 'Width', 5, PAGE_WIDE),
      el('div', { className: 'plan-row' }, button('To the front', () => order(last), { disabled: chosen === last }), button('To the back', () => order(0), { disabled: !chosen }), button('Duplicate', () => {
        const { x, y, ...rest } = structuredClone(item);
        place(item.kind, { ...rest, x: Math.min(x + 5, PAGE_WIDE - 5), y: Math.min(y + 5, PAGE_HIGH - 5) });
      }, { id: 'study-item-copy' }), button('Remove', removeItem, { id: 'study-item-remove' })),
      button('Back to the page', () => {
        chosen = -1;
        redraw();
      }),
    ];
  }
  function redraw() {
    if (!dialog.open) return;
    if (!plan.study().custom) return dialog.close();
    if (stamp !== plan.stamp()) {
      stamp = plan.stamp();
      pictures.clear();
    }
    at = Math.max(0, Math.min(pages().length - 1, at));
    if (chosen >= (page()?.items.length || 0)) chosen = -1;
    [undo.disabled, redo.disabled] = plan.steps().map((on) => !on);
    drawList();
    drawSide();
    paint();
  }
  return {
    redraw,
    open() {
      if (!plan.study().custom) {
        const custom = automaticPages(plan.study(), plan.seen());
        if (custom.length > STUDY_LIMITS.pages) return plan.notify('This study has ' + custom.length + ' pages; the editor holds ' + STUDY_LIMITS.pages + '. Choose fewer pages first.');
        plan.edit((s) => void (s.custom = custom));
      }
      status.textContent = '';
      if (!dialog.open) dialog.showModal();
      go(0);
    },
    say(text) {
      if (dialog.open) status.textContent = text;
    },
  };
}
