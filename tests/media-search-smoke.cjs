// Find online: a search shows licences, a picture and a clip land in the clip
// grid, and the credits stay with the show. The library is a stand-in.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio, savedShow } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    // Without words the real launcher answers before it asks any library.
    const empty = await p.evaluate(async () => (await fetch('/api/media-search', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: '{"query":" "}' })).json());
    assert.equal(empty.error, 'Type what to look for.');
    const gone = await p.evaluate(async () => (await fetch('/api/media-found?id=1', { headers: { 'X-Eidolarium-Bridge': '1' } })).status);
    assert.equal(gone, 502);

    const picture = Buffer.from(
      await p.evaluate(async () => {
        const c = document.createElement('canvas');
        c.width = 320;
        c.height = 180;
        const x = c.getContext('2d');
        x.fillStyle = '#c04020';
        x.fillRect(0, 0, 320, 180);
        return c.toDataURL('image/png').split(',')[1];
      }),
      'base64',
    );
    const asked = [];
    await p.route('**/api/media-search', (r) => {
      asked.push(r.request().postDataJSON());
      const item = (id, title, licence) => ({ id, kind: 'image', title, by: 'Ann', licence, licenceUrl: 'https://creativecommons.org/', page: 'https://example.org/' + id, library: 'Wikimedia Commons', width: 320, height: 180, seconds: null });
      r.fulfill({ json: { ok: true, items: asked.at(-1).page ? [] : [item('1', 'Red <b>wall</b>', 'CC BY 4.0'), item('2', 'Old map', 'CC BY-NC 2.0')] } });
    });
    await p.route('**/api/media-found?*', (r) => r.fulfill({ contentType: 'image/png', body: picture }));

    await p.getByRole('button', { name: 'Find online…' }).first().click();
    const dialog = p.locator('.media-search');
    await dialog.getByLabel('Kind').selectOption('image');
    await dialog.getByLabel('What to look for').fill('wall');
    await dialog.getByRole('button', { name: 'Search' }).click();
    await dialog.getByText('Red <b>wall</b>').waitFor();
    await dialog.getByText('Not for paid shows.').waitFor();
    assert.deepEqual(asked[0], { query: 'wall', kind: 'image', library: 'commons', page: 0 });
    await p.waitForFunction(() => document.querySelector('.media-search-card img')?.naturalWidth === 320);
    if (process.env.EIDOLARIUM_SHOTS) await p.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/media-search.png' });
    await dialog.getByRole('button', { name: 'More results' }).click();
    await dialog.getByText('No more results.').waitFor();
    await dialog.getByRole('button', { name: 'Use Red' }).click();
    await dialog.getByText('is in the show').waitFor();
    await dialog.getByRole('button', { name: 'Close' }).click();
    assert.equal(await dialog.count(), 0);
    const saved = await savedShow(p, (s) => s.mediaCredits?.length === 1 && s.clipGrid?.layers?.some((l) => l.slots.some(Boolean)));
    assert.equal(saved.mediaCredits[0].licence, 'CC BY 4.0');
    await p.reload();
    await waitForStudio(p);
    await p.locator('#media-credits summary').click();
    await p.locator('#media-credits').getByText('Ann · CC BY 4.0').waitFor();
    await p.getByRole('button', { name: 'Remove the credit of Red' }).click();
    assert.equal(await p.locator('#media-credits').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('Online media search passed: results with licences, a picture in a clip slot, saved credits.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
