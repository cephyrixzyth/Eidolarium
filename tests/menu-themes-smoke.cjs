// The side menu (groups, icons, hidden, drawer on a small window) and the theme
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

    // The light theme: dark ink on the page, light ink on the picture, and the
    // accent warning follows the background.
    const ink = (sel) => p.locator(sel).first().evaluate((el) => {
      const g = document.createElement('canvas').getContext('2d');
      g.fillStyle = getComputedStyle(el).color;
      g.fillRect(0, 0, 1, 1);
      return g.getImageData(0, 0, 1, 1).data[1];
    });
    await p.evaluate(() => (location.hash = 'stage'));
    await p.click('#theme-open');
    await p.getByRole('radio', { name: /^Daylight/ }).check();
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme), 'light');
    assert(await ink('h1') < 80);
    assert(await ink('.overlay strong') > 200);
    await p.evaluate(() => (location.hash = 'settings'));
    await p.locator('#setting-ui-accent').fill('#ffe9a0');
    assert.match(await p.textContent('#setting-ui-accent-warn'), /darker/);
    assert.equal(await p.evaluate(() => document.documentElement.style.getPropertyValue('--accent-ink')), '#000000');
    await p.click('#theme-open');
    await p.getByRole('radio', { name: /^True Black/ }).check();
    await p.keyboard.press('Escape');
    assert.equal(await p.textContent('#setting-ui-accent-warn'), '');

    // On a phone or tablet the menu is a drawer over the studio, with its names,
    // whatever look it has on a wide window.
    const width = () => p.locator('main').evaluate((e) => e.getBoundingClientRect().left);
    for (const look of ['full', 'icons', 'hidden']) {
      await p.setViewportSize({ width: 1400, height: 900 });
      await p.evaluate(() => (location.hash = 'settings'));
      await p.selectOption('#setting-ui-rail', look);
      for (const size of [390, 768, 900]) {
        await p.setViewportSize({ width: size, height: 800 });
        assert.equal(await visible('#rail'), false, look + ' at ' + size);
        assert.equal(await width(), 0);
        assert.equal(await visible('#rail-hide'), false);
        await p.click('#rail-menu');
        assert.equal(await visible('#rail'), true, look + ' at ' + size);
        assert((await p.locator('.rail a[data-page="settings"] span').first().boundingBox()).width > 20);
        assert.equal(await p.evaluate(() => document.querySelector('main').inert), true);
        await p.keyboard.press('Escape');
        assert.equal(await visible('#rail'), false);
        assert.equal(await p.evaluate(() => document.activeElement.id), 'rail-menu');
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      }
      // One pixel wider it stands beside the page again, and an open drawer lets go.
      await p.click('#rail-menu');
      await p.setViewportSize({ width: 901, height: 800 });
      assert.equal(await visible('#rail-menu'), false);
      assert.equal(await visible('#rail'), look !== 'hidden');
      await p.waitForFunction(() => !document.querySelector('main').inert);
    }

    // Nothing on the Live stage is pushed off the side either.
    await p.evaluate(() => (location.hash = 'stage'));
    await p.locator('#page-crumb', { hasText: 'Live stage' }).waitFor();
    for (const size of [390, 701, 900, 901, 1121]) {
      await p.setViewportSize({ width: size, height: 800 });
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'Live stage at ' + size);
    }

    assert.deepEqual(errors, []);
    console.log('menu and themes smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
