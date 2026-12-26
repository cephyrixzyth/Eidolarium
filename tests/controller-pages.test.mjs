import test from 'node:test';
import assert from 'node:assert/strict';
import { canFollow, cleanPages, onLayer, onPage, pageFor, withoutPage } from '../controller-pages.js';
import { sanitizePerformance } from '../performance-model.js';

test('the same knob is kept once for each page', () => {
  const store = sanitizePerformance({
    pages: [{ name: ' Looks ', with: 'stage' }, { with: 'nowhere' }],
    page: 2,
    bindings: [
      { source: 'cc:1:7', target: 'intensity', page: 1 },
      { source: 'cc:1:7', target: 'clip-opacity-2', page: 2, follow: true },
      { source: 'cc:1:7', target: 'scale', page: 2 },
      { source: 'cc:1:8', target: 'hue', page: 9, follow: true },
    ],
  });
  assert.deepEqual([store.pages, store.page], [[{ name: 'Looks', with: 'stage' }, { name: 'Page 2', with: '' }], 2]);
  assert.deepEqual(store.bindings, [
    { source: 'cc:1:7', target: 'intensity', page: 1 },
    { source: 'cc:1:7', target: 'clip-opacity-2', page: 2, follow: true },
    { source: 'cc:1:8', target: 'hue' },
  ]);
  // Mappings from before pages read as they were.
  assert.deepEqual(sanitizePerformance({ bindings: [{ source: 'cc:1:7', target: 'a', page: 1 }] }).bindings, [{ source: 'cc:1:7', target: 'a' }]);
  assert.equal(cleanPages(Array(20).fill({})).length, 8);
});
test('a page comes before the mappings of every page', () => {
  const all = [
    { source: 'cc:1:7', target: 'a', page: 1 },
    { source: 'cc:1:7', target: 'b' },
    { source: 'audio:bass', target: 'c' },
    { source: 'audio:bass', target: 'd', page: 1 },
  ];
  assert.deepEqual(onPage(all, 1).map((b) => b.target), ['a', 'c', 'd']);
  assert.deepEqual(onPage(all, 2).map((b) => b.target), ['b', 'c']);
  const less = withoutPage([{ name: 'x' }, { name: 'y' }, { name: 'z' }], [{ page: 1 }, { page: 2 }, { page: 3 }, {}], 2);
  assert.deepEqual(less, { pages: [{ name: 'x' }, { name: 'z' }], bindings: [{ page: 1 }, { page: 2 }, {}] });
});
test('a page of the studio brings up its controller page', () => {
  const pages = cleanPages([{ with: 'stage' }, { with: 'mapping' }, { with: 'mapping' }]);
  assert.deepEqual([pageFor(pages, 'mapping', 1), pageFor(pages, 'mapping', 3), pageFor(pages, 'cues', 1), pageFor(pages, '', 1)], [2, 0, 0, 0]);
});
test('controls of a clip layer follow the chosen one', () => {
  assert.deepEqual(['clip-opacity-2', 'clip-blend-12', 'clip-2-5', 'clip-stop-1'].map((t) => canFollow(t) && onLayer(t, 4)), ['clip-opacity-4', 'clip-blend-4', 'clip-4-5', 'clip-stop-4']);
  for (const t of ['clip-column-2', 'clip-group-1', 'clip-stop-all', 'intensity', 'lfo-2-on']) assert.equal(canFollow(t), false);
});
