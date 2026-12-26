import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanLayout, moveBlock, nextWidth, readLayouts, widthsFor, BLOCKS, PRESET_LAYOUTS, LAYOUT_KEY } from '../stage-layout.js';

test('layouts are cleaned, moved and read back', () => {
  const l = cleanLayout({ order: ['library', 'bogus', 'library'], hidden: ['monitor', 'midi', 'x'], collapsed: ['clips'] });
  assert.equal(l.order[0], 'library');
  assert.equal(l.order.length, BLOCKS.length);
  assert.deepEqual(l.hidden, ['midi']);
  assert.deepEqual(l.collapsed, ['clips']);
  const moved = moveBlock(l, 'library', 1);
  assert.equal(moved.order[1], 'library');
  assert.equal(moveBlock(l, 'library', -1), l);
  const store = new Map([[LAYOUT_KEY, JSON.stringify({ current: l, saved: { Mine: { order: ['clips'] }, Perform: {}, ['x'.repeat(40)]: {} } })]]);
  const read = readLayouts({ getItem: (k) => store.get(k) ?? null });
  assert.deepEqual(Object.keys(read.saved), ['Mine']);
  assert.equal(read.saved.Mine.order[0], 'clips');
  assert.deepEqual(readLayouts({ getItem: () => '{bad' }).current, cleanLayout(PRESET_LAYOUTS.Perform));
});

test('panel widths are cleaned and stepped through', () => {
  const l = cleanLayout({ widths: { notes: 3, monitor: 3, clips: 2, scopes: 6, looks: 5, bogus: 3 } });
  assert.deepEqual(l.widths, { notes: 3 });
  assert.equal('widths' in cleanLayout({ widths: { notes: 6 } }), false);
  assert.deepEqual([6, 4, 3, 2].map((w) => nextWidth('notes', w)), [4, 3, 2, 6]);
  assert.equal(nextWidth('notes'), 4);
  assert.equal(nextWidth('clips', 3), 6);
  assert.deepEqual(widthsFor('monitor').map(([w]) => w), [6]);
  assert.equal(cleanLayout(PRESET_LAYOUTS['Two columns']).widths.notes, 3);
});

test('inspector width and layout files are cleaned', async () => {
  const { cleanLayout, readLayoutsFile, layoutsFile, INSPECTOR_MAX } = await import('../stage-layout.js');
  assert.equal(cleanLayout({ inspector: 9999 }).inspector, INSPECTOR_MAX);
  assert.equal(cleanLayout({ inspector: 'x' }).inspector, undefined);
  const file = layoutsFile({ Gig: { order: ['library'], inspector: 400 }, Perform: {} });
  const back = readLayoutsFile(JSON.parse(JSON.stringify(file)));
  assert.deepEqual(Object.keys(back), ['Gig']);
  assert.equal(back.Gig.order[0], 'library');
  assert.equal(back.Gig.inspector, 400);
  assert.throws(() => readLayoutsFile({ format: 'nope' }), /layouts file/);
  assert.throws(() => readLayoutsFile(layoutsFile({ Perform: {} })), /no layouts/);
});

test('the Workshop and the Cue list have layouts of their own', async () => {
  const { WORKSHOP, CUES } = await import('../page-layouts.js');
  const { layoutsFile, readLayoutsFile } = await import('../stage-layout.js');
  for (const spec of [WORKSHOP, CUES]) {
    const ids = spec.blocks.map(([id]) => id);
    for (const [name, preset] of Object.entries(spec.presets)) {
      const l = cleanLayout(preset, spec);
      assert.deepEqual([...l.order].sort(), [...ids].sort(), name);
      assert.deepEqual(l.widths ?? {}, preset.widths ?? {}, name);
    }
    assert.deepEqual(cleanLayout({ hidden: spec.always }, spec).hidden, []);
    const file = layoutsFile({ Mine: { order: ids } }, spec);
    assert.deepEqual(Object.keys(readLayoutsFile(file, spec)), ['Mine']);
    assert.throws(() => readLayoutsFile(file), /another page/);
  }
  assert.equal(new Set([WORKSHOP.key, CUES.key, LAYOUT_KEY]).size, 3);
});
