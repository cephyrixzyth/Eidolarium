// Clip layers ⟳: a clip becomes a seamless loop one crossfade shorter, stored
// as a new clip in the same slot. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const issues = [];
    p.on('pageerror', (e) => issues.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const panel = p.locator('#clip-panel');
    const chooser = p.waitForEvent('filechooser');
    await panel.locator('.clip-trigger[data-layer="1"][data-slot="2"]').click();
    await (await chooser).setFiles({
      name: 'rgb.webm',
      mimeType: 'video/webm',
      buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'media-rgb.webm')),
    });
    await panel.locator('#clip-2-3:not(.empty)').waitFor();
    await panel.locator('#clip-2-3').hover();
    await p.click('#clip-loop-2-3');
    await p.waitForFunction(() => /rgb loop\.webm replaces rgb\.webm/.test(document.body.innerText), null, { timeout: 60000 });
    assert.match(await p.getAttribute('#clip-2-3', 'aria-label'), /rgb loop\.webm/);
    const asset = await p.waitForFunction(
      () => {
        const a = JSON.parse(localStorage.getItem('eidolarium.show.v1') || 'null')?.clipGrid?.layers?.[1]?.slots?.[2];
        return a?.name === 'rgb loop.webm' && a;
      },
    );
    const { name, duration, width, height } = await asset.jsonValue();
    assert.equal(name, 'rgb loop.webm');
    // 2.4 s source, crossfade limited to a third (0.8 s): a 1.6 s loop.
    assert.ok(Math.abs(duration - 1.6) < 0.1, 'loop lasts ' + duration + ' s');
    assert.deepEqual([width, height], [64, 32]);
    assert.deepEqual(issues, []);
    console.log('loop prep smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
