import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanGlide, createGlide, GLIDES, placesOf } from '../overlay-glide.js';
import { defaultOverlay, validateOverlays } from '../overlays.js';
import { readCueLanes } from '../show-lanes.js';

const [text] = validateOverlays([{ ...defaultOverlay('text'), on: true, x: 0.1, y: 0.2, size: 0.1 }]);
const kept = (o) => cleanGlide({ places: placesOf([o]) });

test('an overlay travels from its place to the next, and arrives', () => {
  const g = createGlide(),
    there = { ...text, x: 0.9, size: 0.3, color: '#000000', opacity: 0.5 };
  const next = validateOverlays(g.take([text], kept(there), 2, 1000));
  assert.equal(next[0].x, 0.9);
  assert.equal(g.now(next, 1000)[0].x, 0.1);
  const half = g.now(next, 2000)[0];
  assert.ok(Math.abs(half.x - 0.5) < 1e-9 && Math.abs(half.size - 0.2) < 1e-9 && Math.abs(half.opacity - 0.75) < 1e-9);
  assert.equal(half.color, '#808080');
  assert.equal(g.now(next, 3001)[0], next[0]);
  assert.equal(g.moving, false);
});
test('a move cut short goes on from where it was, and back to white and solid', () => {
  const g = createGlide(),
    there = { ...text, x: 0.9, color: '#000000', opacity: 0.5 };
  const away = validateOverlays(g.take([text], kept(there), 2, 0));
  const back = validateOverlays(g.take(away, kept(text), 2, 1000));
  assert.ok(Math.abs(g.now(back, 1000)[0].x - 0.5) < 1e-9);
  assert.equal(g.now(back, 1000)[0].color, '#808080');
  assert.deepEqual(back[0], text);
});
test('overlays that come on or go off do not travel, and unknown ones stay', () => {
  const g = createGlide();
  g.take([{ ...text, on: false }], kept({ ...text, x: 0.9 }), 2, 0);
  assert.equal(g.moving, false);
  const other = { ...text, id: 'oabcdefgh' };
  assert.equal(g.take([other], kept(text), 2, 0)[0], other);
});
test('every way of moving starts and ends in place', () => {
  for (const ease of Object.keys(GLIDES)) {
    const g = createGlide(),
      next = g.take([text], { ...kept({ ...text, x: 0.9 }), ease }, 1, 0);
    assert.ok(Math.abs(g.now(next, 0)[0].x - 0.1) < 1e-6, ease);
    assert.ok(Math.abs(g.now(next, 999.9)[0].x - 0.9) < 0.01, ease);
  }
});
test('what a cue keeps is checked, and the notes keep their range', () => {
  assert.equal(cleanGlide({ places: { 'no good': {} } }), null);
  const c = readCueLanes({ glide: { seconds: 900, ease: 'constructor', places: { [text.id]: { on: true, x: 4, color: 'red', extra: 1 } } } });
  assert.deepEqual(c.glide, { places: { [text.id]: { on: true, x: 1 } }, seconds: 60 });
  assert.equal('high' in placesOf([{ ...text, kind: 'notes', high: 96 }])[text.id], false);
});
