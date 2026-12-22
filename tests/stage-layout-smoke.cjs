// Live stage layout: hide, reorder, collapse, saved layouts, kept after reload.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.waitForSelector('#clip-panel .layout-collapse');
    const order = () =>
      p.evaluate(() =>
        [...document.getElementById('stage-page').children]
          .map((c) => c.id || c.className.split(' ')[0])
          .filter((x) => x && x !== 'stage-layout-bar' && x !== 'first-run-host'),
      );
    assert.equal((await order())[0], 'workbench');
    await p.click('#layout-toggle');
    // Hide the clip layers and move the library up.
    await p.uncheck('#layout-show-clips');
    assert.ok(await p.locator('#clip-grid-host').evaluate((e) => e.classList.contains('layout-hidden')));
    for (let i = 0; i < 40; i++) {
      const up = p.locator('button[aria-label="Move Scene library up"]');
      if (await up.isDisabled()) break;
      await up.click();
    }
    assert.equal((await order())[0], 'library');
    // Collapse the performance panel from its title bar.
    await p.click('#perf-panel .layout-collapse');
    assert.ok(await p.locator('#perf-panel').evaluate((e) => e.classList.contains('layout-collapsed')));
    assert.equal(await p.locator('.perf-grid').isVisible(), false);
    // Save as a named layout, switch to Compact, then back.
    await p.fill('#layout-name', 'Gig');
    await p.click('.layout-save button:has-text("Save")');
    await p.selectOption('#layout-pick', 'Compact');
    assert.ok(await p.locator('#text-overlay-host').evaluate((e) => e.classList.contains('layout-hidden')));
    await p.selectOption('#layout-pick', 'Gig');
    assert.equal((await order())[0], 'library');
    // Kept after a reload.
    await p.reload();
    await waitForStudio(p);
    await p.waitForSelector('#perf-panel.layout-collapsed');
    assert.equal((await order())[0], 'library');
    assert.equal(await p.inputValue('#layout-pick'), 'Gig');

    // Drag the splitter left: the scene controls get wider and the layout keeps it.
    const inspectorWidth = () => p.locator('.workbench > .inspector').evaluate((e) => Math.round(e.getBoundingClientRect().width));
    const before = await inspectorWidth();
    const box = await p.locator('#workbench-splitter').boundingBox();
    await p.mouse.move(box.x + 3, box.y + 100);
    await p.mouse.down();
    await p.mouse.move(box.x - 80, box.y + 100, { steps: 5 });
    await p.mouse.up();
    const wider = await inspectorWidth();
    assert.ok(wider > before + 60, before + ' -> ' + wider);
    assert.equal(await p.inputValue('#layout-pick'), '');
    await p.focus('#workbench-splitter');
    await p.keyboard.press('ArrowRight');
    assert.ok((await inspectorWidth()) < wider);
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.layout.v1')).current.inspector);
    assert.ok(stored > before);
    await p.dblclick('#workbench-splitter');
    assert.equal(await inspectorWidth(), before);

    // Export the saved layouts, then import them as a file.
    await p.click('#layout-toggle');
    const download = p.waitForEvent('download');
    await p.click('#layout-export');
    const file = await (await download).path();
    const data = JSON.parse(require('node:fs').readFileSync(file, 'utf8'));
    assert.ok(data.layouts.Gig);
    data.layouts = { Build: data.layouts.Gig };
    const chooser = p.waitForEvent('filechooser');
    await p.click('#layout-import');
    await (await chooser).setFiles({ name: 'layouts.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    await p.locator('#layout-pick option[value="Build"]').waitFor({ state: 'attached' });
    assert.deepEqual(errors, []);
    console.log('stage layout smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
