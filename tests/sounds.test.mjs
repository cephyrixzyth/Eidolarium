import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleId, soundsOrder, usesSounds, validateSounds } from '../sounds.js';
import { parseSendText, sendText } from '../show-control.js';

test('what a show keeps of its sounds is checked', () => {
  assert.equal(usesSounds(validateSounds(null)), false);
  const s = validateSounds({ tunes: [{ name: ' My   tune ', code: 's("bd")' }, { code: 4 }], samples: [{ id: 'kick', hash: 'a'.repeat(64), name: 'K' }, { id: 'kick', hash: 'b'.repeat(64) }, { id: 'No!', hash: 'a'.repeat(64) }], follow: false });
  assert.deepEqual(s.tunes, [{ name: 'My tune', code: 's("bd")' }]);
  assert.equal(s.samples.length, 1);
  assert.equal(usesSounds(s), true);
  assert.deepEqual(validateSounds(JSON.parse(JSON.stringify(s))), s);
});
test('orders from a cue', () => {
  assert.deepEqual(soundsOrder('music Intro 2'), { what: 'music', on: true, name: 'Intro 2' });
  assert.deepEqual(soundsOrder('picture off'), { what: 'picture', on: false });
  assert.deepEqual(soundsOrder('off'), { what: 'all', on: false });
  assert.equal(soundsOrder('picture Sunset'), null);
  const send = parseSendText('sounds music Intro');
  assert.equal(sendText(send), 'sounds music Intro');
  assert.throws(() => parseSendText('sounds trumpet'), /Type sounds/);
});
test('names for sound files', () => {
  assert.equal(sampleId('01 My Kick!.WAV'), 'mykick');
  assert.equal(sampleId('kick.wav', ['kick']), 'kick2');
  assert.equal(sampleId('ドラム.wav'), 'sound');
});
