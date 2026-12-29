// A library item: one look or one show in a file of its own, with a title, who
// made it and what others may do with it. The same file is kept in your own
// library, on a shared server, in the community library and in a share link.
// Pure logic, unit tested in Node; library-window.js shows them.
import { isFormat } from './legacy-names.js';

export const ITEM_FORMAT = 'eidolarium-library-item';
export const INDEX_FORMAT = 'eidolarium-library';
export const LICENCES = [
  ['CC0-1.0', 'Anything, no credit needed (CC0)'],
  ['CC-BY-4.0', 'Anything, with my name (CC BY)'],
  ['CC-BY-SA-4.0', 'With my name, shared under the same terms (CC BY-SA)'],
  ['CC-BY-NC-4.0', 'With my name, not for paid shows (CC BY-NC)'],
  ['MIT', 'MIT, for code'],
];
// What the community library takes: things every show may use.
export const COMMUNITY_LICENCES = ['CC0-1.0', 'CC-BY-4.0', 'MIT'];
export const MAX_ITEM = 8 * 1048576;
export const MAX_COMMUNITY_ITEM = 2 * 1048576;
const MAX_THUMB = 40000;
const SLUG = /^[a-z0-9][a-z0-9-]{1,63}$/;
const line = (v, most) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
export const cleanTags = (tags) => [...new Set((Array.isArray(tags) ? tags : String(tags || '').split(',')).map((t) => line(t, 24).toLowerCase()).filter(Boolean))].slice(0, 12);

// What is known about an item without its look or show.
function readMeta(raw) {
  const out = { kind: raw.kind === 'show' ? 'show' : 'look', title: line(raw.title, 96) || 'Untitled' };
  for (const [key, most] of [['author', 80], ['description', 500], ['by', 80]]) {
    const v = line(raw[key], most);
    if (v) out[key] = v;
  }
  if (LICENCES.some(([id]) => id === raw.licence)) out.licence = raw.licence;
  if (raw.made === 'ai') out.made = 'ai';
  out.tags = cleanTags(raw.tags);
  if (typeof raw.thumb === 'string' && raw.thumb.length <= MAX_THUMB && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(raw.thumb)) out.thumb = raw.thumb;
  return out;
}
/** An item from outside, checked. The look or show in it is checked again when it is opened. */
export function readItem(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!isFormat(data?.format, ITEM_FORMAT) || data.version !== 1) throw new Error('That is not a library item.');
  const doc = data.doc;
  const fits = data.kind === 'show' ? isFormat(doc?.format, 'eidolarium') && Array.isArray(doc.cues) : isFormat(doc?.format, 'eidolarium-artwork') && doc.model;
  if (!fits) throw new Error('This library item is damaged: there is nothing in it.');
  return { format: ITEM_FORMAT, version: 1, ...readMeta(data), doc };
}

// The parts of a show that are about the show, not about the room, the people or
// the equipment of whoever made it.
const SHOW_KEYS = ['format', 'version', 'name', 'resolution', 'fade', 'cueOrder', 'scene', 'controls', 'cues', 'timelines', 'assets', 'clipGrid', 'sequencer', 'moves', 'overlays', 'sceneParams', 'animations', 'mediaCredits', 'flow'];
const SENDS = new Set(['overlay', 'picture', 'phones', 'prompter', 'timer', 'sounds', 'drop', 'say', 'sequence']); // messages that stay inside the studio
/** A show without its projector set-up, network addresses, messages to other
 * equipment, scripts, schedule and notes. */
export function shareableShow(show) {
  const out = Object.fromEntries(SHOW_KEYS.filter((k) => show[k] !== undefined).map((k) => [k, structuredClone(show[k])]));
  for (const c of [out.cues || [], ...(out.timelines || []).map((t) => t.cues)].flat()) {
    delete c.notes;
    delete c.outputs; // Which projector is which belongs to the room.
    if (!c.sends) continue;
    c.sends = c.sends.filter((s) => SENDS.has(s.kind));
    if (!c.sends.length) delete c.sends;
  }
  if (out.flow) delete out.flow.startup;
  return out;
}
/** The show of an item with the projectors and network of this room. */
export const forRoom = (doc, { projection, network }) => ({ ...shareableShow(doc), projection, ...(network && { network }) });

