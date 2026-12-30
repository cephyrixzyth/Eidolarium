// The studio in other languages: looking words up, and files of words.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { INTERFACE_LANGUAGES, LANGUAGES, VERSIONS, browserLanguage, chooseLanguage, createFinder, createRules, isBuiltIn, readWordFile, wordFiles } from '../interface-language.js';

const file = (code) => JSON.parse(readFileSync(new URL('../words/' + code + '.json', import.meta.url), 'utf8'));
const finder = (code, own = []) => createFinder(wordFiles(code).map(file), own, code === 'en-GB' ? (raw) => raw : null);
const BASES = Object.keys(VERSIONS).filter((c) => c !== 'en').concat('zh-Hant');

test('At least ten languages come with the studio, and versions do not count', () => {
  assert.ok(Object.keys(VERSIONS).length >= 11);
  assert.equal(new Set(LANGUAGES.map(([c]) => c)).size, LANGUAGES.length);
  assert.equal(INTERFACE_LANGUAGES[0][0], 'default');
  const needed = new Set(LANGUAGES.filter(([c]) => isBuiltIn(c)).flatMap(([c]) => wordFiles(c)));
  assert.deepEqual(readdirSync(new URL('../words/', import.meta.url)).sort(), [...needed].map((c) => c + '.json').sort());
});
test('Every language has all the words, with their numbers', () => {
  const all = Object.keys(file('es').words).sort();
  const numbers = (t) => t.split('#').length;
  for (const code of BASES) {
    const { format, language, words } = file(code);
    assert.equal(format, 'eidolarium-words');
    assert.equal(language, code);
    assert.deepEqual(Object.keys(words).sort(), all, code);
    for (const [from, to] of Object.entries(words)) {
      assert.ok(to.trim(), code + ': ' + from);
      assert.equal(numbers(to), numbers(from), code + ': ' + from);
      assert.equal(to.includes('{}'), from.includes('{}'), code + ': ' + from);
    }
  }
  for (const code of ['es-MX', 'fr-CA', 'de-CH', 'pt-BR', 'en-GB'])
    for (const from of Object.keys(file(code).words)) assert.ok(all.includes(from), code + ' has words its language does not: ' + from);
});
test('Words are found with their numbers, spaces and marks', () => {
  const nl = finder('nl', [{ Speed: 'Vaart' }]);
  assert.equal(nl('  Settings\n'), '  Instellingen\n');
  assert.equal(nl('Speed'), 'Vaart');
  assert.equal(nl('12 items'), '12 items');
  assert.equal(nl('Layer 3'), 'Laag 3');
  assert.equal(nl('1,234 songs in the songbook.'), '1,234 nummers in het songboek.');
  assert.equal(nl('Speed:'), 'Vaart:');
  assert.equal(nl('constructor'), null);
  assert.equal(nl('42 %'), null);
});
test('A country has its own words, and the rest from its language', () => {
  const mx = finder('es-MX'),
    es = finder('es');
  assert.equal(es('Settings'), 'Ajustes');
  assert.equal(mx('Settings'), 'Configuración');
  assert.equal(es('This computer'), 'Este ordenador');
  assert.equal(mx('This computer'), 'Esta computadora');
  assert.equal(mx('Close'), es('Close'));
  assert.equal(finder('pt')('Use fullscreen'), 'Usar ecrã inteiro');
  assert.equal(finder('pt-BR')('Use fullscreen'), 'Usar tela cheia');
  assert.equal(finder('fr-CA')('Where are you?'), 'Où êtes-vous?');
  assert.doesNotMatch(Object.keys(file('de').words).map(finder('de-CH')).join(' '), /ß/);
  // No European word is left behind in the Brazilian version.
  assert.doesNotMatch(Object.keys(file('pt').words).map(finder('pt-BR')).join('\n'), /ecrã|telemóvel|ficheiro|(?<!com)partilh|utilizador|câmara|controlo/i);
  assert.doesNotMatch(Object.keys(file('es').words).map(finder('es-MX')).join('\n'), /ordenador|vídeo|móvil(?!es)|añad/i);
  const gb = finder('en-GB');
  assert.equal(gb('Accent color'), 'Accent colour');
  assert.equal(gb('RECOLOR the center in Gray'), 'RECOLOUR the centre in Grey');
  assert.equal(gb('Watercolors, centered'), 'Watercolours, centred');
  assert.equal(gb('Gray–Scott'), 'Gray–Scott');
  assert.equal(gb('Show 3 layers'), 'Show 3 layers');
});
test('A text around a known name is known too', () => {
  const de = finder('de');
  assert.equal(de('Reset Interface to its default'), 'Oberfläche auf Standard zurücksetzen');
  assert.equal(de('Reset Tidal Knot to its default'), null);
  assert.equal(finder('es-MX')('Open the manual at Settings'), 'Abrir el manual en Configuración');
});
test('Rules look at whole words and keep capitals', () => {
  const r = createRules([['cat', 'dog'], ['tall*', 'long*']]);
  assert.equal(r('Cat cats taller CAT'), 'Dog cats longer DOG');
  assert.equal(createRules()('same'), 'same');
});
test('A browser gets the closest version, and somebody can choose', () => {
  const of = (...l) => browserLanguage(l);
  assert.equal(of('de-AT', 'en'), 'de');
  assert.equal(of('de-CH'), 'de-CH');
  assert.equal(of('en-GB', 'nl'), 'en-GB');
  assert.equal(of('en'), 'en-US');
  assert.equal(of('sv', 'fr-CA'), 'fr-CA');
  assert.equal(of('es-419'), 'es-MX');
  assert.equal(of('es-ES'), 'es');
  assert.equal(of('pt-BR'), 'pt-BR');
  assert.equal(of('zh-TW'), 'zh-Hant');
  assert.equal(of('zh-Hans-HK'), 'zh');
  assert.equal(of('zh-CN'), 'zh');
  assert.equal(of(), '');
  assert.equal(chooseLanguage('it', 'es-MX', ['ja']), 'it');
  assert.equal(chooseLanguage('default', 'es-MX', ['ja']), 'es-MX');
  assert.equal(chooseLanguage('default', 'auto', ['ja']), 'ja');
  assert.equal(chooseLanguage('default', '', ['ja']), 'en-US');
  assert.equal(chooseLanguage('nonsense', 'nonsense', []), 'en-US');
});
test('A file of words is checked', () => {
  const text = (o) => JSON.stringify({ format: 'eidolarium-words', language: 'it', words: { Settings: 'Impostazioni', Play: '', Bad: 3 }, ...o });
  assert.deepEqual(readWordFile(text()), { language: 'it', words: { Settings: 'Impostazioni' } });
  for (const bad of ['x', '{}', text({ language: 'xx' }), text({ words: null })]) assert.throws(() => readWordFile(bad), /not a file of words/);
});
test('The guest page is translated as a whole', () => {
  const de = finder('de'),
    page = readFileSync(new URL('../guest.html', import.meta.url), 'utf8').split('<body>')[1];
  for (const [, text] of page.matchAll(/>([^<>]*\p{L}{2}[^<>]*)</gu)) assert.ok(de(text), 'not translated: ' + text.trim());
});
