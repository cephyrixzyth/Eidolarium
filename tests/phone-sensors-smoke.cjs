// Phone sensors and mapping nudge: the phone remote's touch pad drives an LFO
// that follows phone pad X, and the nudge pad moves a projection corner.
// Start `python3 launch.py --no-browser` first (the bridge lives in it).
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const remotePort = 20000 + Math.floor(Math.random() * 12000); // Below the ports Linux hands out by itself.

(async () => {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'],
  });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    await p.fill('#setting-bridge-remotePort', String(remotePort));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.fill('#setting-bridge-pin', '24680');
    await p.press('#setting-bridge-pin', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');
    await p.locator('.cx-pin strong', { hasText: '24680' }).waitFor();

    // An LFO that follows phone pad X.
    await p.goto(url + '#stage');
    await p.selectOption('#lfo-1-shape', 'follow-padX');
    await p.selectOption('#lfo-1-target', 'control.hue');
    await p.fill('#lfo-1-depth', '1');
    await p.check('#lfo-1-on');
    assert.equal(await p.textContent('.perf-lfo output'), 'phone');

    const r = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    r.on('pageerror', (e) => errors.push('remote: ' + e.message));
    await r.goto('http://127.0.0.1:' + remotePort + '/');
    await r.fill('#pin', '24680');
    await r.click('#login button');
    await r.locator('#app').waitFor();
    await r.locator('#sensor-pad').scrollIntoViewIfNeeded();
    const box = await r.locator('#sensor-pad').boundingBox();
    await r.mouse.move(box.x + box.width * 0.95, box.y + box.height / 2);
    await r.mouse.down();
    await r.mouse.up();
    // The meter moves far right as pad X nears 1.
    await p.waitForFunction(() => {
      const m = document.querySelector('.perf-lfo canvas');
      const d = m.getContext('2d').getImageData(0, 0, m.width, m.height).data;
      for (let x = 36; x < m.width; x++) if (d[(8 * m.width + x) * 4] > 150) return true;
      return false;
    }, null, { timeout: 8000 });

    // Nudge: top-left corner 5 px right on a 1920 px output (no output window open).
    await p.goto(url + '#mapping');
    const pin = p.locator('[data-pin]').first();
    await pin.waitFor({ state: 'attached' });
    const before = await pin.evaluate((n) => parseFloat(n.style.left));
    await r.selectOption('#nudge-corner', '0');
    await r.selectOption('#nudge-step', '5');
    await r.locator('#nudge-right').focus();
    await r.keyboard.press('Enter');
    await p.waitForFunction((b) => Math.abs(parseFloat(document.querySelector('[data-pin]').style.left) - b - (5 / 1920) * 100) < 1e-6, before, { timeout: 5000 });

    // Media drop: a photo from the phone becomes a still clip in layer 2 and plays.
    await p.evaluate(() => (location.hash = '#stage'));
    const png = await r.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 48;
      const g = c.getContext('2d');
      g.fillStyle = '#00ff00';
      g.fillRect(0, 0, 64, 48);
      const b = await new Promise((res) => c.toBlob(res, 'image/png'));
      return [...new Uint8Array(await b.arrayBuffer())];
    });
    await r.locator('#media-layer option[value="2"]').waitFor({ state: 'attached' });
    await r.setInputFiles('#media-file', { name: 'wall.png', mimeType: 'image/png', buffer: Buffer.from(png) });
    await r.selectOption('#media-layer', '2');
    await r.check('#media-show');
    await r.click('#media-send');
    await r.locator('#toast', { hasText: 'Sent wall.png' }).waitFor();
    await p.locator('#clip-2-1.playing').waitFor({ timeout: 20000 });
    assert.equal(await p.getAttribute('#clip-2-1', 'title'), 'wall.webm');

    assert.deepEqual(errors, []);
    console.log('phone sensors smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
