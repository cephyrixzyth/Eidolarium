import test from 'node:test';
import assert from 'node:assert/strict';
import { createPrompter, placeInScript, readScript, usesPrompter, validatePrompter, wordsOf } from '../prompter.js';
import { createSpeech } from '../speech.js';
import { languageList, languageName, validateLang } from '../languages.js';

const SPEECH = `# Welcome
Good evening everyone, and welcome to the dome. [smile]
Tonight we travel to the edge of the sky, and back again.

# Thanks
Thank you to the crew, who built all of this in three days.
Good night everyone, and thank you for coming to the dome.`;

test('a script is read into words, notes and headings, and stays whole', () => {
  const s = readScript(SPEECH);
  assert.deepEqual(s.headings, [{ name: 'Welcome', at: 0 }, { name: 'Thanks', at: 20 }]);
  assert.equal(s.words.slice(0, 4).join(' '), 'good evening everyone and');
  assert.ok(!s.words.includes('smile'));
  assert.deepEqual(s.lines[1].parts.at(-1), { text: 'smile', note: true });
  assert.equal(s.lines[2].parts.map((p) => p.text).join(''), 'Tonight we travel to the edge of the sky, and back again.');
  assert.equal(readScript('“Hi,” he said – twice!').lines[0].parts.map((p) => p.text).join('|'), '“Hi,” |he |said |– twice!');
});
test('words lose accents and case; scripts without spaces go letter by letter', () => {
  assert.deepEqual(wordsOf("Don’t STOP, café 3x"), ['dont', 'stop', 'cafe', '3x']);
  assert.deepEqual(wordsOf('你好 world'), ['你', '好', 'world']);
});
test('it follows the speaker, with mistakes and small talk', () => {
  const { words } = readScript(SPEECH);
  let at = 0;
  const hear = (t) => (at = placeInScript(words, at, wordsOf(t)));
  assert.equal(hear('good'), 1);
  assert.equal(hear('good evening everyone'), 3);
  assert.equal(hear('good evening everyone and welcome to the doom'), 7);
  assert.equal(hear('uh so nice to see you all'), 7);
  assert.equal(hear('tonight we travel to the edges of the sky'), 17);
  // A word that is everywhere does not pull it away.
  assert.equal(hear('the'), 17);
  // The next line, two words skipped.
  assert.equal(hear('back again thank you to crew who built'), 27);
});
test('a jump needs a whole phrase', () => {
  const { words } = readScript(SPEECH);
  assert.equal(placeInScript(words, 3, wordsOf('everyone and')), 4);
  assert.equal(placeInScript(words, 0, wordsOf('thank you for coming to the dome')), words.length);
  assert.equal(placeInScript(words, words.length, wordsOf('tonight we travel to the edge of the')), 16);
});
test('running, steps, headings and orders', () => {
  let now = 0;
  const p = createPrompter({ now: () => now });
  p.set(validatePrompter({ script: SPEECH, mode: 'listen' }));
  p.hear('good evening everyone');
  assert.equal(p.at, 0, 'does nothing before it runs');
  p.run(true);
  p.hear('good evening everyone');
  assert.equal(p.at, 3);
  now = 5000;
  assert.equal(p.waiting, true);
  p.step(1);
  assert.equal(p.at, 8);
  p.step(-1);
  assert.equal(p.at, 0);
  assert.equal(p.order('thanks'), '');
  assert.equal(p.at, 20);
  assert.match(p.order('nowhere'), /no part called nowhere/);
  p.order('top');
  assert.equal(p.at, 0);
  // Edits before the place keep the place.
  p.order('Thanks');
  p.tick();
  p.set(validatePrompter({ script: SPEECH.replace('Good evening', 'A very good evening'), mode: 'steady', pace: 120 }));
  assert.equal(p.at, 22);
  p.tick();
  now += 1000;
  p.tick();
  assert.equal(p.at, 24);
  assert.deepEqual(p.state(), { at: 24, on: true, waits: undefined, pace: 120, size: 9, mirror: undefined });
  p.order('stop');
  assert.equal(p.on, false);
});
test('settings of the teleprompter are cleaned', () => {
  const p = validatePrompter({ script: 'a\r\nb', mode: 'x', pace: 9999, size: 0, lang: 'nl-NL', mirror: 1 });
  assert.deepEqual(p, { script: 'a\nb', mode: 'listen', pace: 300, size: 4, mirror: false, lang: 'nl-NL' });
  assert.deepEqual(validatePrompter(p), p);
  assert.equal(usesPrompter(validatePrompter(null)), false);
  assert.equal(createPrompter().state(), null);
});
test('language codes', () => {
  assert.equal(validateLang(' pt-BR '), 'pt-BR');
  assert.equal(validateLang('english please'), '');
  assert.deepEqual(languageList('nl, de;fr nl nonsense!'), ['nl', 'de', 'fr']);
  assert.equal(languageName('nl'), 'Nederlands');
});

function fakeRecogniser(status = 'available') {
  const made = [];
  class Rec {
    constructor() {
      made.push(this);
    }
    start() {
      this.started = true;
    }
    abort() {
      this.stopped = true;
    }
  }
  Rec.available = async () => status;
  Rec.install = async () => status !== 'broken';
  return { Rec, made };
}
const result = (transcript, isFinal) => Object.assign([{ transcript }], { isFinal });
test('one recogniser serves all who listen', () => {
  const { Rec, made } = fakeRecogniser();
  const s = createSpeech({ Recogniser: Rec, language: () => 'en-GB' });
  const got = [];
  s.hear((n) => got.push(n));
  s.want('a', '');
  s.want('b', '');
  assert.equal(made.length, 1);
  assert.equal(made[0].lang, 'en-GB');
  made[0].onresult({ resultIndex: 1, results: [result('one', true), result(' two ', true), result('thr', false)] });
  assert.deepEqual([got[0].sure, got[0].guess, s.read()], [['two'], 'thr', 'two thr']);
  s.want('b', 'nl');
  assert.equal(made[0].stopped, true);
  assert.equal(made[1].lang, 'nl');
  s.want('b', null);
  assert.equal(made[2].lang, 'en-GB');
  s.want('a', null);
  assert.equal(made[2].stopped, true);
  assert.equal(s.read(), undefined);
});
test('on this computer only: fetches the language, or says why not', async () => {
  const calm = () => new Promise((r) => setTimeout(r, 5));
  const { Rec, made } = fakeRecogniser('downloadable');
  const s = createSpeech({ Recogniser: Rec, local: () => true, later: () => {} });
  s.want('a', 'en-US');
  assert.ok(!made[0].started);
  await calm();
  assert.deepEqual([made[0].processLocally, made[0].started, s.problem()], [true, true, '']);
  const no = createSpeech({ Recogniser: fakeRecogniser('unavailable').Rec, local: () => true, later: () => {} });
  no.want('a', 'xx');
  await calm();
  assert.match(no.problem(), /has no xx/);
  assert.match(createSpeech({ Recogniser: null }).problem(), /no speech recognition/);
});
test('a cue can move the teleprompter', async () => {
  const { cleanSend, parseSendText, sendText } = await import('../show-control.js');
  assert.equal(sendText(cleanSend(parseSendText('prompter Act two'))), 'prompter Act two');
  assert.throws(() => cleanSend({ kind: 'prompter', command: ' ' }));
});
