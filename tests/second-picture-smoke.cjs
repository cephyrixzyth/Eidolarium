// The second picture and files of their own, in a real browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4864/';
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eidolarium-parts-'));
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    p.setDefaultTimeout(30000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify({ 'tall.size': '1280', 'text.color': '#ff00ff', 'text.box': true, 'capture.recordSize': 'half' }));
    });
    await p.reload();
    await waitForStudio(p);
    await p.evaluate(() => (document.querySelector('details:has(> summary + div #record-program)').open = true));
    await p.check('#second-picture-on');
    await p.locator('.text-overlay > summary').click();
    const pink = (selector) =>
      p.locator(selector).evaluate((c) => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 90 && d[i + 2] > 150) n++;
        return n / (d.length / 4);
      });
    const view = '.second-picture-view';
    await p.waitForFunction((s) => document.querySelector(s).width === 90, view);
    await p.fill('[data-t=line]', 'One long line of words for everybody');
    await p.press('[data-t=line]', 'Enter');
    await p.waitForTimeout(1500);
    assert.ok((await pink(view)) > 0.002, 'the text is laid out again');
    if (process.env.EIDOLARIUM_SHOTS) await p.locator('details:has(> summary + div #record-program)').screenshot({ path: process.env.EIDOLARIUM_SHOTS + '/second.png' });
    // Another shape at once, and moving the cut from the keyboard.
    await p.evaluate(() => (location.hash = '#settings'));
    await p.locator('#setting-tall-shape').selectOption('1:1');
    await p.evaluate(() => (location.hash = '#stage'));
    await p.waitForFunction((s) => document.querySelector(s).width === 160, view);
    await p.focus(view);
    await p.keyboard.press('ArrowRight');
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.settings.v1'))['tall.x'] === 0.52);

    // Its own window.
    const [popup] = await Promise.all([p.waitForEvent('popup'), p.click('#second-picture-window')]);
    await popup.waitForFunction(() => document.querySelector('canvas')?.width === 1280);
    await popup.close();

    // Three files that begin together.
    await p.click('#record-parts summary');
    for (const id of ['program', 'clean', 'second']) await p.check('[data-part=' + id + ']');
    assert.equal(await p.textContent('#record-parts-go'), 'Record 3 files');
    const downloads = [];
    p.on('download', (d) => downloads.push(d));
    await p.click('#record-parts-go');
    await p.waitForFunction(() => /Stop and save 3/.test(document.getElementById('record-parts-go').textContent));
    await p.waitForTimeout(3000);
    await p.click('#record-parts-go');
    await p.waitForFunction(() => document.getElementById('record-parts-go').textContent === 'Record 3 files');
    for (let i = 0; i < 50 && downloads.length < 3; i++) await p.waitForTimeout(100);
    assert.equal(downloads.length, 3);
    const seen = {};
    for (const d of downloads) {
      const name = d.suggestedFilename(),
        file = path.join(dir, name);
      await d.saveAs(file);
      const data = fs.readFileSync(file).toString('base64');
      seen[name.replace(/^.* - |\.webm$/g, '')] = await p.evaluate(async (b64) => {
        const video = document.createElement('video');
        video.muted = true;
        video.src = 'data:video/webm;base64,' + b64;
        await new Promise((resolve, reject) => ((video.onloadeddata = resolve), (video.onerror = () => reject(new Error('The file does not play.')))));
        video.currentTime = 1.5;
        await new Promise((resolve) => (video.onseeked = resolve));
        const c = document.createElement('canvas');
        [c.width, c.height] = [video.videoWidth, video.videoHeight];
        const g = c.getContext('2d');
        g.drawImage(video, 0, 0);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i] > 150 && px[i + 1] < 90 && px[i + 2] > 150) n++;
        return { size: [c.width, c.height], pink: n / (px.length / 4), length: video.duration };
      }, data);
    }
    console.log(JSON.stringify(seen));
    assert.deepEqual(seen['Second picture'].size, [640, 640]);
    assert.ok(seen.Program.pink > 0.002 && seen['Second picture'].pink > 0.002);
    assert.ok(seen['Program without text and overlays'].pink < seen.Program.pink / 5);
    const lengths = Object.values(seen).map((s) => s.length);
    assert.ok(Math.min(...lengths) > 1.5 && Math.max(...lengths) - Math.min(...lengths) < 0.3, 'they line up');
    assert.deepEqual(errors, []);
    console.log('second picture smoke passed');
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
