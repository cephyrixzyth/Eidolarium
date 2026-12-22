// Audio triggers: a kick trigger fed by the built-in test signal takes the
// next cue once armed, and a show reopened is never armed. Start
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
    await p.selectOption('#audio-source', 'test');
    const panel = p.locator('#triggers-panel');
    await panel.scrollIntoViewIfNeeded();
    await p.click('#triggers-add');
    const row = panel.locator('.trigger-row').first();
    await row.locator('input[type=range]').evaluate((e) => ((e.value = '0.5'), e.dispatchEvent(new Event('change'))));
    await p.waitForTimeout(400);
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).audioTriggers);
    assert.deepEqual([saved.list[0].source, saved.list[0].threshold, saved.list[0].action], ['kick', 0.5, 'go']);
    assert.equal(saved.armed, undefined);

    // Nothing runs until armed; then a kick takes cue 1.
    await p.waitForTimeout(1500);
    assert.equal(await p.locator('.cue-row[aria-current]').count(), 0);
    await p.check('#triggers-armed');
    await p.waitForFunction(() => /^Cue \d+: .+ live\.$/.test(document.getElementById('live-announce')?.textContent || ''), null, { timeout: 15000 });
    await p.uncheck('#triggers-armed');

    // Reopened, the trigger is there and disarmed.
    await p.goto(url + '#stage');
    await p.reload();
    await waitForStudio(p);
    assert.equal(await p.locator('#triggers-panel .trigger-row').count(), 1);
    assert.equal(await p.isChecked('#triggers-armed'), false);
    assert.deepEqual(errors, []);
    console.log('audio triggers smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
