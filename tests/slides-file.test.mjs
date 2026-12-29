import test from 'node:test';
import assert from 'node:assert/strict';
import { readSlides, joinPath, listNumber } from '../slides-file.js';
import { deckEntries } from './deck-helper.mjs';

test('a presentation gives its slides with title, notes, timing and what is hidden', async () => {
  const deck = await readSlides(deckEntries());
  assert.deepEqual([deck.width, deck.height, deck.slides.length], [9144000, 5143500, 3]);
  const [a, b, c] = deck.slides;
  assert.equal(a.title, 'Hello & welcome');
  assert.equal(a.notes, 'Smile.\nWait for the light.');
  assert.equal(a.seconds, undefined);
  assert.equal(!!a.hidden, false);
  assert.equal(b.hidden, true);
  assert.equal(c.seconds, 7.5);
  assert.deepEqual([...deck.pictures.keys()], ['ppt/media/image1.png']);
  assert.ok(c.items.some((i) => i.missing === 'chart'));
});
test('what a slide leaves open comes from its layout, its master and the theme', async () => {
  const [a] = (await readSlides(deckEntries())).slides;
  assert.equal(a.background.kind, 'solid');
  const title = a.items[0];
  assert.deepEqual([title.at.x, title.at.y, title.at.w], [457200, 205979, 8229600]);
  assert.match(JSON.stringify(a.items), /255, ?0, ?0|#ff0000/i, 'the theme colour of the box');
});
test('a file that is something else is refused', async () => {
  await assert.rejects(readSlides([{ name: 'word/document.xml', blob: new Blob(['<w/>']) }]), /not a presentation/);
});
test('links between parts and the numbers of lists', () => {
  assert.equal(joinPath('ppt/slides/slide1.xml', '../media/a.png'), 'ppt/media/a.png');
  assert.equal(joinPath('ppt/slides/slide1.xml', '/ppt/media/a.png'), 'ppt/media/a.png');
  assert.equal(listNumber('arabicPeriod', 3), '3.');
  assert.equal(listNumber('romanUcPeriod', 4), 'IV.');
  assert.equal(listNumber('alphaLcParenR', 2), 'b)');
});
