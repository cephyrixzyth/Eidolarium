import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeaker, pickVoice, readVoice } from '../spoken-cues.js';
import { parseSendText, sendText } from '../show-control.js';

test('the sends for drop effects and spoken cues read as they are written', () => {
  for (const text of ['drop', 'drop shatter', 'say Doors open at {time}.', 'say stop']) assert.equal(sendText(parseSendText(text)), text);
  assert.throws(() => parseSendText('drop table'), /shatter/);
  assert.throws(() => parseSendText('say '));
});

test('the voice is the chosen one, else one that fits', () => {
  const voices = [{ voiceURI: 'a', lang: 'de-DE' }, { voiceURI: 'b', lang: 'en-GB', default: true }, { voiceURI: 'c', lang: 'fr-FR' }];
  assert.equal(pickVoice(voices, 'c').voiceURI, 'c');
  assert.equal(pickVoice(voices, 'gone', 'en').voiceURI, 'b');
  assert.equal(pickVoice([], 'c'), null);
  assert.deepEqual(readVoice({ getItem: () => '{"rate":9,"pitch":"x","voice":3}' }), { voice: '', rate: 2, pitch: 1, volume: 1 });
  assert.equal(readVoice({ getItem: () => '{broken' }).rate, 1);
});

test('without voices it says what is wrong, and stop only stops', () => {
  const said = [],
    speech = { cancel: () => said.push('stop'), speak: (u) => said.push(u.text), getVoices: () => [] };
  class Say { constructor(text) { this.text = text; } }
  const speaker = createSpeaker({ speech, Say });
  assert.match(speaker.say('Hello'), /no voices/);
  assert.equal(speaker.say('stop'), '');
  assert.deepEqual(said, ['stop', 'stop']);
  assert.match(createSpeaker({ speech: null }).say('x'), /cannot speak/);
});
