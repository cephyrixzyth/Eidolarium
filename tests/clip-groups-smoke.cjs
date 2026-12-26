// Groups of clip layers and layers of effects, checked by the program's colours.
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
    for (const id of ['clip-1-1', 'clip-2-1']) {
      const chooser = p.waitForEvent('filechooser');
      await panel.locator('#' + id).click();
      await (await chooser).setFiles(path.join(__dirname, 'fixtures', 'clip-magenta.webm'));
      await panel.locator('#' + id + ':not(.empty)').waitFor();
    }
    // Waits until the middle of the program has this colour: each of r, g and b within 30.
    const colour = async (want, what) => {
      await p
        .waitForFunction(
          (w) => {
            const c = document.getElementById('program');
            const got = c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data;
            window.lastColour = [...got];
            return w.every((v, i) => Math.abs(v - got[i]) < 30);
          },
          want,
          { timeout: 15000 },
        )
        .catch(async () => assert.fail(what + ': ' + (await p.evaluate(() => window.lastColour)) + ' instead of ' + want));
    };
    const blend = (n, value) => panel.locator('#clip-blend-' + n).selectOption(value);
    const addFx = (list, type) => panel.locator('#' + list + ' select').last().selectOption(type);

    // Layer 2 gets a group of its own, layer 3 joins it.
    await panel.locator('#clip-layer-edit-2').click();
    await panel.locator('#clip-layer-group').selectOption('new');
    await panel.locator('#clip-group-opacity-1').waitFor();
    await panel.locator('#clip-layer-edit-3').click();
    await panel.locator('#clip-layer-group').selectOption({ label: 'Group 1' });
    assert.equal(await panel.locator('.clip-row.in-group').count(), 2);

    // The group's column button leaves layer 1 alone; Hide keeps the clip running.
    await blend(1, 'source-over');
    await blend(2, 'source-over');
    await panel.locator('#clip-group-1-column-1').click();
    await panel.locator('#clip-2-1.playing').waitFor();
    assert.equal(await panel.locator('#clip-1-1.playing').count(), 0);
    await colour([255, 0, 255], 'the group shows its clip');
    await panel.locator('#clip-1-1').click();
    await panel.locator('#clip-1-1.playing').waitFor();
    await panel.locator('#clip-group-hide-1').click();
    assert.equal(await panel.locator('#clip-2-1.playing').count(), 1);

    // An effect on the group turns its picture green; the layer below stays magenta.
    await panel.locator('#clip-group-edit-1').click();
    await addFx('group-fx', 'invert');
    await colour([255, 0, 255], 'a hidden group');
    await panel.locator('#clip-group-hide-1').click();
    await colour([0, 255, 0], 'the group with its effect');
    await panel.locator('#clip-group-opacity-1').fill('0.5');
    await colour([128, 128, 128], 'the group at half');
    await panel.locator('#clip-group-opacity-1').fill('1');
    await panel.locator('#clip-group-blend').selectOption('lighter');
    await colour([255, 255, 255], 'the group added to the layer below');

    // Out of the group again, layer 3 becomes effects on everything below it.
    await panel.locator('#clip-ungroup').click();
    assert.equal(await panel.locator('.clip-group-row').count(), 0);
    await colour([255, 0, 255], 'no group, no group effect');
    await blend(3, 'effects');
    await addFx('layer-fx', 'invert');
    await colour([0, 255, 0], 'effects on everything below');
    await panel.locator('#clip-opacity-3').fill('0');
    await colour([255, 0, 255], 'the layer of effects faded out');

    // Saved with the show.
    await panel.locator('#clip-layer-edit-1').click();
    await panel.locator('#clip-layer-group').selectOption('new');
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1'))?.clipGrid?.groups?.length === 1);
    await p.reload();
    await waitForStudio(p);
    await panel.locator('#clip-group-opacity-1').waitFor();
    assert.equal(await panel.locator('#clip-blend-3').inputValue(), 'effects');
    if (process.env.SHOT) {
      await panel.locator('#clip-layer-edit-1').click();
      await panel.scrollIntoViewIfNeeded();
      await panel.screenshot({ path: process.env.SHOT });
    }
    assert.deepEqual(errors, []);
    console.log('clip-groups-smoke: ok');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
