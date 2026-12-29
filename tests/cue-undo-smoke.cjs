// Start the local studio first. Cue list edits can be undone and redone with the
// buttons and with Ctrl+Z / Ctrl+Shift+Z, including bringing back a removed cue.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.EIDOLARIUM_CHROME || undefined });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url);
    await waitForStudio(p);
    await p.goto(url + '#cues');
    await p.waitForSelector('#cues-page:not([hidden])');
    const count = () => p.locator('#cue-list .cue-row').count();
    const start = await count();

    await p.click('#add-cue');
    await p.click('#add-cue');
    assert.equal(await count(), start + 2);
    assert.equal(await p.isDisabled('#cue-undo'), false);

    // Rename the last cue, then remove it.
    const last = p.locator('#cue-list .cue-label').last();
    await last.fill('Encore');
    await last.press('Enter');
    await p.locator('#cue-list .cue-row').last().locator('button[aria-label^="Remove"], button[title^="Remove"]').click();
    assert.equal(await count(), start + 1);

    await p.click('#cue-undo');
    assert.equal(await count(), start + 2, 'undo brings the removed cue back');
    assert.equal(await p.locator('#cue-list .cue-label').last().inputValue(), 'Encore');
    await p.locator('body').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('Control+KeyZ');
    assert.equal(await p.locator('#cue-list .cue-label').last().inputValue(), '', 'Ctrl+Z undoes the rename');
    await p.keyboard.press('Control+Shift+KeyZ');
    assert.equal(await p.locator('#cue-list .cue-label').last().inputValue(), 'Encore');
    await p.click('#cue-redo');
    assert.equal(await count(), start + 1, 'redo removes it again');
    assert.equal(await p.isDisabled('#cue-redo'), true);

    // Typing in a cue name keeps the browser's own undo.
    const label = p.locator('#cue-list .cue-label').first();
    await label.fill('Typed');
    await label.press('Control+KeyZ');
    assert.equal(await count(), start + 1);

    // The steps are still there after a restart, for cues and for controls.
    while (await count()) await p.locator('#cue-list .cue-row').last().locator('button[aria-label^="Remove"], button[title^="Remove"]').click();
    await p.goto(url + '#stage');
    const slider = p.locator('#param-intensity');
    await slider.focus();
    const before = await slider.inputValue();
    await p.keyboard.press('ArrowRight');
    const after = await slider.inputValue();
    assert.notEqual(after, before);
    await p.reload();
    await waitForStudio(p);
    assert.equal(await slider.inputValue(), after);
    await p.locator('#program').click({ position: { x: 5, y: 5 } });
    await p.keyboard.press('Control+KeyZ');
    assert.equal(await slider.inputValue(), before, 'the control goes back');
    await p.goto(url + '#cues');
    await p.waitForSelector('#cues-page:not([hidden])');
    assert.equal(await count(), 0);
    for (let k = 1; k <= start + 1; k++) {
      await p.click('#cue-undo');
      await p.waitForFunction((n) => document.querySelectorAll('#cue-list .cue-row').length === n, k);
    }
    assert.deepEqual(errors, []);
    console.log('Cue undo smoke test passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
