// Multiview: off by default; shown, it has a live program tile, a deck B tile
// and one tile per clip layer, and a playing clip lights its layer's tile.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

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

    // Configurable monitors: start from what is shown, change a source, duplicate,
    // remove, add, switch to a checkered background; kept after a reload.
    await p.check('#multiview-custom');
    await p.locator('#multiview-src-1').waitFor();
    assert.equal(await tiles.count(), 5, 'a custom layout starts from every source');
    await p.selectOption('#multiview-src-1', 'clip-0');
    await p.locator('#multiview-grid .multiview-tile').first().and(p.locator('[data-source="clip-0"]')).waitFor();
    await p.click('#multiview-dup-1');
    assert.equal(await tiles.count(), 6);
    assert.equal(await p.locator('#multiview-grid [data-source="clip-0"]').count(), 3, 'clip-0 shown twice plus its own tile');
    for (let i = 6; i > 2; i--) await p.click('#multiview-del-' + i);
    assert.equal(await tiles.count(), 2);
    await p.click('#multiview-add');
    assert.equal(await tiles.count(), 3);
    assert.equal(await tiles.nth(2).getAttribute('data-source'), 'program');
    await p.selectOption('#multiview-bg', 'checker');
    assert.ok(await p.evaluate(() => document.getElementById('multiview-grid').classList.contains('checker')));
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.monitors.v1')));
    assert.deepEqual(saved, { custom: true, tiles: ['clip-0', 'clip-0', 'program'], bg: 'checker' });
    await p.reload();
    await waitForStudio(p);
    await p.locator('#multiview-panel').scrollIntoViewIfNeeded();
    await p.check('#multiview-on');
    await tiles.first().waitFor();
    assert.equal(await tiles.count(), 3);
    assert.equal(await p.inputValue('#multiview-src-3'), 'program');

    assert.deepEqual(errors, []);
    console.log('multiview smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
