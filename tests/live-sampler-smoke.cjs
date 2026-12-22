// Live sampler: Sample records a bar of the program into the first empty clip
// slot, which then plays like any clip. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#settings');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await p.waitForSelector('#setting-tempo-bpm');
    // 240 BPM: one bar is one second.
    await p.fill('#setting-tempo-bpm', '240');
    await p.press('#setting-tempo-bpm', 'Tab');
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.selectOption('#clip-sample-length', '1');
    await p.click('#clip-sample');
    await p.locator('#clip-1-1:not(.empty)').waitFor({ timeout: 20000 });
    assert.match(await p.getAttribute('#clip-1-1', 'title'), /^Sample \d\d\.\d\d\.\d\d\.webm$/);
    const asset = await (await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1') || 'null')?.clipGrid.layers[0].slots[0])).jsonValue();
    assert.ok(asset.bytes > 1000, 'recorded something: ' + asset.bytes);
    await p.click('#clip-1-1');
    await p.locator('#clip-1-1.playing').waitFor({ timeout: 10000 });
    assert.equal(await p.textContent('#clip-sample'), 'Sample');
    assert.deepEqual(errors, []);
    console.log('live sampler smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
