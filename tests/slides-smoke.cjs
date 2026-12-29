// Cue list › Add slides: a presentation becomes a scene and a cue for each slide that is shown,
// with notes and timing. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const { deckEntries } = await import('./deck-helper.mjs'),
    { writeZip } = await import('../show-package.js');
  const file = Buffer.from(await (await writeZip(deckEntries().map(({ name, blob }) => ({ name, data: blob })))).arrayBuffer());
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    await page.goto(url + '#stage');
    await waitForStudio(page);
    await page.evaluate(() => (location.hash = '#cues'));
    await page.locator('#cues-page').waitFor({ state: 'visible' });
    const show = () => page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')));
    const before = await page.locator('.cue-row').count();
    await page.setInputFiles('#import-slides-file', { name: 'Evening.pptx', mimeType: 'application/zip', buffer: file });
    await page.waitForFunction((n) => document.querySelectorAll('.cue-row').length === n + 2, before);
    await page.waitForFunction((n) => JSON.parse(localStorage.getItem('eidolarium.show.v1'))?.cues.length === n + 2, before);
    const saved = await show(),
      [a, b] = saved.cues.slice(-2);
    assert.deepEqual([a.label, a.advance, a.notes], ['Hello & welcome', 'manual', 'Smile.\nWait for the light.']);
    assert.deepEqual([b.label, b.advance ?? 'timer', b.seconds], ['Slide 3', 'timer', 7.5]);
    assert.equal(saved.assets.length, 2);
    assert.match(await page.locator('body').innerText(), /Left out: charts/);

    // The picture of the first slide: its dark ground, the red box at the bottom left, white words on top.
    const colours = await page.evaluate(async (source) => {
      const image = new Image();
      image.src = JSON.parse(source).layers[0].settings.image.data;
      await image.decode();
      const c = document.createElement('canvas');
      [c.width, c.height] = [image.naturalWidth, image.naturalHeight];
      const g = c.getContext('2d');
      g.drawImage(image, 0, 0);
      const at = (x, y) => [...g.getImageData(c.width * x, c.height * y, 1, 1).data].slice(0, 3);
      const row = g.getImageData(0, 0, c.width, c.height * 0.25).data;
      let white = 0;
      for (let i = 0; i < row.length; i += 4) if (row[i] > 230 && row[i + 1] > 230 && row[i + 2] > 230) white++;
      return { size: [c.width, c.height], ground: at(0.9, 0.9), box: at(0.2, 0.8), white };
    }, saved.assets[0].source);
    assert.deepEqual(colours.size, [1920, 1080]);
    const near = (got, want) => got.every((v, i) => Math.abs(v - want[i]) < 12);
    assert.ok(near(colours.ground, [16, 32, 48]) && near(colours.box, [255, 0, 0]), JSON.stringify(colours));
    assert.ok(colours.white > 2000, 'words in the title: ' + colours.white);

    // An old file says what to do.
    await page.setInputFiles('#import-slides-file', { name: 'old.ppt', mimeType: 'application/x', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2]) });
    await page.getByText('Save it as .pptx without a password first').first().waitFor();

    await page.click('#cue-undo');
    await page.waitForFunction((n) => document.querySelectorAll('.cue-row').length === n, before);
    assert.deepEqual(issues, []);
    console.log('PASS slides from a presentation');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
