// Workshop layer templates: save a layer, add it to the composition from the
// Visual engine list, and forget it. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    await page.goto(url + '#stage');
    await waitForStudio(page);
    const w = (k) => page.locator('[data-w="' + k + '"]');
    const ready = () =>
      page.waitForFunction(
        () => document.querySelector('[data-w=state]')?.textContent === 'Preview ready' && !document.querySelector('[data-w=take]').disabled,
        null,
        { timeout: 30000 },
      );
    await page.locator('[data-page="workshop"]').click();
    await page.locator('#workshop-page').waitFor({ state: 'visible' });
    await ready();
    await w('new').click();
    await ready();
    const count = async () => Number((await w('count').innerText()).split(' ')[0]);
    assert.equal(await count(), 1);
    const engine = await page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.workshop-draft.v1') || 'null')?.model?.layers?.[0]?.engine ?? null);
    await page.locator('[data-tab=surface]').click();
    await w('save-template').click();
    await page.waitForFunction(() => /Saved layer template/.test(document.querySelector('[data-w=state]').textContent));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.layer-templates.v1')));
    assert.equal(saved.length, 1);
    assert.equal(saved[0].layer.id, undefined);
    if (engine) assert.equal(saved[0].engine, engine);
    const option = await w('engine').locator('optgroup[label="Your layer templates"] option').first();
    assert.equal(await option.getAttribute('value'), 'template:0');
    await w('engine').selectOption('template:0');
    assert.equal(await w('forget-template').isVisible(), true);
    await w('add').click();
    await ready();
    assert.equal(await count(), 2);
    await w('forget-template').click();
    assert.equal(await w('engine').locator('optgroup').count(), 0);
    assert.equal(await w('forget-template').isVisible(), false);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.layer-templates.v1'))), []);
    assert.deepEqual(issues, []);
    console.log('layer templates smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
