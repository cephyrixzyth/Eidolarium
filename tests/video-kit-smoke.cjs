// A clip played like a drum kit: cut where its picture changes, then each pad, a MIDI
// note and the step sequencer's command play their own piece.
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
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const panel = p.locator('#clip-panel');
    // 0.8 s each of red, green and blue.
    const chooser = p.waitForEvent('filechooser');
    await panel.locator('#clip-1-1').click();
    await (await chooser).setFiles(path.join(__dirname, 'fixtures', 'media-rgb.webm'));
    await panel.locator('#clip-edit-1-1').click();
    await panel.locator('#clip-blend-1').selectOption('source-over');
    const kit = panel.locator('#clip-kit');
    await kit.locator('summary').click();
    await panel.locator('#clip-kit-how').selectOption('picture');
    await panel.locator('#clip-kit-cut').click();
    await panel.locator('#clip-pad-3').waitFor();
    assert.equal(await panel.locator('.clip-pad').count(), 3, 'one pad for each colour');
    await panel.locator('#clip-kit-play').selectOption('freeze');

    const shows = (k) =>
      p.waitForFunction((k) => {
        const c = document.getElementById('program');
        const d = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
        return d[k] > 150 && [0, 1, 2].every((i) => i === k || d[i] < 90);
      }, k);
    await panel.locator('#clip-pad-3').click();
    await shows(2);
    await panel.locator('#clip-pad-1').click();
    await shows(0);
    // The pad keeps the keys: 2 is the second pad.
    await p.keyboard.press('2');
    await shows(1);
    if (process.env.SHOT) await panel.screenshot({ path: process.env.SHOT });
    // From outside, as OSC and scripts send it.
    await p.evaluate(() => fetch('/api/command', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eidolarium-Bridge': '1' }, body: JSON.stringify({ type: 'clip', layer: 0, slot: 0, piece: 2 }) }));
    await shows(2);
    // Kept with the show.
    await p.waitForTimeout(800);
    await p.reload();
    await waitForStudio(p);
    await panel.locator('#clip-edit-1-1').click();
    await panel.locator('#clip-kit summary', { hasText: 'Play in pieces (3)' }).waitFor();
    assert.deepEqual(errors, []);
    console.log('video-kit-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
