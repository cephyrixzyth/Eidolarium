import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { EXAMPLES, STARTERS, blankShow, lookId, recentShows, starterShow } from '../starter-shows.js';
import { VENUE_TEMPLATES, templateSketch, venueTemplate } from '../venue-templates.js';
import { STEPS, TOUR, readProgress, stepsDone } from '../first-run.js';
import { TOPICS, helpText, slug } from '../help-topics.js';
import { findPreset } from '../preset-catalog.js';
import { layoutConfig, validateProjection } from '../projection.js';
import { readCueOptions } from '../cue-timing.js';
import { validateOverlays } from '../overlays.js';
import { FADES, FORMATS, readShow } from '../project.js';

const file = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const room = () => ({ projection: venueTemplate('club'), resolution: 'full' });

test('every starter show is a valid show made of looks this release has', () => {
  assert.equal(new Set(STARTERS.map((s) => s.id)).size, STARTERS.length);
  for (const s of STARTERS) {
    const show = starterShow(s.id, room());
    assert.ok(FADES.includes(show.fade), s.id);
    assert.ok(Object.hasOwn(FORMATS, show.resolution));
    assert.ok(show.cues.length >= 5);
    for (const c of show.cues) {
      assert.ok(findPreset(c.scene), c.scene);
      assert.ok(Number.isInteger(c.seconds) && c.seconds > 0 && c.seconds < 120);
      readCueOptions(c);
    }
    for (const [look] of s.looks) assert.ok(existsSync(new URL('../preset-thumbs/' + look.slice(0, -4) + '.webp', import.meta.url)), look);
    // Overlays survive the check a show file goes through, none dropped.
    assert.equal(validateOverlays(show.overlays).length, s.overlays?.length || 0, s.id);
    assert.deepEqual(show.projection, venueTemplate('club'));
  }
  assert.throws(() => starterShow('polka', room()));
  assert.equal(lookId('iris-machines-001'), 'factory-v1-iris-machines-001');
});
test('a cue in a starter lasts whole bars at its tempo', () => {
  const s = STARTERS.find((x) => x.id === 'house');
  assert.equal(starterShow('house', room()).cues[0].seconds, Math.round((8 * 4 * 60) / s.bpm));
});
test('a blank show opens and keeps the room', async () => {
  const show = await readShow(JSON.stringify(blankShow(room())));
  assert.equal(show.cues.length, 0);
  assert.equal(show.resolution, 'full');
  assert.equal(show.projection.outputs.length, 2);
});
test('the example shows exist, with a picture', () => {
  for (const [id, name] of EXAMPLES) {
    assert.equal(JSON.parse(file('examples/' + id + '.eidolarium.json')).name, name);
    assert.ok(existsSync(new URL('../examples/' + id + '.webp', import.meta.url)), id);
  }
});
test('recent shows are the newest copy of each other show', () => {
  const list = [
    { id: 'a', show: 'Now', at: 9 }, { id: 'b', show: 'Friday', at: 8 }, { id: 'c', show: 'Friday', at: 7 }, { id: 'd', show: '', at: 6 }, { id: 'e', show: 'Old', at: 5 },
  ];
  assert.deepEqual(recentShows(list, 'Now').map((r) => r.id), ['b', 'd', 'e']);
  assert.equal(recentShows(list, 'Now', 1).length, 1);
});
test('every venue layout is a valid mapping that stays the same when saved', () => {
  for (const t of VENUE_TEMPLATES) {
    const conf = venueTemplate(t.id);
    const again = validateProjection(JSON.parse(JSON.stringify(conf)));
    assert.deepEqual(validateProjection(JSON.parse(JSON.stringify(again))), again, t.id);
    assert.equal(Number(/^(\d+) output/.exec(t.detail)[1]), again.outputs.length, t.id);
    const names = again.outputs.flatMap((o) => (o.surfaces || []).map((s) => s.name));
    assert.equal(new Set(names).size, names.length);
    for (const shapes of templateSketch(t.id)) for (const s of shapes) for (const [x, y] of s) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1, t.id);
  }
  assert.throws(() => venueTemplate('barn'));
});
test('checklist steps tick themselves from what the studio reports', () => {
  const none = { audio: false, output: false, align: false, cues: false, controller: false };
  assert.deepEqual(stepsDone(), none);
  assert.deepEqual(stepsDone({ audio: 'pulse', projection: layoutConfig(), cues: 2 }), none);
  const moved = layoutConfig();
  moved.outputs[0].corners[0] = [0.1, 0];
  assert.deepEqual(stepsDone({ audio: 'mic', outputs: 1, projection: moved, cues: 3, mappings: 1 }), { audio: true, output: true, align: true, cues: true, controller: true });
  assert.equal(stepsDone({ projection: venueTemplate('facade') }).align, true);
  assert.deepEqual(Object.keys(none), STEPS.map((s) => s.id));
});
test('stored progress is read safely', () => {
  const from = (v) => readProgress({ getItem: () => v });
  assert.equal(from(null), null);
  assert.equal(from('{'), null);
  assert.deepEqual(from('{"open":true,"done":["audio","nonsense"]}'), { open: true, done: ['audio'] });
});
test('steps and the tour point at pages that exist', () => {
  const html = file('index.html');
  for (const s of [...STEPS, ...TOUR]) {
    assert.ok(html.includes('id="' + s.page + '-page"'), s.page);
    const id = /^#([\w-]+)$/.exec(s.target)?.[1];
    if (id && id !== 'settings-search') assert.ok(html.includes('id="' + id + '"'), s.target);
  }
});
test('every help topic leads to a chapter and a heading in the manual', () => {
  const listed = new Set([...file('manual.js').matchAll(/^ {2}\['([\w-]+)', '/gm)].map((m) => m[1]));
  for (const [selector, doc, heading] of TOPICS) {
    assert.ok(listed.has(doc), doc + ' is not in the manual');
    if (!heading) continue;
    const found = [...file('docs/' + doc + '.md').matchAll(/^#{1,3} (.+)$/gm)].map((m) => slug(m[1].replace(/[*`]/g, '')));
    assert.ok(found.includes(slug(heading)), selector + ' → ' + doc + '#' + heading);
  }
});
test('the help line joins a name and its help without repeating', () => {
  assert.equal(helpText('Blackout', 'Black out all outputs (B)', 'Turns every output black.'), 'Blackout: Black out all outputs (B). Turns every output black.');
  assert.equal(helpText('Quick find', 'Quick find (Ctrl+K)'), 'Quick find (Ctrl+K)');
  assert.equal(helpText('Still', '', 'Still'), 'Still');
  assert.equal(helpText('', ' '), '');
});
