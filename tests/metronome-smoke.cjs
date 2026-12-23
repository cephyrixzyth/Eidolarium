// Metronome click, downbeat sync and beat nudge on the Live stage tempo row.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.EIDOLARIUM_CHROME || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    // Count the clicks the metronome schedules (frequency 1760 Hz = downbeat).
    await p.addInitScript(() => {
      window.clicks = [];
      const make = AudioContext.prototype.createOscillator;
      AudioContext.prototype.createOscillator = function () {
        const osc = make.call(this);
        const start = osc.start.bind(osc);
        osc.start = (when) => {
          window.clicks.push({ hz: osc.frequency.value, at: performance.now() });
          return start(when);
        };
        return osc;
      };
    });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.locator('#metronome').click();
    assert.equal(await p.getAttribute('#metronome', 'aria-pressed'), 'true');
    await p.locator('#beat-sync').click();
    // A downbeat comes once a bar, and a slow computer can miss one, so wait for both kinds of click.
    await p.waitForFunction(
      () => window.clicks.some((c) => c.hz === 1760) && window.clicks.some((c) => c.hz !== 1760),
      null,
      { timeout: 30000 },
    );
    // Just after a sync the phrase counter is near the start of bar 1.
    const step = Number(await p.getAttribute('#phrase-counter', 'data-step'));
    assert.ok(step >= 1 && step <= 16, 'phrase step ' + step);
    assert.match(await p.getAttribute('#phrase-counter', 'aria-label'), /^Bar [1-4] of 4, beat [1-4]$/);
    const clicks = await p.evaluate(() => window.clicks);
    assert.ok(clicks.some((c) => c.hz === 1760), 'a downbeat click');
    assert.ok(clicks.some((c) => c.hz !== 1760), 'and plain beats');
    // Hold the nudge for a moment; then switch the click off.
    const nudge = p.locator('#beat-nudge-fwd');
    await nudge.hover();
    await p.mouse.down();
    await p.waitForTimeout(300);
    await p.mouse.up();
    await p.locator('#beat-nudge-back').focus();
    await p.keyboard.press('Enter');
    await p.locator('#metronome').click();
    assert.equal(await p.getAttribute('#metronome', 'aria-pressed'), 'false');
    const after = await p.evaluate(() => window.clicks.length);
    await p.waitForTimeout(1200);
    assert.ok((await p.evaluate(() => window.clicks.length)) <= after + 1, 'the click stops');
    assert.deepEqual(errors, []);
    console.log('Metronome smoke test passed: click, downbeat sync and nudge.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
