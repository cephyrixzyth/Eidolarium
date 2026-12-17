// Multiview: off by default; shown, it has a live program tile, a deck B tile
// and one tile per clip layer, and a playing clip lights its layer's tile.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PRISM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.PRISM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const panel = p.locator('#clip-panel');
    const chooser = p.waitForEvent('filechooser');
    await panel.locator('.clip-trigger[data-layer="0"][data-slot="0"]').click();
    await (await chooser).setFiles({ name: 'm.webm', mimeType: 'video/webm', buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'clip-magenta.webm')) });
    await panel.locator('#clip-1-1:not(.empty)').click();
    await panel.locator('#clip-1-1.playing').waitFor();

    assert.equal(await p.isVisible('#multiview-grid'), false);
    await p.locator('#multiview-panel').scrollIntoViewIfNeeded();
    await p.check('#multiview-on');
    const tiles = p.locator('#multiview-grid .multiview-tile');
    await tiles.first().waitFor();
    assert.equal(await tiles.count(), 2 + 3, 'program, deck B and three clip layers');
    assert.match(await tiles.nth(2).textContent(), /Layer 1: m\.webm/);
    await p.waitForFunction(() => {
      const c = document.querySelector('#multiview-grid [data-source="clip-0"] canvas');
      const d = c.getContext('2d').getImageData(150, 80, 20, 20).data;
      return d[0] > 150 && d[2] > 150 && d[1] < 100; // magenta
    }, null, { timeout: 10000 });
    assert.equal(await p.locator('#multiview-grid [data-source="clip-1"].idle').count(), 1);
    assert.deepEqual(errors, []);
    console.log('multiview smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
