// Breeding looks: nine different children are drawn, one has children of its own,
// Back returns, two are mixed, and a child is kept and taken live.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '#stage');
    await waitForStudio(page);
    // The built-in scene has nothing to vary.
    await page.click('#breed-open');
    await page.getByText('have no settings to vary').first().waitFor();
    await page.evaluate(() => (location.hash = '#workshop'));
    const w = (k) => page.locator('[data-w="' + k + '"]');
    await w('engine').selectOption('life');
    await w('new').click();
    await page.waitForFunction(() => !document.querySelector('[data-w="breed"]').disabled);
    await w('breed').click();
    const drawn = () => page.waitForFunction(() => /Point at a picture/.test(document.querySelector('#breed-status')?.textContent), null, { timeout: 120000 });
    await drawn();
    const pictures = () => page.locator('.breed-child canvas').evaluateAll((all) => all.map((c) => [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].reduce((n, v) => (n * 31 + v) >>> 0, 7)));
    const first = await pictures();
    assert.equal(new Set(first).size, 9, 'nine different children');
    if (process.env.EIDOLARIUM_SHOTS) await page.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/breed.png' });
    await page.locator('.breed-child').nth(3).click();
    await page.waitForFunction(() => /child 4$/.test(document.querySelector('.breed-parent strong').textContent));
    await drawn();
    assert.notDeepEqual(await pictures(), first);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await drawn();
    // Those that were pointed at have moved on.
    assert.ok((await pictures()).filter((p, i) => p === first[i]).length >= 6, 'the family from before');
    await page.locator('#breed-list li').nth(1).getByRole('button', { name: 'Mix with it' }).click();
    await page.waitForFunction(() => /and .*child 2$/.test(document.querySelector('.breed-parent').textContent));
    await drawn();
    await page.locator('#breed-list li').nth(0).getByRole('button', { name: 'Take live' }).click();
    await page.getByText('is on screen and among your scenes').waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    assert.equal(await page.locator('#breed-window').count(), 0);
    await page.evaluate(() => (location.hash = '#stage'));
    // Now the running scene can be bred from, too.
    await page.click('#breed-open');
    await page.locator('.breed-child').nth(8).waitFor();
    assert.match(await page.locator('.breed-parent strong').textContent(), /child \d+$/);
    assert.deepEqual(errors, []);
    console.log('Breed looks smoke passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
