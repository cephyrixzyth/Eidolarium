// The camera as live data: movement in a zone, a QR code, hand signs and
// things, from a drawn camera picture. EIDOLARIUM_HAND may name a photo of a
// V sign to check the hand model on.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1340, height: 1100 } });
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.addInitScript(() => {
      const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }),
        k = c.getContext('2d');
      window.scene = { box: false, code: null, photo: null };
      let n = 0;
      setInterval(() => {
        k.fillStyle = '#777';
        k.fillRect(0, 0, 640, 360);
        if (window.scene.box) {
          k.fillStyle = n++ % 2 ? '#fff' : '#eee';
          k.fillRect(20 + (n % 10) * 8, 60, 120, 200);
        }
        if (window.scene.code) {
          const m = window.scene.code,
            s = 6;
          k.fillStyle = '#fff';
          k.fillRect(360, 60, (m.length + 8) * s, (m.length + 8) * s);
          k.fillStyle = '#000';
          m.forEach((row, y) => row.forEach((on, x) => on && k.fillRect(360 + (x + 4) * s, 60 + (y + 4) * s, s, s)));
        }
        if (window.scene.words) {
          k.fillStyle = '#fff';
          k.fillRect(330, 40, 290, 130);
          k.fillStyle = '#111';
          k.font = 'bold 34px Arial, sans-serif';
          window.scene.words.forEach((line, i) => k.fillText(line, 350, 90 + i * 48));
        }
        if (window.scene.photo) k.drawImage(window.scene.photo, 0, -190, 640, 640);
      }, 50);
      const stream = c.captureStream(20);
      navigator.mediaDevices.getUserMedia = async () => stream.clone();
    });
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const panel = p.locator('#data-panel');
    const add = async (name, see) => {
      await p.locator('#data-kind').selectOption('camera');
      await p.locator('#data-add').click();
      const field = panel.getByLabel('Name', { exact: true });
      await field.fill(name);
      await field.press('Tab');
      await panel.getByLabel('Watch for').selectOption(see);
    };
    const value = (name) => p.locator('.data-row[data-name=' + name + '] .data-value');
    const becomes = (name, ok) => p.waitForFunction(([n, code]) => new Function('v', 'return ' + code)(document.querySelector('.data-row[data-name=' + n + '] .data-value').textContent), [name, ok]);
    await add('left', 'movement');
    await value('left').getByText('The camera is off').waitFor();
    await panel.getByLabel('Zone width, %').fill('50');
    await panel.getByLabel('Zone width, %').press('Tab');
    await panel.getByRole('button', { name: 'Turn on the camera' }).click();
    await becomes('left', "v === '0'");
    await add('right', 'movement');
    await panel.getByLabel('Zone left, %').fill('60');
    await panel.getByLabel('Zone left, %').press('Tab');
    await add('shapes', 'shapes');
    await p.evaluate(() => (window.scene.box = true));
    await becomes('left', 'Number(v) > 0.01');
    assert.equal(await value('right').textContent(), '0');
    await becomes('shapes', "v === '1'");
    await p.evaluate(() => (window.scene.box = false));

    await add('code', 'qr');
    await p.evaluate(async () => (window.scene.code = (await import('/qr.js')).qrCode('scene 4, please')));
    await becomes('code', "v === 'scene 4, please'");
    await p.evaluate(() => (window.scene.code = null));
    await becomes('code', "v === ''");

    // Printed text, and a word in it, inside a zone.
    await add('sign', 'text');
    await panel.getByLabel('Zone left, %').fill('45');
    await panel.getByLabel('Zone left, %').press('Tab');
    await p.evaluate(() => (window.scene.words = ['DOORS OPEN', 'AT 21:30']));
    await becomes('sign', "/^DOORS OPEN\\s+AT 21:30$/.test(v)");
    await add('elsewhere', 'text');
    await panel.getByLabel('Zone width, %').fill('40');
    await panel.getByLabel('Zone width, %').press('Tab');
    await add('open', 'text');
    await panel.getByLabel('Only on when it says').fill('doors open');
    await panel.getByLabel('Only on when it says').press('Tab');
    await becomes('open', "v === 'true' || v === '1' || v === 'on'");
    assert.equal(await value('elsewhere').textContent(), '');
    await p.evaluate(() => (window.scene.words = null));
    await becomes('sign', "v === ''");

    // Both models load and answer.
    await add('hands', 'hands');
    await becomes('hands', "v === '0'");
    await add('cups', 'things');
    await panel.getByLabel('Which things').selectOption('cup');
    await becomes('cups', "v === '0'");
    if (process.env.EIDOLARIUM_HAND) {
      await add('sign', 'sign');
      await p.evaluate(async (data) => {
        const i = new Image();
        i.src = data;
        await i.decode();
        window.scene.photo = i;
      }, 'data:image/jpeg;base64,' + fs.readFileSync(process.env.EIDOLARIUM_HAND).toString('base64'));
      await becomes('hands', "v === '1'");
      await becomes('sign', "v === 'V sign'");
    }
    if (process.env.EIDOLARIUM_SHOTS) await panel.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/camera.png' });
    assert.deepEqual(errors, []);
    console.log('Camera data smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
