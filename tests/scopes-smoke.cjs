// Video scopes: off by default; when shown they draw the program's waveform,
// vectorscope and histogram. Start `python3 launch.py --no-browser` first.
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
    assert.equal(await p.isVisible('#scope-histogram'), false);
    await p.locator('#scopes-panel').scrollIntoViewIfNeeded();
    await p.check('#scopes-on');
    await p.waitForFunction(() => /Clipped highlights \d+%/.test(document.getElementById('scopes-readout').textContent));
    const lit = await p.evaluate(() =>
      ['scope-waveform', 'scope-vectorscope', 'scope-histogram'].map((id) => {
        const c = document.getElementById(id);
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) n++;
        return n;
      }),
    );
    assert.ok(lit.every((n) => n > 0), JSON.stringify(lit));
    await p.uncheck('#scopes-on');
    assert.equal(await p.isVisible('#scope-histogram'), false);
    assert.deepEqual(errors, []);
    console.log('scopes smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
