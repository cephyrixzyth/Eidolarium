// Effect looks on the Live stage: previews render, a click applies a look, and
// your own looks are saved, kept after a reload and removed. Start `python3 launch.py --no-browser` first.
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
    await page.click('#fx-looks summary');
    await page.waitForFunction(() => document.querySelectorAll('#fx-looks-grid .fx-look-card img').length >= 10);
    // Previews differ from one another: the looks really render.
    const sources = await page.$$eval('#fx-looks-grid .fx-look-card img', (imgs) => imgs.map((i) => i.src));
    assert.ok(new Set(sources).size >= 8, 'previews look alike');
    assert.equal(await page.getAttribute('#fx-look-1', 'aria-pressed'), 'true');
    await page.click('.fx-look-card[title="Apply Ice mirror"]');
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.settings.v1') || '{}');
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
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.settings.v1'))['fx.theme'] === 'off');
    // Hold lays Newsprint (mono) over the program while pressed, without saving it.
    const grey = () =>
      page.evaluate(() => {
        const c = document.getElementById('program');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let lit = 0,
          tinted = 0;
        for (let i = 0; i < d.length; i += 4 * 97) {
          if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
          if (Math.max(Math.abs(d[i] - d[i + 1]), Math.abs(d[i + 1] - d[i + 2])) > 6) tinted++;
        }
        return lit > 50 && tinted === 0;
      });
    const newsprint = await page.$eval('#fx-pulse-look', (s) => [...s.options].find((o) => o.text === 'Newsprint').value);
    await page.selectOption('#fx-pulse-look', newsprint);
    await page.locator('#fx-hold').hover();
    await page.mouse.down();
    let held = false;
    for (let i = 0; i < 30 && !held; i++) {
      held = await grey();
      if (!held) await page.waitForTimeout(100);
    }
    assert.ok(held, 'held look shows on the program');
    await page.mouse.up();
    let back = false;
    for (let i = 0; i < 30 && !back; i++) {
      back = !(await grey());
      if (!back) await page.waitForTimeout(100);
    }
    assert.ok(back, 'released: the program has colour again');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('eidolarium.settings.v1')))['fx.theme'], 'off');
    // Pulse turns on and off.
    await page.click('#fx-pulse');
    assert.equal(await page.getAttribute('#fx-pulse', 'aria-pressed'), 'true');
    await page.click('#fx-pulse');
    await page.click('.fx-look-card[title="Apply Test look"]');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.settings.v1'))['fx.theme'] === 'ice');
    await page.click('[aria-label="Remove Test look"]');
    assert.equal(await page.locator('.fx-look-card[title="Apply Test look"]').count(), 0);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('eidolarium.fx-looks.v1'))), []);
    assert.deepEqual(issues, []);
    console.log('fx looks smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
