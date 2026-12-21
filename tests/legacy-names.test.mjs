import assert from 'node:assert/strict';
import test from 'node:test';
import { signedInName } from '../account-client.js';
import { validateArtworkDocument } from '../artwork.js';
import { importReport } from '../import-report.js';
import { isFormat, moveStorage, newStorageKey, OLD_SHADER_DEFINES } from '../legacy-names.js';
import { readShow } from '../project.js';
import { readSettingsImport } from '../settings.js';
import { readLayoutsFile } from '../stage-layout.js';
import { unpackShow, writeZip } from '../show-package.js';

function memory(values = {}, limit = Infinity) {
  const map = new Map(Object.entries(values));
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    removeItem: (k) => map.delete(k),
    setItem(k, v) {
      let size = k.length + v.length;
      for (const [key, value] of map) if (key !== k) size += key.length + value.length;
      if (size > limit) throw new Error('QuotaExceededError');
      map.set(k, v);
    },
  };
}

test('file formats from before the rename are recognised, and only those', () => {
  assert.ok(isFormat('prism-stage', 'eidolarium'));
  assert.ok(isFormat('prism-artwork', 'eidolarium-artwork'));
  assert.ok(isFormat('prism-stage-settings', 'eidolarium-settings'));
  assert.ok(isFormat('prism-stage-layouts', 'eidolarium-layouts'));
  assert.ok(isFormat('eidolarium', 'eidolarium'));
  for (const wrong of ['prism', 'prism-artwork', 'prism-stage-settings', '', undefined])
    assert.ok(!isFormat(wrong, 'eidolarium'), String(wrong));
});

test('old artwork, settings and layout files open', async () => {
  validateArtworkDocument({ format: 'prism-artwork', version: 1, name: 'Old', model: {} });
  assert.deepEqual(readSettingsImport('{"format":"prism-stage-settings","settings":{"a":1}}').settings, { a: 1 });
  assert.ok(readLayoutsFile({ format: 'prism-stage-layouts', layouts: { Mine: {} } }).Mine);
  // Past the format check: the complaint is about the contents, not the kind of file.
  await assert.rejects(readShow('{"format":"prism-stage","version":1}'), (e) => !/version 1 show file/.test(e.message));
});

test('an old show package opens', async () => {
  const blob = await writeZip([{ name: 'show.prism.json', data: '{"old":true}' }]);
  assert.equal((await unpackShow(blob, async () => {})).showText, '{"old":true}');
});

test('storage keys move, including per person and recovery copies', () => {
  assert.equal(newStorageKey('prism-stage.show.v1@ana:recovery'), 'eidolarium.show.v1@ana:recovery');
  assert.equal(newStorageKey('prism-stage-clip-orphans'), 'eidolarium-clip-orphans');
  assert.equal(newStorageKey('prism-remote-pin'), 'eidolarium-remote-pin');
  assert.equal(newStorageKey('eidolarium.show.v1'), null);
  assert.equal(newStorageKey('prismatic'), null);
  const store = memory({ 'prism-stage.show.v1': 'S', 'prism-stage.midi.v1': 'old', 'eidolarium.midi.v1': 'new', other: 'x' });
  assert.equal(moveStorage(store), 1);
  assert.deepEqual(Object.fromEntries(store.map), {
    'prism-stage.midi.v1': 'old', 'eidolarium.midi.v1': 'new', other: 'x', 'eidolarium.show.v1': 'S',
  });
  assert.equal(moveStorage(store), 0);
});

test('a show that nearly fills storage moves, and nothing is lost when it cannot', () => {
  const big = 'x'.repeat(900);
  const store = memory({ 'prism-stage.show.v1': big }, 1000);
  moveStorage(store);
  assert.equal(store.getItem('eidolarium.show.v1'), big);
  const full = memory({ 'prism-remote-pin': big }, 900 + 'prism-remote-pin'.length);
  moveStorage(full);
  assert.equal(full.getItem('prism-remote-pin'), big);
});

test('the old sign-in name cookie is read, the new one first', () => {
  assert.equal(signedInName('prism_user=Ana'), 'Ana');
  assert.equal(signedInName('prism_user=Ana; eidolarium_user=Ben'), 'Ben');
});

test('old shader names and flame attributes stay known', () => {
  assert.match(OLD_SHADER_DEFINES, /#define prismSpectrumHistory eidolariumSpectrumHistory\n/);
  const report = importReport('flame', '<flame name="a" prism_seed="3"><xform weight="1" linear="1" coefs="1 0 0 1 0 0"/></flame>');
  assert.ok(!JSON.stringify(report).includes('prism_seed'));
});
