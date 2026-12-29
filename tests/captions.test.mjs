import test from 'node:test';
import assert from 'node:assert/strict';
import { captionName, cleanTranslation, createBrowserTranslator, createCaptions, cutLines, drawCaptions, ownLine, translationRequest, usesCaptions, validateCaptions } from '../captions.js';
import { fillIn } from '../overlays.js';
import { bridgeConfig } from '../bridge-client.js';

const calm = () => new Promise((r) => setTimeout(r, 2));
test('captions of a show are cleaned, and never start by themselves', () => {
  const c = validateCaptions({ on: true, from: 'x', lang: 'en-GB', to: ['nl', 'nl', 'de!', 'pt-BR'], by: 'ai', own: { nl: 'een\r\ntwee', fr: 'non' } });
  assert.deepEqual(c, { on: false, from: 'speech', lang: 'en-GB', to: ['nl', 'pt-BR'], by: 'ai', own: { nl: 'een\ntwee' } });
  assert.deepEqual(validateCaptions(c), c);
  assert.equal(usesCaptions(validateCaptions(null)), false);
  assert.equal(usesCaptions(c), true);
});
test('long speech is cut at sentences', () => {
  assert.deepEqual(cutLines('One two three. Four five six seven', 20), ['One two three.', 'Four five six seven']);
  assert.deepEqual(cutLines('aaaa bbbb cccc', 10), ['aaaa bbbb', 'cccc']);
  assert.deepEqual(cutLines('x'.repeat(25), 10).map((s) => s.length), [10, 10, 5]);
  assert.deepEqual(cutLines('  '), []);
});
test('guesses become lines, with their translations', async () => {
  let now = 0;
  const asked = [];
  const c = createCaptions({ now: () => now, translate: async (t, lang) => (asked.push(t), lang + ':' + t) });
  c.speak(['nl']);
  c.hear({ sure: [], guess: 'good' });
  now = 200;
  c.hear({ sure: [], guess: 'good eve' });
  await calm();
  assert.deepEqual(asked, ['good'], 'not every guess is translated');
  assert.equal(c.latest(), 'good eve');
  c.hear({ sure: ['good evening'], guess: '' });
  await calm();
  assert.equal(c.lines.length, 1);
  assert.deepEqual([c.latest(), c.latest('nl')], ['good evening', 'nl:good evening']);
  c.hear({ sure: [], guess: 'and' });
  assert.equal(c.lines.length, 2);
  c.clear();
  assert.equal(c.latest(), '');
});
test('a late translation of a guess does not replace that of the sentence', async () => {
  const open = [];
  const c = createCaptions({ now: () => 0, translate: (t) => new Promise((r) => open.push(() => r('nl:' + t))) });
  c.speak(['nl']);
  c.hear({ sure: [], guess: 'I can' });
  c.hear({ sure: ['I can not'], guess: '' });
  open[1]();
  await calm();
  open[0]();
  await calm();
  assert.equal(c.latest('nl'), 'nl:I can not');
});
test('whole lines come and go with their place', async () => {
  const seen = [];
  const c = createCaptions({ translate: async (t, lang, index) => (seen.push(index), ownLine({ nl: 'een\n\ntwee' }, lang, index)) });
  c.speak(['nl']);
  c.show('one', 0);
  c.show('one', 0);
  c.show('two', 1);
  await calm();
  assert.deepEqual([seen, c.lines.length, c.latest('nl')], [[0, 1], 2, 'twee']);
  c.show('');
  assert.equal(c.lines.length, 0);
});
test('the browser’s translator is opened by a click and remembers', async () => {
  let clicked = false,
    made = 0,
    asked = 0;
  const t = createBrowserTranslator({
    availability: async ({ targetLanguage }) => (targetLanguage === 'xx' ? 'unavailable' : 'downloadable'),
    async create(o) {
      if (!clicked) throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
      made++;
      return { translate: async (s) => (asked++, o.targetLanguage + s) };
    },
  });
  assert.equal(await t.translate('hi', 'en-GB', 'nl'), '');
  assert.equal(t.status('en-GB', 'nl').state, 'asks');
  clicked = true;
  await t.get('en-GB', ['nl', 'xx', 'en-US']);
  assert.equal(await t.translate('hi', 'en-GB', 'nl'), 'nlhi');
  await t.translate('hi', 'en-GB', 'nl');
  assert.deepEqual([made, asked], [1, 1]);
  assert.equal(await t.translate('hi', 'en-GB', 'en-US'), 'hi');
  assert.match(t.status('en-GB', 'xx').error, /cannot translate/);
  const none = createBrowserTranslator(null);
  await none.get('en', ['nl']);
  assert.match(none.status('en', 'nl').error, /no translator/);
});
test('names, the language model and the settings', () => {
  assert.equal(captionName('pt-BR'), 'caption_pt_br');
  assert.equal(fillIn('{caption_pt_br}!', { caption_pt_br: 'Oi' }), 'Oi!');
  assert.equal(translationRequest('hi', 'en', 'nl')[1].content, 'hi');
  assert.equal(cleanTranslation('<think>hm</think>\n "Hallo daar" '), 'Hallo daar');
  assert.equal(bridgeConfig({ 'guests.captions': true }).guests.captions, true);
});
test('captions are drawn in their language, and go', () => {
  const said = [];
  const ctx = new Proxy({ globalAlpha: 1 }, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: s.length * 10 }) : (...a) => k === 'fillText' && said.push(a[0])), set: (t, k, v) => ((t[k] = v), true) });
  const lines = [{ text: { '': 'one', nl: 'een' }, at: 0 }, { text: { '': 'two' }, at: 3000 }];
  const box = { x: 100, y: 100, w: 400, h: 60, size: 20, color: '#fff', font: String, rtl: () => 'ltr', lines };
  assert.equal(drawCaptions(ctx, {}, { ...box, now: 4000 }), true);
  assert.deepEqual(said.splice(0), ['one', 'two']);
  drawCaptions(ctx, { lang: 'nl' }, { ...box, now: 4000 });
  assert.deepEqual(said.splice(0), ['een']);
  assert.equal(drawCaptions(ctx, {}, { ...box, now: 60_000 }), false);
});
