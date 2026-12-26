// Touch painting: strokes on the studio's pad and on the remote's pad show in
// the program, in each of the four looks; Clear and the switch take them away.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';
const remotePort = 20000 + Math.floor(Math.random() * 12000); // Below the ports Linux hands out by itself.
const shots = process.env.EIDOLARIUM_SHOTS;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1000 } });
    p.setDefaultTimeout(20000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const pad = p.locator('#paint-pad');
    assert.ok(await pad.isHidden(), 'painting is off at first');
    await p.check('#paint-on');
    await p.locator('#paint-dry').fill('0');
    await p.locator('#paint-dry').press('Tab');
    // How much of the program has the colour of the paint, pure green.
    await p.locator('.paint-swatch input').first().evaluate((i) => {
      i.value = '#00ff00';
      i.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const green = () =>
      p.evaluate(() => {
        const c = Object.assign(document.createElement('canvas'), { width: 96, height: 54 }),
          t = c.getContext('2d', { willReadFrequently: true });
        t.drawImage(document.querySelector('#program'), 0, 0, 96, 54);
        const d = t.getImageData(0, 0, 96, 54).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 90 && d[i + 1] > d[i] * 1.6 && d[i + 1] > d[i + 2] * 1.6) n++;
        return n;
      });
    const until = async (check, what) => {
      let v;
      for (let i = 0; i < 80; i++) {
        if (check((v = await green()))) return v;
        await p.waitForTimeout(100);
      }
      throw Error(what + ': ' + v);
    };
    const draw = async () => {
      await pad.scrollIntoViewIfNeeded();
      const b = await pad.boundingBox();
      for (const y of [0.35, 0.65]) {
        await p.mouse.move(b.x + b.width * 0.2, b.y + b.height * y);
        await p.mouse.down();
        for (let i = 1; i <= 12; i++) await p.mouse.move(b.x + b.width * (0.2 + 0.05 * i), b.y + b.height * (y + 0.08 * Math.sin(i)));
        await p.mouse.up();
      }
    };
    const before = await green();
    for (const look of ['marbling', 'watercolour', 'growth', 'smoke']) {
      await p.selectOption('#paint-look', look);
      await draw();
      await until((v) => v > before + (look === 'smoke' ? 60 : 200), look + ' shows');
      if (look === 'growth') {
        const early = await green();
        await until((v) => v > early * 1.1, 'growth grows');
      }
      if (shots) {
        await p.waitForTimeout(1200);
        await p.locator('#monitor-screen').screenshot({ path: shots + '/paint-' + look + '.png' });
      }
      await p.click('#paint-clear');
      await until((v) => v <= before + 5, look + ' is wiped');
    }
    await p.selectOption('#paint-look', 'marbling');
    await draw();
    await until((v) => v > 200, 'paint again');
    if (shots) await p.locator('#paint-panel').screenshot({ path: shots + '/paint-panel.png' });
    await p.uncheck('#paint-on');
    await until((v) => v <= before + 5, 'switched off');
    await p.click('#paint-clear', { force: true });

    // The tablet.
    await p.goto(url + '#settings');
    await p.locator('#settings-bridge-status .cx-status[data-tone="ok"]').waitFor();
    await p.fill('#setting-bridge-remotePort', String(remotePort));
    await p.press('#setting-bridge-remotePort', 'Tab');
    await p.fill('#setting-bridge-pin', '24680');
    await p.press('#setting-bridge-pin', 'Tab');
    await p.check('#setting-bridge-remoteEnabled');
    await p.locator('.cx-pin strong', { hasText: '24680' }).waitFor();
    await p.goto(url + '#stage');
    const r = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true });
    r.on('pageerror', (e) => errors.push('remote: ' + e.message));
    await r.goto('http://127.0.0.1:' + remotePort + '/');
    await r.fill('#pin', '24680');
    await r.click('#login button');
    await r.locator('#app').waitFor();
    assert.ok(await r.locator('#paint-pad').isHidden());
    await r.check('#paint-on');
    await r.locator('#paint-pad').waitFor();
    await p.waitForFunction(() => document.querySelector('#paint-on').checked);
    await r.click('#paint-large');
    const b = await r.locator('#paint-pad').boundingBox();
    assert.ok(b.width > 900, 'the large pad fills the tablet: ' + b.width);
    await r.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.5);
    await r.mouse.down();
    for (let i = 1; i <= 20; i++) await r.mouse.move(b.x + b.width * (0.2 + 0.03 * i), b.y + b.height * (0.5 + 0.2 * Math.sin(i / 2)));
    await r.mouse.up();
    await until((v) => v > 100, 'the tablet’s stroke is in the program');
    // The program is under the painter's hand.
    await r.waitForFunction(() => {
      const c = document.querySelector('#paint-view');
      return c.width > 300 && [...c.getContext('2d').getImageData(0, 0, c.width, c.height).data].some((v, i) => i % 4 === 1 && v > 100);
    });
    if (shots) {
      await r.waitForTimeout(900);
      await r.screenshot({ path: shots + '/paint-tablet.png' });
    }
    await r.click('#paint-clear');
    await until((v) => v <= before + 5, 'wiped from the tablet');
    assert.deepEqual(errors, []);
    console.log('live paint smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
