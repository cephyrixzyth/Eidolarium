// The pages of the projection study as plain data: the automatic ones, the user's
// own, and where every line of them lands. The page editor and the PDF both use it,
// so what is laid out on the screen is what is printed. Pure, tested in Node.
import { breakText } from './pdf-text.js';

export const PAGE_WIDE = 297;
export const PAGE_HIGH = 210;
export const EDGE = 15;
export const STUDY_LIMITS = { pages: 120, items: 24, text: 6000, words: 200000, images: 12, image: 700000 };
const POINT = 25.4 / 72;
const LEADING = 1.5;
const ROW = 6;
// Pictures of the whole room; any other name is the id of an object that looks out.
export const ROOM_VIEWS = [['$room', 'From the audience'], ['$top', 'Top'], ['$front', 'Front'], ['$side', 'Side']];
// Tables that belong to the whole room; any other name is the id of an object.
export const ROOM_TABLES = [['$light', 'Light on all surfaces'], ['$notes', 'What to look at'], ['$title', 'The title block']];
const LOOKERS = ['projector', 'camera', 'person'], TABLED = ['projector', 'led', 'person', 'camera'];
export const canLook = (o) => LOOKERS.includes(o.kind);
export const hasTable = (o) => TABLED.includes(o.kind);
export const FILL_INS = ['project', 'client', 'author', 'revision', 'date', 'page', 'pages', 'name'];

const num = (v, low, high) => typeof v === 'number' && v >= low && v <= high;
const word = (v, max) => typeof v === 'string' && v.length <= max;
const bad = (what) => {
  throw new Error('Invalid study page: ' + what + '.');
};
/** Checks the user's own pages; modes is the list of ways to look at the room. */
export function cleanStudyPages(pages, modes) {
  if (pages === undefined || pages === null) return null;
  if (!Array.isArray(pages) || pages.length > STUDY_LIMITS.pages) bad('too many pages');
  let words = 0, images = 0;
  const out = pages.map((p) => {
    if (!p || !word(p.title, 120) || !Array.isArray(p.items) || p.items.length > STUDY_LIMITS.items) bad('title or items');
    return {
      title: p.title,
      ...(p.big === true && { big: true }),
      ...(p.bare === true && { bare: true }),
      items: p.items.map((i) => {
        if (!i || !num(i.x, 0, PAGE_WIDE - 5) || !num(i.y, 0, PAGE_HIGH - 5) || !num(i.w, 5, PAGE_WIDE)) bad('place');
        const at = { kind: i.kind, x: i.x, y: i.y, w: i.w };
        if (i.kind === 'picture') {
          if (!word(i.view, 40) || !/^\$?[\w-]+$/.test(i.view) || !modes.includes(i.mode) || !word(i.caption, 120)) bad('picture');
          return { ...at, view: i.view, mode: i.mode, caption: i.caption, ...(i.names === false && { names: false }) };
        }
        if (i.kind === 'text') {
          if (!word(i.text, STUDY_LIMITS.text) || !num(i.size, 5, 72)) bad('text');
          words += i.text.length;
          return { ...at, text: i.text, size: i.size, ...(i.bold === true && { bold: true }) };
        }
        if (i.kind === 'table') {
          if (!word(i.of, 40) || !/^\$?[\w-]+$/.test(i.of)) bad('table');
          return { ...at, of: i.of };
        }
        if (i.kind !== 'image') bad('unknown item');
        if (!word(i.src, STUDY_LIMITS.image) || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(i.src) || !num(i.aspect, 0.02, 50) || ++images > STUDY_LIMITS.images) bad('image');
        return { ...at, src: i.src, aspect: i.aspect };
      }),
    };
  });
  if (words > STUDY_LIMITS.words) bad('too much text');
  return out;
}

// ---- The automatic pages ----
const picture = (view, mode, x, y, w, caption = '') => ({ kind: 'picture', view, mode, x, y, w, caption });
const table = (of, x, y, w) => ({ kind: 'table', of, x, y, w });
/** study: the chosen pages and modes. seen: { objects, lit, modeName }, lit when any projector gives light. */
export function automaticPages(study, { objects, lit, modeName, letters = null }) {
  const { mode: main, detail, person } = study, out = [], each = (kind, make) => objects.filter((o) => o.kind === kind).forEach((o) => out.push({ title: '{name}', items: make(o) }));
  const make = {
    cover: () => out.push({ title: '{project}', big: true, items: [picture('$room', main, 15, 28, 210), table('$title', 15, 157, 200)] }),
    overview: () => out.push({ title: 'Overview', items: ROOM_VIEWS.map(([view, name], i) => picture(view, main, 15 + (i % 2) * 135, 30 + Math.floor(i / 2) * 82, 128, name)) }),
    projectors: () => each('projector', (o) => [picture(o.id, main, 15, 30, 110, 'What it sees'), picture('$front', detail, 15, 112, 135, modeName(detail)), table(o.id, 185, 29, 97)]),
    led: () => each('led', (o) => [picture('$front', main, 15, 30, 150, 'Front'), table(o.id, 185, 29, 97)]),
    people() {
      for (const kind of ['person', 'camera']) each(kind, (o) => [picture(o.id, 'picture', 15, 30, 125, 'What it sees'), picture(o.id, person, 15, 112, 125, modeName(person)), table(o.id, 185, 29, 97)]);
    },
    light() {
      if (lit) out.push({ title: 'Light', items: [...['lux', 'contrast', 'overlap', 'focus'].map((way, i) => picture('$front', way, 15 + (i % 2) * 88, 30 + Math.floor(i / 2) * 58, 82, modeName(way))), table('$light', 195, 29, 87), table('$notes', 15, 147, 267)] });
    },
    notes: () => out.push(...splitText(study.notes, { x: 15, y: 28, w: 267, size: 11 }, letters).map((item) => ({ title: study.heading, items: [item] }))),
  };
  for (const id of study.pages) make[id]();
  return out;
}
/** Long text as one item for each page it needs. */
export function splitText(text, item, letters = null) {
  const lines = breakText(text, item.w, item.size, item.bold, letters), most = Math.max(1, Math.floor((PAGE_HIGH - 16 - item.y) / (item.size * POINT * LEADING))), out = [];
  for (let i = 0; i < lines.length; i += most) out.push({ kind: 'text', ...item, text: lines.slice(i, i + most).map((l, k) => (k ? l.join : '') + l.text).join('') });
  return out;
}

