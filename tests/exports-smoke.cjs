// Looks leaving the studio: a composition as a link that opens elsewhere, a
// smooth 16-bit still, and a shader as a web page that plays on its own.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-exports-'));
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const errors = [];
    const open = async (hash) => {
      const p = await (await browser.newContext({ viewport: { width: 1340, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
      p.setDefaultTimeout(30000);
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(url + hash);
      await waitForStudio(p);
      return p;
    };
    const p = await open('#stage');
    await p.evaluate(() => (location.hash = '#workshop'));
    await p.selectOption('[data-w="example"]', 'gilded-current');
    await p.waitForFunction(() => document.querySelector('[data-w="name"]').value === 'Gilded Current');
    await p.locator('[data-w="state"]', { hasText: /./ }).waitFor();

    // The link opens in another browser, and asks first.
    await p.click('[data-w="share"]');
    await p.waitForFunction(() => navigator.clipboard.readText().then((t) => t.includes('#look=')));
    const link = await p.evaluate(() => navigator.clipboard.readText());
    const other = await open('#stage');
    await other.evaluate((l) => (location.hash = new URL(l).hash), link);
    await other.locator('.look-ask', { hasText: 'Gilded Current' }).waitFor();
    if (process.env.EIDOLARIUM_SHOTS) await other.screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/look-ask.png' });
    await other.getByRole('button', { name: 'Not now' }).click();
    assert.equal(new URL(other.url()).hash, '#stage');
    await other.goto('about:blank');
    await other.goto(link);
    await other.locator('.look-ask').waitFor({ timeout: 40000 });
    await other.getByRole('button', { name: 'Add look' }).click();
    await other.locator('#scene-name, .scene-name, h1, h2', { hasText: 'Gilded Current' }).first().waitFor();

    // A smooth still with 16 bits a channel.
    await p.selectOption('[data-w="size"]', '1280');
    await p.selectOption('[data-w="fine"]', '16');
    const [still] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('[data-w="still"]')]);
    const png = fs.readFileSync(await still.path());
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]], [1280, 720, 16, 6]);
    const seen = await p.evaluate(async (b64) => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const c = new OffscreenCanvas(64, 36);
      const g = c.getContext('2d');
      g.drawImage(image, 0, 0, 64, 36);
      return Math.max(...g.getImageData(0, 0, 64, 36).data.filter((_, i) => i % 4 < 3));
    }, png.toString('base64'));
    assert.ok(seen > 20, 'the still shows the picture');

    // The shader as a page, opened from disk.
    const html = await p.evaluate(async () => {
      const { webPage } = await import('/shader-lab.js');
      const source = '/*{"ISFVSN":"2","INPUTS":[{"NAME":"tint","TYPE":"color","DEFAULT":[0.0,1.0,0.0,1.0]}],"PASSES":[{"TARGET":"trail","PERSISTENT":true,"FLOAT":true},{}]}*/\nvoid main(){if(PASSINDEX==0)gl_FragColor=IMG_THIS_NORM_PIXEL(trail)+vec4(0.05);else gl_FragColor=vec4(min(IMG_THIS_NORM_PIXEL(trail).r,1.0),1.0,1.0,1.0)*tint+vec4(min(IMG_THIS_NORM_PIXEL(trail).r,1.0)*0.5,0.0,0.0,0.0);}';
      return webPage({ source, values: {} }, 'Trail');
    });
    const file = path.join(folder, 'trail.html');
    fs.writeFileSync(file, html);
    const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
    page.on('pageerror', (e) => errors.push('page: ' + e.message));
    await page.goto('file://' + file);
    await page.waitForTimeout(2500);
    const shot = (await page.screenshot({ type: 'png' })).toString('base64');
    const [r, g, b] = await p.evaluate(async (b64) => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const c = new OffscreenCanvas(1, 1);
      const x = c.getContext('2d');
      x.drawImage(image, 0, 0, 1, 1);
      return [...x.getImageData(0, 0, 1, 1).data];
    }, shot);
    assert.ok(Math.abs(r - 128) < 4 && g > 250 && b < 4, 'values, passes and feedback work: ' + [r, g, b]);
    assert.deepEqual(errors, []);
    console.log('exports smoke passed');
  } finally {
    await browser.close();
    fs.rmSync(folder, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
