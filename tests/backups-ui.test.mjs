import test from 'node:test';
import assert from 'node:assert/strict';
import { backUpStudio, backupLine, backupStatus } from '../backups-ui.js';

const now = new Date(2026, 11, 26, 5, 30);
const info = { kind: 'server', settings: { on: true, clips: true }, backups: [], busy: '', error: '', next: now / 1000 + 3600, due: false, clock: '05:30', sameDisk: false };
const words = (more) => backupStatus({ ...info, ...more }, now).join(' ');

test('a backup is described by what it holds', () => {
  const line = backupLine({ people: 1, shows: 3, clips: 1, missing: 2, withClips: true, bytes: 3e6, why: 'hand' }, 'server');
  assert.equal(line, '1 person · 3 shows · 1 clip · 2 clips could not be found · 2.9 MB · made by hand');
  assert.match(backupLine({ show: 'Night one', withClips: false, bytes: 1, why: 'schedule' }, 'computer'), /^Night one · without clips · /);
});
test('the status says what went wrong and what to look out for', () => {
  assert.match(words(), /There is no backup yet\. Next: /);
  assert.match(words({ error: 'The disk is full.' }), /The last try failed: The disk is full\./);
  assert.match(words({ settings: { on: false }, next: null }), /Automatic backups are off\./);
  assert.match(words({ sameDisk: true }), /same disk/);
  assert.match(words({ clock: '13:30' }), /which says 13:30/);
  assert.doesNotMatch(words({ clock: '05:29' }), /clock/);
  assert.match(words({ kind: 'computer', due: true }), /once something has changed/);
});
test('the show is handed over only when it changed, and the rig goes beside it', async () => {
  const sent = [];
  const studio = { show: () => ({ name: 'One', text: '{}' }), rig: () => ({ pin: '1234' }), pack: async (text) => ({ blob: text, clips: 0 }) };
  const post = async (what, body) => (sent.push([what, body]), { made: 'n' });
  await backUpStudio({ studio, info, post });
  assert.deepEqual(sent.map((s) => s[0].split('?')[0]), ['save', 'rig']);
  assert.doesNotMatch(sent[0].join(' '), /1234/);
  const digest = new URLSearchParams(sent[0][0].split('?')[1]).get('digest');
  const have = { ...info, backups: [{ digest }] };
  assert.equal(await backUpStudio({ studio, info: have, post }), null);
  assert.equal(sent.length, 2);
  await backUpStudio({ studio, info: have, post, why: 'hand' });
  assert.equal(sent.length, 4);
  assert.equal(await backUpStudio({ studio: { ...studio, show: () => null }, info, post, why: 'hand' }), null);
});
