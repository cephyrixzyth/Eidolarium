// Drum triggers and AV timing settings load and run. Start `python3 launch.py --no-browser` first.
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
    await p.goto(url + '#stage');
    await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.settings.v1') || '{}');
      Object.assign(s, { 'audio.delay': 200, 'tempo.lead': 100 });
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify(s));
    });
    await p.reload();
    await waitForStudio(p);
    await p.waitForSelector('#perf-panel');
    const shapes = await p.$$eval('#perf-panel select option', (o) => o.map((x) => x.value));
    for (const v of ['audio-kick', 'audio-snare', 'audio-hat', 'audio:kick', 'audio:hat']) assert.ok(shapes.includes(v), v);
    await p.waitForTimeout(1500);
    await p.evaluate(() => (location.hash = '#settings'));
    for (const id of ['setting-audio-delay', 'setting-tempo-lead']) assert.equal(await p.locator('#' + id).count(), 1, id);
    assert.equal(await p.inputValue('#setting-audio-delay'), '200');
    assert.deepEqual(errors, []);
    console.log('drum smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