/** The video files an item needs: their names, once each. */
export function videosIn(value, found = new Map()) {
  if (Array.isArray(value)) value.forEach((v) => videosIn(v, found));
  else if (typeof value === 'string' && value.startsWith('{') && value.includes('"hash"')) {
    try {
      videosIn(JSON.parse(value), found);
    } catch {}
  } else if (value && typeof value === 'object') {
    if (typeof value.hash === 'string' && /^[0-9a-f]{64}$/.test(value.hash)) found.set(value.hash, line(value.name, 128) || 'Video');
    else Object.values(value).forEach((v) => videosIn(v, found));
  }
  return found;
}

export const slugOf = (title, random = Math.random) =>
  (title.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/[\s_-]+/g, '-').slice(0, 48).replace(/^-|-$/g, '') || 'item') + '-' + random().toString(36).slice(2, 6).padEnd(4, '0');
export const isItemId = (id) => typeof id === 'string' && SLUG.test(id);

/** One entry of library.json. */
export function indexEntry(id, item, { bytes, at }) {
  const meta = readMeta(item);
  return { id, ...meta, bytes, ...(at && { at }) };
}
/** The list in library.json, checked: entries that cannot be used are left out. */
export function readIndex(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (data?.format !== INDEX_FORMAT || data.version !== 1 || !Array.isArray(data.items)) throw new Error('There is no Eidolarium library at that address.');
  return data.items.slice(0, 5000).flatMap((e) => (isItemId(e?.id) ? [{ id: e.id, ...readMeta(e), ...(Number.isFinite(e.bytes) && { bytes: e.bytes }), ...(typeof e.at === 'string' && { at: e.at.slice(0, 10) }) }] : []));
}
/** Why the community library would not take an item, or ''. */
export function communityProblem(item, bytes = JSON.stringify(item).length) {
  if (!item.author) return 'Add the name to credit.';
  if (!COMMUNITY_LICENCES.includes(item.licence)) return 'The community library takes work everybody may use in any show: choose CC0, CC BY or MIT.';
  if (videosIn(item.doc).size) return 'It uses video or sound files, which the community library does not hold.';
  if (bytes > MAX_COMMUNITY_ITEM) return 'It is larger than 2 MB.';
  return '';
}

/** Items that fit what was typed and chosen. */
export function findItems(items, { words = '', kind = '', source = '', tag = '' } = {}) {
  const wanted = words.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((i) => {
    if ((kind && i.kind !== kind) || (source && i.source !== source) || (tag && !i.tags.includes(tag))) return false;
    const text = [i.title, i.author, i.by, i.description, ...i.tags].join(' ').toLowerCase();
    return wanted.every((w) => text.includes(w));
  });
}
/** Orders for the list. `rate`: { sum, votes, taken }; a few votes count less than many. */
export const ORDERS = { new: 'Newest first', stars: 'Best rated', taken: 'Most used', title: 'By title' };
export const scoreOf = (rate) => ((rate?.sum || 0) + 6) / ((rate?.votes || 0) + 2);
export function sortItems(items, order) {
  const by = {
    stars: (a, b) => scoreOf(b.rate) - scoreOf(a.rate) || (b.rate?.votes || 0) - (a.rate?.votes || 0),
    taken: (a, b) => (b.rate?.taken || 0) - (a.rate?.taken || 0),
    title: (a, b) => a.title.localeCompare(b.title),
  }[order];
  return by ? [...items].sort(by) : items;
}
/** Tags by how often they are used: [tag, count]. */
export function tagCounts(items) {
  const n = new Map();
  for (const i of items) for (const t of i.tags) n.set(t, (n.get(t) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
