// Settings › Performance benchmark: runs scenes, can be stopped, reports a
// table and puts the program size and scene back. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    await page.goto(url + '#stage');
    await waitForStudio(page);
    await page.evaluate(() => (location.hash = '#settings'));
    const before = await page.evaluate(() => ({
      size: document.getElementById('resolution').value,
      scene: document.getElementById('scene-name').textContent,
    }));
    assert.equal(await page.locator('#benchmark-size').inputValue(), 'uhd');
    await page.selectOption('#benchmark-size', 'full');
    await page.selectOption('#benchmark-scenes', 'families');
    await page.fill('#benchmark-seconds', '2');
    await page.click('#benchmark-run');
    await page.waitForFunction(() => document.getElementById('resolution').value === 'full');
    await page.waitForFunction(() => /Measuring 2 of/.test(document.getElementById('benchmark-status').textContent), null, { timeout: 30000 });
    await page.click('#benchmark-run');
    await page.waitForFunction(() => /Stopped early/.test(document.getElementById('benchmark-status').textContent), null, { timeout: 30000 });
    const status = await page.locator('#benchmark-status').innerText();
    assert.match(status, /^1920×1080, [12] scenes?:/);
    const rows = await page.locator('#benchmark-results tbody tr').count();
    assert.ok(rows >= 1 && rows <= 2, 'rows ' + rows);
    const first = await page.locator('#benchmark-results tbody tr').first().innerText();
    assert.match(first, /\d+(\.\d)?\s+[\d.]+ ms\s+[\d.]+ ms\s+\d+\s+(smooth|usable|too slow)/);
    const after = await page.evaluate(() => ({
      size: document.getElementById('resolution').value,
      scene: document.getElementById('scene-name').textContent,
    }));
    assert.deepEqual(after, before);
    const download = page.waitForEvent('download');
    await page.click('#benchmark-csv');
    const file = await download;
    assert.equal(file.suggestedFilename(), 'eidolarium-benchmark.csv');
    const text = require('node:fs').readFileSync(await file.path(), 'utf8');
    assert.match(text, /# frame rate limit: .+\n/);
    assert.match(text, /scene,family,width,height,fps/);
    assert.match(text, /,1920,1080,/);
    assert.deepEqual(issues, []);
    console.log('benchmark smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
