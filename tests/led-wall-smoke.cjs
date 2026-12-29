// The LED wall card and room for screen frames on the Projection page: the
// plan is drawn and saved, the wiring shows on the output, and the strips the
// output window shows hold the right parts of the program.
// Start `python3 launch.py --no-browser` first. EIDOLARIUM_SHOT=path saves a picture.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const base = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(new URL('guide.html', base).href);
    // A program with a colour for each eighth of its width.
    await p.evaluate(async () => {
      document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="mapping.css">');
      const { createProjection } = await import('./projection.js');
      const frame = Object.assign(document.createElement('canvas'), { width: 2560, height: 128 }),
        ctx = frame.getContext('2d');
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = 'rgb(' + i * 32 + ',200,0)';
        ctx.fillRect(i * 320, 0, 320, 128);
      }
      document.body.innerHTML = '<div id="here"></div>';
      window.said = [];
      window.rig = createProjection({ container: document.getElementById('here'), getFrame: () => frame, onStatus: (s) => window.said.push(s), onChange: (c) => (window.saved = c), windowFeatures: () => 'popup,width=1280,height=720' });
      setInterval(() => window.rig.renderFrame(), 50);
    });
    await p.locator('.led-wall > summary').click();
    const fill = async (key, v) => {
      await p.locator('[data-wall="' + key + '"]').fill(String(v));
      await p.locator('[data-wall="' + key + '"]').press('Tab');
    };
    await fill('columns', 20);
    await fill('rows', 1);
    await p.locator('[data-wall-size="width"]').fill('1280');
    await p.locator('[data-wall-size="height"]').fill('720');
    await p.locator('[data-wall-size="height"]').press('Tab');
    assert.match(await p.locator('[data-wall-total]').textContent(), /20 panels, 2,560 × 128 pixels on 1 port\. At full white up to 3 kW/);
    assert.match(await p.locator('[data-wall-strips]').textContent(), /2 strips\. Set the program to 2560 × 128/);
    assert.equal(await p.evaluate(() => window.saved.wall.columns), 20);
    const [list] = await Promise.all([p.waitForEvent('download'), p.locator('[data-wall-act="list"]').click()]);
    assert.equal((await readFile(await list.path(), 'utf8')).trim().split('\n').length, 21);
    const [picture] = await Promise.all([p.waitForEvent('download'), p.locator('[data-wall-act="picture"]').click()]);
    assert.equal(picture.suggestedFilename(), 'LED wall wiring.png');
    if (process.env.EIDOLARIUM_SHOT) await picture.saveAs(process.env.EIDOLARIUM_SHOT + '-wiring.png');

    const [out] = await Promise.all([p.waitForEvent('popup'), p.locator('[data-act="open"]').click()]);
    await out.waitForSelector('canvas');
    const at = (points) =>
      out.evaluate((points) => {
        const c = document.querySelector('canvas'),
          ctx = c.getContext('2d');
        return points.map(([x, y]) => [...ctx.getImageData(Math.round(x * c.width), Math.round(y * c.height), 1, 1).data].slice(0, 3));
      }, points);
    const until = async (test, what) => {
      for (let i = 0; i < 60; i++) {
        if (await test()) return;
        await p.waitForTimeout(100);
      }
      assert.fail(what);
    };
    await p.locator('[data-wall-act="strips"]').click();
    // The left half of the wall is on top, the right half below it, then black.
    await until(async () => {
      const [a, b, c, d, e] = await at([[0.1, 0.09], [0.9, 0.09], [0.1, 0.27], [0.9, 0.27], [0.5, 0.6]]);
      return Math.abs(a[0] - 0) < 9 && Math.abs(b[0] - 96) < 9 && Math.abs(c[0] - 128) < 9 && Math.abs(d[0] - 224) < 9 && a[1] > 180 && e[1] < 9;
    }, 'the strips hold the right parts of the program: ' + JSON.stringify(await at([[0.1, 0.09], [0.9, 0.09], [0.1, 0.27], [0.9, 0.27], [0.5, 0.6]])));
    assert.equal(await p.evaluate(() => window.saved.outputs[0].surfaces.length), 2);
    // The wiring takes the place of the show, and gives it back.
    const button = p.locator('[data-wall-act="show"]');
    await button.click();
    await until(async () => (await at([[0.02, 0.03]]))[0][1] < 150, 'the wiring is on the output');
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    if (process.env.EIDOLARIUM_SHOT) await out.screenshot({ path: process.env.EIDOLARIUM_SHOT + '-output.png' });
    await button.click();
    await until(async () => (await at([[0.02, 0.03]]))[0][1] > 180, 'the show is back');

    // Frames between screens.
    await p.locator('[data-role="layout"]').selectOption('pair');
    await p.locator('[data-role="frames"] > summary').click();
    await p.locator('[data-frame="width"]').fill('1000');
    await p.locator('[data-frame="across"]').fill('100');
    assert.match(await p.locator('[data-role="frames-note"]').textContent(), /3\.086 : 1/);
    if (process.env.EIDOLARIUM_SHOT) await p.screenshot({ path: process.env.EIDOLARIUM_SHOT + '-card.png', fullPage: true });
    await p.locator('[data-act="layout"]').click();
    const crops = await p.evaluate(() => window.saved.outputs.map((o) => o.crop.map((v) => +v.toFixed(4))));
    assert.deepEqual(crops, [[0, 0, 0.4762, 1], [0.5238, 0, 0.4762, 1]]);
    assert.equal(await p.evaluate(() => window.saved.wall.columns), 20, 'the LED wall stays when the layout changes');
    assert.deepEqual(errors, []);
    console.log('LED wall smoke passed.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
