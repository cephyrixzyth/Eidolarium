// Screen-reader semantics: Go and Blackout are spoken in a polite live region,
// and the running cue row carries aria-current. Start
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
    const spoken = () => p.waitForFunction(() => document.getElementById('live-announce')?.textContent).then((h) => h.jsonValue());

    await p.click('#blackout');
    assert.match(await spoken(), /Blackout on/);
    assert.equal(await p.getAttribute('#live-announce', 'aria-live'), 'polite');
    await p.click('#blackout');
    await p.waitForFunction(() => /Blackout off/.test(document.getElementById('live-announce').textContent));

    await p.evaluate(() => (location.hash = '#cues'));
    await p.waitForSelector('#cues-page:not([hidden])');
    await p.locator('.cue-row').nth(1).locator('button[aria-label^="Run from"]').click();
    await p.waitForFunction(() => /^Cue 2: .+ live\.$/.test(document.getElementById('live-announce').textContent));
    await p.locator('.cue-row').nth(1).and(p.locator('[aria-current="true"]')).waitFor();
    assert.equal(await p.locator('.cue-row[aria-current]').count(), 1);

    assert.deepEqual(errors, []);
    console.log('announce smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
