// Effect looks on the Live stage: previews render, a click applies a look, and
// your own looks are saved, kept after a reload and removed. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PRISM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.PRISM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    await page.goto(url + '#stage');
    await waitForStudio(page);
    await page.click('#fx-looks summary');
    await page.waitForFunction(() => document.querySelectorAll('#fx-looks-grid .fx-look-card img').length >= 10);
    // Previews differ from one another: the looks really render.
    const sources = await page.$$eval('#fx-looks-grid .fx-look-card img', (imgs) => imgs.map((i) => i.src));
    assert.ok(new Set(sources).size >= 8, 'previews look alike');
    assert.equal(await page.getAttribute('#fx-look-1', 'aria-pressed'), 'true');
    await page.click('.fx-look-card[title="Apply Ice mirror"]');
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('prism-stage.settings.v1') || '{}');
      return s['fx.theme'] === 'ice' && s['fx.mirror'] === 'quad';
    });
    assert.equal(await page.getAttribute('.fx-look-card[title="Apply Ice mirror"]', 'aria-pressed'), 'true');
    await page.fill('#fx-look-name', 'Test look');
    await page.click('#fx-look-save');
    await page.locator('.fx-look-card[title="Apply Test look"]').waitFor();
    await page.reload();
    await waitForStudio(page);
    await page.click('#fx-looks summary');
    await page.locator('.fx-look-card[title="Apply Test look"]').waitFor();
    await page.click('#fx-look-off');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('prism-stage.settings.v1'))['fx.theme'] === 'off');
    await page.click('.fx-look-card[title="Apply Test look"]');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('prism-stage.settings.v1'))['fx.theme'] === 'ice');
    await page.click('[aria-label="Remove Test look"]');
    assert.equal(await page.locator('.fx-look-card[title="Apply Test look"]').count(), 0);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('prism-stage.fx-looks.v1'))), []);
    assert.deepEqual(issues, []);
    console.log('fx looks smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
