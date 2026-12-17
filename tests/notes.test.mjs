import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_NOTES, newNote, noteText, validateNotes } from '../notes.js';

test('notes are cleaned when a show opens', () => {
  const a = newNote('scene:tidal-knot', 1000);
  const b = newNote('nowhere', 1000);
  assert.notEqual(a.id, b.id);
  assert.equal(b.on, 'workspace');
  const clean = validateNotes([
    { ...a, text: 'Hit the strobe on the drop', color: 'red', locked: true },
    { ...a, text: 'duplicate id' },
    { id: 'bad id', text: 'x' },
    { id: 'n2', text: 'y'.repeat(5000), on: 'output:1', color: 'pink', locked: 'yes' },
    null,
  ]);
  assert.equal(clean.length, 2);
  assert.deepEqual(clean[0], { id: a.id, text: 'Hit the strobe on the drop', on: 'scene:tidal-knot', color: 'red', locked: true });
  assert.deepEqual(Object.keys(clean[1]), ['id', 'text', 'on']);
  assert.equal(clean[1].text.length, 1000);
  assert.deepEqual(validateNotes('x'), []);
  assert.equal(validateNotes(Array.from({ length: 99 }, (_, i) => ({ id: 'n' + i, text: 't' }))).length, MAX_NOTES);
});

test('note text for a scene or output joins its notes', () => {
  const notes = [
    { id: 'n1', text: ' Left blend is soft ', on: 'output:0' },
    { id: 'n2', text: '   ', on: 'output:0' },
    { id: 'n3', text: 'Check lens', on: 'output:0' },
    { id: 'n4', text: 'Other', on: 'output:1' },
  ];
  assert.equal(noteText(notes, 'output:0'), 'Left blend is soft\nCheck lens');
  assert.equal(noteText(notes, 'scene:x'), '');
});
