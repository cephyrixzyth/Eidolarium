// Flash check: a strobing scene and a flashing clip are measured and marked.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'safety.limiter': false, 'strobe.rate': 8 }));
    });
    await p.reload();
    await waitForStudio(p);
    // A clip that alternates black and white ten times a second.
    const panel = p.locator('#clip-panel');
    const chooser = p.waitForEvent('filechooser');
    await panel.locator('.clip-trigger[data-layer="0"][data-slot="0"]').click();
    await (await chooser).setFiles({
      name: 'flashing.webm',
      mimeType: 'video/webm',
      buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'clip-flashing.webm')),
    });
    await panel.locator('.clip-trigger[data-layer="0"][data-slot="0"]:not(.empty)').waitFor();
    await p.click('#clip-edit-1-1');
    await p.click('#clip-flash-check');
    await p.waitForFunction(() => /Flash risk/.test(document.getElementById('clip-flash-result')?.textContent || '') || document.querySelector('#clip-1-1 .flash-mark'), null, { timeout: 30000 });
    assert.ok(await p.locator('#clip-1-1 .flash-mark').count());
    assert.match(await p.textContent('#clip-flash-result'), /Flash risk: up to [4-5](\.\d)? flashes a second from bright flashes/);
    // An 8 Hz strobe with the limiter off: the scene check flags it.
    const scene = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).scene);
    await p.click('#strobe-toggle');
    await p.click('#flash-check');
    await p.waitForFunction(() => /Flash risk/.test(document.getElementById('flash-check-result').textContent), null, { timeout: 20000 });
    await p.click('#strobe-toggle');
    assert.ok(await p.locator('.scene-card[data-scene="' + scene + '"] .flash-mark').count());
    // With the limiter on, a scene that only drifts passes.
    await p.click('#flash-check');
    await p.waitForFunction(() => /passed/.test(document.getElementById('flash-check-result').textContent), null, { timeout: 20000 });
    // Limiter on, the flashing clip playing: the monitor badge says it is acting.
    await p.evaluate(() => (location.hash = '#settings'));
    await p.check('#setting-safety-limiter');
    await p.evaluate(() => (location.hash = '#stage'));
    await p.click('#clip-1-1');
    await p.waitForSelector('#flash-badge:not([hidden])', { timeout: 15000 });
    assert.match(await p.textContent('#flash-badge'), /Flash limiter: (bright flashes|flashing area)/);
    assert.deepEqual(errors, []);
    console.log('flash check ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
