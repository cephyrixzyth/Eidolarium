// Copy and paste: cue timing to all cues, clip settings across a layer, and a
// projector warp between outputs. Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await waitForStudio(p);
    const show = () => p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.show.v1')));

    // Clip settings: two clips on layer 1, Ping-pong copied from slot 1 to the layer.
    const panel = p.locator('#clip-panel');
    for (const slot of [0, 1]) {
      const chooser = p.waitForEvent('filechooser');
      await panel.locator('.clip-trigger[data-layer="0"][data-slot="' + slot + '"]').click();
      await (await chooser).setFiles({ name: 'm' + slot + '.webm', mimeType: 'video/webm', buffer: fs.readFileSync(path.join(__dirname, 'fixtures', 'clip-magenta.webm')) });
      await panel.locator('.clip-trigger[data-layer="0"][data-slot="' + slot + '"]:not(.empty)').waitFor();
    }
    await p.click('#clip-edit-1-1');
    await p.selectOption('#clip-opt-end', 'pingpong');
    await p.click('#clip-copy');
    await p.click('#clip-paste-layer');
    await p.waitForTimeout(500);
    const grid = (await show()).clipGrid;
    assert.equal(grid.layers[0].slots[1].opts.end, 'pingpong');

    // Cue timing: a 7 s fade on cue 1, pasted to every cue.
    await p.evaluate(() => (location.hash = '#cues'));
    await p.waitForSelector('#cues-page:not([hidden])');
    await p.locator('.cue-opts-toggle').first().click();
    const opts = p.locator('.cue-opts').first();
    await opts.locator('input[type=number]').first().fill('7');
    await opts.locator('input[type=number]').first().press('Tab');
    await opts.locator('[data-copy="cue-timing"]').click();
    await p.locator('.cue-opts-toggle').first().click();
    if (await p.locator('.cue-opts').first().isHidden()) await p.locator('.cue-opts-toggle').first().click();
    await p.locator('.cue-opts').first().locator('[data-paste-all="cue-timing"]').click();
    await p.waitForTimeout(500);
    const cues = (await show()).cues;
    assert.ok(cues.length >= 2);
    assert.ok(cues.every((c) => c.fade === 7), JSON.stringify(cues.map((c) => c.fade)));

    // Warp: move a corner on output 1, copy, select output 2, paste.
    await p.evaluate(() => (location.hash = '#mapping'));
    const role = (name) => p.locator('[data-role="' + name + '"]');
    await role('layout').selectOption('pair');
    await p.locator('[data-act="layout"]').click();
    await role('output').selectOption('0');
    await p.locator('[data-axis="0"]').fill('12');
    await p.locator('[data-axis="0"]').press('Tab');
    await p.locator('[data-act="copy-warp"]').click();
    await role('output').selectOption('1');
    await p.locator('[data-act="paste-warp"]').click();
    await p.waitForTimeout(500);
    const outs = (await show()).projection.outputs;
    assert.ok(Math.abs(outs[1].corners[0][0] - 0.12) < 1e-6, JSON.stringify(outs[1].corners));
    assert.deepEqual(errors, []);
    console.log('copy paste ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
