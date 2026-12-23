// Fulldome output: a square program becomes a domemaster circle with black corners.
// Start `python3 launch.py --no-browser` first.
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
    page.on('console', (m) => /Master effects unavailable/.test(m.text()) && issues.push(m.text()));
    await page.goto(url + '#stage');
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.settings.v1') || '{}');
      Object.assign(s, { 'fx.dome': 'wrap' });
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify(s));
    });
    await page.reload();
    await waitForStudio(page);
    await page.selectOption('#resolution', 'dome');
    await page.waitForFunction(() => {
      const c = document.getElementById('program');
      return c.width === c.height && c.width >= 512;
    }, null, { timeout: 15000 });
    // Corners outside the dome circle are black; the ring inside it shows the program.
    await page.waitForFunction(() => {
      const c = document.getElementById('program');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const n = c.width;
      const at = (x, y) => {
        const i = (Math.floor(y) * n + Math.floor(x)) * 4;
        return d[i] + d[i + 1] + d[i + 2];
      };
      const corners = [at(2, 2), at(n - 3, 2), at(2, n - 3), at(n - 3, n - 3), at(n * 0.1, n * 0.1)];
      let lit = 0;
      for (let k = 0; k < 64; k++) {
        const a = (k / 64) * Math.PI * 2;
        for (const r of [0.55, 0.75, 0.9]) if (at(n / 2 + Math.cos(a) * r * n / 2, n / 2 + Math.sin(a) * r * n / 2) > 30) lit++;
      }
      return corners.every((v) => v === 0) && lit > 40;
    }, null, { timeout: 20000 });
    // With a mirror ball, light goes only where it meets the ball and then the dome.
    await page.evaluate(() => (location.hash = '#settings'));
    await page.locator('#setting-fx-domeBall').check();
    await page.waitForFunction(async () => {
      const { ballPoint, ballSetup } = await import('/master-fx.js');
      const c = document.getElementById('program'),
        d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0, wrong = 0, dark = 0;
      for (let y = 4; y < c.height; y += 16) for (let x = 4; x < c.width; x += 16) {
        const i = (y * c.width + x) * 4, on = d[i] + d[i + 1] + d[i + 2] > 0;
        if (ballPoint([(x + 0.5) / c.width, 1 - (y + 0.5) / c.height], c.width / c.height, ballSetup({}))) lit += on ? 1 : 0;
        else if (on) wrong++;
        else dark++;
      }
      return lit > 300 && dark > 50 && wrong < 5;
    }, null, { timeout: 20000 });
    await page.locator('#setting-fx-domeBall').uncheck();
    for (const id of ['setting-fx-dome', 'setting-fx-domeTilt', 'setting-fx-domeTurn'])
      assert.equal(await page.locator('#' + id).count(), 1, id);
    await page.evaluate(() => (location.hash = '#stage'));
    await page.click('body', { position: { x: 600, y: 20 } });
    await page.keyboard.press('Shift+KeyX');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.settings.v1'))['fx.dome'] === 'off');
    assert.deepEqual(issues, []);
    console.log('fulldome smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
