// Simple view: the rail switch hides advanced pages, Live stage panels and
// settings sections, and Full view brings them back. Start
// `python3 launch.py --no-browser` first.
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
    const visible = (sel) => p.locator(sel).first().isVisible();

    assert.equal(await visible('.rail a[data-page="workshop"]'), true);
    await p.click('#ui-depth');
    assert.equal(await p.getAttribute('#ui-depth', 'aria-pressed'), 'true');
    assert.equal(await visible('.rail a[data-page="workshop"]'), false);
    assert.equal(await visible('.rail a[data-page="editor"]'), false);
    assert.equal(await visible('.rail a[data-page="cues"]'), true);
    assert.equal(await visible('#fx-looks-host'), false);
    assert.equal(await visible('#clip-panel'), true);

    await p.evaluate(() => (location.hash = '#settings'));
    await p.waitForSelector('#settings-interface');
    assert.equal(await visible('#settings-lights'), false);
    assert.equal(await visible('#settings-interface'), true);
    assert.equal(await p.inputValue('#setting-ui-depth'), 'simple');

    // Survives a reload, then Full view from the settings page.
    await p.goto(url + '#stage');
    await p.reload();
    await waitForStudio(p);
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains('simple-ui')), true);
    await p.click('#ui-depth');
    assert.equal(await visible('.rail a[data-page="workshop"]'), true);
    assert.equal(await visible('#fx-looks-host'), true);

    assert.deepEqual(errors, []);
    console.log('simple view smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