// ---- Where everything lands ----
/** {project}, {client}, {date} and so on, filled in. */
export function fillIn(text, facts) {
  return text.replace(/\{(\w+)\}/g, (all, key) => (FILL_INS.includes(key) && facts[key] !== undefined ? String(facts[key]) : all));
}
/**
 * One page laid out: { title, big, bare, text: [lines], pictures, boxes }. A box is
 * { x, y, w, h, lost } for each item, lost when what it shows is no longer in the plan.
 * facts: { title: the title block, objects, rowsOf(name), aspectOf(view), letters }.
 */
export function layPage(page, { title, objects, rowsOf, aspectOf, letters = null }, number = 1, count = 1) {
  const subject = page.items.map((i) => objects.find((o) => o.id === (i.view ?? i.of))).find(Boolean), known = { ...title, project: title.project || 'Projection study', page: number, pages: count, name: subject?.name ?? '' };
  const out = { title: fillIn(page.title, known), big: page.big, bare: page.bare, text: [], pictures: [], boxes: [] };
  page.items.forEach((item, index) => {
    const { kind, x, y, w } = item, there = (id) => id.startsWith('$') || objects.some((o) => o.id === id);
    let h = 8, lost = false;
    if (kind === 'text') {
      const gap = item.size * POINT * LEADING, lines = breakText(fillIn(item.text, known), w, item.size, item.bold, letters);
      lines.forEach((l, i) => out.text.push({ item: index, x, y: y + i * gap + item.size * POINT, size: item.size, bold: item.bold, text: l.text }));
      h = Math.max(1, lines.length) * gap;
    } else if (kind === 'table') {
      lost = !there(item.of);
      let row = 0;
      for (const [key, value] of lost ? [] : rowsOf(item.of)) {
        const from = key ? Math.min(34, w / 2) : 0, lines = breakText(value, w - from, 9, false, letters), at = (i) => y + 3 + (row + i) * ROW;
        if (key) out.text.push({ item: index, x, y: at(0), size: 9, text: key, shade: 0.4 });
        lines.forEach((l, i) => out.text.push({ item: index, x: x + from, y: at(i), size: 9, text: l.text }));
        row += Math.max(1, lines.length);
      }
      h = Math.max(1, row) * ROW;
    } else {
      lost = kind === 'picture' && !there(item.view);
      h = w / (kind === 'image' ? item.aspect : (!lost && aspectOf(item.view)) || 16 / 9);
      if (!lost) out.pictures.push({ item: index, kind, x, y, width: w, high: h, ...(kind === 'image' ? { src: item.src } : { view: item.view, mode: item.mode, names: item.names !== false, caption: fillIn(item.caption, known) }) });
    }
    out.boxes.push({ x, y, w, h, lost });
  });
  return out;
}

// ---- Editing ----
const round = (v) => Math.round(v * 10) / 10;
/** Keeps a box on the page: at least its corner and 5 mm of it. */
export const holdBox = ({ x, y, w }) => {
  const wide = Math.min(PAGE_WIDE, Math.max(5, w));
  return { x: round(Math.min(PAGE_WIDE - 5, Math.max(0, x))), y: round(Math.min(PAGE_HIGH - 5, Math.max(0, y))), w: round(wide) };
};
/** Moves a dragged box onto the margins and the edges and middles of the others, within `near` mm. */
export function snapBox(box, others, near = 1.5) {
  const across = [EDGE, PAGE_WIDE / 2, PAGE_WIDE - EDGE], down = [28, PAGE_HIGH - EDGE];
  for (const o of others) {
    across.push(o.x, o.x + o.w / 2, o.x + o.w);
    down.push(o.y, o.y + o.h / 2, o.y + o.h);
  }
  const pull = (lines, from, size) => {
    let best = null;
    for (const line of lines) for (const part of [0, 0.5, 1]) {
      const by = line - (from + size * part);
      if (Math.abs(by) <= near && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, line };
    }
    return best;
  };
  const h = pull(across, box.x, box.w), v = pull(down, box.y, box.h);
  return { x: box.x + (h?.by || 0), y: box.y + (v?.by || 0), lines: [h && ['x', h.line], v && ['y', v.line]].filter(Boolean) };
}
/** A new item of a kind, in the first free band of the page. */
export function newItem(kind, page, boxes, more = {}) {
  const y = Math.min(PAGE_HIGH - 40, Math.max(28, ...boxes.map((b) => b.y + b.h + 6)));
  const item = { kind, x: EDGE, y: round(y), w: 120 };
  if (kind === 'picture') Object.assign(item, { view: '$room', mode: 'picture', caption: '' });
  if (kind === 'text') Object.assign(item, { text: 'Your text', size: 11 });
  if (kind === 'table') Object.assign(item, { of: '$title', w: 97 });
  if (kind === 'image') item.w = 40;
  return { ...item, ...more };
}
