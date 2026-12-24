// Pop-out panels: the cue list and clip layers move into their own windows,
// stay live, and come back when the window closes. Start
// `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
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
    const cueCount = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1') || '{"cues":[]}').cues.length);

    // Cue list: pop out, add a cue in the new window, the studio saves it.
    await p.evaluate(() => (location.hash = '#cues'));
    await p.waitForSelector('#cues-page:not([hidden])');
    const before = Number(await p.textContent('#cue-badge'));
    const popup = p.waitForEvent('popup');
    await p.click('#cue-popout');
    const win = await popup;
    win.on('pageerror', (e) => errors.push('popup: ' + e.message));
    await win.locator('.cue-panel #add-cue').waitFor();
    assert.equal(await p.locator('.popout-placeholder').count(), 1);
    await win.click('#add-cue');
    await win.locator('.cue-row').nth(before).waitFor();
    assert.equal(Number(await p.textContent('#cue-badge')), before + 1);
    await p.waitForTimeout(600);
    assert.equal(await cueCount(), before + 1);
    // Styles came across.
    assert.notEqual(await win.locator('.cue-panel').evaluate((e) => getComputedStyle(e).borderTopStyle), 'none');

    // Closing the window brings the panel back.
    await win.close();
    await p.locator('#cues-page > .cue-panel').waitFor();
    assert.equal(await p.locator('.popout-placeholder').count(), 0);

    // Clip layers: pop out and bring back with the button.
    await p.evaluate(() => (location.hash = '#stage'));
    const popup2 = p.waitForEvent('popup');
    await p.click('#clip-panel .popout-toggle');
    const win2 = await popup2;
    await win2.locator('#clip-panel').waitFor();
    // A Piano clip plays for as long as its slot is held there.
    const chooser = win2.waitForEvent('filechooser');
    await win2.locator('#clip-1-1').click();
    await (await chooser).setFiles(path.join(__dirname, 'fixtures', 'clip-magenta.webm'));
    await win2.locator('#clip-1-1:not(.empty)').waitFor();
    await win2.locator('#clip-edit-1-1').click();
    await win2.locator('#clip-opt-trigger').selectOption('piano');
    await win2.locator('#clip-1-1').hover();
    await win2.mouse.down();
    await win2.locator('#clip-1-1.playing').waitFor();
    await win2.mouse.up();
    await win2.locator('#clip-1-1:not(.playing):not(.waiting)').waitFor({ timeout: 5000 });
    await p.click('.popout-placeholder button:has-text("Bring back")');
    await p.locator('#stage-page #clip-panel').waitFor();
    assert.equal(win2.isClosed(), true);

    assert.deepEqual(errors, []);
    console.log('popout smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
