// Camera auto-calibration runs its pattern sequence through an open output
// window with Chromium's fake camera, and reports that it could not see the
// projector (the fake camera shows its own test picture). Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['camera'] });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (location.hash = '#mapping'));
    await p.click('.mp-autocal > summary');
    // Without an open output window it says what to do.
    await p.click('[data-cal="start"]');
    assert.match(await p.textContent('[data-cal="status"]'), /window on the projector first/);
    const [popup] = await Promise.all([ctx.waitForEvent('page'), p.click('[data-act="open"]')]);
    await popup.waitForLoadState();
    await p.fill('[data-cal="delay"]', '100');
    await p.click('[data-cal="start"]');
    await p.waitForFunction(() => /Pattern \d+ of 38/.test(document.querySelector('[data-cal="status"]').textContent));
    // While running, the output window shows a raw pattern (no perspective transform).
    assert.equal(await popup.evaluate(() => document.getElementById('mapped-frame').style.transform), 'none');
    await p.waitForFunction(() => /Could not see|Drag the four corners/.test(document.querySelector('[data-cal="status"]').textContent), null, { timeout: 30000 });
    assert.equal(await p.locator('[data-cal="start"]').isDisabled(), false);

    // End to end: let the "camera" be the output window itself, so it sees the
    // patterns exactly. The warp then spans the projected area.
    await popup.evaluate(() => {
      window.opener.calibrationStream = document.getElementById('mapped-frame').captureStream(30);
    });
    await p.evaluate(() => {
      navigator.mediaDevices.getUserMedia = async () => window.calibrationStream;
    });
    await p.fill('[data-cal="delay"]', '250');
    await p.click('[data-cal="start"]');
    // The first run's result stays on screen until this run starts.
    await p.waitForFunction(() => /Pattern \d+ of 38/.test(document.querySelector('[data-cal="status"]').textContent));
    await p.waitForFunction(() => /Drag the four corners|Could not see/.test(document.querySelector('[data-cal="status"]').textContent), null, { timeout: 60000 });
    assert.match(await p.textContent('[data-cal="status"]'), /Drag the four corners/);
    await p.selectOption('[data-cal="nodes"]', '5');
    await p.click('[data-cal="apply"]');
    assert.match(await p.textContent('[data-cal="status"]'), /Warp applied/);
    await p.waitForTimeout(600);
    const mesh = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).projection.outputs[0].mesh);
    assert.equal(mesh.length, 25);
    const near = (a, b) => Math.abs(a - b) < 0.04;
    assert.ok(near(mesh[0][0], 0.03) && near(mesh[0][1], 0.03), 'top left ' + mesh[0]);
    assert.ok(near(mesh[24][0], 0.97) && near(mesh[24][1], 0.97), 'bottom right ' + mesh[24]);
    assert.ok(near(mesh[12][0], 0.5) && near(mesh[12][1], 0.5), 'centre ' + mesh[12]);
    assert.deepEqual(errors, []);
    console.log('auto calibrate smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
