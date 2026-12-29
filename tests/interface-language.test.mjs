// The studio in other languages: looking words up, and files of words.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { INTERFACE_LANGUAGES, browserLanguage, createWords, isBuiltIn, readWordFile } from '../interface-language.js';
import { WORDS, WORD_LANGUAGES, wordsOf } from '../interface-words.js';

test('Every line has the words of every language once', () => {
  const seen = new Set();
  for (const line of WORDS.trim().split('\n')) {
    const parts = line.split('|');
    assert.equal(parts.length, WORD_LANGUAGES.length + 1, line);
    assert.ok(parts.every((p) => p.trim()), line);
    assert.ok(!seen.has(parts[0]), 'twice: ' + parts[0]);
    seen.add(parts[0]);
    const numbers = (t) => t.split('#').length;
    assert.ok(parts.every((p) => numbers(p) === numbers(parts[0])), line);
  }
  for (const [code] of INTERFACE_LANGUAGES) assert.equal(isBuiltIn(code), WORD_LANGUAGES.includes(code));
});
test('Words are found with their numbers, spaces and marks', () => {
  const nl = createWords([{ Speed: 'Vaart' }, wordsOf('nl')]);
  assert.equal(nl('  Settings\n'), '  Instellingen\n');
  assert.equal(nl('Speed'), 'Vaart');
  assert.equal(nl('12 items'), '12 items');
  assert.equal(nl('Layer 3'), 'Laag 3');
  assert.equal(nl('1,234 songs in the songbook.'), '1,234 nummers in het songboek.');
  assert.equal(nl('Speed:'), 'Vaart:');
  assert.equal(nl('constructor'), null);
  assert.equal(nl('42 %'), null);
});
test('A phone speaks its own language, and English when that comes first', () => {
  assert.equal(browserLanguage(['de-AT', 'en']), 'de');
  assert.equal(browserLanguage(['en-GB', 'nl']), '');
  assert.equal(browserLanguage(['sv', 'fr-CA']), 'fr');
  assert.equal(browserLanguage([]), '');
});
test('A file of words is checked', () => {
  const file = (o) => JSON.stringify({ format: 'eidolarium-words', language: 'it', words: { Settings: 'Impostazioni', Play: '', Bad: 3 }, ...o });
  assert.deepEqual(readWordFile(file()), { language: 'it', words: { Settings: 'Impostazioni' } });
  for (const bad of ['x', '{}', file({ language: 'xx' }), file({ words: null })]) assert.throws(() => readWordFile(bad), /not a file of words/);
});
test('The guest page is translated as a whole', () => {
  const de = createWords([wordsOf('de')]),
    page = readFileSync(new URL('../guest.html', import.meta.url), 'utf8').split('<body>')[1];
  for (const [, text] of page.matchAll(/>([^<>]*\p{L}{2}[^<>]*)</gu)) assert.ok(de(text), 'not translated: ' + text.trim());
});
