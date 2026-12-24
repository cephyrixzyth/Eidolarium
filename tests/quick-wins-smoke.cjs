// Quick find (Ctrl+K), a blend cue transition and a macro response curve in
// the studio. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    await page.goto(url + '#stage');
    await waitForStudio(page);

    // Quick find: a page, a setting (filtered and focused) and an action.
    await page.keyboard.press('Control+k');
    const box = page.locator('#quick-find-input');
    await box.waitFor();
    await box.fill('cue list');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#cues');
    await page.locator('#quick-find-open').click();
    await box.fill('osc port');
    const first = page.locator('#quick-find-results li').first();
    assert.match(await first.innerText(), /OSC input port[\s\S]*Remote control and OSC/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#settings' && document.activeElement?.id === 'setting-bridge-oscPort');
    assert.equal(await page.locator('#settings-search').inputValue(), 'OSC input port');
    await page.keyboard.press('Control+k');
    await box.fill('blackout');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('blackout').getAttribute('aria-pressed') === 'true');
    await page.keyboard.press('Control+k');
    // A panel: its page opens, and the panel with it.
    await box.fill('preflight');
    assert.match(await page.locator('#quick-find-results li').first().innerText(), /Panel\s+Show preflight\s+Live stage/);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash === '#stage' && document.getElementById('show-preflight-check').checkVisibility());
    await page.keyboard.press('Control+k');
    await box.fill('zzzz');
    assert.match(await page.locator('#quick-find-results').innerText(), /Nothing matches/);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('dialog.quick-find').evaluate((d) => d.open), false);

    // Blend transition: additive at a quarter of the way is red plus half blue.
    const pixel = await page.evaluate(async () => {
      const { drawTransition } = await import('./transitions.js');
      const solid = (color) => {
        const c = document.createElement('canvas');
        c.width = c.height = 4;
        const g = c.getContext('2d');
        g.fillStyle = color;
        g.fillRect(0, 0, 4, 4);
        return c;
      };
      const out = document.createElement('canvas');
      out.width = out.height = 4;
      const brush = out.getContext('2d');
      drawTransition(brush, solid('#ff0000'), solid('#0000ff'), 0.25, 'blend-add', 'linear', 4, 4);
      const quarter = [...brush.getImageData(1, 1, 1, 1).data];
      brush.clearRect(0, 0, 4, 4);
      drawTransition(brush, solid('#ff0000'), solid('#0000ff'), 1, 'blend-add', 'linear', 4, 4);
      return { quarter, end: [...brush.getImageData(1, 1, 1, 1).data] };
    });
    assert.ok(pixel.quarter[0] > 250 && Math.abs(pixel.quarter[2] - 128) < 3, 'additive mid-blend: ' + pixel.quarter);
    assert.deepEqual(pixel.end.slice(0, 3), [0, 0, 255]);

    // Macro curve: an invalid curve is refused, x*x is stored with the target.
    await page.goto(url + '#stage');
    await page.locator('.perf-assign > summary').click();
    await page.selectOption('#macro-1-target-1', 'control.intensity');
    const curve = page.getByLabel('Macro 1 target 1 curve');
    await curve.fill('x +');
    await curve.press('Tab');
    await page.locator('#notice', { hasText: 'Macro curve' }).waitFor();
    await curve.fill('x*x');
    await curve.press('Tab');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.performance.v1') || '{}').macros?.[0]?.targets?.[0]?.curve === 'x*x');
    assert.deepEqual(issues, []);
    console.log('Quick wins smoke test passed: quick find, additive blend transition and macro curve.');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
