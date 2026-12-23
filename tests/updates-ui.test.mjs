import test from 'node:test';
import assert from 'node:assert/strict';
import { updateView } from '../updates-ui.js';
import { defaults } from '../settings.js';

const portable = { version: '1.0.0', kind: 'portable', checked: 1766450000, latest: '1.0.0' };

test('a portable copy goes from news to download to restart', () => {
  assert.deepEqual(updateView(portable).actions, ['check']);
  const out = updateView({ ...portable, latest: '1.1.0', newer: true });
  assert.deepEqual(out.actions, ['download', 'check']);
  assert.match(out.lines.join(' '), /1\.1\.0 is out/);
  const busy = updateView({ ...portable, latest: '1.1.0', newer: true, busy: 'download', done: 5e6, total: 1e7 });
  assert.deepEqual(busy.actions, []);
  assert.match(busy.lines.join(' '), /Downloading version 1\.1\.0: .+ of /);
  assert.deepEqual(updateView({ ...portable, latest: '1.1.0', newer: true, ready: '1.1.0' }).actions, ['restart', 'check']);
});
test('copies updated elsewhere get no buttons that would change them', () => {
  assert.deepEqual(updateView({ ...portable, kind: 'store' }).actions, []);
  assert.deepEqual(updateView({ ...portable, kind: 'player' }).actions, []);
  for (const kind of ['git', 'docker']) assert.deepEqual(updateView({ ...portable, kind, newer: true, latest: '2.0.0' }).actions, ['check']);
  assert.deepEqual(updateView({ ...portable, off: true }).actions, []);
});
test('trouble is told once, and a version that went back is named', () => {
  assert.match(updateView({ ...portable, error: 'No network.' }).lines.join(' '), /No network\./);
  assert.doesNotMatch(updateView({ ...portable, error: 'No network.' }).lines.join(' '), /No newer version/);
  assert.match(updateView({ ...portable, wentBack: '1.1.0' }).lines.join(' '), /1\.1\.0 did not start/);
});
test('new versions are told, not taken, unless asked', () => assert.equal(defaults()['updates.mode'], 'tell'));
