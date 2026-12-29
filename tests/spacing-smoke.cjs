// The spacing choice (Settings › Interface › Spacing).
// Start `python3 launch.py --no-browser` first.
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
    await p.evaluate(() => (location.hash = 'settings'));
    await p.waitForSelector('#setting-ui-spacing');
    const spacing = () => p.evaluate(() => document.documentElement.dataset.spacing);
    const row = () => p.locator('.st-row[data-key="ui.spacing"]').evaluate((e) => e.offsetHeight);
    assert.equal(await spacing(), 'normal');
    const normal = await row();
    await p.selectOption('#setting-ui-spacing', 'roomy');
    assert((await row()) > normal);
    await p.selectOption('#setting-ui-spacing', 'compact');
    assert((await row()) < normal);

    // Remembered, and on the page before the studio has started.
    await p.reload({ waitUntil: 'commit' });
    await p.waitForSelector('#rail', { state: 'attached' });
    assert.equal(await spacing(), 'compact');
    await p.waitForSelector('#setting-ui-spacing');

    // Scaled by one, spacing.css gives every element the space it has without it.
    // A difference means that a number here no longer matches the original rule,
    // or that a rule here beats one that used to win.
    const pages = await p.evaluate(() => [...new Set([...document.querySelectorAll('.rail a[data-page]')].map((a) => a.dataset.page))]);
    assert(pages.length > 5);
    for (const page of pages) {
      await p.evaluate((h) => (location.hash = h), page);
      await p.locator('.rail a[data-page="' + page + '"].active').waitFor({ state: 'attached' });
    }
    // Pages that are not open have their numbers too.
    for (const width of [1400, 1050, 900, 750, 650, 390]) {
      await p.setViewportSize({ width, height: 900 });
      const wrong = await p.evaluate(() => {
        const root = document.documentElement;
        const props = ['paddingTop', 'paddingBottom', 'paddingLeft', 'paddingRight', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'rowGap', 'columnGap', 'minHeight'];
        const all = [...document.querySelectorAll('body *')];
        const measure = () => all.map((e) => { const s = getComputedStyle(e); return props.map((k) => s[k]); });
        root.dataset.spacing = 'normal';
        const before = measure();
        root.dataset.spacing = 'compact';
        root.style.setProperty('--space', '1');
        root.style.setProperty('--space-row', '0px');
        const after = measure();
        root.style.removeProperty('--space');
        root.style.removeProperty('--space-row');
        const found = new Set();
        all.forEach((e, i) => props.forEach((k, j) => {
          if (before[i][j] !== after[i][j]) found.add(e.tagName.toLowerCase() + (e.id && '#' + e.id) + '.' + (e.getAttribute('class') || '') + ' ' + k + ': ' + before[i][j] + ' became ' + after[i][j]);
        }));
        return [...found].slice(0, 20);
      });
      assert.deepEqual(wrong, [], 'at ' + width);
    }
    // Nothing is pushed off the side of a phone.
    for (const choice of ['compact', 'roomy']) {
      await p.evaluate((c) => (document.documentElement.dataset.spacing = c), choice);
      for (const page of ['stage', 'settings', 'cues']) {
        await p.evaluate((h) => (location.hash = h), page);
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), choice + ' ' + page);
      }
    }
    assert.deepEqual(errors, []);
    console.log('spacing smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
