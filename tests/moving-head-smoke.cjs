// Moving heads in Settings › Light fixtures: a head on a figure of eight sends
// changing pan and tilt with its colour. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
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
    await p.evaluate(() => (location.hash = '#settings'));
    await p.fill('#setting-dmx-host', '127.0.0.2');
    await p.press('#setting-dmx-host', 'Tab');
    const fixtures = p.locator('#settings-fixtures');
    await fixtures.getByRole('button', { name: 'Add moving head' }).click();
    const card = fixtures.locator('.cx-fixture').first();
    await card.getByText('6 channels').waitFor();
    await card.locator('label').filter({ hasText: 'Movement' }).locator('select').selectOption('sweep');
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.dmx-fixtures.v1'))[0]);
    assert.equal(stored.type, 'mover');
    assert.equal(stored.move, 'sweep');
    // A second head doing the same is set half a round behind the first.
    await fixtures.getByRole('button', { name: 'Add moving head' }).click();
    await fixtures.locator('.cx-fixture').nth(1).locator('label').filter({ hasText: 'Movement' }).locator('select').selectOption('sweep');
    await fixtures.locator('[data-fan="0"]').click();
    const phases = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.dmx-fixtures.v1')).map((f) => f.movePhase));
    assert.deepEqual(await phases(), [0, 0.5]);
    if (process.env.SHOT) await fixtures.screenshot({ path: process.env.SHOT });
    const frames = [];
    let collecting = true;
    await p.route('**/api/dmx', async (route) => {
      const body = route.request().postDataBuffer();
      if (collecting && body.length >= 10) frames.push([...body.subarray(4, 10)]);
      await route.continue();
    });
    await p.check('#setting-dmx-enabled');
    for (let i = 0; i < 50 && frames.length < 20; i++) await p.waitForTimeout(100);
    // Turning DMX off sends a blackout frame (dmx.releaseOnStop); that is not movement.
    collecting = false;
    await p.uncheck('#setting-dmx-enabled');
    assert.ok(frames.length >= 5, 'only ' + frames.length + ' DMX frames');
    const pans = new Set(frames.map((f) => f[0])),
      tilts = new Set(frames.map((f) => f[1]));
    assert.ok(pans.size > 2 && tilts.size > 2, 'the head did not move: ' + JSON.stringify(frames.slice(0, 5)));
    // Pan stays within 25–75 % and tilt within 20–60 % of their range by default.
    for (const [pan, tilt, dimmer] of frames) {
      assert.ok(pan >= 63 && pan <= 192, 'pan ' + pan);
      assert.ok(tilt >= 50 && tilt <= 154, 'tilt ' + tilt);
      assert.equal(dimmer, 255);
    }
    assert.deepEqual(issues, []);
    console.log('moving head smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
