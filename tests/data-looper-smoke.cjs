// Data Looper: record a slider move and see it repeat on the bar.
// Start `python3 launch.py --no-browser` first.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.EIDOLARIUM_PLAYWRIGHT || 'playwright');
const url = process.env.EIDOLARIUM_URL || 'http://127.0.0.1:4863/';

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling'] });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(url);
    await p.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('eidolarium.settings.v1') || '{}');
      s['tempo.bpm'] = 240; // one bar a second
      localStorage.setItem('eidolarium.settings.v1', JSON.stringify(s));
    });
    await p.reload();
    await p.waitForSelector('#perf-panel');
    // Two bars (2 s at 240 BPM): the whole sweep fits even when a slow CI runner
    // takes longer than one bar to perform the drag.
    await p.selectOption('#loop-bars', '2');
    await p.click('#loop-record');
    const knob = p.locator('#macro-3');
    await knob.scrollIntoViewIfNeeded();
    const box = await knob.boundingBox();
    // The macro knobs are vertical sliders: drag from the bottom to the top.
    const x = box.x + box.width / 2;
    await p.mouse.move(x, box.y + box.height - 2);
    await p.mouse.down();
    for (let i = 0; i <= 10; i++) {
      await p.mouse.move(x, box.y + box.height - 2 - ((box.height - 4) * i) / 10);
      await p.waitForTimeout(40);
    }
    await p.mouse.up();
    await p.waitForFunction(() => /looping/.test(document.querySelector('.perf-loops li')?.textContent || ''), null, { timeout: 8000 });
    const seen = [];
    // Watch a little more than two full loops.
    for (let i = 0; i < 45; i++) {
      seen.push(Number(await p.inputValue('#macro-3')));
      await p.waitForTimeout(100);
    }
    assert.ok(Math.max(...seen) - Math.min(...seen) > 0.4, 'macro repeats the recorded sweep: ' + seen.join(','));
    // Grabbing the slider stops its loop.
    await p.mouse.click(x, box.y + box.height / 2);
    await p.waitForFunction(() => /stopped/.test(document.querySelector('.perf-loops li')?.textContent || ''));
    const s = await p.evaluate(() => JSON.parse(localStorage.getItem('eidolarium.performance.v1')).loops);
    assert.equal(s[0].target, 'macro-3');
    assert.deepEqual(errors, []);
    console.log('data looper smoke passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
