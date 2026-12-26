// Movable panels on the Scene workshop and the Cue list.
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
    await waitForStudio(p);
    const open = async (page) => {
      await p.evaluate((h) => (location.hash = h), '#' + page);
      await p.waitForSelector('#' + page + '-page', { state: 'visible' });
    };
    const box = (sel) => p.locator(sel).evaluate((e) => (({ x, y, width, height }) => ({ x, y, width, height }))(e.getBoundingClientRect()));
    const order = (parent) => p.locator(parent).evaluate((e) => [...e.children].map((c) => c.id || c.className.split(' ').pop()));

    // Workshop: the preview and the layers side by side, as before.
    await open('workshop');
    let [preview, layers, controls] = [await box('.ws-monitor'), await box('.ws-stack'), await box('.ws-inspector')];
    assert.ok(Math.abs(preview.y - layers.y) < 1 && layers.x > preview.x + preview.width - 1 && controls.y > preview.y + preview.height - 1);
    await p.selectOption('#workshop-layout-pick', 'Controls beside');
    [preview, controls] = [await box('.ws-monitor'), await box('.ws-inspector')];
    assert.ok(Math.abs(preview.y - controls.y) < 1 && controls.x > preview.x + preview.width - 1);
    assert.ok(preview.height < controls.height / 1.2, 'the preview is not stretched to the controls');
    // The picture and Take live cannot be hidden.
    await p.click('#workshop-layout-toggle');
    assert.equal(await p.isDisabled('#workshop-layout-show-preview'), true);
    assert.equal(await p.isDisabled('#workshop-layout-show-layers'), true);
    assert.equal(await p.isDisabled('#workshop-layout-show-controls'), false);
    await p.keyboard.press('Escape');
    await p.click('.ws-inspector .layout-collapse');
    assert.equal(await p.locator('.ws-body').first().isVisible(), false);
    await p.locator('[data-grip="layers"]').press('ArrowUp');
    await open('stage'); // the studio counts as ready once the stage shows
    await p.reload();
    await waitForStudio(p);
    await open('workshop');
    assert.equal(await p.locator('.ws-body').first().isVisible(), false);
    assert.equal(await p.inputValue('#workshop-layout-pick'), '');
    assert.ok((await box('.ws-stack')).y < (await box('.ws-inspector')).y + 1);
    await p.selectOption('#workshop-layout-pick', 'Standard');
    assert.equal(await p.locator('.ws-body').first().isVisible(), true);

    // Cue list: the tools can go below the cues, and by dragging too.
    await open('cues');
    const place = async (id) => (await order('.cue-panel')).indexOf(id);
    assert.ok((await place('flow-order')) < (await place('cue-list-block')));
    await p.selectOption('#cues-layout-pick', 'Cues first');
    assert.ok((await place('flow-order')) > (await place('cue-list-block')));
    const grip = await p.locator('[data-grip="clock"]').evaluate((e) => (e.scrollIntoView({ block: 'center' }), (({ x, y }) => ({ x, y }))(e.getBoundingClientRect())));
    const target = await box('#flow-order');
    await p.mouse.move(grip.x + 8, grip.y + 8);
    await p.mouse.down();
    await p.mouse.move(target.x + 200, target.y + 4, { steps: 8 });
    await p.mouse.up();
    assert.equal(await place('cue-show-clock'), (await place('flow-order')) - 1);
    // A press on the grip does not open the section.
    assert.equal(await p.locator('.cue-show-clock').evaluate((e) => e.open), false);
    await p.click('.cue-show-clock > summary');
    assert.equal(await p.locator('#cue-locate').isVisible(), true);
    await p.selectOption('#cues-layout-pick', 'Just the cues');
    assert.equal(await p.locator('#flow-order').isVisible(), false);
    assert.equal(await p.locator('#cue-list').isVisible(), true);
    assert.equal(await p.locator('#cue-next').isVisible(), true);
    await open('stage'); // the studio counts as ready once the stage shows
    await p.reload();
    await waitForStudio(p);
    await open('cues');
    assert.equal(await p.inputValue('#cues-layout-pick'), 'Just the cues');
    // Quick find brings a hidden section back, and picks a layout.
    const find = async (text) => {
      await p.keyboard.press('Control+k');
      await p.fill('#quick-find-input', text);
      await p.keyboard.press('Enter');
    };
    await find('Running order');
    await p.waitForSelector('#flow-order', { state: 'visible' });
    await find('Layout: Cues first');
    assert.equal(await p.inputValue('#cues-layout-pick'), 'Cues first');
    // Each page keeps its own layout.
    await open('stage');
    assert.equal(await p.inputValue('#layout-pick'), 'Perform');
    // Nothing is wider than a phone.
    await p.setViewportSize({ width: 390, height: 800 });
    for (const page of ['workshop', 'cues']) {
      await open(page);
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), page + ' fits a phone');
      assert.equal(await p.locator('#' + page + '-page .panel-grip').first().isVisible(), false);
    }
    assert.deepEqual(errors, []);
    console.log('page layouts smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
