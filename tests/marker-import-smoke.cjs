// Cue list › Import markers: a CSV of song sections becomes timed cues, and
// Undo brings the old list back. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1340, height: 900 } });
    const issues = [];
    page.on('pageerror', (e) => issues.push(e.message));
    await page.goto(url + '#stage');
    await waitForStudio(page);
    await page.evaluate(() => (location.hash = '#cues'));
    await page.locator('#cues-page').waitFor({ state: 'visible' });
    const cues = () => page.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')).cues.map((c) => [c.seconds, c.label || '']));
    const rows = () => page.locator('.cue-row').count();
    const before = await rows();
    const chooser = page.waitForEvent('filechooser');
    await page.click('#import-markers');
    await (await chooser).setFiles({
      name: 'song.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Name,Start\nVerse,0:08\nChorus,0:39.6\nBridge,1:10\nOutro,1:41\n'),
    });
    await page.waitForFunction(() => /Imported 4 markers from CSV/.test(document.body.innerText));
    await page.waitForFunction((n) => JSON.parse(localStorage.getItem('eidolarium.show.v1'))?.cues.length === n, 5);
    const after = await cues();
    assert.deepEqual(after.slice(0, 4), [
      [8, 'Intro'],
      [32, 'Verse'],
      [30, 'Chorus'],
      [31, 'Bridge'],
    ]);
    assert.equal(after[4][1], 'Outro');
    await page.click('#cue-undo');
    await page.waitForFunction((n) => JSON.parse(localStorage.getItem('eidolarium.show.v1'))?.cues.length === n, before);
    const restored = await cues();
    assert.equal(await rows(), before);
    // A file with no markers says so and leaves the list alone.
    const again = page.waitForEvent('filechooser');
    await page.click('#import-markers');
    await (await again).setFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from('nothing here\n') });
    await page.waitForFunction(() => /Marker import: No markers found/.test(document.body.innerText));
    assert.deepEqual(await cues(), restored);
    assert.deepEqual(issues, []);
    console.log('marker import smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
