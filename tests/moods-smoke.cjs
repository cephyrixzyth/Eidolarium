// Moods: record moved controls into a slot, lay it over the picture and take it off.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const card = p.locator('.perf-moods');
    const dark = () => p.waitForFunction(() => !lit(), null, { timeout: 15000 });
    const bright = () => p.waitForFunction(() => lit(), null, { timeout: 15000 });
    await p.evaluate(() => {
      // Whether any light at all is in the program.
      window.lit = () => {
        const small = new OffscreenCanvas(32, 18).getContext('2d');
        small.drawImage(document.getElementById('program'), 0, 0, 32, 18);
        return small.getImageData(0, 0, 32, 18).data.some((v, i) => i % 4 < 3 && v > 24);
      };
    });
    await bright();
    const dimmer = p.locator('#master-dimmer');
    const hue = p.locator('#param-hue');
    const was = [await dimmer.inputValue(), await hue.inputValue()];

    // Stopping without a slot puts the controls back and keeps nothing.
    await card.locator('#mood-record').click();
    await dimmer.fill('50');
    await card.locator('#mood-record').click();
    assert.equal(await dimmer.inputValue(), was[0]);

    await card.locator('#mood-record').click();
    await dimmer.fill('0');
    await hue.fill('80');
    await card.locator('#mood-3').click();
    assert.deepEqual([await dimmer.inputValue(), await hue.inputValue()], was, 'the controls go back');
    assert.equal(await card.locator('#mood-3').getAttribute('aria-pressed'), 'true');
    assert.match(await card.innerText(), /Hue shift 0\.8 · Master dimmer 0/);
    await dark();
    if (process.env.SHOT) await card.screenshot({ path: process.env.SHOT });
    await card.locator('#mood-fade').fill('0.2');
    await card.locator('#mood-fade').press('Tab');
    await card.locator('#mood-3').click();
    await bright();
    await p.waitForTimeout(500);
    await p.reload();
    await waitForStudio(p);
    assert.equal(await card.locator('#mood-3.filled').count(), 1, 'kept on this computer');
    assert.equal(await card.locator('#mood-3').getAttribute('aria-pressed'), 'false', 'but not switched on');
    assert.deepEqual(errors, []);
    console.log('moods-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
