// The Plan panel on the Projection page: maths fields, a blended row, the
// summary, CSV export and saving with the show. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#mapping'));
    await p.click('#plan-panel > summary');
    const width = p.locator('#plan-panel input[data-key="screen.width"]');
    assert.equal(await width.inputValue(), '6');
    await width.fill('*2');
    await width.press('Enter');
    await p.waitForFunction(() => document.querySelector('#plan-panel input[data-key="screen.width"]').value === '12');
    // One projector cannot fill a 12 m wide screen at this height ratio.
    assert.match(await p.textContent('#plan-summary'), /gets no image/);
    await p.fill('#plan-array-count', '3');
    await p.fill('#plan-array-overlap', '15');
    await p.click('#plan-array');
    await p.waitForFunction(() => document.querySelectorAll('#plan-projector option').length === 3);
    const coverage = await p.textContent('#plan-summary li:first-child');
    assert.match(coverage, /Coverage/);
    const overlap = await p.textContent('#plan-summary li:nth-child(2)');
    assert.ok(!/ 0%/.test(overlap), overlap);
    await p.selectOption('#plan-heatmap', 'acuity');
    await p.selectOption('#plan-lens', 'long');
    assert.match(await p.textContent('#plan-lens-status'), /Zoom: (in range|near limit)/);
    const [download] = await Promise.all([p.waitForEvent('download'), p.click('#plan-csv')]);
    assert.equal(download.suggestedFilename(), 'projector-plan.csv');
    const csv = require('node:fs').readFileSync(await download.path(), 'utf8').trim().split('\n');
    assert.equal(csv.length, 4);
    // Saved with the show and restored after a reload.
    await p.waitForTimeout(800);
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#mapping'));
    await p.click('#plan-panel > summary');
    assert.equal(await p.locator('#plan-projector option').count(), 3);
    assert.equal(await p.inputValue('#plan-heatmap'), 'acuity');
    assert.equal(await width.inputValue(), '12');
    assert.deepEqual(errors, []);
    console.log('plan smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
