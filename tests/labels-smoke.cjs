// Colour labels and rename: right-click a cue, a clip and a clip layer name to
// name them and give them a colour. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
    const show = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')));

    // A clip: right-click, rename, pick Orange.
    const panel = p.locator('#clip-panel');
    const chooser = p.waitForEvent('filechooser');
    await panel.locator('.clip-trigger[data-layer="0"][data-slot="0"]').click();
    await (await chooser).setFiles({ name: 'm.webm', mimeType: 'video/webm', buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'clip-magenta.webm')) });
    await panel.locator('#clip-1-1:not(.empty)').click({ button: 'right' });
    await p.locator('#label-menu').waitFor();
    await p.fill('#label-menu-name', 'Magenta wash');
    await p.locator('#label-menu .label-swatch[data-color="orange"]').click();
    await p.press('#label-menu-name', 'Enter');
    await p.locator('#label-menu').waitFor({ state: 'detached' });
    await panel.locator('.clip-slot[data-color="orange"] #clip-1-1').waitFor();
    assert.match(await panel.locator('#clip-1-1').getAttribute('title'), /Magenta wash/);

    // A layer: double-click its name, rename, pick Blue, Escape keeps what was applied.
    await panel.locator('.clip-layer-name').first().dblclick();
    await p.fill('#label-menu-name', 'Leads');
    await p.locator('#label-menu .label-swatch[data-color="blue"]').click();
    await p.keyboard.press('Escape');
    await panel.locator('.clip-row[data-color="blue"]').waitFor();
    await p.waitForTimeout(500);
    let saved = await show();
    assert.equal(saved.clipGrid.layers[0].slots[0].name, 'Magenta wash');
    assert.equal(saved.clipGrid.layers[0].slots[0].color, 'orange');
    assert.equal(saved.clipGrid.layers[0].name, 'Leads');
    assert.equal(saved.clipGrid.layers[0].color, 'blue');

    // A cue: right-click the row.
    await p.evaluate(() => (location.hash = '#cues'));
    await p.waitForSelector('#cues-page:not([hidden])');
    await p.locator('.cue-row > span').first().click({ button: 'right' });
    await p.fill('#label-menu-name', 'Opener');
    await p.locator('#label-menu .label-swatch[data-color="green"]').click();
    await p.press('#label-menu-name', 'Enter');
    await p.locator('.cue-row[data-color="green"]').first().waitFor();
    assert.equal(await p.locator('.cue-label').first().inputValue(), 'Opener');
    await p.waitForTimeout(500);
    saved = await show();
    assert.equal(saved.cues[0].label, 'Opener');
    assert.equal(saved.cues[0].color, 'green');

    // The colours survive a reload (the show loads through the validator).
    await p.goto(url + '#stage');
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#cues'));
    await p.locator('.cue-row[data-color="green"]').first().waitFor();

    assert.deepEqual(errors, []);
    console.log('labels smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
