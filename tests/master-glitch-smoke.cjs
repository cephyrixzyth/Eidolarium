// Master glitch effects and colour themes compile and change the program.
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
      Object.assign(s, { 'fx.theme': 'mono', 'fx.themeMix': 1, 'fx.slice': 0.6, 'fx.blocks': 0.6, 'fx.vhs': 0.7, 'fx.scope': 'circle' });
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify(s));
    });
    await page.reload();
    await waitForStudio(page);
    // Mono theme: every pixel of the program comes out grey.
    await page.waitForFunction(() => {
      const c = document.getElementById('program');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0,
        tinted = 0;
      for (let i = 0; i < d.length; i += 4 * 97) {
        if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
        if (Math.max(Math.abs(d[i] - d[i + 1]), Math.abs(d[i + 1] - d[i + 2])) > 6) tinted++;
      }
      return lit > 50 && tinted === 0;
    }, null, { timeout: 15000 });
    // The settings page lists the new controls, and Shift+X turns them off.
    await page.evaluate(() => (location.hash = '#settings'));
    for (const id of ['setting-fx-slice', 'setting-fx-vhs', 'setting-fx-scope', 'setting-fx-blocks', 'setting-fx-glitchHit', 'setting-fx-theme', 'setting-fx-themeMix'])
      assert.equal(await page.locator('#' + id).count(), 1, id);
    await page.evaluate(() => (location.hash = '#stage'));
    await page.click('body', { position: { x: 600, y: 20 } });
    await page.keyboard.press('Shift+KeyX');
    await page.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.settings.v1'));
      return s['fx.theme'] === 'off' && s['fx.slice'] === 0 && s['fx.blocks'] === 0 && s['fx.scope'] === 'off';
    });
    assert.deepEqual(issues, []);
    console.log('master glitch smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
