// Graphics self-heal and safe mode. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    // Keep a list of every WebGL canvas so the test can simulate a lost context.
    await p.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      window.glCanvases = [];
      HTMLCanvasElement.prototype.getContext = function (type, options) {
        const ctx = original.call(this, type, options);
        if (ctx && /webgl/.test(type) && !window.glCanvases.includes(this)) window.glCanvases.push(this);
        return ctx;
      };
    });
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    // Mineral Bloom draws with WebGL.
    await p.click('.scene-card[data-scene="mineral-bloom"]');
    await p.waitForFunction(() => document.getElementById('scene-name').textContent === 'Mineral Bloom');
    const owned = await p.evaluate(() => window.glCanvases.filter((c) => c.eidolariumOwner).length);
    assert.ok(owned > 0, 'the scene on air uses WebGL');
    await p.evaluate(() => {
      for (const c of window.glCanvases.filter((c) => c.eidolariumOwner))
        c.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    await p.waitForFunction(() => /Graphics reset/.test(document.getElementById('notice').textContent));
    // Safe mode after three starts that did not settle.
    // A normal reload counts as a clean exit, so set the count as the next page starts.
    await p.addInitScript(() => {
      if (sessionStorage.getItem('boot-test')) return;
      sessionStorage.setItem('boot-test', '1');
      localStorage.setItem('eidolarium.boot.v1', '3');
    });
    await p.reload();
    await waitForStudio(p);
    await p.waitForSelector('.safe-mode-bar');
    assert.match(await p.textContent('.safe-mode-bar'), /did not finish starting 3 times/);
    await p.click('.safe-mode-bar [data-open]');
    await p.waitForFunction(() => /Saved show opened/.test(document.getElementById('notice').textContent));
    assert.equal(await p.evaluate(() => localStorage.getItem('eidolarium.boot.v1')), '0');
    await p.goto(url + '?safe#stage');
    await waitForStudio(p);
    await p.waitForSelector('.safe-mode-bar');
    await p.click('.safe-mode-bar [data-keep]');
    assert.equal(await p.locator('.safe-mode-bar').count(), 0);
    assert.deepEqual(errors, []);
    console.log('reliability smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
