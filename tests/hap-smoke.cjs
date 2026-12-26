// HAP clips are converted as they are added, with their colours and length kept.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    const panel = p.locator('#clip-panel');
    for (const [i, name] of ['hap', 'hap-alpha', 'hap-q'].entries()) {
      const chooser = p.waitForEvent('filechooser');
      await panel.locator('#clip-1-' + (i + 1)).click();
      await (await chooser).setFiles(path.join(__dirname, 'fixtures', name + '.mov'));
      await panel.locator('#clip-1-' + (i + 1) + ':not(.empty)').waitFor();
    }
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1'))?.clipGrid?.layers[0].slots[2]);
    const seen = await p.evaluate(async () => {
      const { openClip, prepareClip } = await import('./media-assets.js');
      const show = JSON.parse(localStorage.getItem('eidolarium.show.v1'));
      const out = [];
      for (const asset of show.clipGrid.layers[0].slots.slice(0, 3)) {
        const clip = openClip((await prepareClip(asset)).blob);
        await clip.ready;
        const c = new OffscreenCanvas(64, 36).getContext('2d');
        c.drawImage(clip.video, 0, 0);
        out.push({
          name: asset.name,
          size: [asset.width, asset.height],
          seconds: Math.round(asset.duration * 10) / 10,
          colours: [[12, 8], [52, 8], [30, 32]].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data.slice(0, 3)].map((v) => (v > 170 ? 1 : v < 85 ? 0 : '?')).join('')),
        });
        clip.dispose();
      }
      return out;
    });
    assert.deepEqual(
      seen,
      ['hap', 'hap-alpha', 'hap-q'].map((n) => ({ name: n + '.webm', size: [64, 36], seconds: 0.6, colours: ['100', '010', '001'] })),
    );
    assert.deepEqual(errors, []);
    console.log('hap-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
