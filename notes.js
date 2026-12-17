// Operator notes: sticky notes saved with the show. A note belongs to the
// workspace (shown in the Notes panel), to a scene (also shown under the program
// monitor while that scene is live) or to a projector output (also shown on the
// Projection page). A locked note can't be edited or deleted until unlocked.
import { LABEL_COLORS, validLabelColor } from './labels.js';
import { icon } from './icons.js';

export const MAX_NOTES = 60;
export const MAX_NOTE_TEXT = 1000;
const ON = /^(workspace|scene:[\w:.-]{1,120}|output:\d{1,2})$/;
const ID = /^n[\da-z]{1,16}$/;

export function validateNotes(data) {
  if (!Array.isArray(data)) return [];
  const out = [];
  const seen = new Set();
  for (const n of data) {
    if (out.length >= MAX_NOTES) break;
    if (!n || typeof n !== 'object' || typeof n.text !== 'string') continue;
    if (!ID.test(n.id) || seen.has(n.id)) continue;
    const note = { id: n.id, text: n.text.slice(0, MAX_NOTE_TEXT), on: ON.test(n.on) ? n.on : 'workspace' };
    if (validLabelColor(n.color)) note.color = n.color;
    if (n.locked === true) note.locked = true;
    seen.add(n.id);
    out.push(note);
  }
  return out;
}

let counter = 0;
export function newNote(on = 'workspace', now = Date.now()) {
  counter = (counter + 1) % 1296;
  return { id: 'n' + now.toString(36) + counter.toString(36), text: '', on: ON.test(on) ? on : 'workspace' };
}

export const notesFor = (notes, on) => notes.filter((n) => n.on === on && n.text.trim());

// The text shown for a scene or output: its notes joined, one per line.
export const noteText = (notes, on) =>
  notesFor(notes, on)
    .map((n) => n.text.trim())
    .join('\n');

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

// The Notes panel on the Live stage.
// getNotes() returns the show's notes; change(notes) saves a new list.
// targets() returns [[value, label]] for the "On" menu (scenes in use, outputs).
// currentScene() is the live scene id, for "Add a note to this scene".
export function mountNotes({ host, getNotes, change, targets, currentScene, notify = () => {} }) {
  const panel = el('section', 'panel notes-panel');
  panel.id = 'notes-panel';
  const title = el('div', 'panel-title');
  const heading = el('h2', null, 'Notes');
  const tools = el('div', 'notes-tools');
  const add = el('button', 'secondary', 'Add note');
  add.type = 'button';
  add.id = 'notes-add';
  const addScene = el('button', 'secondary', 'Note on this scene');
  addScene.type = 'button';
  addScene.id = 'notes-add-scene';
  tools.append(add, addScene);
  title.append(heading, tools);
  const list = el('div', 'notes-list');
  list.id = 'notes-list';
  const empty = el('p', 'notes-empty', 'Notes for the show: reminders, set lists, who to call. Pin one to a scene or a projector to see it there too.');
  panel.append(title, empty, list);
  host.append(panel);

  const save = (mutate) => {
    const next = structuredClone(getNotes());
    mutate(next);
    change(validateNotes(next));
    render();
  };
  const create = (on) => {
    if (getNotes().length >= MAX_NOTES) return notify('A show can hold ' + MAX_NOTES + ' notes.');
    const note = newNote(on);
    save((all) => all.push(note));
    list.querySelector('[data-note="' + note.id + '"] textarea')?.focus();
  };
  add.onclick = () => create('workspace');
  addScene.onclick = () => create('scene:' + currentScene());

  function card(note, index) {
    const c = el('div', 'note-card');
    c.dataset.note = note.id;
    if (note.color) c.dataset.color = note.color;
    c.classList.toggle('locked', !!note.locked);
    const text = el('textarea');
    text.rows = 3;
    text.maxLength = MAX_NOTE_TEXT;
    text.value = note.text;
    text.readOnly = !!note.locked;
    text.placeholder = 'Write a note';
    text.setAttribute('aria-label', 'Note ' + (index + 1));
    text.onchange = () => save((all) => (all[index].text = text.value));
    const bar = el('div', 'note-bar');
    const on = el('select');
    on.setAttribute('aria-label', 'Note ' + (index + 1) + ' shows on');
    const opts = [['workspace', 'Workspace only'], ...targets()];
    if (!opts.some(([v]) => v === note.on)) opts.push([note.on, note.on.replace(/^scene:/, 'Scene ')]);
    on.append(...opts.map(([v, l]) => new Option(l, v)));
    on.value = note.on;
    on.disabled = !!note.locked;
    on.onchange = () => save((all) => (all[index].on = on.value));
    const color = el('select');
    color.setAttribute('aria-label', 'Note ' + (index + 1) + ' colour');
    color.append(...LABEL_COLORS.map(([v, l]) => new Option(l, v)));
    color.value = note.color || '';
    color.disabled = !!note.locked;
    color.onchange = () =>
      save((all) => {
        if (color.value) all[index].color = color.value;
        else delete all[index].color;
      });
    const lock = el('button', 'secondary note-lock', note.locked ? 'Unlock' : 'Lock');
    lock.type = 'button';
    lock.setAttribute('aria-pressed', String(!!note.locked));
    lock.title = note.locked ? 'Unlock this note' : 'Lock this note so it is not changed by mistake';
    lock.onclick = () =>
      save((all) => {
        if (all[index].locked) delete all[index].locked;
        else all[index].locked = true;
      });
    const remove = el('button', 'icon-button note-remove');
    remove.innerHTML = icon('trash');
    remove.type = 'button';
    remove.title = 'Delete this note';
    remove.setAttribute('aria-label', 'Delete note ' + (index + 1));
    remove.disabled = !!note.locked;
    remove.onclick = () => {
      save((all) => all.splice(index, 1));
      notify('Note deleted.');
    };
    bar.append(on, color, lock, remove);
    c.append(text, bar);
    return c;
  }

  function render() {
    const notes = getNotes();
    empty.hidden = notes.length > 0;
    list.replaceChildren(...notes.map(card));
  }
  render();
  return { render };
}
