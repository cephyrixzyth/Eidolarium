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
    // Whole-picture effects come back after the browser takes their graphics away.
    const colour = () =>
      p.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = 48;
        c.height = 27;
        const x = c.getContext('2d');
        x.drawImage(document.getElementById('program'), 0, 0, 48, 27);
        const d = x.getImageData(0, 0, 48, 27).data;
        let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
        return sum / (48 * 27);
      });
    const until = async (test, what) => {
      for (let i = 0; i < 60; i++) {
        if (test(await colour())) return;
        await p.waitForTimeout(250);
      }
      assert.fail(what);
    };
    await until((c) => c > 5, 'the scene has colour');
    await p.click('#fx-looks summary');
    await p.click('.fx-look-card[title="Apply Newsprint"]');
    await until((c) => c < 1, 'the Newsprint look turns the picture grey');
    // Twenty more pictures than the browser allows: it drops the oldest ones.
    await p.evaluate(() => {
      window.crowd = Array.from({ length: 20 }, () => document.createElement('canvas').getContext('webgl2'));
      window.fxLost = window.glCanvases.some((c) => c.eidolariumOwner === null && c.getContext('webgl2')?.isContextLost());
      for (const gl of window.crowd) gl.getExtension('WEBGL_lose_context')?.loseContext();
    });
    assert.ok(await p.evaluate(() => window.fxLost), 'the effects lost their graphics');
    await p.waitForTimeout(1500);
    await until((c) => c < 1, 'the look is back after its graphics were taken away');
    await p.click('#fx-look-off');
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
    // Without WebGL 2 the studio says what to turn on.
    const bare = await browser.newPage();
    await bare.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        return /webgl/.test(type) ? null : original.call(this, type, ...rest);
      };
    });
    await bare.goto(url + '#stage');
    await waitForStudio(bare);
    assert.match(await bare.textContent('#graphics-bar'), /graphics acceleration/);
    await bare.click('#graphics-bar button');
    assert.equal(await bare.locator('#graphics-bar').count(), 0);
    console.log('reliability smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
