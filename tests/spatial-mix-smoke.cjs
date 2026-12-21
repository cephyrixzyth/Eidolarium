// Spatial mix: drag a clip layer's dot to the centre or the rim to set its opacity.
// Start `python3 launch.py --no-browser` first.
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const { waitForStudio } = require('./readiness.cjs');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errors = [];
  try {
    const p = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url + '#stage');
    await waitForStudio(p);
    await p.locator('#clip-spatial summary').click();
    const dot = p.locator('#clip-spatial .spatial-dot[data-layer="1"]');
    await dot.waitFor();
    const field = await p.locator('#clip-spatial .spatial-field').boundingBox();
    const centre = [field.x + field.width / 2, field.y + field.height / 2];
    const box = await dot.boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(centre[0], centre[1], { steps: 5 });
    await p.mouse.up();
    assert.equal(await p.inputValue('#clip-opacity-2'), '1');
    const box2 = await dot.boundingBox();
    await p.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
    await p.mouse.down();
    await p.mouse.move(field.x + field.width + 40, centre[1], { steps: 5 });
    await p.mouse.up();
    assert.equal(await p.inputValue('#clip-opacity-2'), '0');
    await dot.focus();
    await p.keyboard.press('ArrowUp');
    assert.equal(await p.inputValue('#clip-opacity-2'), '0.05');
    assert.match(await dot.getAttribute('aria-label'), /Layer 2: 5%/);
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('eidolarium.show.v1'))?.clipGrid?.layers[1]?.opacity === 0.05);
    assert.deepEqual(errors, []);
    console.log('Spatial mix smoke test passed: dots set layer opacity by distance from the centre.');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
