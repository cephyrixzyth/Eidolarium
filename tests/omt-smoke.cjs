// OMT in and out, with the stand-in library (tests/fixtures/fake-omt.c, see its header):
// a source plays as live video and as the audio input, and the shared program comes back
// with its colours right.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const origin = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    p.setDefaultTimeout(15000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(new URL('output.html', origin).href);
    await p.evaluate(async () => {
      const { mediaLab } = await import('./media-lab.js');
      document.body.className = '';
      document.body.replaceChildren(document.createElement('main'));
      document.body.style.cssText = 'position:static;overflow:auto;height:auto';
      const settings = { ...mediaLab.defaults(), source: 'camera', zoom: 1, fit: 'stretch' };
      mediaLab.mountEditor(document.querySelector('main'), settings, () => {});
      window.canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 36 });
      window.player = mediaLab.createPlayer(canvas, settings);
    });
    const formats = new Set();
    p.on('response', (r) => r.url().includes('/share-in/frame') && r.status() === 200 && formats.add(r.headers()['x-frame-format']));
    await p.waitForFunction(() => [...document.querySelectorAll('select option')].some((o) => o.value === 'omt:FAKE (Bars)' && o.text === 'OMT: FAKE (Bars)'));
    await p.getByLabel('Live video source').selectOption('omt:FAKE (Bars)');
    await p.getByRole('button', { name: 'Start OMT input', exact: true }).click();
    await p.waitForFunction(() => {
      player.render(0);
      const g = canvas.getContext('2d'),
        near = (x, y, want) => want.every((v, i) => Math.abs(g.getImageData(x, y, 1, 1).data[i] - v) < 25);
      return near(8, 8, [255, 0, 0]) && near(56, 8, [0, 255, 0]) && near(8, 28, [0, 0, 255]) && near(56, 28, [255, 255, 255]);
    });
    assert.deepEqual([...formats], ['I422'], 'half the size, as it came');
    await p.getByRole('button', { name: 'Stop camera', exact: true }).click();

    // The studio shares its program and hears the source.
    await p.goto(new URL('#stage', origin).href, { waitUntil: 'commit' });
    await waitForStudio(p);
    await p.evaluate(() => {
      const KEY = 'eidolarium.settings.v1';
      localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) || '{}'), 'video.omt': true, 'video.size': '640' }));
    });
    await p.reload();
    await waitForStudio(p);
    const sent = () =>
      p.evaluate(async () => {
        const r = await fetch('/api/share-in/frame?kind=omt&source=' + encodeURIComponent('FAKE (Sent)'));
        if (r.status !== 200) return null;
        const d = new Uint8Array(await r.arrayBuffer());
        // The program that is on the stage, at the same size and time as nearly as can be.
        const c = Object.assign(document.createElement('canvas'), { width: +r.headers.get('X-Frame-Width'), height: +r.headers.get('X-Frame-Height') }),
          g = c.getContext('2d');
        g.drawImage(document.querySelector('#program'), 0, 0, c.width, c.height);
        const s = g.getImageData(0, 0, c.width, c.height).data,
          mean = (a) => [0, 1, 2].map((k) => a.reduce((sum, v, i) => sum + (i % 4 === k ? v : 0), 0) / (a.length / 4));
        return { size: [c.width, c.height], sent: mean(d), shown: mean(s), solid: d.every((v, i) => i % 4 !== 3 || v === 255) };
      });
    let got;
    for (let i = 0; i < 60 && !(got = await sent())?.sent.some((v) => v > 1); i++) await p.waitForTimeout(200);
    assert.equal(got.size[0], 640);
    assert.ok(got.solid, 'no see-through parts unless asked for');
    assert.ok(got.sent.some((v) => v > 1), 'the program arrived');
    got.sent.forEach((v, i) => assert.ok(Math.abs(v - got.shown[i]) < 6, 'colours in order: ' + got.sent + ' for ' + got.shown));
    // The input says it is on air and the output asks once a second, so the answer can come after
    // the first picture. Asking for pictures keeps the input open meanwhile.
    const seen = () =>
      p.evaluate(async () => {
        const { videoParts } = await import('./connections-ui.js');
        return videoParts((await (await fetch('/api/info', { cache: 'no-store' })).json()).video);
      });
    const onAir = 'OMT "Eidolarium": 2 receivers, on air there';
    let parts;
    for (let i = 0; i < 50 && !(parts = await seen()).includes(onAir); i++) {
      await sent();
      await p.waitForTimeout(200);
    }
    assert.ok(parts.includes(onAir), JSON.stringify(parts));

    await p.locator('#audio-ndi-sources option[value^="ndi:omt:"]').first().waitFor({ state: 'attached' });
    assert.equal(await p.locator('#audio-ndi-sources option[value^="ndi:omt:"]').first().textContent(), 'OMT: FAKE (Bars)');
    const heard = p.waitForResponse((r) => r.url().includes('/audio-in/frame?source=omt') && r.status() === 200);
    await p.locator('label[for="audio-source"]').click();
    await p.locator('#audio-source').selectOption('ndi:omt:FAKE (Bars)');
    assert.equal((await heard).headers()['x-audio-channels'], '2');
    await p.waitForFunction(() => document.querySelector('#audio-source').value === 'ndi:omt:FAKE (Bars)');
    assert.deepEqual(errors, []);
    console.log('OMT smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
