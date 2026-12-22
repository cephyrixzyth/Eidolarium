import assert from 'node:assert/strict';
import test from 'node:test';
import { addCredit, creditsText, licenceNote, MAX_CREDITS, validateCredits } from '../media-credits.js';

test('credits keep what matters, once per file, and drop unsafe links', () => {
  const item = { id: '7', kind: 'image', title: ' A  nebula ', by: 'Ann', licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', page: 'https://example.org/a', library: 'Openverse', width: 5 };
  let list = addCredit([], item);
  assert.deepEqual(list, [{ title: 'A nebula', licence: 'CC BY 4.0', by: 'Ann', library: 'Openverse', licenceUrl: item.licenceUrl, page: item.page }]);
  assert.equal(addCredit(list, item).length, 1);
  assert.deepEqual(validateCredits([{ title: 'x', licence: 'CC0', page: 'javascript:alert(1)' }, { title: 'no licence' }, null]), [{ title: 'x', licence: 'CC0' }]);
  assert.deepEqual(validateCredits('no'), []);
  for (let i = 0; i < MAX_CREDITS + 5; i++) list = addCredit(list, { title: 't' + i, licence: 'CC0' });
  assert.equal(list.length, MAX_CREDITS);
  assert.equal(list.at(-1).title, 't' + (MAX_CREDITS + 4));
  assert.equal(creditsText([{ title: 'A', by: 'B', licence: 'CC0', page: 'https://e.org' }]), '"A" by B, CC0, https://e.org\n');
});

test('licences that limit a show say so', () => {
  assert.match(licenceNote('CC BY-ND 2.0'), /No changes/);
  assert.match(licenceNote('CC BY-NC-SA 3.0'), /paid/);
  assert.match(licenceNote('CC BY-SA 4.0'), /same licence/);
  assert.equal(licenceNote('CC BY 4.0'), '');
  assert.equal(licenceNote('Public domain'), '');
});
