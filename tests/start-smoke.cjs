// The Start window, starter shows, venue layouts, the first-run checklist, the
// walkthrough and the help line, in a browser with nothing saved. The welcome of
// a first visit is in walkthrough-smoke.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { savedShow, waitForStudio } = require('./readiness.cjs');

const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const shots = process.env.EIDOLARIUM_SHOTS;

(async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const shot = (name) => shots && page.screenshot({ path: shots + '/start-' + name + '.png' });
    const go = async (hash) => {
      await page.evaluate((h) => (location.hash = h), hash);
      await page.locator('#' + hash + '-page').waitFor();
    };
    await page.goto(base + '#stage');
    await waitForStudio(page);

    // A new studio shows the checklist, with nothing ticked yet.
    const strip = page.locator('#first-run-host');
    assert.equal(await strip.isVisible(), true);
    assert.equal(await page.locator('#first-progress').textContent(), '0 of 5 done');
    // A step points at its control on the right page, without blocking it.
    await strip.locator('[data-step="align"]').click();
    await page.locator('#guide-note').waitFor();
    assert.equal(await page.evaluate(() => location.hash), '#mapping');
    await page.locator('.guide-ring').waitFor();
    await shot('step');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#guide-note').isVisible(), false);
    // Doing it ticks it off.
    await go('mapping');
    await page.locator('[data-axis]').first().fill('6');
    await page.locator('[data-axis]').first().press('Tab');
    await go('stage');
    await page.waitForFunction(() => document.getElementById('first-progress')?.textContent === '1 of 5 done');

    // The walkthrough goes through the pages.
    await strip.getByRole('button', { name: 'Take the tour' }).click();
    await page.locator('#walk-studio').click();
    await page.locator('#guide-note').waitFor();
    const note = page.locator('#guide-note');
    const pages = [], titles = [];
    for (;;) {
      await page.waitForFunction((n) => document.getElementById('guide-title').textContent !== n, titles.at(-1));
      titles.push(await page.locator('#guide-title').textContent());
      pages.push(await page.evaluate(() => location.hash));
      const box = await note.boundingBox();
      assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1280 && box.y + box.height <= 860, 'note off screen: ' + JSON.stringify(box));
      assert.equal(await note.locator('.guide-hidden').count(), 0, await note.textContent());
      if (pages.length === 2) await shot('tour');
      const next = note.getByRole('button', { name: 'Next' });
      if (!(await next.count())) break;
      await next.click();
    }
    // Nothing is passed over in the Full view. Three stops are for people who sign in.
    assert.equal(pages.length, 31);
    assert.ok(pages.includes('#presets') && pages.includes('#venue') && pages.includes('#cues') && pages.includes('#settings'));
    await note.getByRole('button', { name: 'Done' }).click();
    assert.equal(await note.isVisible(), false);

    // A starter opens playing and keeps the projector set-up.
    const before = (await savedShow(page)).projection;
    await page.locator('#start-open').click();
    await shot('window');
    await page.locator('[data-starter="wedding"]').click();
    await page.waitForFunction(() => document.getElementById('show-name').value === 'Wedding starter', null, { timeout: 60000 });
    await page.waitForFunction(() => !document.getElementById('start-window').open);
    await page.waitForFunction(() => /Pause|Stop/.test(document.getElementById('sequence').textContent));
    const wedding = await savedShow(page);
    assert.equal(wedding.cues.length, 6);
    assert.deepEqual(wedding.projection, before);
    assert.equal(wedding.overlays[0].text, 'Alex & Sam');
    await page.waitForTimeout(500);
    await shot('wedding');

    // The next one keeps this one under Recent shows, which opens it again.
    await page.locator('#start-open').click();
    await page.locator('#start-blank').click();
    await page.waitForFunction(() => document.getElementById('show-name').value === 'Untitled show');
    await go('cues');
    assert.equal(await page.locator('#cue-empty').isVisible(), true);
    await page.locator('#cue-example').click();
    await page.locator('.start-recent button', { hasText: 'Wedding starter' }).click();
    await page.waitForFunction(() => document.getElementById('show-name').value === 'Wedding starter', null, { timeout: 60000 });
    assert.equal((await savedShow(page)).cues.length, 6);

    // A venue layout fills in the outputs, and Undo takes it back.
    await go('mapping');
    await page.locator('#venue-layouts').click();
    await page.locator('[data-venue="club"]').click();
    await page.waitForFunction(() => !document.getElementById('start-window').open);
    let show = await savedShow(page);
    assert.equal(show.projection.outputs.length, 2);
    assert.equal(show.projection.outputs[0].surfaces.length, 8);
    await page.waitForTimeout(400);
    await shot('club');
    await page.locator('#mapping-undo').click();
    show = await savedShow(page);
    assert.deepEqual(show.projection, before);

    // The help line says what a control does; Alt opens a card into the manual.
    await go('stage');
    await page.locator('#blackout').hover();
    assert.match(await page.locator('#help-line').textContent(), /Black out all outputs \(B\).*every output black/);
    await page.keyboard.down('Alt');
    const card = page.locator('#help-card');
    await card.waitFor();
    await shot('help');
    assert.match(await card.locator('a').getAttribute('href'), /^manual\.html#single-machine\//);
    await page.keyboard.up('Alt');
    await page.mouse.move(700, 20);
    await card.waitFor({ state: 'hidden' });
    const manual = await context.newPage();
    await manual.goto(base + 'manual.html#performing/audio-input');
    await manual.waitForFunction(() => {
      const top = document.getElementById('audio-input')?.getBoundingClientRect().top;
      return Number.isFinite(top) && top > -40 && top < 200;
    });
    await manual.close();
    // Turned off, it is gone.
    await go('settings');
    await page.locator('#setting-ui-helpLine').uncheck();
    assert.equal(await page.locator('#help-line').isVisible(), false);

    // Hidden stays hidden; the window can open with the studio.
    await go('stage');
    await page.locator('#first-hide').click();
    await page.locator('#start-open').click();
    await page.locator('#start-always').check();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.evaluate(() => (location.hash = 'stage'));
    await page.reload();
    await waitForStudio(page);
    assert.equal(await page.locator('#start-window').isVisible(), true);
    assert.equal(await strip.isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('start-smoke: starters, recents, venue layouts, checklist, walkthrough and help line passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
