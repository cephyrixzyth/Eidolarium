// Step sequencer: a control track moves the live intensity while running, a
// trigger track takes cues on its lit steps, and a reopened show is stopped.
// Start `python3 launch.py --no-browser` first.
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
    await p.locator('#seq-panel').scrollIntoViewIfNeeded();
    await p.click('#seq-add-trigger');
    const steps = p.locator('#seq-tracks .seq-track').first().locator('.seq-step');
    assert.equal(await steps.count(), 4);
    // Every 1-bar step lit: a cue each bar (2 s at 120 BPM).
    for (const k of [1, 2, 3]) await steps.nth(k).click();
    await p.waitForTimeout(400);
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).sequencer);
    assert.deepEqual(saved.tracks[0].steps.slice(0, 4), [1, 1, 1, 1]);
    assert.equal(saved.running, undefined);

    await p.check('#seq-run');
    await p.waitForFunction(() => /^Cue \d+: .+ live\.$/.test(document.getElementById('live-announce')?.textContent || ''), null, { timeout: 8000 });
    await p.locator('#seq-tracks .seq-step.now').first().waitFor();
    await p.uncheck('#seq-run');

    await p.goto(url + '#stage');
    await p.reload();
    await waitForStudio(p);
    assert.equal(await p.locator('#seq-tracks .seq-track').count(), 1);
    assert.equal(await p.isChecked('#seq-run'), false);
    assert.deepEqual(errors, []);
    console.log('sequencer smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
