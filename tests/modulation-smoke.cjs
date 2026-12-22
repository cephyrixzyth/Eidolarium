// Universal modulation: link the bar ramp to a control, shape the mapping, and
// see the control follow. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url);
    await p.waitForSelector('#perf-panel');
    // Pick the bar ramp, press Link, then click macro 2: it is linked at once.
    await p.selectOption('#mod-source', 'beat:bar');
    await p.click('#mod-link');
    await p.locator('#macro-2').click({ force: true });
    await p.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.performance.v1') || '{}');
      return (s.bindings || []).some((b) => b.source === 'beat:bar' && b.target === 'macro-2');
    });
    await p.keyboard.press('Escape');
    // The macro moves on its own as the bar runs.
    const seen = new Set();
    for (let i = 0; i < 12; i++) {
      seen.add(await p.inputValue('#macro-2'));
      await p.waitForTimeout(150);
    }
    assert.ok(seen.size >= 3, 'macro follows the bar ramp: ' + [...seen].join(','));
    // Shape it: only the top half of the knob's travel.
    const row = p.locator('.perf-mappings li', { hasText: 'Bar ramp' });
    await row.locator('.perf-shape-toggle').click();
    await row.getByLabel('From (%)').fill('50');
    await row.getByLabel('From (%)').press('Tab');
    await p.waitForFunction(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.performance.v1') || '{}');
      return s.bindings.some((b) => b.source === 'beat:bar' && b.lo === 0.5);
    });
    await p.waitForTimeout(300);
    const low = [];
    for (let i = 0; i < 10; i++) {
      low.push(Number(await p.inputValue('#macro-2')));
      await p.waitForTimeout(120);
    }
    const max = Number(await p.getAttribute('#macro-2', 'max')) || 1;
    assert.ok(Math.min(...low) >= max * 0.49, 'range applied: ' + low.join(','));
    assert.equal(await row.locator('.perf-shape-toggle').textContent(), 'Shaped');
    assert.deepEqual(errors, []);
    console.log('modulation smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
