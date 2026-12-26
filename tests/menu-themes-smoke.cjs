// The side menu (groups, icons, hidden, drawer on a phone) and the theme
// picker. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const root = (name) => p.evaluate((n) => document.documentElement.dataset[n], name);
    const visible = (sel) => p.locator(sel).first().isVisible();
    const accent = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());

    await p.getByRole('link', { name: /^Cue list/ }).click();

    // The top bar names the open page.
    assert.equal(await p.textContent('#page-crumb'), 'Cue list');

    // A folded group keeps the open page on show, also after a reload.
    await p.getByRole('button', { name: 'Perform', exact: true }).click();
    assert.equal(await visible('.rail a[data-page="stage"]'), false);
    assert.equal(await visible('.rail a[data-page="cues"]'), true);

    // Icons only, then hidden, then back to icons.
    await p.keyboard.press('Control+Backslash');
    assert.equal(await root('rail'), 'icons');
    assert.equal(await p.getAttribute('.rail a[data-page="cues"]', 'title'), 'Cue list');
    await p.click('#rail-hide');
    assert.equal(await visible('#rail'), false);
    // Loading the page again doesn't forget that it was icons.
    await p.reload();
    await p.locator('#page-crumb', { hasText: 'Cue list' }).waitFor();
    // The button has its words once the studio has started.
    await p.locator('#rail-hide[aria-label="Show the menu"]').waitFor();
    await p.click('#rail-hide');
    assert.equal(await root('rail'), 'icons');

    // A theme changes the colours at once.
    const before = await accent();
    await p.click('#theme-open');
    await p.locator('#theme-list label', { hasText: 'Aurora' }).click(); // with the mouse, on the name
    assert.equal(await root('theme'), 'aurora');
    assert.notEqual(await accent(), before);
    await p.keyboard.press('Escape');
    assert.equal(await visible('#theme-list'), false);

    // All of it is still there after a reload, before the studio has started.
    await p.reload({ waitUntil: 'commit' });
    await p.waitForSelector('#rail', { state: 'attached' });
    assert.equal(await root('theme'), 'aurora');
    assert.equal(await root('rail'), 'icons');
    await p.locator('#theme-name', { hasText: 'Aurora' }).waitFor();
    await p.click('#rail-labels');
    assert.equal(await root('rail'), 'full');
    assert.equal(await visible('.rail a[data-page="stage"]'), false);

    // On a phone the menu is a drawer over the studio.
    await p.setViewportSize({ width: 390, height: 800 });
    assert.equal(await visible('#rail'), false);
    await p.click('#rail-menu');
    assert.equal(await visible('#rail'), true);
    assert.equal(await p.evaluate(() => document.querySelector('main').inert), true);
    await p.keyboard.press('Escape');
    assert.equal(await visible('#rail'), false);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'rail-menu');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    assert.deepEqual(errors, []);
    console.log('menu and themes smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
